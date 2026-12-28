import { Router } from "express";
import {
  AppointmentStatus,
  LabOrderStatus,
  Prisma,
  Role,
  SessionStatus,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { asyncHandler, parseUtcDateOnly } from "../lib/helpers";
import { toMoneyNumber } from "../lib/money";
import { requireAuth, requireRoles } from "../middleware/auth";

const router = Router();

const overviewQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  dateFrom: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "dateFrom must be YYYY-MM-DD.")
    .optional(),
  dateTo: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "dateTo must be YYYY-MM-DD.")
    .optional(),
});

function buildCreatedAtRange(dateFrom?: string, dateTo?: string): Prisma.DateTimeFilter | undefined {
  if (!dateFrom && !dateTo) return undefined;
  const filter: Prisma.DateTimeFilter = {};
  if (dateFrom) {
    filter.gte = parseUtcDateOnly(dateFrom);
  }
  if (dateTo) {
    const end = parseUtcDateOnly(dateTo);
    end.setUTCDate(end.getUTCDate() + 1);
    filter.lt = end;
  }
  return filter;
}

router.get(
  "/overview",
  requireAuth,
  requireRoles(Role.ADMIN),
  asyncHandler(async (req, res) => {
    const query = overviewQuerySchema.parse(req.query);
    const createdAtFilter = buildCreatedAtRange(query.dateFrom, query.dateTo);

    const branchFilter = query.branchId ? { branchId: query.branchId } : {};

    const sessionDateFilter: Prisma.DateTimeFilter | undefined =
      query.dateFrom || query.dateTo
        ? {
            ...(query.dateFrom ? { gte: parseUtcDateOnly(query.dateFrom) } : {}),
            ...(query.dateTo ? { lte: parseUtcDateOnly(query.dateTo) } : {}),
          }
        : undefined;

    const apptWhere: Prisma.AppointmentWhereInput = {
      ...branchFilter,
      ...(createdAtFilter ? { createdAt: createdAtFilter } : {}),
    };
    const sessionWhere: Prisma.DoctorSessionWhereInput = {
      ...branchFilter,
      ...(sessionDateFilter ? { sessionDate: sessionDateFilter } : {}),
    };
    const labWhere: Prisma.LabOrderWhereInput = {
      ...branchFilter,
      ...(createdAtFilter ? { createdAt: createdAtFilter } : {}),
    };
    const invoiceWhere: Prisma.InvoiceWhereInput = {
      ...branchFilter,
      ...(createdAtFilter ? { createdAt: createdAtFilter } : {}),
    };
    const refundWhere: Prisma.PaymentWhereInput = {
      amount: { lt: 0 },
      ...(query.branchId ? { invoice: { branchId: query.branchId } } : {}),
      ...(createdAtFilter ? { createdAt: createdAtFilter } : {}),
    };

    const [
      appointmentsByStatusRaw,
      sessionsByStatusRaw,
      labOrdersByStatusRaw,
      invoiceAgg,
      refundAgg,
      branches,
      activeSessionsWithWait,
      doctors,
    ] = await Promise.all([
      prisma.appointment.groupBy({
        by: ["status"],
        where: apptWhere,
        _count: { _all: true },
      }),
      prisma.doctorSession.groupBy({
        by: ["status"],
        where: sessionWhere,
        _count: { _all: true },
      }),
      prisma.labOrder.groupBy({
        by: ["status"],
        where: labWhere,
        _count: { _all: true },
      }),
      prisma.invoice.aggregate({
        where: invoiceWhere,
        _sum: {
          subtotal: true,
          discount: true,
          totalDue: true,
          paidAmount: true,
        },
      }),
      prisma.payment.aggregate({
        where: refundWhere,
        _sum: { amount: true },
      }),
      prisma.branch.findMany({
        where: query.branchId ? { id: query.branchId } : {},
        orderBy: { code: "asc" },
        select: { id: true, code: true, name: true },
      }),
      prisma.doctorSession.findMany({
        where: {
          ...sessionWhere,
          status: { in: [SessionStatus.OPEN, SessionStatus.DELAYED] },
        },
        select: {
          doctor: { select: { avgConsultMins: true } },
          _count: {
            select: {
              appointments: {
                where: {
                  status: { in: [AppointmentStatus.CONFIRMED, AppointmentStatus.CHECKED_IN] },
                },
              },
            },
          },
        },
      }),
      prisma.doctor.findMany({
        orderBy: { user: { fullName: "asc" } },
        select: {
          id: true,
          specialty: true,
          user: { select: { fullName: true } },
          sessions: {
            where: sessionWhere,
            select: {
              status: true,
              _count: {
                select: {
                  appointments: { where: { status: { not: AppointmentStatus.CANCELLED } } },
                },
              },
            },
          },
        },
      }),
    ]);

    const appointmentsByStatus: Record<string, number> = {};
    let totalAppointments = 0;
    for (const row of appointmentsByStatusRaw) {
      appointmentsByStatus[row.status] = row._count._all;
      totalAppointments += row._count._all;
    }

    const labOrdersByStatus: Record<string, number> = {};
    let totalLabOrders = 0;
    for (const row of labOrdersByStatusRaw) {
      labOrdersByStatus[row.status] = row._count._all;
      totalLabOrders += row._count._all;
    }

    let activeSessions = 0;
    let cancelledSessions = 0;
    for (const row of sessionsByStatusRaw) {
      if (row.status === SessionStatus.OPEN || row.status === SessionStatus.DELAYED) {
        activeSessions += row._count._all;
      } else if (row.status === SessionStatus.CANCELLED) {
        cancelledSessions += row._count._all;
      }
    }

    const totalBilled = toMoneyNumber(invoiceAgg._sum.totalDue);
    const totalDiscounts = toMoneyNumber(invoiceAgg._sum.discount);
    const totalCollected = toMoneyNumber(invoiceAgg._sum.paidAmount);
    const totalRefunded = Math.abs(toMoneyNumber(refundAgg._sum.amount));
    const outstandingBalance = Math.round((totalBilled - totalCollected) * 100) / 100;

    const avgEstimatedWaitMins =
      activeSessionsWithWait.length > 0
        ? Math.round(
            activeSessionsWithWait.reduce(
              (sum, s) => sum + s._count.appointments * s.doctor.avgConsultMins,
              0
            ) / activeSessionsWithWait.length
          )
        : 0;

    const branchBreakdown = await Promise.all(
      branches.map(async (b) => {
        const [apptCount, actSess, pendingReps, invSum] = await Promise.all([
          prisma.appointment.count({ where: { ...apptWhere, branchId: b.id } }),
          prisma.doctorSession.count({
            where: {
              ...sessionWhere,
              branchId: b.id,
              status: { in: [SessionStatus.OPEN, SessionStatus.DELAYED] },
            },
          }),
          prisma.labOrder.count({
            where: {
              ...labWhere,
              branchId: b.id,
              status: {
                notIn: [LabOrderStatus.APPROVED_PUBLISHED],
              },
            },
          }),
          prisma.invoice.aggregate({
            where: { ...invoiceWhere, branchId: b.id },
            _sum: { totalDue: true, paidAmount: true },
          }),
        ]);

        const billed = toMoneyNumber(invSum._sum.totalDue);
        const collected = toMoneyNumber(invSum._sum.paidAmount);
        return {
          branchId: b.id,
          branchCode: b.code,
          branchName: b.name,
          appointmentsCount: apptCount,
          activeSessions: actSess,
          pendingReports: pendingReps,
          totalBilled: billed,
          totalCollected: collected,
          outstandingBalance: Math.round((billed - collected) * 100) / 100,
        };
      })
    );

    const doctorActivity = doctors.map((d) => {
      const sessionsCount = d.sessions.length;
      const docCancelled = d.sessions.filter((s) => s.status === SessionStatus.CANCELLED).length;
      const activeBookings = d.sessions.reduce((sum, s) => sum + s._count.appointments, 0);
      return {
        doctorId: d.id,
        doctorName: d.user.fullName,
        specialty: d.specialty,
        sessionsCount,
        cancelledSessions: docCancelled,
        activeBookings,
      };
    });

    const pendingLabOrders =
      (labOrdersByStatus[LabOrderStatus.ORDERED] ?? 0) +
      (labOrdersByStatus[LabOrderStatus.SAMPLE_COLLECTED] ?? 0) +
      (labOrdersByStatus[LabOrderStatus.IN_PROCESSING] ?? 0) +
      (labOrdersByStatus[LabOrderStatus.PENDING_REVIEW] ?? 0) +
      (labOrdersByStatus[LabOrderStatus.REJECTED] ?? 0);

    res.json({
      summary: {
        totalAppointments,
        completedAppointments: appointmentsByStatus[AppointmentStatus.COMPLETED] ?? 0,
        cancelledAppointments: appointmentsByStatus[AppointmentStatus.CANCELLED] ?? 0,
        activeSessions,
        cancelledSessions,
        totalLabOrders,
        pendingLabOrders,
        publishedLabOrders: labOrdersByStatus[LabOrderStatus.APPROVED_PUBLISHED] ?? 0,
        totalBilled,
        totalDiscounts,
        totalCollected,
        totalRefunded,
        outstandingBalance,
        avgEstimatedWaitMins,
      },
      appointmentsByStatus,
      labOrdersByStatus,
      branchBreakdown,
      doctorActivity,
    });
  })
);

export default router;
