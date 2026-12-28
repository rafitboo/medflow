import { Router } from "express";
import {
  AppointmentStatus,
  NotificationChannel,
  Prisma,
  Role,
  SessionStatus,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError, TX_OPTIONS } from "../lib/errors";
import { asyncHandler, parseUtcDateOnly } from "../lib/helpers";
import { requireAuth, requireRoles } from "../middleware/auth";
import { writeAuditLog } from "../services/audit";
import { broadcastQueueEvent } from "../services/queueEvents";
import { getPublicQueueSnapshot } from "../services/queueSnapshot";

const router = Router();

const listSessionsQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  doctorId: z.string().uuid().optional(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD.")
    .optional(),
  status: z.nativeEnum(SessionStatus).optional(),
});

const createSessionSchema = z.object({
  doctorId: z.string().uuid(),
  branchId: z.string().uuid(),
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "sessionDate must be YYYY-MM-DD."),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, "startTime must be HH:mm."),
  endTime: z.string().regex(/^\d{2}:\d{2}$/, "endTime must be HH:mm."),
  maxPatients: z.coerce.number().int().positive(),
});

const updateStatusSchema = z.object({
  version: z.coerce.number().int().positive(),
  status: z.nativeEnum(SessionStatus),
  reason: z.string().trim().max(500).optional(),
});

const cancelSessionSchema = z.object({
  reason: z.string().trim().min(5, "Cancellation reason must be at least 5 characters.").max(500),
  version: z.coerce.number().int().positive().optional(),
});

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const query = listSessionsQuerySchema.parse(req.query);

    const where: Prisma.DoctorSessionWhereInput = {};
    if (query.branchId) where.branchId = query.branchId;
    if (query.doctorId) where.doctorId = query.doctorId;
    if (query.date) where.sessionDate = parseUtcDateOnly(query.date);
    if (query.status) where.status = query.status;

    const sessions = await prisma.doctorSession.findMany({
      where,
      orderBy: [{ sessionDate: "asc" }, { startTime: "asc" }],
      select: {
        id: true,
        doctorId: true,
        branchId: true,
        sessionDate: true,
        startTime: true,
        endTime: true,
        maxPatients: true,
        status: true,
        currentToken: true,
        cancelReason: true,
        version: true,
        createdAt: true,
        branch: { select: { id: true, code: true, name: true } },
        doctor: {
          select: {
            id: true,
            specialty: true,
            consultationFee: true,
            avgConsultMins: true,
            user: { select: { id: true, fullName: true } },
          },
        },
        _count: {
          select: {
            appointments: {
              where: { status: { not: AppointmentStatus.CANCELLED } },
            },
          },
        },
      },
    });

    const formatted = sessions.map(({ _count, ...session }) => ({
      ...session,
      sessionDate: session.sessionDate.toISOString().slice(0, 10),
      bookedCount: _count.appointments,
      remainingSlots: Math.max(0, session.maxPatients - _count.appointments),
    }));

    res.json({ sessions: formatted });
  })
);

router.post(
  "/",
  requireAuth,
  requireRoles(Role.ADMIN),
  asyncHandler(async (req, res) => {
    const body = createSessionSchema.parse(req.body);

    const [doctor, branch] = await Promise.all([
      prisma.doctor.findUnique({ where: { id: body.doctorId }, select: { id: true } }),
      prisma.branch.findUnique({ where: { id: body.branchId }, select: { id: true } }),
    ]);

    if (!doctor) {
      throw new AppError(404, "DOCTOR_NOT_FOUND", "Doctor does not exist.");
    }
    if (!branch) {
      throw new AppError(404, "BRANCH_NOT_FOUND", "Branch does not exist.");
    }

    const session = await prisma.$transaction(async (tx) => {
      const created = await tx.doctorSession.create({
        data: {
          doctorId: body.doctorId,
          branchId: body.branchId,
          sessionDate: parseUtcDateOnly(body.sessionDate),
          startTime: body.startTime,
          endTime: body.endTime,
          maxPatients: body.maxPatients,
        },
        select: {
          id: true,
          doctorId: true,
          branchId: true,
          sessionDate: true,
          startTime: true,
          endTime: true,
          maxPatients: true,
          status: true,
          currentToken: true,
          version: true,
          createdAt: true,
        },
      });

      await writeAuditLog(tx, {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        entityType: "DOCTOR_SESSION",
        entityId: created.id,
        action: "SESSION_CREATED",
        afterJson: {
          doctorId: created.doctorId,
          branchId: created.branchId,
          sessionDate: body.sessionDate,
          startTime: created.startTime,
          endTime: created.endTime,
          maxPatients: created.maxPatients,
        },
      });

      return created;
    }, TX_OPTIONS);

    res.status(201).json({
      session: {
        ...session,
        sessionDate: session.sessionDate.toISOString().slice(0, 10),
        bookedCount: 0,
        remainingSlots: session.maxPatients,
      },
    });
  })
);

