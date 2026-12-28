import { Router } from "express";
import {
  InvoiceRefType,
  InvoiceStatus,
  PaymentMethod,
  Prisma,
  Role,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError, isPrismaKnownError, TX_OPTIONS } from "../lib/errors";
import { asyncHandler } from "../lib/helpers";
import { fromCents, hasAtMostTwoDecimals, toCents, toMoneyNumber } from "../lib/money";
import { requireAuth, requireRoles } from "../middleware/auth";
import { writeAuditLog } from "../services/audit";

const router = Router();

const invoiceInclude = {
  patient: { select: { id: true, mrn: true, fullName: true } },
  branch: { select: { id: true, code: true, name: true } },
  payments: {
    orderBy: { createdAt: "desc" as const },
    select: {
      id: true,
      invoiceId: true,
      amount: true,
      method: true,
      idempotencyKey: true,
      note: true,
      createdAt: true,
      recordedBy: { select: { id: true, fullName: true, role: true } },
    },
  },
} satisfies Prisma.InvoiceInclude;

type InvoiceWithRelations = Prisma.InvoiceGetPayload<{ include: typeof invoiceInclude }>;

function formatInvoice(inv: InvoiceWithRelations) {
  const totalDueCents = toCents(inv.totalDue);
  const paidCents = toCents(inv.paidAmount);
  return {
    ...inv,
    subtotal: toMoneyNumber(inv.subtotal),
    discount: toMoneyNumber(inv.discount),
    totalDue: toMoneyNumber(inv.totalDue),
    paidAmount: toMoneyNumber(inv.paidAmount),
    balanceDue: (totalDueCents - paidCents) / 100,
    payments: inv.payments.map((p) => ({
      ...p,
      amount: toMoneyNumber(p.amount),
    })),
  };
}

function assertBranchAccess(
  user: { role: Role; branchId: string | null },
  invoiceBranchId: string
) {
  if (user.role === Role.RECEPTIONIST && user.branchId && user.branchId !== invoiceBranchId) {
    throw new AppError(
      403,
      "FORBIDDEN",
      "Receptionists may only manage invoices for their assigned branch."
    );
  }
}

const listInvoicesQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  status: z.nativeEnum(InvoiceStatus).optional(),
  referenceType: z.nativeEnum(InvoiceRefType).optional(),
  patientId: z.string().uuid().optional(),
  q: z.string().trim().min(1).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const discountSchema = z.object({
  discount: z.coerce
    .number()
    .finite()
    .min(0, "Discount cannot be negative.")
    .refine(hasAtMostTwoDecimals, "Discount may have at most 2 decimal places."),
  version: z.coerce.number().int().positive(),
  reason: z.string().trim().min(3, "Discount reason must be at least 3 characters.").max(500),
});

const paymentSchema = z.object({
  amount: z.coerce
    .number()
    .finite()
    .positive("Payment amount must be greater than zero.")
    .refine(hasAtMostTwoDecimals, "Amount may have at most 2 decimal places."),
  method: z.nativeEnum(PaymentMethod),
  note: z.string().trim().max(500).optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
});

const refundSchema = z.object({
  amount: z.coerce
    .number()
    .finite()
    .positive("Refund amount must be greater than zero.")
    .refine(hasAtMostTwoDecimals, "Amount may have at most 2 decimal places."),
  method: z.nativeEnum(PaymentMethod),
  reason: z.string().trim().min(5, "Refund reason must be at least 5 characters.").max(500),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
});

