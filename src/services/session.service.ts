import { prisma } from "../prisma/client";
import { ApiError } from "../utils/api-error";

type SessionRevokedListener = (sessionId: string, reason: string) => void;
const sessionRevokedListeners = new Set<SessionRevokedListener>();

export function onSessionRevoked(listener: SessionRevokedListener): () => void {
  sessionRevokedListeners.add(listener);
  return () => {
    sessionRevokedListeners.delete(listener);
  };
}

export function notifySessionRevoked(sessionId: string, reason: string): void {
  for (const listener of sessionRevokedListeners) {
    listener(sessionId, reason);
  }
}

/**
 * Verify that a device session exists, belongs to the user, is not revoked, and has not expired.
 */
export async function verifySessionActive(sessionId: string, userId: string): Promise<boolean> {
  const session = await prisma.session.findFirst({
    where: {
      id: sessionId,
      userId,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
    select: { id: true },
  });

  return Boolean(session);
}

/**
 * Return all active non-expired device sessions for a user, highlighting the current session.
 */
export async function listUserSessions(userId: string, currentSessionId: string) {
  const sessions = await prisma.session.findMany({
    where: {
      userId,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
    orderBy: { lastUsedAt: "desc" },
    select: {
      id: true,
      deviceId: true,
      deviceName: true,
      platform: true,
      createdAt: true,
      lastUsedAt: true,
      expiresAt: true,
    },
  });

  return sessions.map((session) => ({
    ...session,
    isCurrent: session.id === currentSessionId,
  }));
}

/**
 * Revoke a specific device session and invalidate all of its refresh tokens.
 */
export async function revokeUserSession(
  userId: string,
  targetSessionId: string
): Promise<void> {
  const session = await prisma.session.findFirst({
    where: {
      id: targetSessionId,
      userId,
    },
    select: { id: true, revokedAt: true },
  });

  if (!session) {
    throw ApiError.notFound("Session not found", "SESSION_NOT_FOUND");
  }

  const now = new Date();

  await prisma.$transaction(async (tx) => {
    await tx.session.update({
      where: { id: targetSessionId },
      data: { revokedAt: session.revokedAt ?? now },
    });

    await tx.refreshToken.updateMany({
      where: { sessionId: targetSessionId, revokedAt: null },
      data: { revokedAt: now },
    });

    await tx.pushToken.deleteMany({
      where: { sessionId: targetSessionId },
    });
  });

  notifySessionRevoked(targetSessionId, "Session revoked");
}
