import { Router } from "express";
import { AppError } from "../lib/errors";
import { asyncHandler } from "../lib/helpers";
import { subscribeQueue } from "../services/queueEvents";
import { getPublicQueueSnapshot } from "../services/queueSnapshot";

const router = Router();

router.get(
  "/snapshot/:sessionId",
  asyncHandler(async (req, res) => {
    const sessionId = String(req.params.sessionId);
    const snapshot = await getPublicQueueSnapshot(sessionId);
    if (!snapshot) {
      throw new AppError(404, "SESSION_NOT_FOUND", "Doctor session not found.");
    }
    res.json(snapshot);
  })
);

router.get(
  "/stream/:sessionId",
  asyncHandler(async (req, res) => {
    const sessionId = String(req.params.sessionId);
    const snapshot = await getPublicQueueSnapshot(sessionId);
    if (!snapshot) {
      throw new AppError(404, "SESSION_NOT_FOUND", "Doctor session not found.");
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    res.write(`event: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`);

    const unsubscribe = subscribeQueue(sessionId, res);
    const heartbeat = setInterval(() => {
      if (res.writableEnded || res.destroyed) {
        clearInterval(heartbeat);
        unsubscribe();
        return;
      }
      try {
        res.write(": keep-alive\n\n");
      } catch {
        clearInterval(heartbeat);
        unsubscribe();
      }
    }, 25000);

    req.on("close", () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  })
);

export default router;
