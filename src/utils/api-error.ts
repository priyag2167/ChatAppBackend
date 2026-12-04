export interface ErrorDetail {
  field?: string;
  message: string;
}

/**
 * Structured HTTP error carrying status code, machine-readable error code, and validation details.
 */
export class ApiError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: ErrorDetail[];

  constructor(
    statusCode: number,
    message: string,
    code = "API_ERROR",
    details?: ErrorDetail[]
  ) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, ApiError.prototype);
  }

  static badRequest(message: string, details?: ErrorDetail[], code = "BAD_REQUEST"): ApiError {
    return new ApiError(400, message, code, details);
  }

  static unauthorized(message = "Authentication required", code = "UNAUTHORIZED"): ApiError {
    return new ApiError(401, message, code);
  }

  static forbidden(message = "Access denied", code = "FORBIDDEN"): ApiError {
    return new ApiError(403, message, code);
  }

  static notFound(message = "Resource not found", code = "NOT_FOUND"): ApiError {
    return new ApiError(404, message, code);
  }

  static conflict(message: string, code = "CONFLICT"): ApiError {
    return new ApiError(409, message, code);
  }

  static tooManyRequests(message = "Too many requests", code = "RATE_LIMITED"): ApiError {
    return new ApiError(429, message, code);
  }
}
