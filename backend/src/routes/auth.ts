import { Router } from "express";
import bcrypt from "bcryptjs";
import { Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError, isPrismaKnownError, TX_OPTIONS } from "../lib/errors";
import { asyncHandler, generateMrn, parseUtcDateOnly } from "../lib/helpers";
import { normalizePhone } from "../lib/phone";
import { requireAuth, signToken } from "../middleware/auth";
import { writeAuditLog } from "../services/audit";

const router = Router();

const registerSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required.").max(120),
  email: z.string().trim().email("Valid email is required.").toLowerCase(),
  password: z.string().min(8, "Password must be at least 8 characters.").max(128),
  phone: z.string().min(1, "Phone number is required."),
  dob: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "dob must be YYYY-MM-DD.")
    .optional(),
  gender: z.string().trim().min(1).max(32).optional(),
  branchId: z.string().uuid("branchId must be a valid UUID.").optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email("Valid email is required.").toLowerCase(),
  password: z.string().min(1, "Password is required."),
});

router.post(
  "/register",
  asyncHandler(async (req, res) => {
    const body = registerSchema.parse(req.body);
    const phoneNormalized = normalizePhone(body.phone);

    const existingEmail = await prisma.user.findUnique({
      where: { email: body.email },
      select: { id: true },
    });
    if (existingEmail) {
      throw new AppError(409, "EMAIL_TAKEN", "An account with this email already exists.");
    }

    const existingPhone = await prisma.patient.findUnique({
      where: { phoneNormalized },
      select: { id: true },
    });
    if (existingPhone) {
      throw new AppError(
        409,
        "PHONE_TAKEN",
        "A patient profile with this phone number is already registered."
      );
    }

    let branchId = body.branchId;
    if (branchId) {
      const branch = await prisma.branch.findUnique({
        where: { id: branchId },
        select: { id: true },
      });
      if (!branch) {
        throw new AppError(404, "BRANCH_NOT_FOUND", "Selected branch does not exist.");
      }
    } else {
      const defaultBranch =
        (await prisma.branch.findUnique({ where: { code: "DHM" }, select: { id: true } })) ??
        (await prisma.branch.findFirst({ orderBy: { code: "asc" }, select: { id: true } }));
      if (!defaultBranch) {
        throw new AppError(500, "NO_BRANCH_CONFIGURED", "No branches are configured in the system.");
      }
      branchId = defaultBranch.id;
    }

    const passwordHash = await bcrypt.hash(body.password, 10);
    const dob = body.dob ? parseUtcDateOnly(body.dob) : undefined;

    let created: {
      user: { id: string; email: string; role: Role; fullName: string; branchId: string | null };
      patient: { id: string; mrn: string; phoneNormalized: string; registeredBranchId: string };
    } | null = null;

    for (let attempt = 0; attempt < 5; attempt++) {
      const mrn = generateMrn();
      try {
        created = await prisma.$transaction(async (tx) => {
          const user = await tx.user.create({
            data: {
              email: body.email,
              passwordHash,
              role: Role.PATIENT,
              fullName: body.fullName,
              branchId,
            },
            select: {
              id: true,
              email: true,
              role: true,
              fullName: true,
              branchId: true,
            },
          });

          const patient = await tx.patient.create({
            data: {
              mrn,
              userId: user.id,
              phoneNormalized,
              fullName: body.fullName,
              dob,
              gender: body.gender,
              registeredBranchId: branchId,
            },
            select: {
              id: true,
              mrn: true,
              phoneNormalized: true,
              registeredBranchId: true,
            },
          });

          await writeAuditLog(tx, {
            actorId: user.id,
            actorRole: Role.PATIENT,
            entityType: "PATIENT",
            entityId: patient.id,
            action: "PATIENT_SELF_REGISTER",
            afterJson: {
              mrn: patient.mrn,
              email: user.email,
              registeredBranchId: patient.registeredBranchId,
            },
          });

          return { user, patient };
        }, TX_OPTIONS);
        break;
      } catch (err) {
        if (isPrismaKnownError(err, "P2002")) {
          const target = Array.isArray(err.meta?.target) ? err.meta.target.join(",") : String(err.meta?.target ?? "");
          if (target.includes("mrn") && attempt < 4) {
            continue;
          }
          if (target.includes("email")) {
            throw new AppError(409, "EMAIL_TAKEN", "An account with this email already exists.");
          }
          if (target.includes("phone")) {
            throw new AppError(
              409,
              "PHONE_TAKEN",
              "A patient profile with this phone number is already registered."
            );
          }
        }
        throw err;
      }
    }

    if (!created) {
      throw new AppError(500, "MRN_GENERATION_FAILED", "Could not allocate a unique MRN. Please retry.");
    }

    const token = signToken(created.user);
    res.status(201).json({
      token,
      user: {
        id: created.user.id,
        email: created.user.email,
        role: created.user.role,
        fullName: created.user.fullName,
        branchId: created.user.branchId,
        patientId: created.patient.id,
        mrn: created.patient.mrn,
      },
    });
  })
);

router.post(
  "/login",
  asyncHandler(async (req, res) => {
    const body = loginSchema.parse(req.body);

    const user = await prisma.user.findUnique({
      where: { email: body.email },
      select: {
        id: true,
        email: true,
        passwordHash: true,
        role: true,
        fullName: true,
        branchId: true,
        doctorProfile: { select: { id: true, specialty: true } },
        patientProfile: { select: { id: true, mrn: true } },
      },
    });

    if (!user) {
      throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
    }

    const match = await bcrypt.compare(body.password, user.passwordHash);
    if (!match) {
      throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
    }

    const token = signToken(user);
    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        fullName: user.fullName,
        branchId: user.branchId,
        doctorId: user.doctorProfile?.id,
        specialty: user.doctorProfile?.specialty,
        patientId: user.patientProfile?.id,
        mrn: user.patientProfile?.mrn,
      },
    });
  })
);

router.get(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: {
        id: true,
        email: true,
        role: true,
        fullName: true,
        branchId: true,
        createdAt: true,
        branch: { select: { id: true, code: true, name: true, address: true } },
        doctorProfile: {
          select: { id: true, specialty: true, consultationFee: true, avgConsultMins: true, active: true },
        },
        patientProfile: {
          select: {
            id: true,
            mrn: true,
            phoneNormalized: true,
            fullName: true,
            dob: true,
            gender: true,
            registeredBranchId: true,
          },
        },
      },
    });

    if (!user) {
      throw new AppError(404, "USER_NOT_FOUND", "User account not found.");
    }

    res.json({
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        fullName: user.fullName,
        branchId: user.branchId,
        branch: user.branch,
        doctorId: user.doctorProfile?.id,
        doctorProfile: user.doctorProfile,
        patientId: user.patientProfile?.id,
        mrn: user.patientProfile?.mrn,
        patientProfile: user.patientProfile,
        createdAt: user.createdAt,
      },
    });
  })
);

export default router;
