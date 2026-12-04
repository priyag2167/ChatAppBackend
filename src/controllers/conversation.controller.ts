import type { Request, Response } from "express";
import {
  createOrOpenDirectConversation,
  getConversationDetails,
  listUserConversations,
  setConversationArchiveState,
} from "../services/conversation.service";
import { ApiError } from "../utils/api-error";
import { asyncHandler } from "../utils/async-handler";

export const createDirectConversation = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.auth) {
      throw ApiError.unauthorized();
    }
    const conversation = await createOrOpenDirectConversation(
      req.auth.userId,
      req.body.targetUserId
    );
    res.status(200).json({
      success: true,
      data: conversation,
    });
  }
);

export const getConversations = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }
  const query = (req.validated?.query ?? {}) as {
    limit?: number;
    cursor?: string;
    q?: string;
    archived?: boolean;
  };
  const result = await listUserConversations(req.auth.userId, {
    limit: query.limit ?? 30,
    cursor: query.cursor,
    q: query.q,
    archived: query.archived,
  });
  res.status(200).json({
    success: true,
    data: result.data,
    nextCursor: result.nextCursor,
  });
});

export const getConversationById = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }
  const conversation = await getConversationDetails(
    req.auth.userId,
    String(req.params.id)
  );
  res.status(200).json({
    success: true,
    data: conversation,
  });
});

export const archiveConversation = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }
  const result = await setConversationArchiveState(
    req.auth.userId,
    String(req.params.id),
    req.body?.archived
  );
  res.status(200).json({
    success: true,
    message: result.archivedAt ? "Conversation archived" : "Conversation unarchived",
    data: result,
  });
});
