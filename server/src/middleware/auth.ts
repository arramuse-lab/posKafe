import { NextFunction, Request, Response } from "express";
import { RowDataPacket } from "mysql2/promise";
import { execSql, getPool, queryOne, queryRows } from "../config/db.js";
import { env } from "../config/env.js";
import { sha256Hex } from "../utils/crypto.js";
import { forbidden, unauthorized } from "../utils/errors.js";
import { nowUtcSql } from "../utils/time.js";

export const SESSION_COOKIE_NAME = "omon_sid";

export function setSessionCookie(res: Response, rawToken: string): void {
  res.cookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: "lax",
    path: "/",
    maxAge: env.sessionTtlHours * 3600 * 1000
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: "lax",
    path: "/"
  });
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export async function authenticateSession(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    if (!rawToken) {
      return next(unauthorized());
    }

    const tokenHash = sha256Hex(rawToken);
    const pool = getPool();
    const sessionRow = await queryOne<RowDataPacket>(
      pool,
      `SELECT s.id AS session_id, s.user_id, s.csrf_token, s.expires_at, s.revoked_at,
              u.username, u.full_name, u.email, u.is_active
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`,
      [tokenHash]
    );

    if (!sessionRow || sessionRow.revoked_at || !sessionRow.is_active) {
      return next(unauthorized("Sesi tidak valid atau telah dicabut"));
    }

    const nowSql = nowUtcSql();
    if (String(sessionRow.expires_at) <= nowSql) {
      return next(unauthorized("Sesi telah kedaluwarsa. Silakan masuk kembali."));
    }

    // Verify CSRF token on state-changing requests
    if (MUTATING_METHODS.has(req.method.toUpperCase())) {
      const incomingCsrf = req.header("X-CSRF-Token");
      if (!incomingCsrf || incomingCsrf !== String(sessionRow.csrf_token)) {
        return next(forbidden("Token CSRF tidak valid atau hilang", "CSRF_INVALID"));
      }
    }

    const roleRows = await queryRows<RowDataPacket>(
      pool,
      `SELECT r.code
       FROM user_roles ur
       JOIN roles r ON r.id = ur.role_id
       WHERE ur.user_id = ?`,
      [sessionRow.user_id]
    );

    const permRows = await queryRows<RowDataPacket>(
      pool,
      `SELECT DISTINCT p.code
       FROM user_roles ur
       JOIN role_permissions rp ON rp.role_id = ur.role_id
       JOIN permissions p ON p.id = rp.permission_id
       WHERE ur.user_id = ?`,
      [sessionRow.user_id]
    );

    req.user = {
      id: String(sessionRow.user_id),
      username: String(sessionRow.username),
      fullName: String(sessionRow.full_name),
      email: sessionRow.email ? String(sessionRow.email) : null,
      roles: roleRows.map((r) => String(r.code)),
      permissions: new Set(permRows.map((p) => String(p.code))),
      sessionId: String(sessionRow.session_id),
      csrfToken: String(sessionRow.csrf_token)
    };

    // Non-blocking touch last_seen_at
    execSql(pool, `UPDATE sessions SET last_seen_at = ? WHERE id = ?`, [nowSql, sessionRow.session_id]).catch(
      () => {}
    );

    next();
  } catch (err) {
    next(err);
  }
}

export function requirePermission(permissionCode: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(unauthorized());
    }
    if (!req.user.permissions.has(permissionCode)) {
      return next(
        forbidden(`Akses ditolak: izin '${permissionCode}' diperlukan untuk tindakan ini.`)
      );
    }
    next();
  };
}

export function requireAnyPermission(permissionCodes: string[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(unauthorized());
    }
    const ok = permissionCodes.some((c) => req.user!.permissions.has(c));
    if (!ok) {
      return next(
        forbidden(
          `Akses ditolak: salah satu izin (${permissionCodes.join(", ")}) diperlukan.`
        )
      );
    }
    next();
  };
}
