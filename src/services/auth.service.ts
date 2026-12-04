import { randomBytes } from "node:crypto";
import type { ClientPlatform } from "@prisma/client";
import { env } from "../config/env";
import { prisma } from "../prisma/client";
import { ApiError } from "../utils/api-error";
import { hashPassword, verifyPassword } from "../utils/password";
import { generateRefreshToken, hashRefreshToken } from "../utils/token-hash";
import { notifySessionRevoked } from "./session.service";
import { generateAccessToken, getAccessTokenTtlSeconds } from "./token.service";

export interface RegisterInput {
  name: string;
  email?: string;
  phone?: string;
  password: string;
  deviceId?: string;
  deviceName?: string;
  platform?: ClientPlatform;
}

export interface LoginInput {
  identifier?: string;
  email?: string;
  phone?: string;
  password: string;
  deviceId?: string;
  deviceName?: string;
  platform?: ClientPlatform;
}

const PUBLIC_USER_SELECT = {
  id: true,
  name: true,
  email: true,
  phone: true,
  avatarUrl: true,
  about: true,
  showOnlineStatus: true,
  readReceiptsEnabled: true,
  notificationsEnabled: true,
  lastSeenAt: true,
  createdAt: true,
} as const;

function addDays(base: Date, days: number): Date {
  return new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
}

function minDate(a: Date, b: Date): Date {
  return a.getTime() <= b.getTime() ? a : b;
}

function normalizeEmail(email?: string): string | undefined {
  return email ? email.trim().toLowerCase() : undefined;
}

function normalizePhone(phone?: string): string | undefined {
  return phone ? phone.trim().replace(/[\s()-]/g, "") : undefined;
}

async function createSessionAndTokens(
  userId: string,
  meta: { deviceId?: string; deviceName?: string; platform?: ClientPlatform }
) {
  const now = new Date();
  const sessionExpiresAt = addDays(now, env.sessionMaxLifetimeDays);
  const refreshExpiresAt = minDate(addDays(now, env.refreshTokenTtlDays), sessionExpiresAt);
  const rawRefreshToken = generateRefreshToken();
  const refreshHash = hashRefreshToken(rawRefreshToken);

  const session = await prisma.$transaction(async (tx) => {
    const createdSession = await tx.session.create({
      data: {
        userId,
        deviceId: meta.deviceId,
        deviceName: meta.deviceName || "Mobile Device",
        platform: meta.platform ?? "ANDROID",
        expiresAt: sessionExpiresAt,
        lastUsedAt: now,
      },
    });

    await tx.refreshToken.create({
      data: {
        sessionId: createdSession.id,
        tokenHash: refreshHash,
        expiresAt: refreshExpiresAt,
      },
    });

    return createdSession;
  });

  const accessToken = generateAccessToken(userId, session.id);

  return {
    sessionId: session.id,
    tokens: {
      accessToken,
      refreshToken: rawRefreshToken,
      expiresIn: getAccessTokenTtlSeconds(),
    },
  };
}

/**
 * Register a new user account, create an initial device session, and issue a token pair.
 */
export async function registerUser(input: RegisterInput) {
  const email = normalizeEmail(input.email);
  const phone = normalizePhone(input.phone);

  if (!email && !phone) {
    throw ApiError.badRequest("Email or phone number is required", undefined, "MISSING_CONTACT");
  }

  if (email) {
    const existingEmail = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existingEmail) {
      throw ApiError.conflict("An account with this email already exists", "EMAIL_ALREADY_EXISTS");
    }
  }

  if (phone) {
    const existingPhone = await prisma.user.findUnique({
      where: { phone },
      select: { id: true },
    });
    if (existingPhone) {
      throw ApiError.conflict("An account with this phone number already exists", "PHONE_ALREADY_EXISTS");
    }
  }

  const passwordHash = await hashPassword(input.password);

  const user = await prisma.user.create({
    data: {
      name: input.name.trim(),
      email: email ?? null,
      phone: phone ?? null,
      passwordHash,
    },
    select: PUBLIC_USER_SELECT,
  });

  const { sessionId, tokens } = await createSessionAndTokens(user.id, {
    deviceId: input.deviceId,
    deviceName: input.deviceName,
    platform: input.platform,
  });

  return { user, sessionId, tokens };
}

