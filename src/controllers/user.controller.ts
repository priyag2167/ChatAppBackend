import type { Request, Response } from "express";
import {
  blockUser,
  getCurrentUser,
  getUserProfileById,
  listBlockedUsers,
  searchUsers,
  unblockUser,
  updateCurrentUser,
} from "../services/user.service";
import { ApiError } from "../utils/api-error";
import { asyncHandler } from "../utils/async-handler";

export const getMe = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }
  const user = await getCurrentUser(req.auth.userId);
  res.status(200).json({
    success: true,
    data: user,
  });
});

export const updateMe = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }
  const user = await updateCurrentUser(req.auth.userId, req.body);
  res.status(200).json({
    success: true,
    message: "Profile updated",
    data: user,
  });
});

export const search = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }
  const query = (req.validated?.query ?? {}) as { q?: string; limit?: number };
  const users = await searchUsers(
    req.auth.userId,
    query.q ?? "",
    query.limit ?? 25
  );
  res.status(200).json({
    success: true,
    data: users,
  });
});

export const getBlocked = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }
  const blocked = await listBlockedUsers(req.auth.userId);
  res.status(200).json({
    success: true,
    data: blocked,
  });
});

export const getById = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }
  const user = await getUserProfileById(req.auth.userId, String(req.params.id));
  res.status(200).json({
    success: true,
    data: user,
  });
});

export const block = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }
  await blockUser(req.auth.userId, String(req.params.id));
  res.status(200).json({
    success: true,
    message: "User blocked",
  });
});

export const unblock = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }
  await unblockUser(req.auth.userId, String(req.params.id));
  res.status(200).json({
    success: true,
    message: "User unblocked",
  });
});