router.patch(
  "/:id/status",
  requireAuth,
  requireRoles(Role.ADMIN, Role.DOCTOR),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const body = updateStatusSchema.parse(req.body);

    if (body.status === SessionStatus.CANCELLED) {
      throw new AppError(
        400,
        "USE_CANCEL_ENDPOINT",
        "Emergency cancellation must use POST /api/sessions/:id/cancel."
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.doctorSession.findUnique({
        where: { id },
        select: {
          id: true,
          doctorId: true,
          branchId: true,
          sessionDate: true,
          startTime: true,
          status: true,
          version: true,
        },
      });

      if (!existing) {
        throw new AppError(404, "SESSION_NOT_FOUND", "Doctor session not found.");
      }

      if (req.user!.role === Role.DOCTOR && req.user!.doctorId !== existing.doctorId) {
        throw new AppError(403, "FORBIDDEN", "Doctors may only update their own sessions.");
      }

      if (existing.status === SessionStatus.CANCELLED) {
        throw new AppError(409, "SESSION_CANCELLED", "Cancelled sessions cannot change status.");
      }

      const result = await tx.doctorSession.updateMany({
        where: { id, version: body.version },
        data: {
          status: body.status,
          version: { increment: 1 },
        },
      });

      if (result.count === 0) {
        const current = await tx.doctorSession.findUnique({ where: { id } });
        throw new AppError(
          409,
          "VERSION_CONFLICT",
          "Session was modified by another user. Refresh and retry.",
          { current }
        );
      }

      const refreshed = await tx.doctorSession.findUniqueOrThrow({ where: { id } });

      if (body.status === SessionStatus.DELAYED && existing.status !== SessionStatus.DELAYED) {
        const affected = await tx.appointment.findMany({
          where: {
            sessionId: id,
            status: {
              notIn: [
                AppointmentStatus.CANCELLED,
                AppointmentStatus.COMPLETED,
                AppointmentStatus.NO_SHOW,
              ],
            },
          },
          select: {
            id: true,
            tokenNumber: true,
            patient: { select: { id: true, userId: true } },
          },
        });

        const dateStr = existing.sessionDate.toISOString().slice(0, 10);
        const notifications: Prisma.NotificationCreateManyInput[] = [];
        for (const appt of affected) {
          const payload = {
            sessionId: id,
            sessionDate: dateStr,
            startTime: existing.startTime,
            tokenNumber: appt.tokenNumber,
            reason: body.reason ?? "Doctor session is delayed.",
            message: "Your scheduled session is delayed. Please check the live queue.",
          };
          notifications.push(
            {
              recipientUserId: appt.patient.userId,
              patientId: appt.patient.id,
              channel: NotificationChannel.IN_APP,
              eventType: "SESSION_DELAYED",
              payloadJson: payload,
            },
            {
              recipientUserId: appt.patient.userId,
              patientId: appt.patient.id,
              channel: NotificationChannel.SMS,
              eventType: "SESSION_DELAYED",
              payloadJson: payload,
            }
          );
        }

        if (notifications.length > 0) {
          await tx.notification.createMany({ data: notifications });
        }
      }

      await writeAuditLog(tx, {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        entityType: "DOCTOR_SESSION",
        entityId: id,
        action: "SESSION_STATUS_UPDATED",
        reason: body.reason,
        beforeJson: { status: existing.status, version: existing.version },
        afterJson: { status: refreshed.status, version: refreshed.version },
      });

      return refreshed;
    }, TX_OPTIONS);

    const snapshot = await getPublicQueueSnapshot(id);
    if (snapshot) {
      broadcastQueueEvent(id, "SESSION_UPDATED", snapshot);
    }

    res.json({
      session: {
        ...updated,
        sessionDate: updated.sessionDate.toISOString().slice(0, 10),
      },
    });
  })
);

