import { Prisma, type ReceiptStatus } from "@prisma/client";
import { prisma } from "../prisma/client";
import { isUserOnline } from "../socket/presence.socket";
import { ApiError } from "../utils/api-error";

interface ConversationCursor {
  sortAt: Date;
  id: string;
}

function encodeCursor(sortAt: Date, id: string): string {
  return Buffer.from(`${sortAt.toISOString()}|${id}`, "utf8").toString("base64url");
}

function decodeCursor(raw?: string): ConversationCursor | null {
  if (!raw) {
    return null;
  }
  try {
    const decoded = Buffer.from(raw, "base64url").toString("utf8");
    const [iso, id] = decoded.split("|");
    if (!iso || !id) {
      return null;
    }
    const sortAt = new Date(iso);
    if (Number.isNaN(sortAt.getTime())) {
      return null;
    }
    return { sortAt, id };
  } catch {
    return null;
  }
}

/**
 * Verify that a user belongs to a conversation, throwing 403/404 when unauthorized or missing.
 */
export async function assertConversationMembership(
  userId: string,
  conversationId: string
) {
  const member = await prisma.conversationMember.findUnique({
    where: {
      conversationId_userId: {
        conversationId,
        userId,
      },
    },
    include: {
      conversation: {
        select: {
          id: true,
          type: true,
          title: true,
          directKey: true,
          lastMessageAt: true,
          createdAt: true,
        },
      },
    },
  });

  if (!member) {
    const exists = await prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { id: true },
    });
    if (!exists) {
      throw ApiError.notFound("Conversation not found", "CONVERSATION_NOT_FOUND");
    }
    throw ApiError.forbidden("You do not have access to this conversation", "NOT_A_MEMBER");
  }

  return member;
}

/**
 * Create or open a unique one-to-one direct conversation using sorted directKey.
 */
export async function createOrOpenDirectConversation(
  currentUserId: string,
  targetUserId: string
) {
  if (currentUserId === targetUserId) {
    throw ApiError.badRequest(
      "Cannot start a direct conversation with yourself",
      undefined,
      "SELF_CONVERSATION"
    );
  }

  const targetUser = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      avatarUrl: true,
      about: true,
      showOnlineStatus: true,
      lastSeenAt: true,
    },
  });

  if (!targetUser) {
    throw ApiError.notFound("Target user not found", "USER_NOT_FOUND");
  }

  const [blockedByMe, blockedMe] = await Promise.all([
    prisma.userBlock.findUnique({
      where: { blockerId_blockedId: { blockerId: currentUserId, blockedId: targetUserId } },
    }),
    prisma.userBlock.findUnique({
      where: { blockerId_blockedId: { blockerId: targetUserId, blockedId: currentUserId } },
    }),
  ]);

  const userIds = [currentUserId, targetUserId].sort();
  const directKey = userIds.join(":");

  const existing = await prisma.conversation.findUnique({
    where: { directKey },
    select: { id: true },
  });

  if (!existing && (blockedByMe || blockedMe)) {
    throw ApiError.forbidden(
      "Cannot create a conversation while one user has blocked the other",
      "USER_BLOCKED"
    );
  }

  const conversation = await prisma.conversation.upsert({
    where: { directKey },
    update: {},
    create: {
      type: "DIRECT",
      directKey,
      createdById: currentUserId,
      members: {
        create: userIds.map((userId) => ({ userId })),
      },
    },
    select: {
      id: true,
      type: true,
      title: true,
      lastMessageAt: true,
      createdAt: true,
    },
  });

  const allowPresence = targetUser.showOnlineStatus && !blockedMe;

  return {
    id: conversation.id,
    type: conversation.type,
    title: conversation.title,
    lastMessageAt: conversation.lastMessageAt,
    createdAt: conversation.createdAt,
    isBlockedByMe: Boolean(blockedByMe),
    hasBlockedMe: Boolean(blockedMe),
    user: {
      id: targetUser.id,
      name: targetUser.name,
      email: targetUser.email,
      phone: targetUser.phone,
      avatarUrl: targetUser.avatarUrl,
      about: targetUser.about,
      isOnline: allowPresence ? isUserOnline(targetUser.id) : false,
      lastSeenAt: allowPresence ? targetUser.lastSeenAt : null,
    },
  };
}

interface ConversationListRow {
  id: string;
  type: "DIRECT" | "GROUP";
  title: string | null;
  lastMessageAt: Date | null;
  createdAt: Date;
  sortAt: Date;
  archivedAt: Date | null;
  lastReadAt: Date | null;
  peerId: string | null;
  peerName: string | null;
  peerEmail: string | null;
  peerPhone: string | null;
  peerAvatarUrl: string | null;
  peerAbout: string | null;
  peerShowOnlineStatus: boolean | null;
  peerLastSeenAt: Date | null;
  isBlockedByMe: boolean;
  hasBlockedMe: boolean;
  lastMsgId: string | null;
  lastMsgSenderId: string | null;
  lastMsgType: string | null;
  lastMsgText: string | null;
  lastMsgCreatedAt: Date | null;
  lastMsgDeletedAt: Date | null;
  lastMsgStatus: ReceiptStatus | null;
  unreadCount: bigint | number;
}

