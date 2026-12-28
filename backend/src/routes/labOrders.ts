import crypto from "crypto";
import { Router } from "express";
import {
  InvoiceRefType,
  InvoiceStatus,
  LabOrderStatus,
  NotificationChannel,
  Prisma,
  Role,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError, isPrismaKnownError, TX_OPTIONS } from "../lib/errors";
import { asyncHandler } from "../lib/helpers";
import { requireAuth, requireRoles } from "../middleware/auth";
import { writeAuditLog } from "../services/audit";

const router = Router();

/**
 * Explicit server-side clinical workflow state machine separating
 * Lab Tech execution from Pathologist approval/rejection.
 */
const LAB_TRANSITIONS: Record<
  LabOrderStatus,
  Partial<Record<LabOrderStatus, Role[]>>
> = {
  [LabOrderStatus.ORDERED]: {
    [LabOrderStatus.SAMPLE_COLLECTED]: [Role.LAB_TECH],
  },
  [LabOrderStatus.SAMPLE_COLLECTED]: {
    [LabOrderStatus.IN_PROCESSING]: [Role.LAB_TECH],
  },
  [LabOrderStatus.IN_PROCESSING]: {
    [LabOrderStatus.PENDING_REVIEW]: [Role.LAB_TECH],
  },
  [LabOrderStatus.PENDING_REVIEW]: {
    [LabOrderStatus.APPROVED_PUBLISHED]: [Role.PATHOLOGIST],
    [LabOrderStatus.REJECTED]: [Role.PATHOLOGIST],
  },
  [LabOrderStatus.REJECTED]: {
    [LabOrderStatus.IN_PROCESSING]: [Role.LAB_TECH],
  },
  [LabOrderStatus.APPROVED_PUBLISHED]: {},
};

const labOrderInclude = {
  patient: { select: { id: true, mrn: true, fullName: true } },
  test: { select: { id: true, code: true, name: true, department: true, fee: true, turnaroundHours: true } },
  branch: { select: { id: true, code: true, name: true } },
  doctor: { select: { id: true, specialty: true, user: { select: { fullName: true } } } },
  collectedBy: { select: { id: true, fullName: true, role: true } },
  processedBy: { select: { id: true, fullName: true, role: true } },
  approvedBy: { select: { id: true, fullName: true, role: true } },
} satisfies Prisma.LabOrderInclude;

type LabOrderWithRelations = Prisma.LabOrderGetPayload<{ include: typeof labOrderInclude }>;

function maskOrderForCaller(order: LabOrderWithRelations, role: Role) {
  if (role === Role.PATIENT && order.status !== LabOrderStatus.APPROVED_PUBLISHED) {
    return { ...order, resultPayload: null };
  }
  if (role === Role.DOCTOR && order.status !== LabOrderStatus.APPROVED_PUBLISHED) {
    return { ...order, resultPayload: null };
  }
  return order;
}

function generateSampleBarcode(branchCode: string): string {
  const num = crypto.randomInt(100000, 999999);
  return `SMP-${branchCode}-${num}`;
}

