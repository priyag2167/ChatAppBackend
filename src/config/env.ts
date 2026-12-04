import "dotenv/config";

function parseDays(value: string | undefined, fallbackDays: number): number {
  if (!value) {
    return fallbackDays;
  }
  const match = value.trim().match(/^(\d+)d?$/i);
  if (!match) {
    return fallbackDays;
  }
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallbackDays;
}

function requireEnv(name: string, fallbackValue?: string): string {
  const value = process.env[name] ?? fallbackValue;
  if (!value || value.trim().length === 0) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value.trim();
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  isProduction: process.env.NODE_ENV === "production",
  isTest: process.env.NODE_ENV === "test",
  port: Number(process.env.PORT || 3001),
  databaseUrl: requireEnv("DATABASE_URL"),
  jwtAccessSecret: requireEnv("JWT_ACCESS_SECRET", process.env.JWT_SECRET),
  jwtAccessIssuer: process.env.JWT_ACCESS_ISSUER?.trim() || "chat-api",
  jwtAccessAudience: process.env.JWT_ACCESS_AUDIENCE?.trim() || "chat-mobile",
  jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN?.trim() || "15m",
  refreshTokenTtlDays: parseDays(process.env.JWT_REFRESH_EXPIRES_IN, 30),
  sessionMaxLifetimeDays: Number(process.env.SESSION_MAX_LIFETIME_DAYS || 90),
  clientOrigins: (process.env.CLIENT_ORIGIN ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
};
