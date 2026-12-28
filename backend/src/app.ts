import express from "express";
import cors from "cors";
import helmet from "helmet";
import swaggerUi from "swagger-ui-express";
import { env } from "./lib/env";
import { AppError } from "./lib/errors";
import { openApiSpec } from "./docs/openapi";
import { errorHandler } from "./middleware/errorHandler";
import healthRoutes from "./routes/health";
import authRoutes from "./routes/auth";
import referenceRoutes from "./routes/reference";
import patientRoutes from "./routes/patients";
import sessionRoutes from "./routes/sessions";
import appointmentRoutes from "./routes/appointments";
import queueRoutes from "./routes/queue";
import notificationRoutes from "./routes/notifications";
import labOrderRoutes from "./routes/labOrders";
import invoiceRoutes from "./routes/invoices";
import analyticsRoutes from "./routes/analytics";
import auditLogRoutes from "./routes/auditLogs";

export function createApp() {
  const app = express();

  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) {
          return callback(null, true);
        }
        if (env.CORS_ORIGINS.includes("*") || env.CORS_ORIGINS.includes(origin)) {
          return callback(null, true);
        }
        return callback(new AppError(403, "CORS_DENIED", `Origin ${origin} is not allowed by CORS policy.`));
      },
      credentials: true,
      exposedHeaders: ["X-Idempotent-Replay"],
    })
  );
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/docs.json", (_req, res) => {
    res.json(openApiSpec);
  });
  app.use(
    "/api/docs",
    swaggerUi.serve,
    swaggerUi.setup(openApiSpec, { customSiteTitle: "MedFlow API Docs" })
  );

  app.use("/api", healthRoutes);
  app.use("/api/auth", authRoutes);
  app.use("/api", referenceRoutes);
  app.use("/api/patients", patientRoutes);
  app.use("/api/sessions", sessionRoutes);
  app.use("/api/appointments", appointmentRoutes);
  app.use("/api/queue", queueRoutes);
  app.use("/api/notifications", notificationRoutes);
  app.use("/api/lab-orders", labOrderRoutes);
  app.use("/api/invoices", invoiceRoutes);
  app.use("/api/analytics", analyticsRoutes);
  app.use("/api/audit-logs", auditLogRoutes);

  app.use((_req, res) => {
    res.status(404).json({
      error: {
        code: "NOT_FOUND",
        message: "API route not found.",
      },
    });
  });

  app.use(errorHandler);

  return app;
}

export const app = createApp();
export default app;
