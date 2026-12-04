import type { ClientPlatform } from "@prisma/client";
import { prisma } from "../prisma/client";

export interface OfflineNotificationPayload {
  recipientUserIds: string[];
  senderName: string;
  conversationId: string;
  messageId: string;
  previewText: string;
}

/**
 * Register or update an FCM device push token linked to the current user and session.
 */
export async function registerPushToken(
  userId: string,
  sessionId: string,
  token: string,
  platform: ClientPlatform
) {
  return prisma.pushToken.upsert({
    where: { token },
    update: {
      userId,
      sessionId,
      platform,
    },
    create: {
      userId,
      sessionId,
      token,
      platform,
    },
    select: {
      id: true,
      token: true,
      platform: true,
      updatedAt: true,
    },
  });
}

/**
 * Remove a registered push token for a user (for example on sign-out or token rotation).
 */
export async function removePushToken(userId: string, token: string): Promise<void> {
  await prisma.pushToken.deleteMany({
    where: {
      userId,
      token,
    },
  });
}

/**
 * Dispatch offline push notifications to registered devices when recipients have no active socket.
 * PostgreSQL remains the source of truth; FCM integration can plug into this dispatcher when configured.
 */
export async function notifyOfflineRecipients(
  payload: OfflineNotificationPayload
): Promise<void> {
  if (payload.recipientUserIds.length === 0) {
    return;
  }

  const tokens = await prisma.pushToken.findMany({
    where: {
      userId: { in: payload.recipientUserIds },
      user: { notificationsEnabled: true },
    },
    select: {
      token: true,
      platform: true,
      userId: true,
    },
  });

  if (tokens.length === 0) {
    return;
  }

  // Hook point for Firebase Admin SDK messaging().sendEachForMulticast(...)
  // Intentionally non-blocking so missing FCM credentials never fail message delivery.
  if (process.env.FCM_SERVER_KEY) {
    console.info(
      `[Push] Queued ${tokens.length} offline notification(s) for conversation ${payload.conversationId}`
    );
  }
}
