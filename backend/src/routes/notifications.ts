import { Router } from "express";
import { Prisma, Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../lib/helpers";
import { requireAuth } from "../middleware/auth";

const router = Router();

const listNotificationsQuerySchema = z.object({
  patientId: z.string().uuid().optional(),
  eventType: z.string().trim().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

router.get(
  "/",
  requireAuth,
  asyncHandler(async (req, res) => {
    const query = listNotificationsQuerySchema.parse(req.query);

    const where: Prisma.NotificationWhereInput = {};
    if (query.eventType) where.eventType = query.eventType;

    if (req.user!.role === Role.PATIENT) {
      const orClauses: Prisma.NotificationWhereInput[] = [
        { recipientUserId: req.user!.id },
      ];
      if (req.user!.patientId) {
        orClauses.push({ patientId: req.user!.patientId });
      }
      where.OR = orClauses;
    } else if (req.user!.role === Role.ADMIN) {
      if (query.patientId) where.patientId = query.patientId;
    } else {
      where.recipientUserId = req.user!.id;
    }

    const notifications = await prisma.notification.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: query.limit,
      select: {
        id: true,
        recipientUserId: true,
        patientId: true,
        channel: true,
        eventType: true,
        payloadJson: true,
        status: true,
        createdAt: true,
      },
    });

    res.json({ notifications });
  })
);

export default router;
