import type { Socket } from "socket.io";
import { verifySessionActive } from "../services/session.service";
import { verifyAccessToken } from "../services/token.service";
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  SocketAuthData,
} from "../types/socket.types";

type TypedSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketAuthData
>;

/**
 * Authenticate every Socket.IO handshake by validating the Bearer JWT access token
 * and verifying that its underlying PostgreSQL session is still active.
 */
export async function socketAuthMiddleware(
  socket: TypedSocket,
  next: (err?: Error) => void
): Promise<void> {
  try {
    const authToken =
      typeof socket.handshake.auth?.token === "string"
        ? socket.handshake.auth.token
        : undefined;

    const headerAuth = socket.handshake.headers.authorization;
    const bearerToken =
      typeof headerAuth === "string" && headerAuth.startsWith("Bearer ")
        ? headerAuth.slice(7).trim()
        : undefined;

    const token = authToken || bearerToken;
    if (!token) {
      next(new Error("Authentication required"));
      return;
    }

    const verified = verifyAccessToken(token);
    const active = await verifySessionActive(verified.sessionId, verified.userId);
    if (!active) {
      next(new Error("Session expired or revoked"));
      return;
    }

    socket.data.userId = verified.userId;
    socket.data.sessionId = verified.sessionId;
    next();
  } catch {
    next(new Error("Unauthorized"));
  }
}
