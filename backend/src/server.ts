import { env } from "./lib/env";
import { prisma } from "./lib/prisma";
import { app } from "./app";

const server = app.listen(env.PORT, "0.0.0.0", () => {
  console.log(`MedFlow API listening on http://0.0.0.0:${env.PORT} (${env.NODE_ENV})`);
});

async function shutdown(signal: string) {
  console.log(`Received ${signal}. Shutting down gracefully...`);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => {
    process.exit(1);
  }, 10000).unref();
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
