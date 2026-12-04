import type { NextFunction, Request, Response } from "express";
import type { ZodTypeAny } from "zod";

/**
 * Validate request body, query, and params against a Zod schema.
 * Stores parsed output in `req.validated` (avoiding direct assignment to Express 5's read-only req.query getter).
 */
export function validate(schema: ZodTypeAny) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const result = await schema.safeParseAsync({
      body: req.body,
      query: req.query,
      params: req.params,
    });

    if (!result.success) {
      next(result.error);
      return;
    }

    const parsed = result.data as {
      body?: Record<string, unknown>;
      query?: Record<string, unknown>;
      params?: Record<string, unknown>;
    };

    if (parsed.body !== undefined) {
      req.body = parsed.body;
    }

    req.validated = parsed;
    next();
  };
}
