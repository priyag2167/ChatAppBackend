import type { Server, Socket } from "socket.io";
import { z } from "zod";
import { prisma } from "../prisma/client";
import { assertConversationMembership } from "../services/conversation.service";
import {
  createMessage,
  markConversationRead,
  markMessagesDelivered,
} from "../services/message.service";
import { notifyOfflineRecipients } from "../services/notification.service";
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  SocketAckResponse,
  SocketAuthData,
} from "../types/socket.types";
import { ApiError } from "../utils/api-error";
import { isUserOnline } from "./presence.socket";

type TypedIO = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketAuthData
>;

type TypedSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketAuthData
>;

const roomSchema = z.object({
  conversationId: z.string().uuid(),
});

const sendMessageSchema = z.object({
  conversationId: z.string().uuid(),
  clientMessageId: z.string().trim().min(4).max(128).optional(),
  type: z.enum(["TEXT", "SYSTEM"]).optional().default("TEXT"),
  text: z.string().trim().min(1).max(5000),
  replyToId: z.string().uuid().optional(),
});

const receiptAckSchema = z.object({
  conversationId: z.string().uuid(),
  messageIds: z.array(z.string().uuid()).max(200).optional(),
});

function replyError(ack: ((res: SocketAckResponse) => void) | undefined, error: unknown): void {
  if (!ack) {
    return;
  }
  if (error instanceof ApiError) {
    ack({ success: false, error: error.message, code: error.code });
    return;
  }
  if (error instanceof z.ZodError) {
    ack({
      success: false,
      error: error.issues[0]?.message ?? "Invalid payload",
      code: "VALIDATION_ERROR",
    });
    return;
  }
  ack({
    success: false,
    error: error instanceof Error ? error.message : "Operation failed",
    code: "INTERNAL_ERROR",
  });
}

/**
 * Register real-time chat events on an authenticated Socket.IO connection.
 */
export function registerChatHandlers(io: TypedIO, socket: TypedSocket): void {
  const { userId } = socket.data;
  const joinedConversations = new Set<string>();
  const recipientCache = new Map<string, string[]>();

  async function resolveConversationRecipients(conversationId: string): Promise<string[]> {
    const cached = recipientCache.get(conversationId);
    if (cached) {
      return cached;
    }

    await assertConversationMembership(userId, conversationId);
    joinedConversations.add(conversationId);

    const others = await prisma.conversationMember.findMany({
      where: {
        conversationId,
        userId: { not: userId },
      },
      select: { userId: true },
    });

    const ids = others.map((member) => member.userId);
    recipientCache.set(conversationId, ids);
    return ids;
  }

  socket.on("conversation:join", async (payload, ack) => {
    try {
      const { conversationId } = roomSchema.parse(payload);
      await assertConversationMembership(userId, conversationId);
      await socket.join(`conversation:${conversationId}`);
      joinedConversations.add(conversationId);
      ack?.({ success: true, data: { conversationId } });
    } catch (error) {
      replyError(ack, error);
    }
  });

  socket.on("conversation:leave", async (payload, ack) => {
    try {
      const { conversationId } = roomSchema.parse(payload);
      await socket.leave(`conversation:${conversationId}`);
      joinedConversations.delete(conversationId);
      ack?.({ success: true, data: { conversationId } });
    } catch (error) {
      replyError(ack, error);
    }
  });

  socket.on("message:send", async (payload, ack) => {
    try {
      const parsed = sendMessageSchema.parse(payload);

      // Persist message and recipient SENT receipts in PostgreSQL before broadcasting.
      const { message, recipientUserIds, deduplicated } = await createMessage(userId, {
        conversationId: parsed.conversationId,
        clientMessageId: parsed.clientMessageId,
        type: parsed.type,
        text: parsed.text,
        replyToId: parsed.replyToId,
      });

      if (!deduplicated) {
        io.to(`conversation:${parsed.conversationId}`).emit("message:new", message);

        // Also notify user personal rooms so inactive chat screens refresh their inbox immediately.
        for (const recipientId of recipientUserIds) {
          io.to(`user:${recipientId}`).emit("message:new", message);
        }
        io.to(`user:${userId}`).emit("message:new", message);

        const offlineRecipients = recipientUserIds.filter((id) => !isUserOnline(id));
        if (offlineRecipients.length > 0) {
          const sender = await prisma.user.findUnique({
            where: { id: userId },
            select: { name: true },
          });
          await notifyOfflineRecipients({
            recipientUserIds: offlineRecipients,
            senderName: sender?.name ?? "New message",
            conversationId: parsed.conversationId,
            messageId: message.id,
            previewText: message.text ?? "Sent a message",
          });
        }
      }

      ack?.({ success: true, data: message });
    } catch (error) {
      replyError(ack, error);
    }
  });

  socket.on("message:delivered", async (payload, ack) => {
    try {
      const parsed = receiptAckSchema.parse(payload);
      const result = await markMessagesDelivered(
        userId,
        parsed.conversationId,
        parsed.messageIds
      );

      if (result.messageIds.length > 0) {
        const eventPayload = {
          conversationId: parsed.conversationId,
          messageIds: result.messageIds,
          userId,
          status: "DELIVERED" as const,
          timestamp: new Date().toISOString(),
        };
        io.to(`conversation:${parsed.conversationId}`).emit("message:delivered", eventPayload);
        for (const senderId of result.senderIds) {
          io.to(`user:${senderId}`).emit("message:delivered", eventPayload);
        }
      }

      ack?.({ success: true, data: result });
    } catch (error) {
      replyError(ack, error);
    }
  });

  socket.on("message:read", async (payload, ack) => {
    try {
      const parsed = receiptAckSchema.parse(payload);
      const result = await markConversationRead(
        userId,
        parsed.conversationId,
        parsed.messageIds
      );

      if (result.messageIds.length > 0) {
        const eventPayload = {
          conversationId: parsed.conversationId,
          messageIds: result.messageIds,
          userId,
          status: "READ" as const,
          timestamp: result.readAt.toISOString(),
        };
        io.to(`conversation:${parsed.conversationId}`).emit("message:read", eventPayload);
        for (const senderId of result.senderIds) {
          io.to(`user:${senderId}`).emit("message:read", eventPayload);
        }
      }

      ack?.({ success: true, data: result });
    } catch (error) {
      replyError(ack, error);
    }
  });

  socket.on("typing:start", async (payload) => {
    try {
      const { conversationId } = roomSchema.parse(payload);
      const recipients = await resolveConversationRecipients(conversationId);
      const event = { conversationId, userId };
      socket.to(`conversation:${conversationId}`).emit("typing:start", event);
      for (const recipientId of recipients) {
        io.to(`user:${recipientId}`).emit("typing:start", event);
      }
    } catch {
      // Typing events are ephemeral and silently ignored if unauthorized/invalid.
    }
  });

  socket.on("typing:stop", async (payload) => {
    try {
      const { conversationId } = roomSchema.parse(payload);
      const recipients = await resolveConversationRecipients(conversationId);
      const event = { conversationId, userId };
      socket.to(`conversation:${conversationId}`).emit("typing:stop", event);
      for (const recipientId of recipients) {
        io.to(`user:${recipientId}`).emit("typing:stop", event);
      }
    } catch {
      // Ephemeral event.
    }
  });
}