/**
 * Authenticate a user by email or phone and create a new device session.
 */
export async function loginUser(input: LoginInput) {
  const rawIdentifier = (input.identifier ?? input.email ?? input.phone ?? "").trim();
  const isEmailLookup = Boolean(input.email) || rawIdentifier.includes("@");

  const email = isEmailLookup ? normalizeEmail(input.email ?? rawIdentifier) : undefined;
  const phone = !isEmailLookup ? normalizePhone(input.phone ?? rawIdentifier) : undefined;

  const userRecord = await prisma.user.findFirst({
    where: email ? { email } : { phone },
    select: {
      ...PUBLIC_USER_SELECT,
      passwordHash: true,
    },
  });

  if (!userRecord) {
    throw ApiError.unauthorized("Invalid credentials", "INVALID_CREDENTIALS");
  }

  const passwordValid = await verifyPassword(userRecord.passwordHash, input.password);
  if (!passwordValid) {
    throw ApiError.unauthorized("Invalid credentials", "INVALID_CREDENTIALS");
  }

  const { passwordHash: _ignoredHash, ...user } = userRecord;

  const { sessionId, tokens } = await createSessionAndTokens(user.id, {
    deviceId: input.deviceId,
    deviceName: input.deviceName,
    platform: input.platform,
  });

  return { user, sessionId, tokens };
}

async function revokeSessionWithAllTokens(sessionId: string, reason: string): Promise<void> {
  const now = new Date();
  await prisma.$transaction([
    prisma.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: now },
    }),
    prisma.refreshToken.updateMany({
      where: { sessionId, revokedAt: null },
      data: { revokedAt: now },
    }),
  ]);
  notifySessionRevoked(sessionId, reason);
}

/**
 * Rotate a refresh token with RFC 9700 replay detection.
 * Presenting an already-used or revoked token revokes the entire device session.
 */
export async function refreshAccessToken(rawRefreshToken: string) {
  const tokenHash = hashRefreshToken(rawRefreshToken);

  const existing = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: {
      session: {
        include: {
          user: {
            select: PUBLIC_USER_SELECT,
          },
        },
      },
    },
  });

  if (!existing) {
    throw ApiError.unauthorized("Invalid refresh token", "INVALID_REFRESH_TOKEN");
  }

  // Replay attack detection: previously rotated or revoked token presented again.
  if (existing.usedAt !== null || existing.revokedAt !== null) {
    await revokeSessionWithAllTokens(
      existing.sessionId,
      "Refresh token reuse detected; session revoked"
    );
    throw ApiError.unauthorized(
      "Refresh token has already been used. Please sign in again.",
      "REFRESH_TOKEN_REUSE"
    );
  }

  const now = new Date();

  if (existing.session.revokedAt !== null || existing.session.expiresAt <= now) {
    throw ApiError.unauthorized("Session has expired or been revoked", "SESSION_REVOKED");
  }

  if (existing.expiresAt <= now) {
    throw ApiError.unauthorized("Refresh token has expired", "REFRESH_TOKEN_EXPIRED");
  }

  const nextRawRefreshToken = generateRefreshToken();
  const nextRefreshHash = hashRefreshToken(nextRawRefreshToken);
  const nextRefreshExpiry = minDate(
    addDays(now, env.refreshTokenTtlDays),
    existing.session.expiresAt
  );

  // Conditional single-consumption update prevents concurrent refresh race conditions.
  const rotated = await prisma.$transaction(async (tx) => {
    const consumed = await tx.refreshToken.updateMany({
      where: {
        id: existing.id,
        usedAt: null,
        revokedAt: null,
      },
      data: {
        usedAt: now,
      },
    });

    if (consumed.count !== 1) {
      return false;
    }

    await tx.refreshToken.create({
      data: {
        sessionId: existing.sessionId,
        tokenHash: nextRefreshHash,
        expiresAt: nextRefreshExpiry,
      },
    });

    await tx.session.update({
      where: { id: existing.sessionId },
      data: { lastUsedAt: now },
    });

    return true;
  });

  if (!rotated) {
    await revokeSessionWithAllTokens(
      existing.sessionId,
      "Concurrent refresh token reuse detected"
    );
    throw ApiError.unauthorized(
      "Refresh token replay detected. Please sign in again.",
      "REFRESH_TOKEN_REUSE"
    );
  }

  const accessToken = generateAccessToken(existing.session.userId, existing.sessionId);

  return {
    user: existing.session.user,
    sessionId: existing.sessionId,
    tokens: {
      accessToken,
      refreshToken: nextRawRefreshToken,
      expiresIn: getAccessTokenTtlSeconds(),
    },
  };
}

