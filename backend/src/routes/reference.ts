import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../lib/helpers";

const router = Router();

const doctorQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  specialty: z.string().trim().min(1).optional(),
});

router.get(
  "/branches",
  asyncHandler(async (_req, res) => {
    const branches = await prisma.branch.findMany({
      orderBy: { code: "asc" },
      select: {
        id: true,
        code: true,
        name: true,
        address: true,
        createdAt: true,
      },
    });
    res.json({ branches });
  })
);

router.get(
  "/doctors",
  asyncHandler(async (req, res) => {
    const query = doctorQuerySchema.parse(req.query);

    const where: Prisma.DoctorWhereInput = { active: true };
    if (query.specialty) {
      where.specialty = { contains: query.specialty, mode: "insensitive" };
    }
    if (query.branchId) {
      where.OR = [
        { user: { branchId: query.branchId } },
        { sessions: { some: { branchId: query.branchId } } },
      ];
    }

    const doctors = await prisma.doctor.findMany({
      where,
      orderBy: { user: { fullName: "asc" } },
      select: {
        id: true,
        specialty: true,
        consultationFee: true,
        avgConsultMins: true,
        active: true,
        user: {
          select: {
            id: true,
            fullName: true,
            branchId: true,
            branch: { select: { id: true, code: true, name: true } },
          },
        },
      },
    });

    res.json({ doctors });
  })
);

router.get(
  "/tests",
  asyncHandler(async (_req, res) => {
    const tests = await prisma.diagnosticTest.findMany({
      orderBy: { code: "asc" },
      select: {
        id: true,
        code: true,
        name: true,
        department: true,
        fee: true,
        turnaroundHours: true,
      },
    });
    res.json({ tests });
  })
);

export default router;
