import { Router } from "express";
import {
  AppointmentStatus,
  InvoiceRefType,
  InvoiceStatus,
  NotificationChannel,
  Prisma,
  Role,
  SessionStatus,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError, isPrismaKnownError, TX_OPTIONS } from "../lib/errors";
import { asyncHandler, computeSlotTime, parseUtcDateOnly } from "../lib/helpers";
import { requireAuth, requireRoles } from "../middleware/auth";
import { writeAuditLog } from "../services/audit";
import { broadcastQueueEvent } from "../services/queueEvents";
import { getPublicQueueSnapshot } from "../services/queueSnapshot";

const router = Router();

const APPOINTMENT_TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  CONFIRMED: [
    AppointmentStatus.CHECKED_IN,
    AppointmentStatus.CANCELLED,
    AppointmentStatus.NO_SHOW,
  ],
  CHECKED_IN: [
    AppointmentStatus.IN_CONSULTATION,
    AppointmentStatus.NO_SHOW,
    AppointmentStatus.CANCELLED,
  ],
  IN_CONSULTATION: [AppointmentStatus.COMPLETED],
  COMPLETED: [],
  NO_SHOW: [],
  CANCELLED: [],
};

const listAppointmentsQuerySchema = z.object({
  sessionId: z.string().uuid().optional(),
  branchId: z.string().uuid().optional(),
  status: z.nativeEnum(AppointmentStatus).optional(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD.")
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const bookAppointmentSchema = z.object({
  sessionId: z.string().uuid(),
  patientId: z.string().uuid().optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
});

const updateAppointmentStatusSchema = z.object({
  status: z.nativeEnum(AppointmentStatus),
  version: z.coerce.number().int().positive(),
  reason: z.string().trim().max(500).optional(),
});

router.get(
  "/",
  requireAuth,
  asyncHandler(async (req, res) => {
    const query = listAppointmentsQuerySchema.parse(req.query);
    const skip = (query.page - 1) * query.limit;

    const where: Prisma.AppointmentWhereInput = {};
    if (query.sessionId) where.sessionId = query.sessionId;
    if (query.status) where.status = query.status;
    if (query.date) {
      where.session = { sessionDate: parseUtcDateOnly(query.date) };
    }

    switch (req.user!.role) {
      case Role.PATIENT:
        if (!req.user!.patientId) {
          throw new AppError(403, "FORBIDDEN", "No patient profile linked to this account.");
        }
        where.patientId = req.user!.patientId;
        break;
      case Role.DOCTOR:
        if (!req.user!.doctorId) {
          throw new AppError(403, "FORBIDDEN", "No doctor profile linked to this account.");
        }
        where.session = {
          ...(where.session as Prisma.DoctorSessionWhereInput | undefined),
          doctorId: req.user!.doctorId,
        };
        if (query.branchId) where.branchId = query.branchId;
        break;
      case Role.RECEPTIONIST:
        where.branchId = query.branchId ?? req.user!.branchId ?? undefined;
        break;
      case Role.ADMIN:
        if (query.branchId) where.branchId = query.branchId;
        break;
      default:
        throw new AppError(403, "FORBIDDEN", "Your role cannot list appointments.");
    }

    const [appointments, total] = await Promise.all([
      prisma.appointment.findMany({
        where,
        skip,
        take: query.limit,
        orderBy: [{ session: { sessionDate: "desc" } }, { tokenNumber: "asc" }],
        select: {
          id: true,
          sessionId: true,
          patientId: true,
          branchId: true,
          tokenNumber: true,
          slotTime: true,
          status: true,
          priorityReschedule: true,
          version: true,
          createdAt: true,
          patient: { select: { id: true, mrn: true, fullName: true, phoneNormalized: true } },
          branch: { select: { id: true, code: true, name: true } },
          session: {
            select: {
              id: true,
              sessionDate: true,
              startTime: true,
              endTime: true,
              status: true,
              currentToken: true,
              doctor: {
                select: { id: true, specialty: true, user: { select: { fullName: true } } },
              },
            },
          },
        },
      }),
      prisma.appointment.count({ where }),
    ]);

    res.json({
      appointments: appointments.map((a) => ({
        ...a,
        session: {
          ...a.session,
          sessionDate: a.session.sessionDate.toISOString().slice(0, 10),
        },
      })),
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
  requireRoles(Role.PATIENT, Role.RECEPTIONIST, Role.ADMIN),
  asyncHandler(async (req, res) => {
    const body = bookAppointmentSchema.parse(req.body);
    const headerKey = req.header("Idempotency-Key")?.trim();
    const idempotencyKey = headerKey || body.idempotencyKey || undefined;

    let patientId: string;
    if (req.user!.role === Role.PATIENT) {
      if (!req.user!.patientId) {
        throw new AppError(403, "FORBIDDEN", "No patient profile linked to this account.");
      }
      if (body.patientId && body.patientId !== req.user!.patientId) {
        throw new AppError(403, "FORBIDDEN", "Patients may only book appointments for themselves.");
      }
      patientId = req.user!.patientId;
    } else {
      if (!body.patientId) {
        throw new AppError(400, "PATIENT_REQUIRED", "patientId is required for staff bookings.");
      }
      patientId = body.patientId;
    }

    const findReplay = async (key: string) => {
      const existing = await prisma.appointment.findUnique({
        where: { idempotencyKey: key },
      });
      if (!existing) return null;
      if (req.user!.role === Role.PATIENT && existing.patientId !== req.user!.patientId) {
        throw new AppError(403, "FORBIDDEN", "Idempotency key belongs to another patient.");
      }
      const invoice = await prisma.invoice.findUnique({
        where: {
          referenceType_referenceId: {
            referenceType: InvoiceRefType.APPOINTMENT,
            referenceId: existing.id,
          },
        },
      });
      return { appointment: existing, invoice };
    };

    if (idempotencyKey) {
      const replay = await findReplay(idempotencyKey);
      if (replay) {
        res.setHeader("X-Idempotent-Replay", "true");
        res.status(200).json({ ...replay, idempotentReplay: true });
        return;
      }
    }

    let createdResult: { appointment: Prisma.AppointmentGetPayload<{}>; invoice: Prisma.InvoiceGetPayload<{}> };
    try {
      createdResult = await prisma.$transaction(async (tx) => {
        const lockedRows = await tx.$queryRaw<
          Array<{
            id: string;
            branch_id: string;
            doctor_id: string;
            start_time: string;
            max_patients: number;
            status: SessionStatus;
            session_date: Date;
          }>
        >`SELECT id, branch_id, doctor_id, start_time, max_patients, status, session_date FROM "doctor_sessions" WHERE id = ${body.sessionId} FOR UPDATE`;

        const session = lockedRows[0];
        if (!session) {
          throw new AppError(404, "SESSION_NOT_FOUND", "Doctor session not found.");
        }

        if (
          session.status === SessionStatus.CANCELLED ||
          session.status === SessionStatus.COMPLETED
        ) {
          throw new AppError(
            409,
            "SESSION_NOT_OPEN",
            `Cannot book appointment for a ${session.status} session.`
          );
        }

        const patient = await tx.patient.findUnique({
          where: { id: patientId },
          select: { id: true, userId: true, mrn: true },
        });
        if (!patient) {
          throw new AppError(404, "PATIENT_NOT_FOUND", "Patient not found.");
        }

        const activeCount = await tx.appointment.count({
          where: {
            sessionId: session.id,
            status: { not: AppointmentStatus.CANCELLED },
          },
        });
        if (activeCount >= session.max_patients) {
          throw new AppError(409, "SESSION_FULL", "This doctor session has reached maximum capacity.");
        }

        const duplicate = await tx.appointment.findFirst({
          where: {
            sessionId: session.id,
            patientId,
            status: { not: AppointmentStatus.CANCELLED },
          },
          select: { id: true, tokenNumber: true },
        });
        if (duplicate) {
          throw new AppError(
            409,
            "DUPLICATE_BOOKING",
            `Patient already holds active token #${duplicate.tokenNumber} in this session.`
          );
        }

        const maxRows = await tx.$queryRaw<Array<{ max_token: number }>>`
          SELECT COALESCE(MAX(token_number), 0)::int AS max_token
          FROM "appointments"
          WHERE session_id = ${session.id}
        `;
        const tokenNumber = (maxRows[0]?.max_token ?? 0) + 1;

        const doctor = await tx.doctor.findUnique({
          where: { id: session.doctor_id },
          select: { consultationFee: true, avgConsultMins: true },
        });
        if (!doctor) {
          throw new AppError(404, "DOCTOR_NOT_FOUND", "Session doctor profile not found.");
        }

        const slotTime = computeSlotTime(session.start_time, tokenNumber, doctor.avgConsultMins);

        const appointment = await tx.appointment.create({
          data: {
            sessionId: session.id,
            patientId,
            branchId: session.branch_id,
            tokenNumber,
            slotTime,
            status: AppointmentStatus.CONFIRMED,
            idempotencyKey,
          },
        });

        const invoice = await tx.invoice.create({
          data: {
            patientId,
            branchId: session.branch_id,
            referenceType: InvoiceRefType.APPOINTMENT,
            referenceId: appointment.id,
            subtotal: doctor.consultationFee,
            discount: 0,
            totalDue: doctor.consultationFee,
            paidAmount: 0,
            status: InvoiceStatus.UNPAID,
          },
        });

        await tx.notification.create({
          data: {
            recipientUserId: patient.userId,
            patientId: patient.id,
            channel: NotificationChannel.IN_APP,
            eventType: "APPOINTMENT_BOOKED",
            payloadJson: {
              appointmentId: appointment.id,
              sessionId: session.id,
              sessionDate: session.session_date.toISOString().slice(0, 10),
              tokenNumber,
              slotTime,
              message: `Appointment confirmed. Your token is #${tokenNumber} (est. ${slotTime}).`,
            },
          },
        });

        await writeAuditLog(tx, {
          actorId: req.user!.id,
          actorRole: req.user!.role,
          entityType: "APPOINTMENT",
          entityId: appointment.id,
          action: "APPOINTMENT_BOOKED",
          afterJson: {
            sessionId: session.id,
            patientId,
            mrn: patient.mrn,
            tokenNumber,
            slotTime,
            invoiceId: invoice.id,
            idempotencyKey: idempotencyKey ?? null,
          },
        });

        return { appointment, invoice };
      }, TX_OPTIONS);
    } catch (err) {
      if (isPrismaKnownError(err, "P2002")) {
        if (idempotencyKey) {
          const replay = await findReplay(idempotencyKey);
          if (replay) {
            res.setHeader("X-Idempotent-Replay", "true");
            res.status(200).json({ ...replay, idempotentReplay: true });
            return;
          }
        }
        throw new AppError(
          409,
          "BOOKING_CONFLICT",
          "Concurrent booking conflict. Please retry."
        );
      }
      throw err;
    }

    const snapshot = await getPublicQueueSnapshot(body.sessionId);
    if (snapshot) {
      broadcastQueueEvent(body.sessionId, "APPOINTMENT_BOOKED", snapshot);
    }

    res.status(201).json(createdResult);
  })
);

router.patch(
  "/:id/status",
  requireAuth,
  requireRoles(Role.ADMIN, Role.RECEPTIONIST, Role.DOCTOR, Role.PATIENT),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const body = updateAppointmentStatusSchema.parse(req.body);

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.appointment.findUnique({
        where: { id },
        include: {
          session: { select: { id: true, doctorId: true, currentToken: true } },
        },
      });

      if (!existing) {
        throw new AppError(404, "APPOINTMENT_NOT_FOUND", "Appointment not found.");
      }

      if (req.user!.role === Role.PATIENT) {
        if (existing.patientId !== req.user!.patientId) {
          throw new AppError(403, "FORBIDDEN", "Patients may only modify their own appointments.");
        }
        if (body.status !== AppointmentStatus.CANCELLED) {
          throw new AppError(403, "FORBIDDEN", "Patients may only cancel their own appointments.");
        }
        if (existing.status !== AppointmentStatus.CONFIRMED) {
          throw new AppError(
            422,
            "INVALID_TRANSITION",
            "Patients may only cancel appointments that are still CONFIRMED."
          );
        }
      }

      if (req.user!.role === Role.DOCTOR && existing.session.doctorId !== req.user!.doctorId) {
        throw new AppError(
          403,
          "FORBIDDEN",
          "Doctors may only update appointments in their own sessions."
        );
      }

      const allowed = APPOINTMENT_TRANSITIONS[existing.status] ?? [];
      if (!allowed.includes(body.status)) {
        throw new AppError(
          422,
          "INVALID_TRANSITION",
          `Cannot transition appointment from ${existing.status} to ${body.status}.`,
          { from: existing.status, to: body.status, allowed }
        );
      }

      const result = await tx.appointment.updateMany({
        where: { id, version: body.version },
        data: {
          status: body.status,
          version: { increment: 1 },
        },
      });

      if (result.count === 0) {
        const current = await tx.appointment.findUnique({ where: { id } });
        throw new AppError(
          409,
          "VERSION_CONFLICT",
          "Appointment was modified by another user. Refresh and retry.",
          { current }
        );
      }

      const refreshed = await tx.appointment.findUniqueOrThrow({ where: { id } });

      if (body.status === AppointmentStatus.IN_CONSULTATION) {
        await tx.doctorSession.update({
          where: { id: existing.sessionId },
          data: { currentToken: existing.tokenNumber },
        });
      }

      await writeAuditLog(tx, {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        entityType: "APPOINTMENT",
        entityId: id,
        action: "APPOINTMENT_STATUS_UPDATED",
        reason: body.reason,
        beforeJson: { status: existing.status, version: existing.version },
        afterJson: { status: refreshed.status, version: refreshed.version },
      });

      return refreshed;
    }, TX_OPTIONS);

    const snapshot = await getPublicQueueSnapshot(updated.sessionId);
    if (snapshot) {
      broadcastQueueEvent(updated.sessionId, "QUEUE_UPDATED", snapshot);
    }

    res.json({ appointment: updated });
  })
);

export default router;
