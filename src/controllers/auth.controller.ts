import type { Request, Response } from "express";
import {
  loginUser,
  logoutAllSessions,
  logoutSession,
  refreshAccessToken,
  registerUser,
  requestPasswordReset,
  resetPassword,
} from "../services/auth.service";
import { ApiError } from "../utils/api-error";
import { asyncHandler } from "../utils/async-handler";

export const register = asyncHandler(async (req: Request, res: Response) => {
  const result = await registerUser(req.body);
  res.status(201).json({
    success: true,
    message: "Account created successfully",
    data: {
      user: result.user,
      sessionId: result.sessionId,
      tokens: result.tokens,
    },
  });
});

export const login = asyncHandler(async (req: Request, res: Response) => {
  const result = await loginUser(req.body);
  res.status(200).json({
    success: true,
    message: "Login successful",
    data: {
      user: result.user,
      sessionId: result.sessionId,
      tokens: result.tokens,
    },
  });
});

export const refresh = asyncHandler(async (req: Request, res: Response) => {
  const result = await refreshAccessToken(req.body.refreshToken);
  res.status(200).json({
    success: true,
    message: "Token refreshed",
    data: {
      user: result.user,
      sessionId: result.sessionId,
      tokens: result.tokens,
    },
  });
});

export const logout = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }
  await logoutSession(req.auth.userId, req.auth.sessionId);
  res.status(200).json({
    success: true,
    message: "Logged out successfully",
  });
});

export const logoutAll = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }
  const revokedCount = await logoutAllSessions(req.auth.userId);
  res.status(200).json({
    success: true,
    message: "Logged out from all devices",
    data: { revokedCount },
  });
});

export const forgotPassword = asyncHandler(async (req: Request, res: Response) => {
  const result = await requestPasswordReset(req.body.email);
  res.status(200).json({
    success: true,
    message: "If an account with that email exists, password reset instructions have been issued.",
    ...(result.devResetToken ? { data: { devResetToken: result.devResetToken } } : {}),
  });
});

export const resetPasswordHandler = asyncHandler(async (req: Request, res: Response) => {
  await resetPassword(req.body.email, req.body.token, req.body.newPassword);
  res.status(200).json({
    success: true,
    message: "Password updated successfully. Please sign in again.",
  });
});
