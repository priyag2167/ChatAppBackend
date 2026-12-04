import { Router } from "express";
import { prisma } from "../prisma/client";
import authRoutes from "./auth.routes";
import conversationRoutes from "./conversation.routes";
import messageRoutes from "./message.routes";
import { pushTokenRouter, sessionRouter } from "./session.routes";
import userRoutes from "./user.routes";

const router = Router();

router.get("/health", (_req, res) => {
  res.status(200).json({
    success: true,
    status: "ok",
    timestamp: new Date().toISOString(),
  });
});

router.get("/health/db", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({
      success: true,
      status: "ok",
      database: "connected",
      timestamp: new Date().toISOString(),
    });
  } catch {
    res.status(503).json({
      success: false,
      status: "degraded",
      database: "unavailable",
    });
  }
});

router.use("/auth", authRoutes);
router.use("/users", userRoutes);
router.use("/conversations", conversationRoutes);
router.use("/messages", messageRoutes);
router.use("/sessions", sessionRouter);
router.use("/push-tokens", pushTokenRouter);

export default router;
