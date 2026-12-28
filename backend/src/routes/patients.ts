import { Router } from "express";
import { LabOrderStatus, Prisma, Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError, isPrismaKnownError, TX_OPTIONS } from "../lib/errors";
import { asyncHandler, generateMrn, parseUtcDateOnly } from "../lib/helpers";
import { normalizePhone } from "../lib/phone";
import { requireAuth, requireRoles } from "../middleware/auth";
import { writeAuditLog } from "../services/audit";

const router = Router();

const listPatientsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  q: z.string().trim().optional(),
});

const createPatientSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required.").max(120),
  phone: z.string().min(1, "Phone number is required."),
  dob: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "dob must be YYYY-MM-DD.")
    .optional(),
  gender: z.string().trim().min(1).max(32).optional(),
  registeredBranchId: z.string().uuid("registeredBranchId must be a valid UUID.").optional(),
});

router.get(
  "/",
  requireAuth,
  requireRoles(Role.ADMIN, Role.RECEPTIONIST, Role.DOCTOR, Role.LAB_TECH, Role.PATHOLOGIST),
  asyncHandler(async (req, res) => {
    const query = listPatientsQuerySchema.parse(req.query);
    const skip = (query.page - 1) * query.limit;

    const where: Prisma.PatientWhereInput = {};
    if (query.q) {
      where.OR = [
        { mrn: { contains: query.q, mode: "insensitive" } },
        { phoneNormalized: { contains: query.q, mode: "insensitive" } },
        { fullName: { contains: query.q, mode: "insensitive" } },
      ];
    }

    const [items, total] = await Promise.all([
      prisma.patient.findMany({
        where,
        skip,
        take: query.limit,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          mrn: true,
          fullName: true,
          phoneNormalized: true,
          dob: true,
          gender: true,
          registeredBranchId: true,
          registeredBranch: { select: { id: true, code: true, name: true } },
          createdAt: true,
        },
      }),
      prisma.patient.count({ where }),
    ]);

    res.json({
      patients: items,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    });
  })
);

router.post(
  "/",
  requireAuth,
  requireRoles(Role.ADMIN, Role.RECEPTIONIST),
  asyncHandler(async (req, res) => {
    const body = createPatientSchema.parse(req.body);
    const phoneNormalized = normalizePhone(body.phone);

    const existing = await prisma.patient.findUnique({
      where: { phoneNormalized },
      select: { id: true, mrn: true, registeredBranch: { select: { code: true, name: true } } },
    });
    if (existing) {
      throw new AppError(
        409,
        "DUPLICATE_PHONE",
        `Patient already exists in the global registry with MRN ${existing.mrn} (${existing.registeredBranch.name}).`,
        { mrn: existing.mrn, branchCode: existing.registeredBranch.code }
      );
    }

    const branchId = body.registeredBranchId ?? req.user!.branchId;
    if (!branchId) {
      throw new AppError(400, "BRANCH_REQUIRED", "registeredBranchId is required.");
    }

    const branch = await prisma.branch.findUnique({
      where: { id: branchId },
      select: { id: true },
    });
    if (!branch) {
      throw new AppError(404, "BRANCH_NOT_FOUND", "Specified branch does not exist.");
    }

    const dob = body.dob ? parseUtcDateOnly(body.dob) : undefined;
    let patient = null;

    for (let attempt = 0; attempt < 5; attempt++) {
      const mrn = generateMrn();
      try {
        patient = await prisma.$transaction(async (tx) => {
          const created = await tx.patient.create({
            data: {
              mrn,
              fullName: body.fullName,
              phoneNormalized,
              dob,
              gender: body.gender,
              registeredBranchId: branchId,
            },
            select: {
              id: true,
              mrn: true,
              fullName: true,
              phoneNormalized: true,
              dob: true,
              gender: true,
              registeredBranchId: true,
              registeredBranch: { select: { id: true, code: true, name: true } },
              createdAt: true,
            },
          });

          await writeAuditLog(tx, {
            actorId: req.user!.id,
            actorRole: req.user!.role,
            entityType: "PATIENT",
            entityId: created.id,
            action: "PATIENT_REGISTERED",
            afterJson: {
              mrn: created.mrn,
              phoneNormalized: created.phoneNormalized,
              registeredBranchId: created.registeredBranchId,
            },
          });

          return created;
        }, TX_OPTIONS);
        break;
      } catch (err) {
        if (isPrismaKnownError(err, "P2002")) {
          const target = Array.isArray(err.meta?.target) ? err.meta.target.join(",") : String(err.meta?.target ?? "");
          if (target.includes("mrn") && attempt < 4) {
            continue;
          }
          if (target.includes("phone")) {
            throw new AppError(
              409,
              "DUPLICATE_PHONE",
              "A patient with this phone number already exists in the global registry."
            );
          }
        }
        throw err;
      }
    }

    if (!patient) {
      throw new AppError(500, "MRN_GENERATION_FAILED", "Could not allocate a unique MRN. Please retry.");
    }

    res.status(201).json({ patient });
  })
);