router.post(
  "/:id/cancel",
  requireAuth,
  requireRoles(Role.ADMIN, Role.DOCTOR),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const body = cancelSessionSchema.parse(req.body);

    const { session, affectedCount } = await prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<
        Array<{
          id: string;
          status: SessionStatus;
          doctor_id: string;
          version: number;
          session_date: Date;
          start_time: string;
        }>
      >`SELECT id, status, doctor_id, version, session_date, start_time FROM "doctor_sessions" WHERE id = ${id} FOR UPDATE`;

      const locked = lockedRows[0];
      if (!locked) {
        throw new AppError(404, "SESSION_NOT_FOUND", "Doctor session not found.");
      }

      if (req.user!.role === Role.DOCTOR && req.user!.doctorId !== locked.doctor_id) {
        throw new AppError(403, "FORBIDDEN", "Doctors may only cancel their own sessions.");
      }

      if (body.version !== undefined && locked.version !== body.version) {
        const current = await tx.doctorSession.findUnique({ where: { id } });
        throw new AppError(
          409,
          "VERSION_CONFLICT",
          "Session was modified by another user. Refresh and retry.",
          { current }
        );
      }

      if (
        locked.status === SessionStatus.CANCELLED ||
        locked.status === SessionStatus.COMPLETED
      ) {
        throw new AppError(
          409,
          "SESSION_NOT_CANCELLABLE",
          `Session cannot be cancelled from status ${locked.status}.`
        );
      }

      const updatedSession = await tx.doctorSession.update({
        where: { id },
        data: {
          status: SessionStatus.CANCELLED,
          cancelReason: body.reason,
          version: { increment: 1 },
        },
      });

      const activeAppointments = await tx.appointment.findMany({
        where: {
          sessionId: id,
          status: {
            notIn: [
              AppointmentStatus.CANCELLED,
              AppointmentStatus.COMPLETED,
              AppointmentStatus.NO_SHOW,
            ],
          },
        },
        select: {
          id: true,
          tokenNumber: true,
          patient: { select: { id: true, userId: true } },
        },
      });

      const affectedIds = activeAppointments.map((a) => a.id);

      if (affectedIds.length > 0) {
        await tx.appointment.updateMany({
          where: { id: { in: affectedIds } },
          data: {
            status: AppointmentStatus.CANCELLED,
            priorityReschedule: true,
            version: { increment: 1 },
          },
        });

        const dateStr = locked.session_date.toISOString().slice(0, 10);
        const notifications: Prisma.NotificationCreateManyInput[] = [];
        for (const appt of activeAppointments) {
          const payload = {
            sessionId: id,
            sessionDate: dateStr,
            startTime: locked.start_time,
            tokenNumber: appt.tokenNumber,
            reason: body.reason,
            priorityReschedule: true,
            message:
              "Your session was cancelled due to an emergency. You have been flagged for priority rescheduling.",
          };
          notifications.push(
            {
              recipientUserId: appt.patient.userId,
              patientId: appt.patient.id,
              channel: NotificationChannel.IN_APP,
              eventType: "SESSION_CANCELLED",
              payloadJson: payload,
            },
            {
              recipientUserId: appt.patient.userId,
              patientId: appt.patient.id,
              channel: NotificationChannel.SMS,
              eventType: "SESSION_CANCELLED",
              payloadJson: payload,
            }
          );
        }

        await tx.notification.createMany({ data: notifications });
      }

      await writeAuditLog(tx, {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        entityType: "DOCTOR_SESSION",
        entityId: id,
        action: "SESSION_EMERGENCY_CANCEL",
        reason: body.reason,
        beforeJson: { status: locked.status, version: locked.version },
        afterJson: {
          status: updatedSession.status,
          version: updatedSession.version,
          affectedCount: affectedIds.length,
          affectedAppointmentIds: affectedIds,
        },
      });

      return { session: updatedSession, affectedCount: affectedIds.length };
    }, TX_OPTIONS);

    const snapshot = await getPublicQueueSnapshot(id);
    if (snapshot) {
      broadcastQueueEvent(id, "SESSION_CANCELLED", snapshot);
    }

    res.json({
      session: {
        ...session,
        sessionDate: session.sessionDate.toISOString().slice(0, 10),
      },
      affectedCount,
    });
  })
);

export default router;
