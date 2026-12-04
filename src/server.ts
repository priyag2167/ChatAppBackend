import { createServer } from "node:http";
import app from "./app";
import { env } from "./config/env";
import { disconnectPrisma, prisma } from "./prisma/client";
import { closeSocket, initializeSocket } from "./socket";

async function startServer() {
  const httpServer = createServer(app);
  initializeSocket(httpServer);

  // Bind HTTP port immediately so Render health checks pass faster during cold boots,
  // then warm up the PostgreSQL connection in the background.
  await new Promise<void>((resolve) => {
    httpServer.listen(env.port, "0.0.0.0", () => {
      console.log(`ChatBackend listening on http://0.0.0.0:${env.port} (${env.nodeEnv})`);
      resolve();
    });
  });

  prisma.$connect().catch((error) => {
    console.error("Initial Prisma connection warmup failed:", error);
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.log(`Received ${signal}. Shutting down gracefully...`);

    await closeSocket();
    await new Promise<void>((resolve) => {
      httpServer.close(() => resolve());
    });
    await disconnectPrisma();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

startServer().catch(async (error) => {
  console.error("Server startup failed:", error);
  await disconnectPrisma().catch(() => undefined);
  process.exit(1);
});
