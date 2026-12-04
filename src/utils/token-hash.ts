import { createHash, randomBytes } from "node:crypto";

/**
 * Generate a high-entropy opaque refresh token (32 random bytes encoded as base64url).
 * Never log or persist the raw token.
 */
export function generateRefreshToken(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * Derive a deterministic SHA-256 hex digest of an opaque token for database storage.
 */
export function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}
