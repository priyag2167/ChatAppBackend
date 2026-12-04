import type { Server, Socket } from "socket.io";
import { prisma } from "../prisma/client";
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  SocketAuthData,
} from "../types/socket.types";

type TypedIO = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketAuthData>;
type TypedSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketAuthData>;

// Track active socket IDs per user and per session for real-time presence and revocation.
const userSockets = new Map<string, Set<string>>();
const sessionSockets = new Map<string, Set<string>>();

/**
 * Check whether a user currently has at least one active Socket.IO connection.
 */
export function isUserOnline(userId: string): boolean {
  const sockets = userSockets.get(userId);
  return Boolean(sockets && sockets.size > 0);
}

/**
 * Return the subset of given user IDs that currently have active socket connections.
 */
export function getOnlineUserIds(userIds: string[]): Set<string> {
  const online = new Set<string>();
  for (const id of userIds) {
    if (isUserOnline(id)) {
      online.add(id);
    }
  }
  return online;
}

export function getSessionSocketIds(sessionId: string): string[] {
  return Array.from(sessionSockets.get(sessionId) ?? []);
}

async function getPeerUserIds(userId: string): Promise<string[]> {
  const rows = await prisma.$queryRaw<Array<{ peerId: string }>>`
    SELECT DISTINCT cm2."userId"::text AS "peerId"
    FROM "ConversationMember" cm1
    JOIN "ConversationMember" cm2
      ON cm1."conversationId" = cm2."conversationId"
     AND cm2."userId" <> cm1."userId"
    WHERE cm1."userId" = ${userId}::uuid
  `;
  return rows.map((row) => row.peerId);
}

/**
 * Register Socket.IO presence tracking for a connected socket, broadcasting online/offline
 * state transitions to peers when the user's first/last connection opens or closes.
 */
export function registerPresenceHandlers(io: TypedIO, socket: TypedSocket): void {
  const { userId, sessionId } = socket.data;

  const existingUserSockets = userSockets.get(userId) ?? new Set<string>();
  const wasOffline = existingUserSockets.size === 0;
  existingUserSockets.add(socket.id);
  userSockets.set(userId, existingUserSockets);

  const existingSessionSockets = sessionSockets.get(sessionId) ?? new Set<string>();
  existingSessionSockets.add(socket.id);
  sessionSockets.set(sessionId, existingSessionSockets);

  socket.on("disconnect", async () => {
    const uSockets = userSockets.get(userId);
    if (uSockets) {
      uSockets.delete(socket.id);
      if (uSockets.size === 0) {
        userSockets.delete(userId);
      }
    }

    const sSockets = sessionSockets.get(sessionId);
    if (sSockets) {
      sSockets.delete(socket.id);
      if (sSockets.size === 0) {
        sessionSockets.delete(sessionId);
      }
    }

    const isNowOffline = !isUserOnline(userId);
    if (isNowOffline) {
      const lastSeenAt = new Date();
      try {
        const updatedUser = await prisma.user.update({
          where: { id: userId },
          data: { lastSeenAt },
          select: { showOnlineStatus: true },
        });

        if (updatedUser.showOnlineStatus) {
          const peerIds = await getPeerUserIds(userId);
          const timestamp = lastSeenAt.toISOString();
          for (const peerId of peerIds) {
            io.to(`user:${peerId}`).emit("presence:offline", {
              userId,
              lastSeenAt: timestamp,
            });
          }
        }
      } catch (error) {
        console.error("Failed to persist lastSeenAt on disconnect:", error);
      }
    }
  });

  if (wasOffline) {
    void (async () => {
      try {
        const user = await prisma.user.findUnique({
          where: { id: userId },
          select: { showOnlineStatus: true },
        });

        if (user?.showOnlineStatus !== false) {
          const peerIds = await getPeerUserIds(userId);
          for (const peerId of peerIds) {
            io.to(`user:${peerId}`).emit("presence:online", { userId });
          }
        }
      } catch (error) {
        console.error("Failed to broadcast presence:online:", error);
      }
    })();
  }
}
