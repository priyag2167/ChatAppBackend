import swaggerJsdoc from "swagger-jsdoc";
import { env } from "../config/env";

const swaggerDefinition = {
  openapi: "3.0.3",
  info: {
    title: "ChatApp API",
    version: "1.0.0",
    description:
      "WhatsApp-style real-time messaging API with JWT + rotating refresh tokens, PostgreSQL/Prisma, and Socket.IO.",
  },
  servers: [
    {
      url: `http://localhost:${env.port}/api/v1`,
      description: "Local development server",
    },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
      },
    },
  },
  security: [{ bearerAuth: [] }],
  paths: {
    "/health": {
      get: {
        tags: ["Health"],
        summary: "Health check",
        responses: { "200": { description: "Server is healthy" } },
      },
    },
    "/auth/register": {
      post: {
        tags: ["Auth"],
        summary: "Register a new user account",
        security: [],
        responses: { "201": { description: "Account created with access & refresh tokens" } },
      },
    },
    "/auth/login": {
      post: {
        tags: ["Auth"],
        summary: "Login with email or phone and password",
        security: [],
        responses: { "200": { description: "Login successful" } },
      },
    },
    "/auth/refresh": {
      post: {
        tags: ["Auth"],
        summary: "Rotate refresh token and issue new access token",
        security: [],
        responses: { "200": { description: "Token pair rotated" } },
      },
    },
    "/auth/logout": {
      post: {
        tags: ["Auth"],
        summary: "Revoke current device session",
        responses: { "200": { description: "Logged out" } },
      },
    },
    "/auth/logout-all": {
      post: {
        tags: ["Auth"],
        summary: "Revoke all active sessions for current user",
        responses: { "200": { description: "All sessions revoked" } },
      },
    },
    "/auth/forgot-password": {
      post: {
        tags: ["Auth"],
        summary: "Request a password reset token",
        security: [],
        responses: { "200": { description: "Reset request processed" } },
      },
    },
    "/auth/reset-password": {
      post: {
        tags: ["Auth"],
        summary: "Reset password using reset token",
        security: [],
        responses: { "200": { description: "Password reset" } },
      },
    },
    "/users/me": {
      get: {
        tags: ["Users"],
        summary: "Get current authenticated user profile",
        responses: { "200": { description: "Current user profile" } },
      },
      patch: {
        tags: ["Users"],
        summary: "Update current user profile and privacy settings",
        responses: { "200": { description: "Profile updated" } },
      },
    },
    "/users/search": {
      get: {
        tags: ["Users"],
        summary: "Search registered users by name, email, or phone",
        responses: { "200": { description: "Matching users" } },
      },
    },
    "/users/blocked": {
      get: {
        tags: ["Users"],
        summary: "List users blocked by current user",
        responses: { "200": { description: "Blocked users" } },
      },
    },
    "/users/{id}": {
      get: {
        tags: ["Users"],
        summary: "View another user's public profile",
        responses: { "200": { description: "User profile" } },
      },
    },
    "/users/{id}/block": {
      post: {
        tags: ["Users"],
        summary: "Block a user",
        responses: { "200": { description: "User blocked" } },
      },
      delete: {
        tags: ["Users"],
        summary: "Unblock a user",
        responses: { "200": { description: "User unblocked" } },
      },
    },
    "/conversations/direct": {
      post: {
        tags: ["Conversations"],
        summary: "Create or open a one-to-one direct conversation",
        responses: { "200": { description: "Conversation returned" } },
      },
    },
    "/conversations": {
      get: {
        tags: ["Conversations"],
        summary: "List user conversations with unread counts and latest message",
        responses: { "200": { description: "Conversation list" } },
      },
    },
    "/conversations/{id}": {
      get: {
        tags: ["Conversations"],
        summary: "Get conversation details",
        responses: { "200": { description: "Conversation details" } },
      },
    },
    "/conversations/{id}/messages": {
      get: {
        tags: ["Messages"],
        summary: "Get cursor-paginated message history",
        responses: { "200": { description: "Message list" } },
      },
      post: {
        tags: ["Messages"],
        summary: "Send a message via REST",
        responses: { "201": { description: "Message sent" } },
      },
    },
    "/conversations/{id}/read": {
      post: {
        tags: ["Messages"],
        summary: "Mark conversation messages as read",
        responses: { "200": { description: "Marked as read" } },
      },
    },
    "/conversations/{id}/archive": {
      patch: {
        tags: ["Conversations"],
        summary: "Archive or unarchive a conversation",
        responses: { "200": { description: "Archive state updated" } },
      },
    },
    "/messages/{id}": {
      patch: {
        tags: ["Messages"],
        summary: "Edit an owned message",
        responses: { "200": { description: "Message edited" } },
      },
      delete: {
        tags: ["Messages"],
        summary: "Delete an owned message",
        responses: { "200": { description: "Message deleted" } },
      },
    },
    "/messages/{id}/read": {
      post: {
        tags: ["Messages"],
        summary: "Mark a specific message as read",
        responses: { "200": { description: "Message marked as read" } },
      },
    },
    "/sessions": {
      get: {
        tags: ["Sessions"],
        summary: "List active device sessions",
        responses: { "200": { description: "Active sessions" } },
      },
    },
    "/sessions/{id}": {
      delete: {
        tags: ["Sessions"],
        summary: "Revoke a specific device session",
        responses: { "200": { description: "Session revoked" } },
      },
    },
    "/push-tokens": {
      post: {
        tags: ["Notifications"],
        summary: "Register FCM push token",
        responses: { "201": { description: "Token registered" } },
      },
      delete: {
        tags: ["Notifications"],
        summary: "Remove FCM push token",
        responses: { "200": { description: "Token removed" } },
      },
    },
  },
};

export const swaggerSpec = swaggerJsdoc({
  definition: swaggerDefinition,
  apis: [],
});
