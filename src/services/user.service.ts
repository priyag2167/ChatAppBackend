import { Prisma } from "@prisma/client";
import { prisma } from "../prisma/client";
import { isUserOnline } from "../socket/presence.socket";
import { ApiError } from "../utils/api-error";

export interface UpdateProfileInput {
  name?: string;
  about?: string | null;
  avatarUrl?: string | null;
  phone?: string | null;
  showOnlineStatus?: boolean;
  readReceiptsEnabled?: boolean;
  notificationsEnabled?: boolean;
}

const USER_PROFILE_SELECT = {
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
  updatedAt: true,
} as const;

/**
 * Fetch the authenticated user's profile and settings.
 */
export async function getCurrentUser(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: USER_PROFILE_SELECT,
  });

  if (!user) {
    throw ApiError.notFound("User not found", "USER_NOT_FOUND");
  }

  return user;
}

/**
 * Update the authenticated user's profile fields and privacy/notification settings.
 */
export async function updateCurrentUser(userId: string, input: UpdateProfileInput) {
  const normalizedPhone =
    input.phone === undefined
      ? undefined
      : input.phone === null
        ? null
        : input.phone.trim().replace(/[\s()-]/g, "");

  if (normalizedPhone) {
    const existing = await prisma.user.findFirst({
      where: {
        phone: normalizedPhone,
        id: { not: userId },
      },
      select: { id: true },
    });

    if (existing) {
      throw ApiError.conflict("Phone number is already in use", "PHONE_ALREADY_EXISTS");
    }
  }

  return prisma.user.update({
    where: { id: userId },
    data: {
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.about !== undefined ? { about: input.about } : {}),
      ...(input.avatarUrl !== undefined ? { avatarUrl: input.avatarUrl } : {}),
      ...(normalizedPhone !== undefined ? { phone: normalizedPhone } : {}),
      ...(input.showOnlineStatus !== undefined
        ? { showOnlineStatus: input.showOnlineStatus }
        : {}),
      ...(input.readReceiptsEnabled !== undefined
        ? { readReceiptsEnabled: input.readReceiptsEnabled }
        : {}),
      ...(input.notificationsEnabled !== undefined
        ? { notificationsEnabled: input.notificationsEnabled }
        : {}),
    },
    select: USER_PROFILE_SELECT,
  });
}

interface SearchUserRow {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  avatarUrl: string | null;
  about: string | null;
  showOnlineStatus: boolean;
  lastSeenAt: Date | null;
  existingConversationId: string | null;
  isBlockedByMe: boolean;
  hasBlockedMe: boolean;
}

/**
 * Search registered users by name, email, or phone using ranked parameterized SQL,
 * including existing direct conversation ID and block flags.
 */
export async function searchUsers(
  currentUserId: string,
  rawQuery: string,
  limit: number
) {
  const trimmed = rawQuery.trim();
  const hasQuery = trimmed.length > 0;
  const containsPattern = `%${trimmed}%`;
  const prefixPattern = `${trimmed}%`;

  const searchFilter = hasQuery
    ? Prisma.sql`AND (u."name" ILIKE ${containsPattern} OR u."email" ILIKE ${containsPattern} OR u."phone" ILIKE ${containsPattern})`
    : Prisma.empty;

  const orderClause = hasQuery
    ? Prisma.sql`
        ORDER BY
          CASE
            WHEN LOWER(u."name") LIKE LOWER(${prefixPattern}) THEN 0
            WHEN LOWER(COALESCE(u."email", '')) LIKE LOWER(${prefixPattern}) THEN 1
            WHEN COALESCE(u."phone", '') LIKE ${prefixPattern} THEN 2
            ELSE 3
          END,
          u."name" ASC
      `
    : Prisma.sql`ORDER BY u."name" ASC`;

  const rows = await prisma.$queryRaw<SearchUserRow[]>`
    SELECT
      u."id"::text AS "id",
      u."name",
      u."email",
      u."phone",
      u."avatarUrl",
      u."about",
      u."showOnlineStatus",
      u."lastSeenAt",
      c."id"::text AS "existingConversationId",
      (ub_out."blockedId" IS NOT NULL) AS "isBlockedByMe",
      (ub_in."blockerId" IS NOT NULL) AS "hasBlockedMe"
    FROM "User" u
    LEFT JOIN "UserBlock" ub_out
      ON ub_out."blockerId" = ${currentUserId}::uuid
     AND ub_out."blockedId" = u."id"
    LEFT JOIN "UserBlock" ub_in
      ON ub_in."blockerId" = u."id"
     AND ub_in."blockedId" = ${currentUserId}::uuid
    LEFT JOIN "Conversation" c
      ON c."directKey" = CASE
        WHEN ${currentUserId}::text < u."id"::text
          THEN ${currentUserId}::text || ':' || u."id"::text
        ELSE u."id"::text || ':' || ${currentUserId}::text
      END
    WHERE u."id" <> ${currentUserId}::uuid
      ${searchFilter}
    ${orderClause}
    LIMIT ${limit}
  `;

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    avatarUrl: row.avatarUrl,
    about: row.about,
    isOnline: row.showOnlineStatus && !row.hasBlockedMe ? isUserOnline(row.id) : false,
    lastSeenAt: row.showOnlineStatus && !row.hasBlockedMe ? row.lastSeenAt : null,
    existingConversationId: row.existingConversationId,
    isBlockedByMe: row.isBlockedByMe,
    hasBlockedMe: row.hasBlockedMe,
  }));
}

