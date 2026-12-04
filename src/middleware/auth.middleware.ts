import type { NextFunction, Request, Response } from "express";
import { verifySessionActive } from "../services/session.service";
import { verifyAccessToken } from "../services/token.service";
import { ApiError } from "../utils/api-error";

/**
 * Require a valid Bearer JWT access token whose underlying device session is active.
 */
export async function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      throw ApiError.unauthorized("Missing Bearer authorization token", "AUTH_REQUIRED");
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      throw ApiError.unauthorized("Empty Bearer authorization token", "AUTH_REQUIRED");
    }

    const verified = verifyAccessToken(token);
    const active = await verifySessionActive(verified.sessionId, verified.userId);
    if (!active) {
      throw ApiError.unauthorized("Session is expired or revoked", "SESSION_REVOKED");
    }

    req.auth = verified;
    next();
  } catch (error) {
    next(error);
  }
}
