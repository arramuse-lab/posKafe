export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function forbidden(message = "Anda tidak memiliki izin untuk aksi ini", code = "FORBIDDEN"): AppError {
  return new AppError(403, code, message);
}

export function unauthorized(message = "Sesi tidak valid atau telah berakhir", code = "UNAUTHORIZED"): AppError {
  return new AppError(401, code, message);
}

export function notFound(message = "Data tidak ditemukan", code = "NOT_FOUND"): AppError {
  return new AppError(404, code, message);
}

export function conflict(message: string, code = "CONFLICT", details?: unknown): AppError {
  return new AppError(409, code, message, details);
}

export function unprocessable(message: string, code = "BUSINESS_RULE_VIOLATION", details?: unknown): AppError {
  return new AppError(422, code, message, details);
}
