import type { ServerOptions } from "socket.io";
import { isOriginAllowed } from "./cors";

export const socketConfig: Partial<ServerOptions> = {
  cors: {
    origin(origin, callback) {
      if (isOriginAllowed(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error(`Socket origin ${origin} not allowed`), false);
    },
    credentials: true,
    methods: ["GET", "POST"],
  },
  pingTimeout: 20000,
  pingInterval: 25000,
  transports: ["websocket", "polling"],
};
