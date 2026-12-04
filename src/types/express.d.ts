export interface AuthContext {
  userId: string;
  sessionId: string;
  jti?: string;
}

export interface ValidatedRequestData {
  body?: Record<string, unknown>;
  query?: Record<string, unknown>;
  params?: Record<string, unknown>;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
      validated?: ValidatedRequestData;
    }
  }
}

export {};
