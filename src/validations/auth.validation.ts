import { z } from "zod";

const platformEnum = z.enum(["ANDROID", "IOS", "WEB"]);

export const registerSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2, "Name must be at least 2 characters").max(80),
    email: z.string().trim().email("Valid email is required").max(255).optional(),
    phone: z
      .string()
      .trim()
      .min(6, "Phone number is too short")
      .max(24)
      .regex(/^[+\d\s()-]+$/, "Invalid phone format")
      .optional(),
    password: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .max(128),
    deviceId: z.string().trim().max(128).optional(),
    deviceName: z.string().trim().max(120).optional(),
    platform: platformEnum.optional().default("ANDROID"),
  }).refine((data) => Boolean(data.email || data.phone), {
    message: "Either email or phone number is required",
    path: ["email"],
  }),
});

export const loginSchema = z.object({
  body: z.object({
    identifier: z.string().trim().min(3).max(255).optional(),
    email: z.string().trim().email().max(255).optional(),
    phone: z.string().trim().min(6).max(24).optional(),
    password: z.string().min(1, "Password is required").max(128),
    deviceId: z.string().trim().max(128).optional(),
    deviceName: z.string().trim().max(120).optional(),
    platform: platformEnum.optional().default("ANDROID"),
  }).refine((data) => Boolean(data.identifier || data.email || data.phone), {
    message: "Email or phone number is required",
    path: ["identifier"],
  }),
});

export const refreshTokenSchema = z.object({
  body: z.object({
    refreshToken: z.string().trim().min(16, "Invalid refresh token"),
  }),
});

export const forgotPasswordSchema = z.object({
  body: z.object({
    email: z.string().trim().email("Valid email is required").max(255),
  }),
});

export const resetPasswordSchema = z.object({
  body: z.object({
    email: z.string().trim().email("Valid email is required").max(255),
    token: z.string().trim().min(6, "Reset token is required"),
    newPassword: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .max(128),
  }),
});
