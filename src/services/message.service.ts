import { Prisma, type MessageType, type ReceiptStatus } from "@prisma/client";
import { prisma } from "../prisma/client";
import { ApiError } from "../utils/api-error";
import { assertConversationMembership } from "./conversation.service";

interface MessageCursor {
  createdAt: Date;
  id: string;
}

function encodeMessageCursor(createdAt: Date, id: string): string {
  return Buffer.from(`${createdAt.toISOString()}|${id}`, "utf8").toString("base64url");
}

function decodeMessageCursor(raw?: string): MessageCursor | null {
  if (!raw) {
    return null;
  }
  try {
    const decoded = Buffer.from(raw, "base64url").toString("utf8");
    const [iso, id] = decoded.split("|");
    if (!iso || !id) {
      return null;
    }
    const createdAt = new Date(iso);
    if (Number.isNaN(createdAt.getTime())) {
      return null;
    }
    return { createdAt, id };
  } catch {
    return null;
  }
}

const MESSAGE_INCLUDE = {
  sender: {
    select: {
      id: true,
      name: true,
      avatarUrl: true,
    },
  },
  replyTo: {
    select: {
      id: true,
      senderId: true,
      type: true,
      text: true,
      deletedAt: true,
      sender: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  },
  attachments: true,
  receipts: {
    select: {
      userId: true,
      status: true,
      deliveredAt: true,
      readAt: true,
    },
  },
} as const;

type MessageWithRelations = Prisma.MessageGetPayload<{ include: typeof MESSAGE_INCLUDE }>;

function computeAggregateStatus(
  senderId: string,
  receipts: Array<{ userId: string; status: ReceiptStatus }>
): ReceiptStatus {
  const recipientReceipts = receipts.filter((r) => r.userId !== senderId);
  if (recipientReceipts.length === 0) {
    return "SENT";
  }
  if (recipientReceipts.every((r) => r.status === "READ")) {
    return "READ";
  }
  if (recipientReceipts.some((r) => r.status === "DELIVERED" || r.status === "READ")) {
    return "DELIVERED";
  }
  return "SENT";
}

export function formatMessageDto(message: MessageWithRelations) {
  const isDeleted = Boolean(message.deletedAt);
  return {
    id: message.id,
    conversationId: message.conversationId,
    senderId: message.senderId,
    clientMessageId: message.clientMessageId,
    type: message.type,
    text: isDeleted ? null : message.text,
    isDeleted,
    replyToId: message.replyToId,
    replyTo: message.replyTo
      ? {
          id: message.replyTo.id,
          senderId: message.replyTo.senderId,
          type: message.replyTo.type,
          text: message.replyTo.deletedAt ? null : message.replyTo.text,
          isDeleted: Boolean(message.replyTo.deletedAt),
          sender: message.replyTo.sender,
        }
      : null,
    attachments: message.attachments,
    status: computeAggregateStatus(message.senderId, message.receipts),
    sender: message.sender,
    createdAt: message.createdAt,
    editedAt: message.editedAt,
    deletedAt: message.deletedAt,
  };
}

/**
 * Fetch cursor-paginated message history ordered newest-first for inverted FlatList rendering.
 */
export async function getConversationMessages(
  userId: string,
  conversationId: string,
  options: { limit: number; cursor?: string }
) {
  await assertConversationMembership(userId, conversationId);

  const parsedCursor = decodeMessageCursor(options.cursor);
  const takePlusOne = options.limit + 1;

  const rows = await prisma.message.findMany({
    where: {
      conversationId,
      ...(parsedCursor
        ? {
            OR: [
              { createdAt: { lt: parsedCursor.createdAt } },
              {
                AND: [
                  { createdAt: parsedCursor.createdAt },
                  { id: { lt: parsedCursor.id } },
                ],
              },
            ],
          }
        : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: takePlusOne,
    include: MESSAGE_INCLUDE,
  });

  const hasMore = rows.length > options.limit;
  const pageRows = hasMore ? rows.slice(0, options.limit) : rows;
  const lastRow = pageRows[pageRows.length - 1];

  return {
    messages: pageRows.map(formatMessageDto),
    nextCursor:
      hasMore && lastRow ? encodeMessageCursor(lastRow.createdAt, lastRow.id) : null,
  };
}

export interface CreateMessageInput {
  conversationId: string;
  clientMessageId?: string;
  type?: MessageType;
  text: string;
  replyToId?: string;
}

/**
 * Persist a chat message and recipient SENT receipts before Socket.IO broadcast,
 * enforcing membership, block checks, and clientMessageId idempotency.
 */
export async function createMessage(senderId: string, input: CreateMessageInput) {
  await assertConversationMembership(senderId, input.conversationId);

  const otherMembers = await prisma.conversationMember.findMany({
    where: {
      conversationId: input.conversationId,
      userId: { not: senderId },
    },
    select: { userId: true },
  });

  const recipientUserIds = otherMembers.map((m) => m.userId);

  if (recipientUserIds.length > 0) {
    const blockExists = await prisma.userBlock.findFirst({
      where: {
        OR: [
          { blockerId: senderId, blockedId: { in: recipientUserIds } },
          { blockerId: { in: recipientUserIds }, blockedId: senderId },
        ],
      },
      select: { blockerId: true },
    });

    if (blockExists) {
      throw ApiError.forbidden(
        "Cannot send message because a block exists between users",
        "USER_BLOCKED"
      );
    }
  }

  if (input.clientMessageId) {
    const existing = await prisma.message.findUnique({
      where: {
        senderId_clientMessageId: {
          senderId,
          clientMessageId: input.clientMessageId,
        },
      },
      include: MESSAGE_INCLUDE,
    });

    if (existing) {
      return {
        message: formatMessageDto(existing),
        recipientUserIds,
        deduplicated: true,
      };
    }
  }

  if (input.replyToId) {
    const replyTarget = await prisma.message.findFirst({
      where: {
        id: input.replyToId,
        conversationId: input.conversationId,
      },
      select: { id: true },
    });

    if (!replyTarget) {
      throw ApiError.badRequest("Reply target message does not exist in this conversation");
    }
  }

  try {
    const created = await prisma.$transaction(async (tx) => {
      const msg = await tx.message.create({
        data: {
          conversationId: input.conversationId,
          senderId,
          clientMessageId: input.clientMessageId,
          type: input.type ?? "TEXT",
          text: input.text.trim(),
          replyToId: input.replyToId,
          receipts:
            recipientUserIds.length > 0
              ? {
                  create: recipientUserIds.map((recipientId) => ({
                    userId: recipientId,
                    status: "SENT",
                  })),
                }
              : undefined,
        },
        include: MESSAGE_INCLUDE,
      });

      await tx.conversation.update({
        where: { id: input.conversationId },
        data: { lastMessageAt: msg.createdAt },
      });

      return msg;
    });

    return {
      message: formatMessageDto(created),
      recipientUserIds,
      deduplicated: false,
    };
  } catch (error) {
    // Handle simultaneous retry racing past the initial findUnique check.
    if (
      input.clientMessageId &&
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: string }).code === "P2002"
    ) {
      const existing = await prisma.message.findUnique({
        where: {
          senderId_clientMessageId: {
            senderId,
            clientMessageId: input.clientMessageId,
          },
        },
        include: MESSAGE_INCLUDE,
      });
      if (existing) {
        return {
          message: formatMessageDto(existing),
          recipientUserIds,
          deduplicated: true,
        };
      }
    }
    throw error;
  }
}

interface UpdatedReceiptRow {
  messageId: string;
  senderId: string;
}

/**
 * Mark incoming messages in a conversation as DELIVERED via parameterized SQL.
 */
export async function markMessagesDelivered(
  userId: string,
  conversationId: string,
  messageIds?: string[]
) {
  await assertConversationMembership(userId, conversationId);

  const idFilter =
    messageIds && messageIds.length > 0
      ? Prisma.sql`AND mr."messageId" = ANY(${messageIds}::uuid[])`
      : Prisma.empty;

  const updated = await prisma.$queryRaw<UpdatedReceiptRow[]>`
    UPDATE "MessageReceipt" mr
    SET
      "status" = 'DELIVERED'::"ReceiptStatus",
      "deliveredAt" = COALESCE(mr."deliveredAt", NOW())
    FROM "Message" m
    WHERE m."id" = mr."messageId"
      AND m."conversationId" = ${conversationId}::uuid
      AND mr."userId" = ${userId}::uuid
      AND mr."status" = 'SENT'::"ReceiptStatus"
      ${idFilter}
    RETURNING mr."messageId"::text AS "messageId", m."senderId"::text AS "senderId"
  `;

  return {
    messageIds: updated.map((row) => row.messageId),
    senderIds: Array.from(new Set(updated.map((row) => row.senderId))),
  };
}

/**
 * Mark incoming messages in a conversation as READ, advancing ConversationMember.lastReadAt.
 */
export async function markConversationRead(
  userId: string,
  conversationId: string,
  messageIds?: string[]
) {
  await assertConversationMembership(userId, conversationId);

  const viewer = await prisma.user.findUnique({
    where: { id: userId },
    select: { readReceiptsEnabled: true },
  });

  const now = new Date();

  await prisma.conversationMember.update({
    where: {
      conversationId_userId: {
        conversationId,
        userId,
      },
    },
    data: {
      lastReadAt: now,
    },
  });

  const idFilter =
    messageIds && messageIds.length > 0
      ? Prisma.sql`AND mr."messageId" = ANY(${messageIds}::uuid[])`
      : Prisma.empty;

  // If the user disabled read receipts, still promote SENT -> DELIVERED without leaking READ status.
  const targetStatus =
    viewer?.readReceiptsEnabled === false ? "DELIVERED" : "READ";

  if (targetStatus === "DELIVERED") {
    await prisma.$executeRaw`
      UPDATE "MessageReceipt" mr
      SET
        "status" = 'DELIVERED'::"ReceiptStatus",
        "deliveredAt" = COALESCE(mr."deliveredAt", NOW())
      FROM "Message" m
      WHERE m."id" = mr."messageId"
        AND m."conversationId" = ${conversationId}::uuid
        AND mr."userId" = ${userId}::uuid
        AND mr."status" = 'SENT'::"ReceiptStatus"
        ${idFilter}
    `;
    return {
      messageIds: [],
      senderIds: [],
      readAt: now,
    };
  }

  const updated = await prisma.$queryRaw<UpdatedReceiptRow[]>`
    UPDATE "MessageReceipt" mr
    SET
      "status" = 'READ'::"ReceiptStatus",
      "deliveredAt" = COALESCE(mr."deliveredAt", NOW()),
      "readAt" = COALESCE(mr."readAt", NOW())
    FROM "Message" m
    WHERE m."id" = mr."messageId"
      AND m."conversationId" = ${conversationId}::uuid
      AND mr."userId" = ${userId}::uuid
      AND mr."status" <> 'READ'::"ReceiptStatus"
      ${idFilter}
    RETURNING mr."messageId"::text AS "messageId", m."senderId"::text AS "senderId"
  `;

  return {
    messageIds: updated.map((row) => row.messageId),
    senderIds: Array.from(new Set(updated.map((row) => row.senderId))),
    readAt: now,
  };
}

/**
 * Mark a single message as read for the recipient.
 */
export async function markSingleMessageRead(userId: string, messageId: string) {
  const message = await prisma.message.findUnique({
    where: { id: messageId },
    select: { id: true, conversationId: true },
  });

  if (!message) {
    throw ApiError.notFound("Message not found", "MESSAGE_NOT_FOUND");
  }

  const result = await markConversationRead(userId, message.conversationId, [message.id]);
  return {
    conversationId: message.conversationId,
    ...result,
  };
}

/**
 * Edit the text of an owned non-deleted message.
 */
export async function editOwnedMessage(
  userId: string,
  messageId: string,
  nextText: string
) {
  const existing = await prisma.message.findUnique({
    where: { id: messageId },
    select: { id: true, senderId: true, deletedAt: true },
  });

  if (!existing) {
    throw ApiError.notFound("Message not found", "MESSAGE_NOT_FOUND");
  }

  if (existing.senderId !== userId) {
    throw ApiError.forbidden("You can only edit your own messages", "FORBIDDEN");
  }

  if (existing.deletedAt) {
    throw ApiError.badRequest("Cannot edit a deleted message", undefined, "MESSAGE_DELETED");
  }

  const updated = await prisma.message.update({
    where: { id: messageId },
    data: {
      text: nextText.trim(),
      editedAt: new Date(),
    },
    include: MESSAGE_INCLUDE,
  });

  return formatMessageDto(updated);
}

/**
 * Soft-delete an owned message while keeping the timeline slot intact.
 */
export async function deleteOwnedMessage(userId: string, messageId: string) {
  const existing = await prisma.message.findUnique({
    where: { id: messageId },
    select: { id: true, conversationId: true, senderId: true, deletedAt: true },
  });

  if (!existing) {
    throw ApiError.notFound("Message not found", "MESSAGE_NOT_FOUND");
  }

  if (existing.senderId !== userId) {
    throw ApiError.forbidden("You can only delete your own messages", "FORBIDDEN");
  }

  if (!existing.deletedAt) {
    await prisma.message.update({
      where: { id: messageId },
      data: {
        deletedAt: new Date(),
        text: null,
      },
    });
  }

  return {
    conversationId: existing.conversationId,
    messageId: existing.id,
  };
}