router.get(
  "/",
  requireAuth,
  requireRoles(Role.ADMIN, Role.RECEPTIONIST, Role.PATIENT),
  asyncHandler(async (req, res) => {
    const query = listInvoicesQuerySchema.parse(req.query);
    const skip = (query.page - 1) * query.limit;

    const where: Prisma.InvoiceWhereInput = {};
    if (query.status) where.status = query.status;
    if (query.referenceType) where.referenceType = query.referenceType;

    if (req.user!.role === Role.PATIENT) {
      if (!req.user!.patientId) {
        throw new AppError(403, "FORBIDDEN", "No patient profile linked to this account.");
      }
      where.patientId = req.user!.patientId;
      if (query.branchId) where.branchId = query.branchId;
    } else if (req.user!.role === Role.RECEPTIONIST) {
      if (req.user!.branchId) {
        if (query.branchId && query.branchId !== req.user!.branchId) {
          throw new AppError(403, "FORBIDDEN", "Receptionists may only list invoices for their assigned branch.");
        }
        where.branchId = req.user!.branchId;
      } else if (query.branchId) {
        where.branchId = query.branchId;
      }
      if (query.patientId) where.patientId = query.patientId;
    } else {
      if (query.branchId) where.branchId = query.branchId;
      if (query.patientId) where.patientId = query.patientId;
    }

    if (query.q) {
      where.OR = [
        { patient: { mrn: { contains: query.q, mode: "insensitive" } } },
        { patient: { fullName: { contains: query.q, mode: "insensitive" } } },
      ];
    }

    const [invoices, total] = await Promise.all([
      prisma.invoice.findMany({
        where,
        skip,
        take: query.limit,
        orderBy: { createdAt: "desc" },
        include: invoiceInclude,
      }),
      prisma.invoice.count({ where }),
    ]);

    res.json({
      invoices: invoices.map(formatInvoice),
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
  requireRoles(Role.ADMIN, Role.RECEPTIONIST, Role.PATIENT),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const invoice = await prisma.invoice.findUnique({
      where: { id },
      include: invoiceInclude,
    });

    if (!invoice) {
      throw new AppError(404, "INVOICE_NOT_FOUND", "Invoice not found.");
    }

    if (req.user!.role === Role.PATIENT && invoice.patientId !== req.user!.patientId) {
      throw new AppError(403, "FORBIDDEN", "Patients may only view their own invoices.");
    }
    assertBranchAccess(req.user!, invoice.branchId);

    res.json({ invoice: formatInvoice(invoice) });
  })
);

router.patch(
  "/:id/discount",
  requireAuth,
  requireRoles(Role.ADMIN, Role.RECEPTIONIST),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const body = discountSchema.parse(req.body);
    const discountCents = toCents(body.discount);

    const updated = await prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<
        Array<{
          id: string;
          branch_id: string;
          subtotal: Prisma.Decimal;
          discount: Prisma.Decimal;
          total_due: Prisma.Decimal;
          paid_amount: Prisma.Decimal;
          status: InvoiceStatus;
          version: number;
        }>
      >`SELECT id, branch_id, subtotal, discount, total_due, paid_amount, status, version FROM "invoices" WHERE id = ${id} FOR UPDATE`;

      const locked = lockedRows[0];
      if (!locked) {
        throw new AppError(404, "INVOICE_NOT_FOUND", "Invoice not found.");
      }

      assertBranchAccess(req.user!, locked.branch_id);

      if (locked.version !== body.version) {
        const current = await tx.invoice.findUnique({ where: { id }, include: invoiceInclude });
        throw new AppError(
          409,
          "VERSION_CONFLICT",
          "Invoice was modified by another user. Refresh and retry.",
          { current: current ? formatInvoice(current) : null }
        );
      }

      const subtotalCents = toCents(locked.subtotal);
      const paidCents = toCents(locked.paid_amount);

      if (discountCents > subtotalCents) {
        throw new AppError(
          400,
          "INVALID_DISCOUNT",
          "Discount cannot exceed invoice subtotal.",
          { subtotal: subtotalCents / 100, discount: discountCents / 100 }
        );
      }

      const newTotalDueCents = subtotalCents - discountCents;
      if (newTotalDueCents < paidCents) {
        throw new AppError(
          400,
          "INVALID_DISCOUNT",
          "Discount cannot reduce total due below already paid amount. Issue a refund first.",
          { paidAmount: paidCents / 100, newTotalDue: newTotalDueCents / 100 }
        );
      }

      let newStatus: InvoiceStatus;
      if (newTotalDueCents === 0 || (paidCents === newTotalDueCents && newTotalDueCents > 0)) {
        newStatus = InvoiceStatus.PAID;
      } else if (paidCents > 0 && paidCents < newTotalDueCents) {
        newStatus = InvoiceStatus.PARTIAL;
      } else {
        newStatus = InvoiceStatus.UNPAID;
      }

      await tx.invoice.update({
        where: { id },
        data: {
          discount: fromCents(discountCents),
          totalDue: fromCents(newTotalDueCents),
          status: newStatus,
          version: { increment: 1 },
        },
      });

      const refreshed = await tx.invoice.findUniqueOrThrow({
        where: { id },
        include: invoiceInclude,
      });

      await writeAuditLog(tx, {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        entityType: "INVOICE",
        entityId: id,
        action: "INVOICE_DISCOUNT_UPDATED",
        reason: body.reason,
        beforeJson: {
          discount: toMoneyNumber(locked.discount),
          totalDue: toMoneyNumber(locked.total_due),
          status: locked.status,
          version: locked.version,
        },
        afterJson: {
          discount: toMoneyNumber(refreshed.discount),
          totalDue: toMoneyNumber(refreshed.totalDue),
          status: refreshed.status,
          version: refreshed.version,
        },
      });

      return refreshed;
    }, TX_OPTIONS);

    res.json({ invoice: formatInvoice(updated) });
  })
);

