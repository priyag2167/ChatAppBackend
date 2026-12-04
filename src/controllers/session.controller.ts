import type { Request, Response } from "express";
import { registerPushToken, removePushToken } from "../services/notification.service";
import { listUserSessions, revokeUserSession } from "../services/session.service";
import { ApiError } from "../utils/api-error";
import { asyncHandler } from "../utils/async-handler";

export const getSessions = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }
  const sessions = await listUserSessions(req.auth.userId, req.auth.sessionId);
  res.status(200).json({
    success: true,
    data: sessions,
  });
});

export const deleteSession = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }
  await revokeUserSession(req.auth.userId, String(req.params.id));
  res.status(200).json({
    success: true,
    message: "Device session revoked",
  });
});

export const createPushToken = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }
  const saved = await registerPushToken(
    req.auth.userId,
    req.auth.sessionId,
    req.body.token,
    req.body.platform
  );
  res.status(201).json({
    success: true,
    message: "Push token registered",
    data: saved,
  });
});

export const deletePushToken = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }
  await removePushToken(req.auth.userId, req.body.token);
  res.status(200).json({
    success: true,
    message: "Push token removed",
  });
});
