import { randomUUID } from "node:crypto";
import jwt, { type JwtPayload, type SignOptions } from "jsonwebtoken";
import { env } from "../config/env";
import { ApiError } from "../utils/api-error";

export interface VerifiedAccessToken {
  userId: string;
  sessionId: string;
  jti?: string;
}

function parseDurationSeconds(duration: string): number {
  const match = duration.trim().match(/^(\d+)([smhd])$/i);
  if (!match) {
    return 900;
  }
  const value = Number(match[1]);
  const unit = match[2].toLowerCase();
  const multiplier =
    unit === "s" ? 1 : unit === "m" ? 60 : unit === "h" ? 3600 : 86400;
  return value * multiplier;
}

export function getAccessTokenTtlSeconds(): number {
  return parseDurationSeconds(env.jwtAccessExpiresIn);
}

/**
 * Generate a short-lived signed JWT access token bound to a specific user and session.
 */
export function generateAccessToken(userId: string, sessionId: string): string {
  const options: SignOptions = {
    subject: userId,
    jwtid: randomUUID(),
    issuer: env.jwtAccessIssuer,
    audience: env.jwtAccessAudience,
    expiresIn: env.jwtAccessExpiresIn as SignOptions["expiresIn"],
  };

  return jwt.sign({ sid: sessionId }, env.jwtAccessSecret, options);
}

/**
 * Verify JWT signature, issuer, audience, and expiration, returning userId and sessionId.
 */
export function verifyAccessToken(token: string): VerifiedAccessToken {
  try {
    const decoded = jwt.verify(token, env.jwtAccessSecret, {
      issuer: env.jwtAccessIssuer,
      audience: env.jwtAccessAudience,
    }) as JwtPayload & { sid?: string };

    if (!decoded.sub || typeof decoded.sid !== "string") {
      throw ApiError.unauthorized("Malformed access token payload", "INVALID_TOKEN");
    }

    return {
      userId: decoded.sub,
      sessionId: decoded.sid,
      jti: decoded.jti,
    };
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }
    throw ApiError.unauthorized("Invalid or expired access token", "INVALID_TOKEN");
  }
}