router.post(
  "/:id/payments",
  requireAuth,
  requireRoles(Role.ADMIN, Role.RECEPTIONIST),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const body = paymentSchema.parse(req.body);
    const idempotencyKey = req.header("Idempotency-Key")?.trim() || body.idempotencyKey;

    if (!idempotencyKey) {
      throw new AppError(
        400,
        "IDEMPOTENCY_KEY_REQUIRED",
        "Idempotency-Key header (or body.idempotencyKey) is required for payments."
      );
    }

    const findReplay = async (key: string) => {
      const existing = await prisma.payment.findUnique({
        where: { idempotencyKey: key },
        include: { recordedBy: { select: { id: true, fullName: true, role: true } } },
      });
      if (!existing) return null;
      if (existing.invoiceId !== id) {
        throw new AppError(
          409,
          "IDEMPOTENCY_KEY_REUSED",
          "This Idempotency-Key was already used for a different invoice."
        );
      }
      const invoice = await prisma.invoice.findUniqueOrThrow({
        where: { id },
        include: invoiceInclude,
      });
      assertBranchAccess(req.user!, invoice.branchId);
      return {
        payment: { ...existing, amount: toMoneyNumber(existing.amount) },
        invoice: formatInvoice(invoice),
      };
    };

    const existingReplay = await findReplay(idempotencyKey);
    if (existingReplay) {
      res.setHeader("X-Idempotent-Replay", "true");
      res.status(200).json({ ...existingReplay, idempotentReplay: true });
      return;
    }

    const amountCents = toCents(body.amount);

    let result: { payment: Record<string, unknown>; invoice: ReturnType<typeof formatInvoice> };
    try {
      result = await prisma.$transaction(async (tx) => {
        const lockedRows = await tx.$queryRaw<
          Array<{
            id: string;
            branch_id: string;
            total_due: Prisma.Decimal;
            paid_amount: Prisma.Decimal;
            status: InvoiceStatus;
            version: number;
          }>
        >`SELECT id, branch_id, total_due, paid_amount, status, version FROM "invoices" WHERE id = ${id} FOR UPDATE`;

        const locked = lockedRows[0];
        if (!locked) {
          throw new AppError(404, "INVOICE_NOT_FOUND", "Invoice not found.");
        }

        assertBranchAccess(req.user!, locked.branch_id);

        const totalDueCents = toCents(locked.total_due);
        const paidCents = toCents(locked.paid_amount);
        const remainingCents = totalDueCents - paidCents;

        if (amountCents > remainingCents) {
          throw new AppError(
            400,
            "OVERPAYMENT_REJECTED",
            `Payment amount exceeds remaining balance of ${(remainingCents / 100).toFixed(2)}.`,
            { remaining: remainingCents / 100 }
          );
        }

        const payment = await tx.payment.create({
          data: {
            invoiceId: id,
            amount: fromCents(amountCents),
            method: body.method,
            idempotencyKey,
            recordedById: req.user!.id,
            note: body.note,
          },
          include: { recordedBy: { select: { id: true, fullName: true, role: true } } },
        });

        const newPaidCents = paidCents + amountCents;
        const newStatus =
          newPaidCents === totalDueCents ? InvoiceStatus.PAID : InvoiceStatus.PARTIAL;

        await tx.invoice.update({
          where: { id },
          data: {
            paidAmount: fromCents(newPaidCents),
            status: newStatus,
            version: { increment: 1 },
          },
        });

        const refreshed = await tx.invoice.findUniqueOrThrow({
          where: { id },
          include: invoiceInclude,
        });

        await writeAuditLog(tx, {
          actorId: req.user!.id,
          actorRole: req.user!.role,
          entityType: "INVOICE",
          entityId: id,
          action: "PAYMENT_RECORDED",
          reason: body.note,
          beforeJson: {
            paidAmount: paidCents / 100,
            status: locked.status,
            version: locked.version,
          },
          afterJson: {
            paymentId: payment.id,
            amount: amountCents / 100,
            method: body.method,
            paidAmount: newPaidCents / 100,
            status: newStatus,
            idempotencyKey,
          },
        });

        return {
          payment: { ...payment, amount: toMoneyNumber(payment.amount) },
          invoice: formatInvoice(refreshed),
        };
      }, TX_OPTIONS);
    } catch (err) {
      if (isPrismaKnownError(err, "P2002")) {
        const replay = await findReplay(idempotencyKey);
        if (replay) {
          res.setHeader("X-Idempotent-Replay", "true");
          res.status(200).json({ ...replay, idempotentReplay: true });
          return;
        }
      }
      throw err;
    }

    res.status(201).json(result);
  })
);