/**
 * Logout the current device session and revoke its refresh tokens.
 */
export async function logoutSession(userId: string, sessionId: string): Promise<void> {
  const now = new Date();
  await prisma.$transaction([
    prisma.session.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: now },
    }),
    prisma.refreshToken.updateMany({
      where: { sessionId, revokedAt: null },
      data: { revokedAt: now },
    }),
    prisma.pushToken.deleteMany({
      where: { sessionId, userId },
    }),
  ]);
  notifySessionRevoked(sessionId, "Logged out");
}

/**
 * Revoke every active session and refresh token belonging to the user.
 */
export async function logoutAllSessions(userId: string): Promise<number> {
  const activeSessions = await prisma.session.findMany({
    where: { userId, revokedAt: null },
    select: { id: true },
  });

  if (activeSessions.length === 0) {
    return 0;
  }

  const sessionIds = activeSessions.map((s) => s.id);
  const now = new Date();

  await prisma.$transaction([
    prisma.session.updateMany({
      where: { id: { in: sessionIds }, revokedAt: null },
      data: { revokedAt: now },
    }),
    prisma.refreshToken.updateMany({
      where: { sessionId: { in: sessionIds }, revokedAt: null },
      data: { revokedAt: now },
    }),
    prisma.pushToken.deleteMany({
      where: { userId },
    }),
  ]);

  for (const id of sessionIds) {
    notifySessionRevoked(id, "Logged out from all devices");
  }

  return sessionIds.length;
}

/**
 * Create a short-lived password reset token without revealing whether the email exists.
 */
export async function requestPasswordReset(emailInput: string) {
  const email = normalizeEmail(emailInput);
  if (!email) {
    return { devResetToken: undefined };
  }

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });

  if (!user) {
    return { devResetToken: undefined };
  }

  const rawResetToken = randomBytes(4).toString("hex").toUpperCase();
  const tokenHash = hashRefreshToken(rawResetToken);
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

  await prisma.$transaction([
    prisma.passwordResetToken.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: new Date() },
    }),
    prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt,
      },
    }),
  ]);

  return {
    // Returned only in non-production environments so local workflows and tests can exercise reset-password.
    devResetToken: env.isProduction ? undefined : rawResetToken,
  };
}

/**
 * Verify a password reset token, update the Argon2id hash, and revoke all existing sessions.
 */
export async function resetPassword(
  emailInput: string,
  rawToken: string,
  newPassword: string
): Promise<void> {
  const email = normalizeEmail(emailInput);
  if (!email) {
    throw ApiError.badRequest("Valid email is required");
  }

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });

  if (!user) {
    throw ApiError.badRequest("Invalid or expired reset token", undefined, "INVALID_RESET_TOKEN");
  }

  const tokenHash = hashRefreshToken(rawToken.trim().toUpperCase());
  const now = new Date();

  const tokenRecord = await prisma.passwordResetToken.findFirst({
    where: {
      userId: user.id,
      tokenHash,
      usedAt: null,
      expiresAt: { gt: now },
    },
  });

  if (!tokenRecord) {
    throw ApiError.badRequest("Invalid or expired reset token", undefined, "INVALID_RESET_TOKEN");
  }

  const passwordHash = await hashPassword(newPassword);

  await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data: { passwordHash },
    }),
    prisma.passwordResetToken.update({
      where: { id: tokenRecord.id },
      data: { usedAt: now },
    }),
  ]);

  await logoutAllSessions(user.id);
}
