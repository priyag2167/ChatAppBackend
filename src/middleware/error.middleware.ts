import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { env } from "../config/env";
import { ApiError } from "../utils/api-error";

interface PrismaLikeError {
  code?: string;
  meta?: { target?: string[] | string };
}

function isPrismaKnownError(error: unknown): error is PrismaLikeError {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof (error as PrismaLikeError).code === "string"
  );
}

/**
 * Fallback 404 middleware for unmatched routes.
 */
export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(ApiError.notFound(`Route ${req.method} ${req.originalUrl} not found`, "ROUTE_NOT_FOUND"));
}

/**
 * Centralized Express error handler translating domain, validation, and database errors
 * into consistent JSON responses.
 */
export function errorMiddleware(
  error: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (error instanceof ApiError) {
    res.status(error.statusCode).json({
      success: false,
      code: error.code,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    });
    return;
  }

  if (error instanceof ZodError) {
    const details = error.issues.map((issue) => ({
      field: issue.path.filter((part) => part !== "body" && part !== "query" && part !== "params").join("."),
      message: issue.message,
    }));
    res.status(400).json({
      success: false,
      code: "VALIDATION_ERROR",
      message: details[0]?.message || "Invalid request payload",
      details,
    });
    return;
  }

  if (isPrismaKnownError(error)) {
    if (error.code === "P2002") {
      res.status(409).json({
        success: false,
        code: "UNIQUE_CONSTRAINT_VIOLATION",
        message: "A record with this unique value already exists",
      });
      return;
    }
    if (error.code === "P2025") {
      res.status(404).json({
        success: false,
        code: "RECORD_NOT_FOUND",
        message: "Requested resource was not found",
      });
      return;
    }
  }

  const message =
    error instanceof Error && !env.isProduction ? error.message : "Internal server error";

  if (!env.isTest) {
    console.error("Unhandled backend error:", error);
  }

  res.status(500).json({
    success: false,
    code: "INTERNAL_ERROR",
    message,
  });
}