router.get(
  "/:mrn/history",
  requireAuth,
  asyncHandler(async (req, res) => {
    const mrn = String(req.params.mrn).trim().toUpperCase();

    if (req.user!.role === Role.PATIENT && req.user!.mrn !== mrn) {
      throw new AppError(403, "FORBIDDEN", "Patients may only access their own medical history.");
    }

    const patient = await prisma.patient.findUnique({
      where: { mrn },
      select: {
        id: true,
        mrn: true,
        fullName: true,
        phoneNormalized: true,
        dob: true,
        gender: true,
        registeredBranchId: true,
        registeredBranch: { select: { id: true, code: true, name: true } },
        createdAt: true,
      },
    });

    if (!patient) {
      throw new AppError(404, "PATIENT_NOT_FOUND", `No patient found with MRN ${mrn}.`);
    }

    const [appointments, rawLabOrders, invoices] = await Promise.all([
      prisma.appointment.findMany({
        where: { patientId: patient.id },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          tokenNumber: true,
          slotTime: true,
          status: true,
          priorityReschedule: true,
          version: true,
          createdAt: true,
          branch: { select: { id: true, code: true, name: true } },
          session: {
            select: {
              id: true,
              sessionDate: true,
              startTime: true,
              endTime: true,
              status: true,
              doctor: {
                select: {
                  id: true,
                  specialty: true,
                  user: { select: { fullName: true } },
                },
              },
            },
          },
        },
      }),
      prisma.labOrder.findMany({
        where: { patientId: patient.id },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          sampleBarcode: true,
          status: true,
          resultPayload: true,
          rejectionReason: true,
          publishedAt: true,
          version: true,
          createdAt: true,
          branch: { select: { id: true, code: true, name: true } },
          test: { select: { id: true, code: true, name: true, department: true } },
          doctor: { select: { id: true, user: { select: { fullName: true } } } },
        },
      }),
      prisma.invoice.findMany({
        where: { patientId: patient.id },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          referenceType: true,
          referenceId: true,
          subtotal: true,
          discount: true,
          totalDue: true,
          paidAmount: true,
          status: true,
          version: true,
          createdAt: true,
          branch: { select: { id: true, code: true, name: true } },
          payments: {
            orderBy: { createdAt: "desc" },
            select: {
              id: true,
              amount: true,
              method: true,
              note: true,
              createdAt: true,
            },
          },
        },
      }),
    ]);

    const isPatientCaller = req.user!.role === Role.PATIENT;
    const labOrders = rawLabOrders.map((order) => ({
      ...order,
      resultPayload:
        isPatientCaller && order.status !== LabOrderStatus.APPROVED_PUBLISHED
          ? null
          : order.resultPayload,
    }));

    res.json({
      patient,
      appointments,
      labOrders,
      invoices,
    });
  })
);

export default router;
