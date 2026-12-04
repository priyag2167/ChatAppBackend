import type { CorsOptions } from "cors";
import { env } from "./env";

const DEFAULT_DEV_ORIGINS = [
  "http://localhost:8081",
  "http://127.0.0.1:8081",
  "http://localhost:3000",
  "http://localhost:3001",
];

const PRIVATE_LAN_ORIGIN_REGEX =
  /^https?:\/\/(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+)(:\d+)?$/i;

/**
 * Resolve allowed origins while allowing React Native native HTTP/Socket clients
 * (which typically omit the browser Origin header) and local LAN origins in development.
 */
export function isOriginAllowed(origin: string | undefined): boolean {
  if (!origin) {
    return true;
  }

  if (!env.isProduction && PRIVATE_LAN_ORIGIN_REGEX.test(origin)) {
    return true;
  }

  const allowed = env.clientOrigins.length > 0 ? [...env.clientOrigins] : [...DEFAULT_DEV_ORIGINS];
  if (process.env.RENDER_EXTERNAL_URL) {
    allowed.push(process.env.RENDER_EXTERNAL_URL.trim());
  }
  if (allowed.includes("*")) {
    return true;
  }

  return allowed.includes(origin);
}

export const corsOptions: CorsOptions = {
  origin(origin, callback) {
    if (isOriginAllowed(origin)) {
      callback(null, true);
      return;
    }
    callback(new Error(`Origin ${origin} not allowed by CORS`));
  },
  credentials: true,
  methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Device-Id"],
};
