import { Router } from "express";
import { asyncHandler } from "../lib/helpers";
import { prisma } from "../lib/prisma";

const router = Router();

router.get(
  "/health",
  asyncHandler(async (_req, res) => {
    await prisma.$queryRaw`SELECT 1`;
    res.json({
      status: "ok",
      db: "connected",
      timestamp: new Date().toISOString(),
    });
  })
);

export default router;