router.post(
  "/:id/refunds",
  requireAuth,
  requireRoles(Role.ADMIN, Role.RECEPTIONIST),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const body = refundSchema.parse(req.body);
    const idempotencyKey = req.header("Idempotency-Key")?.trim() || body.idempotencyKey;

    if (!idempotencyKey) {
      throw new AppError(
        400,
        "IDEMPOTENCY_KEY_REQUIRED",
        "Idempotency-Key header (or body.idempotencyKey) is required for refunds."
      );
    }

    const findReplay = async (key: string) => {
      const existing = await prisma.payment.findUnique({
        where: { idempotencyKey: key },
        include: { recordedBy: { select: { id: true, fullName: true, role: true } } },
      });
      if (!existing) return null;
      if (existing.invoiceId !== id) {
        throw new AppError(
          409,
          "IDEMPOTENCY_KEY_REUSED",
          "This Idempotency-Key was already used for a different invoice."
        );
      }
      const invoice = await prisma.invoice.findUniqueOrThrow({
        where: { id },
        include: invoiceInclude,
      });
      assertBranchAccess(req.user!, invoice.branchId);
      return {
        payment: { ...existing, amount: toMoneyNumber(existing.amount) },
        invoice: formatInvoice(invoice),
      };
    };

    const existingReplay = await findReplay(idempotencyKey);
    if (existingReplay) {
      res.setHeader("X-Idempotent-Replay", "true");
      res.status(200).json({ ...existingReplay, idempotentReplay: true });
      return;
    }

    const refundCents = toCents(body.amount);

    let result: { payment: Record<string, unknown>; invoice: ReturnType<typeof formatInvoice> };
    try {
      result = await prisma.$transaction(async (tx) => {
        const lockedRows = await tx.$queryRaw<
          Array<{
            id: string;
            branch_id: string;
            total_due: Prisma.Decimal;
            paid_amount: Prisma.Decimal;
            status: InvoiceStatus;
            version: number;
          }>
        >`SELECT id, branch_id, total_due, paid_amount, status, version FROM "invoices" WHERE id = ${id} FOR UPDATE`;

        const locked = lockedRows[0];
        if (!locked) {
          throw new AppError(404, "INVOICE_NOT_FOUND", "Invoice not found.");
        }

        assertBranchAccess(req.user!, locked.branch_id);

        const paidCents = toCents(locked.paid_amount);
        if (refundCents > paidCents) {
          throw new AppError(
            400,
            "REFUND_EXCEEDS_PAID",
            `Refund amount exceeds paid amount of ${(paidCents / 100).toFixed(2)}.`,
            { paidAmount: paidCents / 100 }
          );
        }

        const payment = await tx.payment.create({
          data: {
            invoiceId: id,
            amount: fromCents(-refundCents),
            method: body.method,
            idempotencyKey,
            recordedById: req.user!.id,
            note: body.reason,
          },
          include: { recordedBy: { select: { id: true, fullName: true, role: true } } },
        });

        const newPaidCents = paidCents - refundCents;
        const newStatus =
          newPaidCents === 0 ? InvoiceStatus.REFUNDED : InvoiceStatus.PARTIAL;

        await tx.invoice.update({
          where: { id },
          data: {
            paidAmount: fromCents(newPaidCents),
            status: newStatus,
            version: { increment: 1 },
          },
        });

        const refreshed = await tx.invoice.findUniqueOrThrow({
          where: { id },
          include: invoiceInclude,
        });

        await writeAuditLog(tx, {
          actorId: req.user!.id,
          actorRole: req.user!.role,
          entityType: "INVOICE",
          entityId: id,
          action: "REFUND_RECORDED",
          reason: body.reason,
          beforeJson: {
            paidAmount: paidCents / 100,
            status: locked.status,
            version: locked.version,
          },
          afterJson: {
            paymentId: payment.id,
            amount: -(refundCents / 100),
            method: body.method,
            paidAmount: newPaidCents / 100,
            status: newStatus,
            idempotencyKey,
          },
        });

        return {
          payment: { ...payment, amount: toMoneyNumber(payment.amount) },
          invoice: formatInvoice(refreshed),
        };
      }, TX_OPTIONS);
    } catch (err) {
      if (isPrismaKnownError(err, "P2002")) {
        const replay = await findReplay(idempotencyKey);
        if (replay) {
          res.setHeader("X-Idempotent-Replay", "true");
          res.status(200).json({ ...replay, idempotentReplay: true });
          return;
        }
      }
      throw err;
    }

    res.status(201).json(result);
  })
);

export default router;