const listLabOrdersQuerySchema = z.object({
  status: z.nativeEnum(LabOrderStatus).optional(),
  branchId: z.string().uuid().optional(),
  patientId: z.string().uuid().optional(),
  sampleBarcode: z.string().trim().min(1).optional(),
  q: z.string().trim().min(1).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const createLabOrderSchema = z.object({
  patientId: z.string().uuid(),
  testId: z.string().uuid(),
  branchId: z.string().uuid().optional(),
  doctorId: z.string().uuid().optional(),
});

const transitionSchema = z.object({
  targetStatus: z.nativeEnum(LabOrderStatus),
  version: z.coerce.number().int().positive(),
  resultPayload: z.record(z.string(), z.unknown()).optional(),
  rejectionReason: z.string().trim().max(1000).optional(),
});

router.get(
  "/",
  requireAuth,
  asyncHandler(async (req, res) => {
    const query = listLabOrdersQuerySchema.parse(req.query);
    const skip = (query.page - 1) * query.limit;

    const where: Prisma.LabOrderWhereInput = {};
    if (query.status) where.status = query.status;
    if (query.sampleBarcode) where.sampleBarcode = query.sampleBarcode;

    switch (req.user!.role) {
      case Role.PATIENT:
        if (!req.user!.patientId) {
          throw new AppError(403, "FORBIDDEN", "No patient profile linked to this account.");
        }
        where.patientId = req.user!.patientId;
        if (query.branchId) where.branchId = query.branchId;
        break;
      case Role.DOCTOR: {
        const orClauses: Prisma.LabOrderWhereInput[] = [];
        if (req.user!.doctorId) orClauses.push({ doctorId: req.user!.doctorId });
        if (req.user!.branchId) orClauses.push({ branchId: req.user!.branchId });
        if (orClauses.length > 0) where.OR = orClauses;
        if (query.branchId) where.branchId = query.branchId;
        if (query.patientId) where.patientId = query.patientId;
        break;
      }
      case Role.LAB_TECH:
      case Role.PATHOLOGIST:
      case Role.RECEPTIONIST:
        if (req.user!.branchId) {
          if (query.branchId && query.branchId !== req.user!.branchId) {
            throw new AppError(403, "FORBIDDEN", "Staff may only access lab orders for their assigned branch.");
          }
          where.branchId = req.user!.branchId;
        } else if (query.branchId) {
          where.branchId = query.branchId;
        }
        if (query.patientId) where.patientId = query.patientId;
        break;
      case Role.ADMIN:
        if (query.branchId) where.branchId = query.branchId;
        if (query.patientId) where.patientId = query.patientId;
        break;
    }

    if (query.q) {
      const searchClauses: Prisma.LabOrderWhereInput[] = [
        { sampleBarcode: { contains: query.q, mode: "insensitive" } },
        { patient: { mrn: { contains: query.q, mode: "insensitive" } } },
        { patient: { fullName: { contains: query.q, mode: "insensitive" } } },
      ];
      if (where.AND) {
        (where.AND as Prisma.LabOrderWhereInput[]).push({ OR: searchClauses });
      } else {
        where.AND = [{ OR: searchClauses }];
      }
    }

    const [orders, total] = await Promise.all([
      prisma.labOrder.findMany({
        where,
        skip,
        take: query.limit,
        orderBy: { createdAt: "desc" },
        include: labOrderInclude,
      }),
      prisma.labOrder.count({ where }),
    ]);

    res.json({
      labOrders: orders.map((order) => maskOrderForCaller(order, req.user!.role)),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    });
  })
);

router.get(
  "/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const order = await prisma.labOrder.findUnique({
      where: { id },
      include: labOrderInclude,
    });

    if (!order) {
      throw new AppError(404, "LAB_ORDER_NOT_FOUND", "Lab order not found.");
    }

    if (req.user!.role === Role.PATIENT && order.patientId !== req.user!.patientId) {
      throw new AppError(403, "FORBIDDEN", "Patients may only view their own lab orders.");
    }

    if (
      req.user!.role === Role.DOCTOR &&
      order.doctorId !== req.user!.doctorId &&
      req.user!.branchId !== order.branchId
    ) {
      throw new AppError(403, "FORBIDDEN", "Access denied to this lab order.");
    }

    if (
      (req.user!.role === Role.LAB_TECH ||
        req.user!.role === Role.PATHOLOGIST ||
        req.user!.role === Role.RECEPTIONIST) &&
      req.user!.branchId &&
      order.branchId !== req.user!.branchId
    ) {
      throw new AppError(403, "FORBIDDEN", "Staff may only access lab orders for their assigned branch.");
    }

    res.json({ labOrder: maskOrderForCaller(order, req.user!.role) });
  })
);

