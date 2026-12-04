import { z } from "zod";

export const updateProfileSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2, "Name must be at least 2 characters").max(80).optional(),
    about: z.string().trim().max(200).nullable().optional(),
    avatarUrl: z
      .string()
      .trim()
      .max(500)
      .nullable()
      .optional(),
    phone: z
      .string()
      .trim()
      .min(6)
      .max(24)
      .regex(/^[+\d\s()-]+$/, "Invalid phone format")
      .nullable()
      .optional(),
    showOnlineStatus: z.boolean().optional(),
    readReceiptsEnabled: z.boolean().optional(),
    notificationsEnabled: z.boolean().optional(),
  }),
});

export const searchUsersSchema = z.object({
  query: z.object({
    q: z.string().trim().max(100).optional().default(""),
    limit: z.coerce.number().int().min(1).max(50).optional().default(25),
  }),
});

export const userIdParamSchema = z.object({
  params: z.object({
    id: z.string().uuid("Invalid user ID"),
  }),
});