/**
 * Retrieve the authenticated user's conversations with latest message, computed receipt status,
 * unread message count, block status, and real-time online state using a single SQL query.
 */
export async function listUserConversations(
  userId: string,
  options: {
    limit: number;
    cursor?: string;
    q?: string;
    archived?: boolean;
  }
) {
  const parsedCursor = decodeCursor(options.cursor);
  const queryText = options.q?.trim();
  const takePlusOne = options.limit + 1;

  const archivedFilter = options.archived
    ? Prisma.sql`AND me."archivedAt" IS NOT NULL`
    : Prisma.sql`AND me."archivedAt" IS NULL`;

  const searchFilter = queryText
    ? Prisma.sql`AND (
        COALESCE(peer."name", c."title", '') ILIKE ${`%${queryText}%`}
        OR COALESCE(peer."email", '') ILIKE ${`%${queryText}%`}
        OR COALESCE(peer."phone", '') ILIKE ${`%${queryText}%`}
        OR COALESCE(lm."text", '') ILIKE ${`%${queryText}%`}
      )`
    : Prisma.empty;

  const cursorFilter = parsedCursor
    ? Prisma.sql`AND (
        COALESCE(c."lastMessageAt", c."createdAt"),
        c."id"
      ) < (${parsedCursor.sortAt}::timestamptz, ${parsedCursor.id}::uuid)`
    : Prisma.empty;

  const rows = await prisma.$queryRaw<ConversationListRow[]>`
    SELECT
      c."id"::text AS "id",
      c."type"::text AS "type",
      c."title",
      c."lastMessageAt",
      c."createdAt",
      COALESCE(c."lastMessageAt", c."createdAt") AS "sortAt",
      me."archivedAt",
      me."lastReadAt",
      peer."id"::text AS "peerId",
      peer."name" AS "peerName",
      peer."email" AS "peerEmail",
      peer."phone" AS "peerPhone",
      peer."avatarUrl" AS "peerAvatarUrl",
      peer."about" AS "peerAbout",
      peer."showOnlineStatus" AS "peerShowOnlineStatus",
      peer."lastSeenAt" AS "peerLastSeenAt",
      (ub_out."blockedId" IS NOT NULL) AS "isBlockedByMe",
      (ub_in."blockerId" IS NOT NULL) AS "hasBlockedMe",
      lm."id"::text AS "lastMsgId",
      lm."senderId"::text AS "lastMsgSenderId",
      lm."type"::text AS "lastMsgType",
      CASE WHEN lm."deletedAt" IS NOT NULL THEN NULL ELSE lm."text" END AS "lastMsgText",
      lm."createdAt" AS "lastMsgCreatedAt",
      lm."deletedAt" AS "lastMsgDeletedAt",
      CASE
        WHEN lm."id" IS NULL THEN NULL
        WHEN lm."senderId" = ${userId}::uuid THEN (
          SELECT
            CASE
              WHEN COUNT(*) = 0 THEN 'SENT'::"ReceiptStatus"
              WHEN BOOL_AND(mr."status" = 'READ') THEN 'READ'::"ReceiptStatus"
              WHEN BOOL_OR(mr."status" IN ('DELIVERED', 'READ')) THEN 'DELIVERED'::"ReceiptStatus"
              ELSE 'SENT'::"ReceiptStatus"
            END
          FROM "MessageReceipt" mr
          WHERE mr."messageId" = lm."id"
            AND mr."userId" <> ${userId}::uuid
        )
        ELSE 'READ'::"ReceiptStatus"
      END AS "lastMsgStatus",
      (
        SELECT COUNT(*)
        FROM "Message" m
        LEFT JOIN "MessageReceipt" mr
          ON mr."messageId" = m."id"
         AND mr."userId" = ${userId}::uuid
        WHERE m."conversationId" = c."id"
          AND m."senderId" <> ${userId}::uuid
          AND m."deletedAt" IS NULL
          AND m."createdAt" > COALESCE(me."lastReadAt", '1970-01-01'::timestamptz)
          AND (mr."status" IS NULL OR mr."status" <> 'READ')
      ) AS "unreadCount"
    FROM "ConversationMember" me
    JOIN "Conversation" c
      ON c."id" = me."conversationId"
    LEFT JOIN LATERAL (
      SELECT u."id", u."name", u."email", u."phone", u."avatarUrl", u."about", u."showOnlineStatus", u."lastSeenAt"
      FROM "ConversationMember" other
      JOIN "User" u ON u."id" = other."userId"
      WHERE other."conversationId" = c."id"
        AND other."userId" <> ${userId}::uuid
      LIMIT 1
    ) peer ON TRUE
    LEFT JOIN "UserBlock" ub_out
      ON ub_out."blockerId" = ${userId}::uuid
     AND ub_out."blockedId" = peer."id"
    LEFT JOIN "UserBlock" ub_in
      ON ub_in."blockerId" = peer."id"
     AND ub_in."blockedId" = ${userId}::uuid
    LEFT JOIN LATERAL (
      SELECT m."id", m."senderId", m."type", m."text", m."createdAt", m."deletedAt"
      FROM "Message" m
      WHERE m."conversationId" = c."id"
      ORDER BY m."createdAt" DESC, m."id" DESC
      LIMIT 1
    ) lm ON TRUE
    WHERE me."userId" = ${userId}::uuid
      ${archivedFilter}
      ${searchFilter}
      ${cursorFilter}
    ORDER BY COALESCE(c."lastMessageAt", c."createdAt") DESC, c."id" DESC
    LIMIT ${takePlusOne}
  `;

  const hasMore = rows.length > options.limit;
  const pageRows = hasMore ? rows.slice(0, options.limit) : rows;

  const data = pageRows.map((row) => {
    const allowPresence = Boolean(row.peerShowOnlineStatus) && !row.hasBlockedMe;
    return {
      id: row.id,
      type: row.type,
      title: row.title,
      archivedAt: row.archivedAt,
      lastMessageAt: row.lastMessageAt,
      isBlockedByMe: row.isBlockedByMe,
      hasBlockedMe: row.hasBlockedMe,
      user: row.peerId
        ? {
            id: row.peerId,
            name: row.peerName ?? "Unknown",
            email: row.peerEmail,
            phone: row.peerPhone,
            avatarUrl: row.peerAvatarUrl,
            about: row.peerAbout,
            isOnline: allowPresence ? isUserOnline(row.peerId) : false,
            lastSeenAt: allowPresence ? row.peerLastSeenAt : null,
          }
        : null,
      lastMessage: row.lastMsgId
        ? {
            id: row.lastMsgId,
            senderId: row.lastMsgSenderId,
            type: row.lastMsgType,
            text: row.lastMsgText,
            isDeleted: Boolean(row.lastMsgDeletedAt),
            createdAt: row.lastMsgCreatedAt,
            status: row.lastMsgStatus ?? "SENT",
          }
        : null,
      unreadCount: Number(row.unreadCount),
    };
  });

  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && lastRow ? encodeCursor(lastRow.sortAt, lastRow.id) : null;

  return { data, nextCursor };
}