router.post(
  "/",
  requireAuth,
  requireRoles(Role.ADMIN, Role.RECEPTIONIST, Role.DOCTOR),
  asyncHandler(async (req, res) => {
    const body = createLabOrderSchema.parse(req.body);
    const branchId = body.branchId ?? req.user!.branchId;
    if (!branchId) {
      throw new AppError(400, "BRANCH_REQUIRED", "branchId is required.");
    }

    if (
      req.user!.role === Role.RECEPTIONIST &&
      req.user!.branchId &&
      branchId !== req.user!.branchId
    ) {
      throw new AppError(403, "FORBIDDEN", "Receptionists may only create lab orders for their assigned branch.");
    }

    const doctorId =
      body.doctorId ?? (req.user!.role === Role.DOCTOR ? req.user!.doctorId : undefined);

    let created: { labOrder: LabOrderWithRelations; invoice: Prisma.InvoiceGetPayload<{}> } | null = null;

    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        created = await prisma.$transaction(async (tx) => {
          const [patient, branch, test] = await Promise.all([
            tx.patient.findUnique({ where: { id: body.patientId }, select: { id: true, mrn: true } }),
            tx.branch.findUnique({ where: { id: branchId }, select: { id: true, code: true } }),
            tx.diagnosticTest.findUnique({ where: { id: body.testId } }),
          ]);

          if (!patient) throw new AppError(404, "PATIENT_NOT_FOUND", "Patient not found.");
          if (!branch) throw new AppError(404, "BRANCH_NOT_FOUND", "Branch not found.");
          if (!test) throw new AppError(404, "TEST_NOT_FOUND", "Diagnostic test not found.");

          if (doctorId) {
            const doctor = await tx.doctor.findUnique({ where: { id: doctorId }, select: { id: true } });
            if (!doctor) throw new AppError(404, "DOCTOR_NOT_FOUND", "Doctor not found.");
          }

          const sampleBarcode = generateSampleBarcode(branch.code);

          const labOrder = await tx.labOrder.create({
            data: {
              patientId: patient.id,
              branchId: branch.id,
              doctorId: doctorId ?? null,
              testId: test.id,
              sampleBarcode,
              status: LabOrderStatus.ORDERED,
            },
            include: labOrderInclude,
          });

          const invoice = await tx.invoice.create({
            data: {
              patientId: patient.id,
              branchId: branch.id,
              referenceType: InvoiceRefType.LAB_ORDER,
              referenceId: labOrder.id,
              subtotal: test.fee,
              discount: 0,
              totalDue: test.fee,
              paidAmount: 0,
              status: InvoiceStatus.UNPAID,
            },
          });

          await writeAuditLog(tx, {
            actorId: req.user!.id,
            actorRole: req.user!.role,
            entityType: "LAB_ORDER",
            entityId: labOrder.id,
            action: "LAB_ORDER_CREATED",
            afterJson: {
              sampleBarcode,
              patientMrn: patient.mrn,
              testCode: test.code,
              branchCode: branch.code,
              invoiceId: invoice.id,
            },
          });

          return { labOrder, invoice };
        }, TX_OPTIONS);
        break;
      } catch (err) {
        if (isPrismaKnownError(err, "P2002")) {
          const target = Array.isArray(err.meta?.target) ? err.meta.target.join(",") : String(err.meta?.target ?? "");
          if (target.includes("sample_barcode") && attempt < 4) {
            continue;
          }
        }
        throw err;
      }
    }

    if (!created) {
      throw new AppError(500, "BARCODE_GENERATION_FAILED", "Could not allocate a unique sample barcode.");
    }

    res.status(201).json(created);
  })
);

