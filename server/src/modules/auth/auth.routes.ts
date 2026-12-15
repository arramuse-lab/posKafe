import { Router } from "express";
import { RowDataPacket } from "mysql2/promise";
import { z } from "zod";
import { execSql, getPool, queryOne, queryRows, withTransaction } from "../../config/db.js";
import { env } from "../../config/env.js";
import {
  authenticateSession,
  clearSessionCookie,
  requirePermission,
  setSessionCookie
} from "../../middleware/auth.js";
import {
  clearFailedLogins,
  loginRateLimitMiddleware,
  recordFailedLogin
} from "../../middleware/rateLimit.js";
import { hashPassword, randomTokenHex, sha256Hex, verifyPassword } from "../../utils/crypto.js";
import { conflict, notFound, unauthorized } from "../../utils/errors.js";
import { addHoursUtcSql, nowUtcSql } from "../../utils/time.js";
import { parseBody } from "../../utils/validation.js";
import { writeAuditLog } from "../audit/audit.service.js";

export const authRouter = Router();

const loginSchema = z.object({
  username: z.string().min(1, "Nama pengguna wajib diisi").max(64),
  password: z.string().min(1, "Kata sandi wajib diisi").max(200)
});

authRouter.post("/auth/login", loginRateLimitMiddleware, async (req, res, next) => {
  try {
    const body = parseBody(loginSchema, req.body);
    const pool = getPool();
    const userRow = await queryOne<RowDataPacket>(
      pool,
      `SELECT id, username, full_name, email, password_hash, is_active
       FROM users WHERE username = ?`,
      [body.username.trim()]
    );

    if (!userRow || !userRow.is_active) {
      recordFailedLogin(req.clientIp, body.username);
      throw unauthorized("Nama pengguna atau kata sandi salah", "INVALID_CREDENTIALS");
    }

    const valid = await verifyPassword(String(userRow.password_hash), body.password);
    if (!valid) {
      recordFailedLogin(req.clientIp, body.username);
      throw unauthorized("Nama pengguna atau kata sandi salah", "INVALID_CREDENTIALS");
    }

    clearFailedLogins(req.clientIp, body.username);

    const rawToken = randomTokenHex(32);
    const tokenHash = sha256Hex(rawToken);
    const csrfToken = randomTokenHex(32);
    const nowSql = nowUtcSql();
    const expiresAt = addHoursUtcSql(env.sessionTtlHours);

    const result = await withTransaction(async (conn) => {
      const ins = await execSql(
        conn,
        `INSERT INTO sessions (user_id, token_hash, csrf_token, expires_at, last_seen_at, client_ip, user_agent)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          userRow.id,
          tokenHash,
          csrfToken,
          expiresAt,
          nowSql,
          req.clientIp,
          (req.header("User-Agent") || "").slice(0, 255)
        ]
      );
      await execSql(conn, `UPDATE users SET last_login_at = ? WHERE id = ?`, [nowSql, userRow.id]);

      const roles = await queryRows<RowDataPacket>(
        conn,
        `SELECT r.code, r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?`,
        [userRow.id]
      );
      const perms = await queryRows<RowDataPacket>(
        conn,
        `SELECT DISTINCT p.code FROM user_roles ur
         JOIN role_permissions rp ON rp.role_id = ur.role_id
         JOIN permissions p ON p.id = rp.permission_id
         WHERE ur.user_id = ?`,
        [userRow.id]
      );

      await writeAuditLog(conn, {
        actorId: String(userRow.id),
        action: "AUTH_LOGIN",
        entityType: "sessions",
        entityId: String(ins.insertId),
        requestId: req.requestId,
        after: { username: userRow.username },
        clientIp: req.clientIp
      });

      return {
        user: {
          id: String(userRow.id),
          username: String(userRow.username),
          full_name: String(userRow.full_name),
          email: userRow.email ? String(userRow.email) : null,
          roles: roles.map((r) => String(r.code)),
          role_names: roles.map((r) => String(r.name)),
          permissions: perms.map((p) => String(p.code))
        },
        csrf_token: csrfToken
      };
    });

    setSessionCookie(res, rawToken);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.post("/auth/logout", authenticateSession, async (req, res, next) => {
  try {
    await withTransaction(async (conn) => {
      await execSql(conn, `UPDATE sessions SET revoked_at = ? WHERE id = ?`, [
        nowUtcSql(),
        req.user!.sessionId
      ]);
      await writeAuditLog(conn, {
        actorId: req.user!.id,
        action: "AUTH_LOGOUT",
        entityType: "sessions",
        entityId: req.user!.sessionId,
        requestId: req.requestId,
        clientIp: req.clientIp
      });
    });
    clearSessionCookie(res);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

authRouter.get("/auth/me", authenticateSession, async (req, res) => {
  res.json({
    user: {
      id: req.user!.id,
      username: req.user!.username,
      full_name: req.user!.fullName,
      email: req.user!.email,
      roles: req.user!.roles,
      permissions: [...req.user!.permissions]
    },
    csrf_token: req.user!.csrfToken
  });
});

// Users, Roles, Permissions Management
authRouter.get("/users", authenticateSession, requirePermission("users.view"), async (_req, res, next) => {
  try {
    const pool = getPool();
    const users = await queryRows<RowDataPacket>(
      pool,
      `SELECT u.id, u.full_name, u.username, u.email, u.is_active, u.last_login_at, u.created_at, u.row_version
       FROM users u ORDER BY u.id ASC`
    );
    const userRoles = await queryRows<RowDataPacket>(
      pool,
      `SELECT ur.user_id, r.id AS role_id, r.code, r.name
       FROM user_roles ur JOIN roles r ON r.id = ur.role_id`
    );
    const byUser = new Map<string, Array<{ id: string; code: string; name: string }>>();
    for (const ur of userRoles) {
      const uid = String(ur.user_id);
      if (!byUser.has(uid)) byUser.set(uid, []);
      byUser.get(uid)!.push({ id: String(ur.role_id), code: String(ur.code), name: String(ur.name) });
    }
    res.json({
      data: users.map((u) => ({
        ...u,
        id: String(u.id),
        is_active: Boolean(u.is_active),
        roles: byUser.get(String(u.id)) ?? []
      }))
    });
  } catch (err) {
    next(err);
  }
});

const createUserSchema = z.object({
  full_name: z.string().min(2).max(150),
  username: z.string().min(3).max(64).regex(/^[a-zA-Z0-9._-]+$/),
  email: z.string().email().optional().nullable(),
  password: z.string().min(8).max(200),
  role_ids: z.array(z.string().min(1)).min(1)
});

authRouter.post("/users", authenticateSession, requirePermission("users.manage"), async (req, res, next) => {
  try {
    const body = parseBody(createUserSchema, req.body);
    const passwordHash = await hashPassword(body.password);

    const created = await withTransaction(async (conn) => {
      const existing = await queryOne<RowDataPacket>(conn, `SELECT id FROM users WHERE username = ?`, [
        body.username
      ]);
      if (existing) throw conflict("Username sudah digunakan", "USERNAME_EXISTS");

      const ins = await execSql(
        conn,
        `INSERT INTO users (full_name, username, email, password_hash, is_active) VALUES (?, ?, ?, ?, 1)`,
        [body.full_name.trim(), body.username.trim(), body.email ?? null, passwordHash]
      );
      const userId = String(ins.insertId);
      for (const rId of body.role_ids) {
        await execSql(conn, `INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)`, [userId, rId]);
      }

      await writeAuditLog(conn, {
        actorId: req.user!.id,
        action: "USER_CREATED",
        entityType: "users",
        entityId: userId,
        requestId: req.requestId,
        after: { username: body.username, full_name: body.full_name, role_ids: body.role_ids },
        clientIp: req.clientIp
      });

      return { id: userId, username: body.username, full_name: body.full_name };
    });

    res.status(201).json({ data: created });
  } catch (err) {
    next(err);
  }
});

const updateUserRolesSchema = z.object({
  role_ids: z.array(z.string().min(1)).min(1),
  is_active: z.boolean().optional(),
  reason: z.string().min(3).max(300)
});

authRouter.put("/users/:id/roles", authenticateSession, requirePermission("users.manage"), async (req, res, next) => {
  try {
    const body = parseBody(updateUserRolesSchema, req.body);
    const targetUserId = req.params.id;

    await withTransaction(async (conn) => {
      const target = await queryOne<RowDataPacket>(conn, `SELECT * FROM users WHERE id = ? FOR UPDATE`, [
        targetUserId
      ]);
      if (!target) throw notFound("Pengguna tidak ditemukan");

      const beforeRoles = await queryRows<RowDataPacket>(
        conn,
        `SELECT role_id FROM user_roles WHERE user_id = ?`,
        [targetUserId]
      );
      const beforeIds = beforeRoles.map((r) => String(r.role_id));

      await execSql(conn, `DELETE FROM user_roles WHERE user_id = ?`, [targetUserId]);
      for (const rId of body.role_ids) {
        await execSql(conn, `INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)`, [targetUserId, rId]);
      }
      if (body.is_active !== undefined) {
        await execSql(
          conn,
          `UPDATE users SET is_active = ?, row_version = row_version + 1 WHERE id = ?`,
          [body.is_active ? 1 : 0, targetUserId]
        );
        if (!body.is_active) {
          await execSql(conn, `UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`, [
            nowUtcSql(),
            targetUserId
          ]);
        }
      }

      await writeAuditLog(conn, {
        actorId: req.user!.id,
        action: "USER_ROLES_UPDATED",
        entityType: "users",
        entityId: targetUserId,
        requestId: req.requestId,
        before: { role_ids: beforeIds, is_active: Boolean(target.is_active) },
        after: { role_ids: body.role_ids, is_active: body.is_active ?? Boolean(target.is_active), reason: body.reason },
        clientIp: req.clientIp
      });
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

authRouter.get("/roles", authenticateSession, requirePermission("users.view"), async (_req, res, next) => {
  try {
    const pool = getPool();
    const roles = await queryRows<RowDataPacket>(pool, `SELECT id, code, name, description FROM roles ORDER BY id ASC`);
    const rp = await queryRows<RowDataPacket>(
      pool,
      `SELECT rp.role_id, p.id AS permission_id, p.code, p.name
       FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id`
    );
    const byRole = new Map<string, Array<{ id: string; code: string; name: string }>>();
    for (const row of rp) {
      const rid = String(row.role_id);
      if (!byRole.has(rid)) byRole.set(rid, []);
      byRole.get(rid)!.push({ id: String(row.permission_id), code: String(row.code), name: String(row.name) });
    }
    res.json({
      data: roles.map((r) => ({
        ...r,
        id: String(r.id),
        permissions: byRole.get(String(r.id)) ?? []
      }))
    });
  } catch (err) {
    next(err);
  }
});

authRouter.get("/permissions", authenticateSession, requirePermission("users.view"), async (_req, res, next) => {
  try {
    const rows = await queryRows<RowDataPacket>(
      getPool(),
      `SELECT id, code, name, description FROM permissions ORDER BY code ASC`
    );
    res.json({ data: rows.map((r) => ({ ...r, id: String(r.id) })) });
  } catch (err) {
    next(err);
  }
});

const rolePermUpdateSchema = z.object({
  permission_ids: z.array(z.string().min(1)),
  reason: z.string().min(3).max(300)
});

authRouter.put("/roles/:id/permissions", authenticateSession, requirePermission("users.manage"), async (req, res, next) => {
  try {
    const body = parseBody(rolePermUpdateSchema, req.body);
    const roleId = req.params.id;
    await withTransaction(async (conn) => {
      const role = await queryOne<RowDataPacket>(conn, `SELECT * FROM roles WHERE id = ? FOR UPDATE`, [roleId]);
      if (!role) throw notFound("Peran tidak ditemukan");

      const before = await queryRows<RowDataPacket>(
        conn,
        `SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ?`,
        [roleId]
      );
      await execSql(conn, `DELETE FROM role_permissions WHERE role_id = ?`, [roleId]);
      for (const pid of body.permission_ids) {
        await execSql(conn, `INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?)`, [roleId, pid]);
      }
      const after = await queryRows<RowDataPacket>(
        conn,
        `SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ?`,
        [roleId]
      );

      await writeAuditLog(conn, {
        actorId: req.user!.id,
        action: "ROLE_PERMISSIONS_UPDATED",
        entityType: "roles",
        entityId: roleId,
        requestId: req.requestId,
        before: { permissions: before.map((b) => b.code) },
        after: { permissions: after.map((a) => a.code), reason: body.reason },
        clientIp: req.clientIp
      });
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
