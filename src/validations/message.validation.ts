import { z } from "zod";

export const listMessagesSchema = z.object({
  params: z.object({
    id: z.string().uuid("Invalid conversation ID"),
  }),
  query: z.object({
    limit: z.coerce.number().int().min(1).max(100).optional().default(30),
    cursor: z.string().trim().optional(),
  }),
});

export const sendMessageSchema = z.object({
  params: z.object({
    id: z.string().uuid("Invalid conversation ID"),
  }),
  body: z.object({
    clientMessageId: z.string().trim().min(4).max(128).optional(),
    type: z.enum(["TEXT", "SYSTEM"]).optional().default("TEXT"),
    text: z.string().trim().min(1, "Message text cannot be empty").max(5000),
    replyToId: z.string().uuid("Invalid replyToId").optional(),
  }),
});

export const editMessageSchema = z.object({
  params: z.object({
    id: z.string().uuid("Invalid message ID"),
  }),
  body: z.object({
    text: z.string().trim().min(1, "Message text cannot be empty").max(5000),
  }),
});

export const messageIdParamSchema = z.object({
  params: z.object({
    id: z.string().uuid("Invalid message ID"),
  }),
});

export const pushTokenSchema = z.object({
  body: z.object({
    token: z.string().trim().min(10).max(512),
    platform: z.enum(["ANDROID", "IOS", "WEB"]).optional().default("ANDROID"),
  }),
});

export const deletePushTokenSchema = z.object({
  body: z.object({
    token: z.string().trim().min(10).max(512),
  }),
});