router.patch(
  "/:id/transition",
  requireAuth,
  requireRoles(Role.LAB_TECH, Role.PATHOLOGIST),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const body = transitionSchema.parse(req.body);

    const updatedOrder = await prisma.$transaction(async (tx) => {
      const existing = await tx.labOrder.findUnique({
        where: { id },
        include: {
          patient: { select: { id: true, userId: true } },
          test: { select: { name: true, code: true } },
        },
      });

      if (!existing) {
        throw new AppError(404, "LAB_ORDER_NOT_FOUND", "Lab order not found.");
      }

      if (req.user!.branchId && existing.branchId !== req.user!.branchId) {
        throw new AppError(
          403,
          "FORBIDDEN",
          "Staff may only transition lab orders belonging to their assigned branch."
        );
      }

      if (existing.version !== body.version) {
        throw new AppError(
          409,
          "VERSION_CONFLICT",
          "Lab order was modified by another user. Refresh and retry.",
          { current: existing }
        );
      }

      const allowedRoles = LAB_TRANSITIONS[existing.status]?.[body.targetStatus];
      if (!allowedRoles) {
        throw new AppError(
          422,
          "INVALID_STATE_TRANSITION",
          `Cannot transition lab order from ${existing.status} to ${body.targetStatus}.`,
          {
            from: existing.status,
            to: body.targetStatus,
            allowedNextStates: Object.keys(LAB_TRANSITIONS[existing.status] ?? {}),
          }
        );
      }

      if (!allowedRoles.includes(req.user!.role)) {
        throw new AppError(
          403,
          "FORBIDDEN_ROLE_TRANSITION",
          `Role ${req.user!.role} is not allowed to transition lab order from ${existing.status} to ${body.targetStatus}.`,
          { requiredRoles: allowedRoles }
        );
      }

      const updateData: Prisma.LabOrderUncheckedUpdateManyInput = {
        status: body.targetStatus,
        version: { increment: 1 },
      };

      if (body.targetStatus === LabOrderStatus.SAMPLE_COLLECTED) {
        updateData.collectedById = req.user!.id;
      } else if (body.targetStatus === LabOrderStatus.IN_PROCESSING) {
        updateData.processedById = req.user!.id;
      } else if (body.targetStatus === LabOrderStatus.PENDING_REVIEW) {
        if (!body.resultPayload || Object.keys(body.resultPayload).length === 0) {
          throw new AppError(
            400,
            "RESULT_PAYLOAD_REQUIRED",
            "A non-empty resultPayload object is required when submitting for review."
          );
        }
        updateData.resultPayload = body.resultPayload as Prisma.InputJsonValue;
        updateData.processedById = req.user!.id;
      } else if (body.targetStatus === LabOrderStatus.REJECTED) {
        if (!body.rejectionReason || body.rejectionReason.trim().length < 5) {
          throw new AppError(
            400,
            "REJECTION_REASON_REQUIRED",
            "A rejectionReason of at least 5 characters is required when rejecting a report."
          );
        }
        updateData.rejectionReason = body.rejectionReason.trim();
        updateData.approvedById = req.user!.id;
      } else if (body.targetStatus === LabOrderStatus.APPROVED_PUBLISHED) {
        updateData.approvedById = req.user!.id;
        updateData.publishedAt = new Date();
      }

      const result = await tx.labOrder.updateMany({
        where: { id, version: body.version },
        data: updateData,
      });

      if (result.count === 0) {
        const current = await tx.labOrder.findUnique({ where: { id }, include: labOrderInclude });
        throw new AppError(
          409,
          "VERSION_CONFLICT",
          "Lab order was modified by another user. Refresh and retry.",
          { current }
        );
      }

      const refreshed = await tx.labOrder.findUniqueOrThrow({
        where: { id },
        include: labOrderInclude,
      });

      if (body.targetStatus === LabOrderStatus.APPROVED_PUBLISHED) {
        // Privacy rule: do NOT include sensitive numeric lab result values in SMS payloads.
        const payload = {
          labOrderId: refreshed.id,
          sampleBarcode: refreshed.sampleBarcode,
          testCode: existing.test.code,
          testName: existing.test.name,
          publishedAt: refreshed.publishedAt?.toISOString() ?? new Date().toISOString(),
          message: `Your ${existing.test.name} report (${refreshed.sampleBarcode}) has been approved and is ready to view in MedFlow.`,
        };

        await tx.notification.createMany({
          data: [
            {
              recipientUserId: existing.patient.userId,
              patientId: existing.patient.id,
              channel: NotificationChannel.IN_APP,
              eventType: "LAB_REPORT_PUBLISHED",
              payloadJson: payload,
            },
            {
              recipientUserId: existing.patient.userId,
              patientId: existing.patient.id,
              channel: NotificationChannel.SMS,
              eventType: "LAB_REPORT_PUBLISHED",
              payloadJson: payload,
            },
          ],
        });
      }

      await writeAuditLog(tx, {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        entityType: "LAB_ORDER",
        entityId: id,
        action: `LAB_TRANSITION_${body.targetStatus}`,
        reason:
          body.targetStatus === LabOrderStatus.REJECTED
            ? body.rejectionReason?.trim()
            : existing.status === LabOrderStatus.REJECTED
              ? `Rework started after rejection: ${existing.rejectionReason ?? "N/A"}`
              : undefined,
        beforeJson: {
          status: existing.status,
          version: existing.version,
          rejectionReason: existing.rejectionReason,
        },
        afterJson: {
          status: refreshed.status,
          version: refreshed.version,
          sampleBarcode: refreshed.sampleBarcode,
          rejectionReason: refreshed.rejectionReason,
          publishedAt: refreshed.publishedAt?.toISOString() ?? null,
        },
      });

      return refreshed;
    }, TX_OPTIONS);

    res.json({ labOrder: updatedOrder });
  })
);

export default router;
