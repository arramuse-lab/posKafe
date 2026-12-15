import crypto from "node:crypto";
import { NextFunction, Request, Response } from "express";
import { AppError } from "../utils/errors.js";

export interface AuthUser {
  id: string;
  employeeCode: string | null;
  username: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  jobTitle: string | null;
  department: string | null;
  workSchedule: string | null;
  employmentStatus: string;
  hireDate: string | null;
  address: string | null;
  dutySummary: string | null;
  notes: string | null;
  isActive: boolean;
  rowVersion: number;
  roles: string[];
  roleDetails: Array<{ id: string; code: string; name: string; description: string | null }>;
  permissions: Set<string>;
  sessionId: string;
  csrfToken: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      requestId: string;
      clientIp: string;
      user?: AuthUser;
    }
  }
}

export function requestContextMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incomingId = req.header("X-Request-Id");
  req.requestId = incomingId && incomingId.length <= 64 ? incomingId : crypto.randomUUID();
  req.clientIp =
    (req.ip || req.socket.remoteAddress || "unknown").replace(/^::ffff:/, "").slice(0, 64);
  res.setHeader("X-Request-Id", req.requestId);
  next();
}

export function errorHandlerMiddleware(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const requestId = req.requestId || crypto.randomUUID();

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        details: err.details ?? undefined,
        request_id: requestId
      }
    });
    return;
  }

  // Handle MySQL duplicate / constraint errors gracefully
  if (err && typeof err === "object" && "errno" in err) {
    const dbErr = err as { errno?: number; code?: string; sqlMessage?: string };
    if (dbErr.errno === 1062) {
      res.status(409).json({
        error: {
          code: "DUPLICATE_CONFLICT",
          message: "Data konflik atau sudah ada di sistem (duplikat unik).",
          request_id: requestId
        }
      });
      return;
    }
    if (dbErr.errno === 3819) {
      res.status(422).json({
        error: {
          code: "CONSTRAINT_VIOLATION",
          message: "Aturan integritas data tidak terpenuhi.",
          request_id: requestId
        }
      });
      return;
    }
  }

  console.error(`[error] request_id=${requestId} path=${req.method} ${req.originalUrl}`, err);
  res.status(500).json({
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "Terjadi kesalahan internal server. Silakan periksa status transaksi sebelum mengulangi.",
      request_id: requestId
    }
  });
}