/**
 * Get full details of a conversation for an authorized participant.
 */
export async function getConversationDetails(userId: string, conversationId: string) {
  await assertConversationMembership(userId, conversationId);

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: {
      members: {
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              avatarUrl: true,
              about: true,
              showOnlineStatus: true,
              lastSeenAt: true,
            },
          },
        },
      },
    },
  });

  if (!conversation) {
    throw ApiError.notFound("Conversation not found", "CONVERSATION_NOT_FOUND");
  }

  const peerMember = conversation.members.find((m) => m.userId !== userId);
  const myMember = conversation.members.find((m) => m.userId === userId);

  let isBlockedByMe = false;
  let hasBlockedMe = false;

  if (peerMember) {
    const [b1, b2] = await Promise.all([
      prisma.userBlock.findUnique({
        where: { blockerId_blockedId: { blockerId: userId, blockedId: peerMember.userId } },
      }),
      prisma.userBlock.findUnique({
        where: { blockerId_blockedId: { blockerId: peerMember.userId, blockedId: userId } },
      }),
    ]);
    isBlockedByMe = Boolean(b1);
    hasBlockedMe = Boolean(b2);
  }

  const allowPeerPresence = Boolean(peerMember?.user.showOnlineStatus) && !hasBlockedMe;

  return {
    id: conversation.id,
    type: conversation.type,
    title: conversation.title,
    lastMessageAt: conversation.lastMessageAt,
    createdAt: conversation.createdAt,
    archivedAt: myMember?.archivedAt ?? null,
    lastReadAt: myMember?.lastReadAt ?? null,
    isBlockedByMe,
    hasBlockedMe,
    user: peerMember
      ? {
          id: peerMember.user.id,
          name: peerMember.user.name,
          email: peerMember.user.email,
          phone: peerMember.user.phone,
          avatarUrl: peerMember.user.avatarUrl,
          about: peerMember.user.about,
          isOnline: allowPeerPresence ? isUserOnline(peerMember.user.id) : false,
          lastSeenAt: allowPeerPresence ? peerMember.user.lastSeenAt : null,
        }
      : null,
    members: conversation.members.map((m) => ({
      id: m.user.id,
      name: m.user.name,
      avatarUrl: m.user.avatarUrl,
      role: m.role,
      joinedAt: m.joinedAt,
      lastReadAt: m.lastReadAt,
    })),
  };
}

/**
 * Archive or unarchive a conversation for the authenticated participant.
 */
export async function setConversationArchiveState(
  userId: string,
  conversationId: string,
  archived?: boolean
) {
  const member = await assertConversationMembership(userId, conversationId);
  const shouldArchive = archived ?? member.archivedAt === null;

  const updated = await prisma.conversationMember.update({
    where: {
      conversationId_userId: {
        conversationId,
        userId,
      },
    },
    data: {
      archivedAt: shouldArchive ? new Date() : null,
    },
    select: {
      conversationId: true,
      archivedAt: true,
    },
  });

  return updated;
}