/**
 * View another user's public profile along with online status and block state.
 */
export async function getUserProfileById(viewerId: string, targetUserId: string) {
  const user = await prisma.user.findUnique({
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

  if (!user) {
    throw ApiError.notFound("User not found", "USER_NOT_FOUND");
  }

  const [blockedByMe, blockedMe] = await Promise.all([
    prisma.userBlock.findUnique({
      where: { blockerId_blockedId: { blockerId: viewerId, blockedId: targetUserId } },
    }),
    prisma.userBlock.findUnique({
      where: { blockerId_blockedId: { blockerId: targetUserId, blockedId: viewerId } },
    }),
  ]);

  const directKey = [viewerId, targetUserId].sort().join(":");
  const existingConv =
    viewerId !== targetUserId
      ? await prisma.conversation.findUnique({
          where: { directKey },
          select: { id: true },
        })
      : null;

  const allowPresence = user.showOnlineStatus && !blockedMe;

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    avatarUrl: user.avatarUrl,
    about: user.about,
    isOnline: allowPresence ? isUserOnline(user.id) : false,
    lastSeenAt: allowPresence ? user.lastSeenAt : null,
    isBlockedByMe: Boolean(blockedByMe),
    hasBlockedMe: Boolean(blockedMe),
    existingConversationId: existingConv?.id ?? null,
  };
}

/**
 * Block another user to prevent direct messages between the two accounts.
 */
export async function blockUser(blockerId: string, targetUserId: string): Promise<void> {
  if (blockerId === targetUserId) {
    throw ApiError.badRequest("You cannot block yourself", undefined, "INVALID_BLOCK_TARGET");
  }

  const target = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: { id: true },
  });

  if (!target) {
    throw ApiError.notFound("User not found", "USER_NOT_FOUND");
  }

  await prisma.userBlock.upsert({
    where: {
      blockerId_blockedId: {
        blockerId,
        blockedId: targetUserId,
      },
    },
    update: {},
    create: {
      blockerId,
      blockedId: targetUserId,
    },
  });
}

/**
 * Remove a user block.
 */
export async function unblockUser(blockerId: string, targetUserId: string): Promise<void> {
  await prisma.userBlock.deleteMany({
    where: {
      blockerId,
      blockedId: targetUserId,
    },
  });
}

/**
 * List all users blocked by the authenticated user.
 */
export async function listBlockedUsers(blockerId: string) {
  const blocks = await prisma.userBlock.findMany({
    where: { blockerId },
    orderBy: { createdAt: "desc" },
    include: {
      blocked: {
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          avatarUrl: true,
          about: true,
        },
      },
    },
  });

  return blocks.map((entry) => ({
    ...entry.blocked,
    blockedAt: entry.createdAt,
  }));
}
