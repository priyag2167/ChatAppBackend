import type { Request, Response } from "express";
import {
  createMessage,
  deleteOwnedMessage,
  editOwnedMessage,
  getConversationMessages,
  markConversationRead,
  markSingleMessageRead,
} from "../services/message.service";
import { notifyOfflineRecipients } from "../services/notification.service";
import { prisma } from "../prisma/client";
import { getIO } from "../socket";
import { isUserOnline } from "../socket/presence.socket";
import { ApiError } from "../utils/api-error";
import { asyncHandler } from "../utils/async-handler";

export const getMessages = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }
  const query = (req.validated?.query ?? {}) as { limit?: number; cursor?: string };
  const result = await getConversationMessages(req.auth.userId, String(req.params.id), {
    limit: query.limit ?? 30,
    cursor: query.cursor,
  });
  res.status(200).json({
    success: true,
    data: result.messages,
    nextCursor: result.nextCursor,
  });
});

export const postMessage = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }

  const conversationId = String(req.params.id);
  const { message, recipientUserIds, deduplicated } = await createMessage(req.auth.userId, {
    conversationId,
    clientMessageId: req.body.clientMessageId,
    type: req.body.type,
    text: req.body.text,
    replyToId: req.body.replyToId,
  });

  if (!deduplicated) {
    const io = getIO();
    if (io) {
      io.to(`conversation:${conversationId}`).emit("message:new", message);
      for (const recipientId of recipientUserIds) {
        io.to(`user:${recipientId}`).emit("message:new", message);
      }
      io.to(`user:${req.auth.userId}`).emit("message:new", message);
    }

    const offlineRecipients = recipientUserIds.filter((id) => !isUserOnline(id));
    if (offlineRecipients.length > 0) {
      const sender = await prisma.user.findUnique({
        where: { id: req.auth.userId },
        select: { name: true },
      });
      await notifyOfflineRecipients({
        recipientUserIds: offlineRecipients,
        senderName: sender?.name ?? "New message",
        conversationId,
        messageId: message.id,
        previewText: message.text ?? "Sent a message",
      });
    }
  }

  res.status(deduplicated ? 200 : 201).json({
    success: true,
    data: message,
  });
});

export const markConversationAsRead = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }
  const conversationId = String(req.params.id);
  const result = await markConversationRead(req.auth.userId, conversationId);

  if (result.messageIds.length > 0) {
    const io = getIO();
    if (io) {
      const eventPayload = {
        conversationId,
        messageIds: result.messageIds,
        userId: req.auth.userId,
        status: "READ" as const,
        timestamp: result.readAt.toISOString(),
      };
      io.to(`conversation:${conversationId}`).emit("message:read", eventPayload);
      for (const senderId of result.senderIds) {
        io.to(`user:${senderId}`).emit("message:read", eventPayload);
      }
    }
  }

  res.status(200).json({
    success: true,
    message: "Conversation marked as read",
    data: {
      conversationId,
      readMessageIds: result.messageIds,
      readAt: result.readAt,
    },
  });
});

export const patchMessage = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }
  const updated = await editOwnedMessage(
    req.auth.userId,
    String(req.params.id),
    req.body.text
  );

  const io = getIO();
  if (io) {
    io.to(`conversation:${updated.conversationId}`).emit("message:updated", updated);
  }

  res.status(200).json({
    success: true,
    data: updated,
  });
});

export const deleteMessage = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }
  const deleted = await deleteOwnedMessage(req.auth.userId, String(req.params.id));

  const io = getIO();
  if (io) {
    io.to(`conversation:${deleted.conversationId}`).emit("message:deleted", deleted);
  }

  res.status(200).json({
    success: true,
    message: "Message deleted",
    data: deleted,
  });
});

export const markMessageAsRead = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }
  const result = await markSingleMessageRead(req.auth.userId, String(req.params.id));

  if (result.messageIds.length > 0) {
    const io = getIO();
    if (io) {
      const payload = {
        conversationId: result.conversationId,
        messageIds: result.messageIds,
        userId: req.auth.userId,
        status: "READ" as const,
        timestamp: result.readAt.toISOString(),
      };
      io.to(`conversation:${result.conversationId}`).emit("message:read", payload);
      for (const senderId of result.senderIds) {
        io.to(`user:${senderId}`).emit("message:read", payload);
      }
    }
  }

  res.status(200).json({
    success: true,
    message: "Message marked as read",
    data: result,
  });
});
