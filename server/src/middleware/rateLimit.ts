import { NextFunction, Request, Response } from "express";
import { AppError } from "../utils/errors.js";

interface AttemptRecord {
  count: number;
  resetAt: number;
}

const loginBuckets = new Map<string, AttemptRecord>();

const WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const MAX_ATTEMPTS = 15;

export function loginRateLimitMiddleware(req: Request, _res: Response, next: NextFunction): void {
  const username = typeof req.body?.username === "string" ? req.body.username.trim().toLowerCase() : "";
  const key = `${req.clientIp}:${username}`;
  const now = Date.now();
  const entry = loginBuckets.get(key);

  if (entry && entry.resetAt > now && entry.count >= MAX_ATTEMPTS) {
    next(
      new AppError(
        429,
        "TOO_MANY_LOGIN_ATTEMPTS",
        "Terlalu banyak percobaan masuk gagal. Silakan tunggu beberapa menit sebelum mencoba lagi."
      )
    );
    return;
  }

  next();
}

export function recordFailedLogin(ip: string, username: string): void {
  const key = `${ip}:${username.trim().toLowerCase()}`;
  const now = Date.now();
  const entry = loginBuckets.get(key);
  if (!entry || entry.resetAt <= now) {
    loginBuckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

export function clearFailedLogins(ip: string, username: string): void {
  const key = `${ip}:${username.trim().toLowerCase()}`;
  loginBuckets.delete(key);
}
