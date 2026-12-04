import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import { socketConfig } from "../config/socket.config";
import { onSessionRevoked } from "../services/session.service";
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  SocketAuthData,
} from "../types/socket.types";
import { registerChatHandlers } from "./chat.socket";
import { getSessionSocketIds, registerPresenceHandlers } from "./presence.socket";
import { socketAuthMiddleware } from "./socket-auth";

type TypedIO = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketAuthData
>;

let ioInstance: TypedIO | null = null;
let unsubscribeSessionListener: (() => void) | null = null;

/**
 * Retrieve the active Socket.IO server instance when initialized.
 */
export function getIO(): TypedIO | null {
  return ioInstance;
}

/**
 * Initialize Socket.IO on the shared HTTP server with JWT + session authentication,
 * presence tracking, chat event handlers, and live session revocation support.
 */
export function initializeSocket(server: HttpServer): TypedIO {
  const io = new Server<
    ClientToServerEvents,
    ServerToClientEvents,
    Record<string, never>,
    SocketAuthData
  >(server, socketConfig);

  io.use((socket, next) => {
    void socketAuthMiddleware(socket, next);
  });

  io.on("connection", (socket) => {
    const { userId, sessionId } = socket.data;
    void socket.join(`user:${userId}`);
    void socket.join(`session:${sessionId}`);

    // Register synchronous listeners immediately so events emitted right after connect are never missed.
    registerChatHandlers(io, socket);
    registerPresenceHandlers(io, socket);
  });

  unsubscribeSessionListener?.();
  unsubscribeSessionListener = onSessionRevoked((sessionId, reason) => {
    io.to(`session:${sessionId}`).emit("session:revoked", { sessionId, reason });
    for (const socketId of getSessionSocketIds(sessionId)) {
      io.sockets.sockets.get(socketId)?.disconnect(true);
    }
  });

  ioInstance = io;
  return io;
}

/**
 * Gracefully shut down Socket.IO connections and listeners.
 */
export async function closeSocket(): Promise<void> {
  unsubscribeSessionListener?.();
  unsubscribeSessionListener = null;

  if (!ioInstance) {
    return;
  }

  const current = ioInstance;
  ioInstance = null;

  await new Promise<void>((resolve) => {
    current.close(() => resolve());
  });
}
