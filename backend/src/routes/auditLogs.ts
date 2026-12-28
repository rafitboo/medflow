import { Router } from "express";
import { Prisma, Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { asyncHandler, parseUtcDateOnly } from "../lib/helpers";
import { requireAuth, requireRoles } from "../middleware/auth";

const router = Router();

const listAuditLogsQuerySchema = z.object({
  entityType: z.string().trim().min(1).optional(),
  entityId: z.string().trim().min(1).optional(),
  actorRole: z.nativeEnum(Role).optional(),
  action: z.string().trim().min(1).optional(),
  dateFrom: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "dateFrom must be YYYY-MM-DD.")
    .optional(),
  dateTo: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "dateTo must be YYYY-MM-DD.")
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

router.get(
  "/",
  requireAuth,
  requireRoles(Role.ADMIN),
  asyncHandler(async (req, res) => {
    const query = listAuditLogsQuerySchema.parse(req.query);
    const skip = (query.page - 1) * query.limit;

    const where: Prisma.AuditLogWhereInput = {};
    if (query.entityType) where.entityType = query.entityType;
    if (query.entityId) where.entityId = query.entityId;
    if (query.actorRole) where.actorRole = query.actorRole;
    if (query.action) where.action = { contains: query.action, mode: "insensitive" };

    if (query.dateFrom || query.dateTo) {
      const createdAt: Prisma.DateTimeFilter = {};
      if (query.dateFrom) createdAt.gte = parseUtcDateOnly(query.dateFrom);
      if (query.dateTo) {
        const end = parseUtcDateOnly(query.dateTo);
        end.setUTCDate(end.getUTCDate() + 1);
        createdAt.lt = end;
      }
      where.createdAt = createdAt;
    }

    const [auditLogs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        skip,
        take: query.limit,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          actorId: true,
          actorRole: true,
          entityType: true,
          entityId: true,
          action: true,
          reason: true,
          beforeJson: true,
          afterJson: true,
          createdAt: true,
          actor: {
            select: {
              id: true,
              fullName: true,
              email: true,
              role: true,
            },
          },
        },
      }),
      prisma.auditLog.count({ where }),
    ]);

    res.json({
      auditLogs,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    });
  })
);

export default router;
