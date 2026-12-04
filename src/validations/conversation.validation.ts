import { z } from "zod";

export const createDirectConversationSchema = z.object({
  body: z.object({
    targetUserId: z.string().uuid("Valid targetUserId is required"),
  }),
});

export const listConversationsSchema = z.object({
  query: z.object({
    limit: z.coerce.number().int().min(1).max(50).optional().default(30),
    cursor: z.string().trim().optional(),
    q: z.string().trim().max(100).optional(),
    archived: z
      .enum(["true", "false"])
      .optional()
      .transform((val) => val === "true"),
  }),
});

export const conversationIdParamSchema = z.object({
  params: z.object({
    id: z.string().uuid("Invalid conversation ID"),
  }),
});

export const archiveConversationSchema = z.object({
  params: z.object({
    id: z.string().uuid("Invalid conversation ID"),
  }),
  body: z.object({
    archived: z.boolean().optional(),
  }),
});
