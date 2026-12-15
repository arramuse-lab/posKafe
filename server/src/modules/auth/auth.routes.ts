import { Router } from "express";
import { PoolConnection, RowDataPacket } from "mysql2/promise";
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
import { conflict, forbidden, notFound, unauthorized, unprocessable } from "../../utils/errors.js";
import { addHoursUtcSql, nowUtcSql } from "../../utils/time.js";
import { parseBody } from "../../utils/validation.js";
import { writeAuditLog } from "../audit/audit.service.js";

export const authRouter = Router();

const EMPLOYMENT_STATUSES = ["TETAP", "KONTRAK", "PARUH_WAKTU", "MAGANG"] as const;

const optionalTrimmedString = (max: number) =>
  z.preprocess(
    (val) => {
      if (val === undefined) return undefined;
      if (val === null) return null;
      const s = String(val).trim();
      return s === "" ? null : s;
    },
    z.string().max(max).nullable().optional()
  );

const optionalEmail = z.preprocess(
  (val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    const s = String(val).trim();
    return s === "" ? null : s;
  },
  z.string().email("Format email tidak valid").max(191).nullable().optional()
);

const optionalHireDate = z.preprocess(
  (val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    const s = String(val).trim();
    return s === "" ? null : s;
  },
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal bergabung harus YYYY-MM-DD")
    .nullable()
    .optional()
);

const optionalPassword = z.preprocess(
  (val) => {
    if (val === undefined || val === null) return undefined;
    const s = String(val);
    return s.trim() === "" ? undefined : s;
  },
  z.string().min(8, "Kata sandi minimal 8 karakter").max(200).optional()
);

const USER_SELECT_COLUMNS = `
  u.id, u.employee_code, u.full_name, u.username, u.email, u.phone,
  u.job_title, u.department, u.work_schedule, u.employment_status,
  DATE_FORMAT(u.hire_date, '%Y-%m-%d') AS hire_date,
  u.address, u.duty_summary, u.notes,
  u.is_active, u.last_login_at, u.created_at, u.updated_at, u.row_version
`;

interface UserRoleBadge {
  id: string;
  code: string;
  name: string;
  description: string | null;
}

function mapUserRow(
  u: RowDataPacket,
  roles: UserRoleBadge[],
  permissions?: string[]
) {
  return {
    id: String(u.id),
    employee_code: u.employee_code ? String(u.employee_code) : null,
    full_name: String(u.full_name),
    username: String(u.username),
    email: u.email ? String(u.email) : null,
    phone: u.phone ? String(u.phone) : null,
    job_title: u.job_title ? String(u.job_title) : null,
    department: u.department ? String(u.department) : null,
    work_schedule: u.work_schedule ? String(u.work_schedule) : null,
    employment_status: String(u.employment_status || "TETAP"),
    hire_date: u.hire_date ? String(u.hire_date) : null,
    address: u.address ? String(u.address) : null,
    duty_summary: u.duty_summary ? String(u.duty_summary) : null,
    notes: u.notes ? String(u.notes) : null,
    is_active: Boolean(u.is_active),
    last_login_at: u.last_login_at ?? null,
    created_at: u.created_at ?? null,
    updated_at: u.updated_at ?? null,
    row_version: Number(u.row_version || 1),
    roles,
    ...(permissions ? { effective_permissions: permissions } : {})
  };
}

async function fetchUserDetail(connOrPool: PoolConnection | ReturnType<typeof getPool>, userId: string) {
  const row = await queryOne<RowDataPacket>(
    connOrPool,
    `SELECT ${USER_SELECT_COLUMNS} FROM users u WHERE u.id = ?`,
    [userId]
  );
  if (!row) return null;

  const roleRows = await queryRows<RowDataPacket>(
    connOrPool,
    `SELECT r.id, r.code, r.name, r.description
     FROM user_roles ur
     JOIN roles r ON r.id = ur.role_id
     WHERE ur.user_id = ?
     ORDER BY r.id ASC`,
    [userId]
  );
  const permRows = await queryRows<RowDataPacket>(
    connOrPool,
    `SELECT DISTINCT p.code
     FROM user_roles ur
     JOIN role_permissions rp ON rp.role_id = ur.role_id
     JOIN permissions p ON p.id = rp.permission_id
     WHERE ur.user_id = ?
     ORDER BY p.code ASC`,
    [userId]
  );

  return mapUserRow(
    row,
    roleRows.map((r) => ({
      id: String(r.id),
      code: String(r.code),
      name: String(r.name),
      description: r.description ? String(r.description) : null
    })),
    permRows.map((p) => String(p.code))
  );
}

async function ensureActiveUserManagerRemains(
  conn: PoolConnection,
  targetUserId: string,
  nextIsActive: boolean,
  nextRoleIds: string[]
): Promise<void> {
  const otherManagers = await queryRows<RowDataPacket>(
    conn,
    `SELECT DISTINCT u.id
     FROM users u
     JOIN user_roles ur ON ur.user_id = u.id
     JOIN role_permissions rp ON rp.role_id = ur.role_id
     JOIN permissions p ON p.id = rp.permission_id
     WHERE p.code = 'users.manage'
       AND u.is_active = 1
       AND u.id <> ?`,
    [targetUserId]
  );
  if (otherManagers.length > 0) return;

  if (nextIsActive && nextRoleIds.length > 0) {
    const placeholders = nextRoleIds.map(() => "?").join(",");
    const targetHasManage = await queryOne<RowDataPacket>(
      conn,
      `SELECT COUNT(*) AS cnt
       FROM role_permissions rp
       JOIN permissions p ON p.id = rp.permission_id
       WHERE p.code = 'users.manage' AND rp.role_id IN (${placeholders})`,
      nextRoleIds
    );
    if (Number(targetHasManage?.cnt || 0) > 0) return;
  }

  throw unprocessable(
    "Minimal harus ada satu pengguna aktif yang memiliki izin kelola pengguna (Pemilik atau Administrator) agar sistem tidak terkunci.",
    "LAST_ADMIN_PROTECTED"
  );
}

async function assertValidRoleIds(conn: PoolConnection, roleIds: string[]): Promise<string[]> {
  const uniqueIds = [...new Set(roleIds.map((r) => String(r).trim()).filter(Boolean))];
  if (uniqueIds.length === 0) {
    throw unprocessable("Minimal satu peran harus dipilih untuk pengguna.", "ROLE_REQUIRED");
  }
  const placeholders = uniqueIds.map(() => "?").join(",");
  const found = await queryRows<RowDataPacket>(
    conn,
    `SELECT id FROM roles WHERE id IN (${placeholders})`,
    uniqueIds
  );
  if (found.length !== uniqueIds.length) {
    throw unprocessable("Sebagian peran yang dipilih tidak ditemukan.", "INVALID_ROLE");
  }
  return uniqueIds;
}

async function generateNextEmployeeCode(conn: PoolConnection): Promise<string> {
  const row = await queryOne<RowDataPacket>(conn, `SELECT COUNT(*) AS cnt FROM users`);
  let seq = Number(row?.cnt || 0) + 1;
  while (seq < 9999) {
    const candidate = `EMP-${String(seq).padStart(3, "0")}`;
    const clash = await queryOne<RowDataPacket>(
      conn,
      `SELECT id FROM users WHERE employee_code = ?`,
      [candidate]
    );
    if (!clash) return candidate;
    seq += 1;
  }
  return `EMP-${Date.now().toString().slice(-5)}`;
}

// ============================================================================
// PUBLIC DEMO DIRECTORY (non-production only)
// ============================================================================
authRouter.get("/auth/demo-accounts", async (_req, res, next) => {
  try {
    if (env.nodeEnv === "production") {
      throw notFound("Direktori akun demo tidak tersedia di lingkungan produksi.");
    }
    const pool = getPool();
    const users = await queryRows<RowDataPacket>(
      pool,
      `SELECT u.id, u.employee_code, u.full_name, u.username, u.job_title, u.department, u.duty_summary, u.is_active
       FROM users u
       ORDER BY u.id ASC`
    );
    const userRoles = await queryRows<RowDataPacket>(
      pool,
      `SELECT ur.user_id, r.id AS role_id, r.code, r.name, r.description
       FROM user_roles ur
       JOIN roles r ON r.id = ur.role_id
       ORDER BY r.id ASC`
    );
    const byUser = new Map<string, UserRoleBadge[]>();
    for (const ur of userRoles) {
      const uid = String(ur.user_id);
      if (!byUser.has(uid)) byUser.set(uid, []);
      byUser.get(uid)!.push({
        id: String(ur.role_id),
        code: String(ur.code),
        name: String(ur.name),
        description: ur.description ? String(ur.description) : null
      });
    }
    res.json({
      data: users.map((u) => ({
        id: String(u.id),
        employee_code: u.employee_code ? String(u.employee_code) : null,
        username: String(u.username),
        full_name: String(u.full_name),
        job_title: u.job_title ? String(u.job_title) : null,
        department: u.department ? String(u.department) : null,
        duty_summary: u.duty_summary ? String(u.duty_summary) : null,
        is_active: Boolean(u.is_active),
        roles: byUser.get(String(u.id)) ?? []
      }))
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// AUTHENTICATION & SELF PROFILE
// ============================================================================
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
      `SELECT ${USER_SELECT_COLUMNS}, u.password_hash
       FROM users u WHERE u.username = ?`,
      [body.username.trim()]
    );

    if (!userRow) {
      recordFailedLogin(req.clientIp, body.username);
      throw unauthorized("Nama pengguna atau kata sandi salah", "INVALID_CREDENTIALS");
    }

    const valid = await verifyPassword(String(userRow.password_hash), body.password);
    if (!valid) {
      recordFailedLogin(req.clientIp, body.username);
      throw unauthorized("Nama pengguna atau kata sandi salah", "INVALID_CREDENTIALS");
    }

    if (!userRow.is_active) {
      throw forbidden(
        "Akun pengguna ini sedang dinonaktifkan. Hubungi Pemilik atau Administrator untuk mengaktifkannya kembali.",
        "USER_INACTIVE"
      );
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
        `SELECT r.id, r.code, r.name, r.description
         FROM user_roles ur JOIN roles r ON r.id = ur.role_id
         WHERE ur.user_id = ?
         ORDER BY r.id ASC`,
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
          employee_code: userRow.employee_code ? String(userRow.employee_code) : null,
          username: String(userRow.username),
          full_name: String(userRow.full_name),
          email: userRow.email ? String(userRow.email) : null,
          phone: userRow.phone ? String(userRow.phone) : null,
          job_title: userRow.job_title ? String(userRow.job_title) : null,
          department: userRow.department ? String(userRow.department) : null,
          work_schedule: userRow.work_schedule ? String(userRow.work_schedule) : null,
          employment_status: String(userRow.employment_status || "TETAP"),
          hire_date: userRow.hire_date ? String(userRow.hire_date) : null,
          address: userRow.address ? String(userRow.address) : null,
          duty_summary: userRow.duty_summary ? String(userRow.duty_summary) : null,
          notes: userRow.notes ? String(userRow.notes) : null,
          is_active: true,
          row_version: Number(userRow.row_version || 1),
          roles: roles.map((r) => String(r.code)),
          role_names: roles.map((r) => String(r.name)),
          role_details: roles.map((r) => ({
            id: String(r.id),
            code: String(r.code),
            name: String(r.name),
            description: r.description ? String(r.description) : null
          })),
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
  const u = req.user!;
  res.json({
    user: {
      id: u.id,
      employee_code: u.employeeCode,
      username: u.username,
      full_name: u.fullName,
      email: u.email,
      phone: u.phone,
      job_title: u.jobTitle,
      department: u.department,
      work_schedule: u.workSchedule,
      employment_status: u.employmentStatus,
      hire_date: u.hireDate,
      address: u.address,
      duty_summary: u.dutySummary,
      notes: u.notes,
      is_active: u.isActive,
      row_version: u.rowVersion,
      roles: u.roles,
      role_names: u.roleDetails.map((r) => r.name),
      role_details: u.roleDetails,
      permissions: [...u.permissions]
    },
    csrf_token: u.csrfToken
  });
});

const selfProfileSchema = z.object({
  full_name: z.string().trim().min(2, "Nama lengkap minimal 2 karakter").max(150),
  email: optionalEmail,
  phone: optionalTrimmedString(40),
  work_schedule: optionalTrimmedString(120),
  address: optionalTrimmedString(255),
  notes: optionalTrimmedString(1000),
  current_password: z.string().max(200).optional(),
  new_password: optionalPassword
});

authRouter.put("/auth/profile", authenticateSession, async (req, res, next) => {
  try {
    const body = parseBody(selfProfileSchema, req.body);
    const userId = req.user!.id;

    const updated = await withTransaction(async (conn) => {
      const cur = await queryOne<RowDataPacket>(
        conn,
        `SELECT * FROM users WHERE id = ? FOR UPDATE`,
        [userId]
      );
      if (!cur) throw notFound("Pengguna tidak ditemukan");

      if (body.email) {
        const emailClash = await queryOne<RowDataPacket>(
          conn,
          `SELECT id FROM users WHERE email = ? AND id <> ?`,
          [body.email, userId]
        );
        if (emailClash) throw conflict("Email sudah digunakan karyawan lain.", "EMAIL_EXISTS");
      }

      let nextPasswordHash: string | null = null;
      if (body.new_password) {
        if (!body.current_password) {
          throw unprocessable("Masukkan kata sandi saat ini untuk mengganti kata sandi.", "CURRENT_PASSWORD_REQUIRED");
        }
        const ok = await verifyPassword(String(cur.password_hash), body.current_password);
        if (!ok) {
          throw unprocessable("Kata sandi saat ini tidak sesuai.", "INVALID_CURRENT_PASSWORD");
        }
        nextPasswordHash = await hashPassword(body.new_password);
      }

      await execSql(
        conn,
        `UPDATE users
         SET full_name = ?,
             email = ?,
             phone = ?,
             work_schedule = ?,
             address = ?,
             notes = ?,
             password_hash = COALESCE(?, password_hash),
             row_version = row_version + 1
         WHERE id = ?`,
        [
          body.full_name,
          body.email !== undefined ? body.email : cur.email,
          body.phone !== undefined ? body.phone : cur.phone,
          body.work_schedule !== undefined ? body.work_schedule : cur.work_schedule,
          body.address !== undefined ? body.address : cur.address,
          body.notes !== undefined ? body.notes : cur.notes,
          nextPasswordHash,
          userId
        ]
      );

      await writeAuditLog(conn, {
        actorId: userId,
        action: "USER_SELF_PROFILE_UPDATED",
        entityType: "users",
        entityId: userId,
        requestId: req.requestId,
        before: {
          full_name: cur.full_name,
          email: cur.email,
          phone: cur.phone,
          work_schedule: cur.work_schedule
        },
        after: {
          full_name: body.full_name,
          email: body.email ?? cur.email,
          phone: body.phone ?? cur.phone,
          work_schedule: body.work_schedule ?? cur.work_schedule,
          password_changed: Boolean(nextPasswordHash)
        },
        clientIp: req.clientIp
      });

      return fetchUserDetail(conn, userId);
    });

    res.json({ data: updated });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// USERS, EMPLOYEE PROFILES, ROLES & PERMISSIONS MANAGEMENT
// ============================================================================
authRouter.get("/users", authenticateSession, requirePermission("users.view"), async (_req, res, next) => {
  try {
    const pool = getPool();
    const users = await queryRows<RowDataPacket>(
      pool,
      `SELECT ${USER_SELECT_COLUMNS}
       FROM users u
       ORDER BY u.id ASC`
    );
    const userRoles = await queryRows<RowDataPacket>(
      pool,
      `SELECT ur.user_id, r.id AS role_id, r.code, r.name, r.description
       FROM user_roles ur
       JOIN roles r ON r.id = ur.role_id
       ORDER BY r.id ASC`
    );
    const userPerms = await queryRows<RowDataPacket>(
      pool,
      `SELECT DISTINCT ur.user_id, p.code
       FROM user_roles ur
       JOIN role_permissions rp ON rp.role_id = ur.role_id
       JOIN permissions p ON p.id = rp.permission_id
       ORDER BY p.code ASC`
    );

    const byUserRoles = new Map<string, UserRoleBadge[]>();
    for (const ur of userRoles) {
      const uid = String(ur.user_id);
      if (!byUserRoles.has(uid)) byUserRoles.set(uid, []);
      byUserRoles.get(uid)!.push({
        id: String(ur.role_id),
        code: String(ur.code),
        name: String(ur.name),
        description: ur.description ? String(ur.description) : null
      });
    }

    const byUserPerms = new Map<string, string[]>();
    for (const up of userPerms) {
      const uid = String(up.user_id);
      if (!byUserPerms.has(uid)) byUserPerms.set(uid, []);
      byUserPerms.get(uid)!.push(String(up.code));
    }

    res.json({
      data: users.map((u) =>
        mapUserRow(
          u,
          byUserRoles.get(String(u.id)) ?? [],
          byUserPerms.get(String(u.id)) ?? []
        )
      )
    });
  } catch (err) {
    next(err);
  }
});

const createUserSchema = z.object({
  employee_code: optionalTrimmedString(32),
  full_name: z.string().trim().min(2, "Nama lengkap minimal 2 karakter").max(150),
  username: z
    .string()
    .trim()
    .min(3, "Username minimal 3 karakter")
    .max(64)
    .regex(/^[a-zA-Z0-9._-]+$/, "Username hanya boleh berisi huruf, angka, titik, strip, atau garis bawah"),
  email: optionalEmail,
  phone: optionalTrimmedString(40),
  job_title: optionalTrimmedString(100),
  department: optionalTrimmedString(80),
  work_schedule: optionalTrimmedString(120),
  employment_status: z.enum(EMPLOYMENT_STATUSES).default("TETAP"),
  hire_date: optionalHireDate,
  address: optionalTrimmedString(255),
  duty_summary: optionalTrimmedString(500),
  notes: optionalTrimmedString(1000),
  password: z.string().min(8, "Kata sandi minimal 8 karakter").max(200),
  is_active: z.boolean().default(true),
  role_ids: z.array(z.string().min(1)).min(1, "Pilih minimal satu peran"),
  reason: z.string().trim().min(3).max(300).default("Penambahan akun karyawan baru")
});

authRouter.post("/users", authenticateSession, requirePermission("users.manage"), async (req, res, next) => {
  try {
    const body = parseBody(createUserSchema, req.body);
    const passwordHash = await hashPassword(body.password);

    const created = await withTransaction(async (conn) => {
      const validRoleIds = await assertValidRoleIds(conn, body.role_ids);

      const existingUsername = await queryOne<RowDataPacket>(
        conn,
        `SELECT id FROM users WHERE username = ?`,
        [body.username]
      );
      if (existingUsername) throw conflict("Username sudah digunakan karyawan lain.", "USERNAME_EXISTS");

      if (body.email) {
        const existingEmail = await queryOne<RowDataPacket>(
          conn,
          `SELECT id FROM users WHERE email = ?`,
          [body.email]
        );
        if (existingEmail) throw conflict("Email sudah digunakan karyawan lain.", "EMAIL_EXISTS");
      }

      const employeeCode = body.employee_code ?? (await generateNextEmployeeCode(conn));
      const existingEmp = await queryOne<RowDataPacket>(
        conn,
        `SELECT id FROM users WHERE employee_code = ?`,
        [employeeCode]
      );
      if (existingEmp) throw conflict("Kode karyawan sudah digunakan.", "EMPLOYEE_CODE_EXISTS");

      const ins = await execSql(
        conn,
        `INSERT INTO users
           (employee_code, full_name, username, email, phone, job_title, department, work_schedule, employment_status, hire_date, address, duty_summary, notes, password_hash, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          employeeCode,
          body.full_name,
          body.username,
          body.email ?? null,
          body.phone ?? null,
          body.job_title ?? null,
          body.department ?? null,
          body.work_schedule ?? null,
          body.employment_status,
          body.hire_date ?? null,
          body.address ?? null,
          body.duty_summary ?? null,
          body.notes ?? null,
          passwordHash,
          body.is_active ? 1 : 0
        ]
      );
      const userId = String(ins.insertId);
      for (const rId of validRoleIds) {
        await execSql(conn, `INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)`, [userId, rId]);
      }

      await writeAuditLog(conn, {
        actorId: req.user!.id,
        action: "USER_CREATED",
        entityType: "users",
        entityId: userId,
        requestId: req.requestId,
        after: {
          employee_code: employeeCode,
          username: body.username,
          full_name: body.full_name,
          job_title: body.job_title ?? null,
          department: body.department ?? null,
          is_active: body.is_active,
          role_ids: validRoleIds,
          reason: body.reason
        },
        clientIp: req.clientIp
      });

      return fetchUserDetail(conn, userId);
    });

    res.status(201).json({ data: created });
  } catch (err) {
    next(err);
  }
});

const updateUserProfileSchema = z.object({
  employee_code: optionalTrimmedString(32),
  full_name: z.string().trim().min(2, "Nama lengkap minimal 2 karakter").max(150),
  username: z
    .string()
    .trim()
    .min(3, "Username minimal 3 karakter")
    .max(64)
    .regex(/^[a-zA-Z0-9._-]+$/, "Username hanya boleh berisi huruf, angka, titik, strip, atau garis bawah"),
  email: optionalEmail,
  phone: optionalTrimmedString(40),
  job_title: optionalTrimmedString(100),
  department: optionalTrimmedString(80),
  work_schedule: optionalTrimmedString(120),
  employment_status: z.enum(EMPLOYMENT_STATUSES).default("TETAP"),
  hire_date: optionalHireDate,
  address: optionalTrimmedString(255),
  duty_summary: optionalTrimmedString(500),
  notes: optionalTrimmedString(1000),
  is_active: z.boolean(),
  role_ids: z.array(z.string().min(1)).min(1, "Pilih minimal satu peran"),
  new_password: optionalPassword,
  row_version: z.number().int().positive().optional(),
  reason: z.string().trim().min(3, "Alasan perubahan minimal 3 karakter").max(300)
});

authRouter.put("/users/:id", authenticateSession, requirePermission("users.manage"), async (req, res, next) => {
  try {
    const body = parseBody(updateUserProfileSchema, req.body);
    const targetUserId = String(req.params.id);

    if (targetUserId === String(req.user!.id) && !body.is_active) {
      throw unprocessable(
        "Anda tidak dapat menonaktifkan akun Anda sendiri yang sedang digunakan.",
        "SELF_DEACTIVATE_FORBIDDEN"
      );
    }

    const updated = await withTransaction(async (conn) => {
      const target = await queryOne<RowDataPacket>(
        conn,
        `SELECT * FROM users WHERE id = ? FOR UPDATE`,
        [targetUserId]
      );
      if (!target) throw notFound("Pengguna tidak ditemukan");

      if (body.row_version !== undefined && Number(target.row_version) !== body.row_version) {
        throw conflict(
          "Profil pengguna ini telah diubah oleh petugas lain. Muat ulang data sebelum menyimpan.",
          "VERSION_CONFLICT"
        );
      }

      const validRoleIds = await assertValidRoleIds(conn, body.role_ids);
      await ensureActiveUserManagerRemains(conn, targetUserId, body.is_active, validRoleIds);

      const usernameClash = await queryOne<RowDataPacket>(
        conn,
        `SELECT id FROM users WHERE username = ? AND id <> ?`,
        [body.username, targetUserId]
      );
      if (usernameClash) throw conflict("Username sudah digunakan karyawan lain.", "USERNAME_EXISTS");

      if (body.email) {
        const emailClash = await queryOne<RowDataPacket>(
          conn,
          `SELECT id FROM users WHERE email = ? AND id <> ?`,
          [body.email, targetUserId]
        );
        if (emailClash) throw conflict("Email sudah digunakan karyawan lain.", "EMAIL_EXISTS");
      }

      if (body.employee_code) {
        const empClash = await queryOne<RowDataPacket>(
          conn,
          `SELECT id FROM users WHERE employee_code = ? AND id <> ?`,
          [body.employee_code, targetUserId]
        );
        if (empClash) throw conflict("Kode karyawan sudah digunakan.", "EMPLOYEE_CODE_EXISTS");
      }

      const beforeRoles = await queryRows<RowDataPacket>(
        conn,
        `SELECT role_id FROM user_roles WHERE user_id = ?`,
        [targetUserId]
      );
      const beforeRoleIds = beforeRoles.map((r) => String(r.role_id));

      const nextPasswordHash = body.new_password ? await hashPassword(body.new_password) : null;

      await execSql(
        conn,
        `UPDATE users
         SET employee_code = ?,
             full_name = ?,
             username = ?,
             email = ?,
             phone = ?,
             job_title = ?,
             department = ?,
             work_schedule = ?,
             employment_status = ?,
             hire_date = ?,
             address = ?,
             duty_summary = ?,
             notes = ?,
             is_active = ?,
             password_hash = COALESCE(?, password_hash),
             row_version = row_version + 1
         WHERE id = ?`,
        [
          body.employee_code !== undefined ? body.employee_code : target.employee_code,
          body.full_name,
          body.username,
          body.email !== undefined ? body.email : target.email,
          body.phone !== undefined ? body.phone : target.phone,
          body.job_title !== undefined ? body.job_title : target.job_title,
          body.department !== undefined ? body.department : target.department,
          body.work_schedule !== undefined ? body.work_schedule : target.work_schedule,
          body.employment_status,
          body.hire_date !== undefined ? body.hire_date : target.hire_date,
          body.address !== undefined ? body.address : target.address,
          body.duty_summary !== undefined ? body.duty_summary : target.duty_summary,
          body.notes !== undefined ? body.notes : target.notes,
          body.is_active ? 1 : 0,
          nextPasswordHash,
          targetUserId
        ]
      );

      await execSql(conn, `DELETE FROM user_roles WHERE user_id = ?`, [targetUserId]);
      for (const rId of validRoleIds) {
        await execSql(conn, `INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)`, [targetUserId, rId]);
      }

      // Immediately revoke active sessions if deactivated or password reset for another account
      if (!body.is_active || (nextPasswordHash && targetUserId !== String(req.user!.id))) {
        await execSql(
          conn,
          `UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`,
          [nowUtcSql(), targetUserId]
        );
      }

      await writeAuditLog(conn, {
        actorId: req.user!.id,
        action: "USER_PROFILE_UPDATED",
        entityType: "users",
        entityId: targetUserId,
        requestId: req.requestId,
        before: {
          employee_code: target.employee_code,
          username: target.username,
          full_name: target.full_name,
          job_title: target.job_title,
          department: target.department,
          duty_summary: target.duty_summary,
          is_active: Boolean(target.is_active),
          role_ids: beforeRoleIds
        },
        after: {
          employee_code: body.employee_code ?? target.employee_code,
          username: body.username,
          full_name: body.full_name,
          job_title: body.job_title ?? null,
          department: body.department ?? null,
          duty_summary: body.duty_summary ?? null,
          is_active: body.is_active,
          role_ids: validRoleIds,
          password_reset: Boolean(nextPasswordHash),
          reason: body.reason
        },
        clientIp: req.clientIp
      });

      return fetchUserDetail(conn, targetUserId);
    });

    res.json({ data: updated });
  } catch (err) {
    next(err);
  }
});

const toggleUserStatusSchema = z.object({
  is_active: z.boolean(),
  reason: z.string().trim().min(3, "Alasan perubahan minimal 3 karakter").max(300).default("Perubahan status aktif pengguna")
});

authRouter.patch(
  "/users/:id/status",
  authenticateSession,
  requirePermission("users.manage"),
  async (req, res, next) => {
    try {
      const body = parseBody(toggleUserStatusSchema, req.body);
      const targetUserId = String(req.params.id);

      if (targetUserId === String(req.user!.id) && !body.is_active) {
        throw unprocessable(
          "Anda tidak dapat menonaktifkan akun Anda sendiri yang sedang digunakan.",
          "SELF_DEACTIVATE_FORBIDDEN"
        );
      }

      const updated = await withTransaction(async (conn) => {
        const target = await queryOne<RowDataPacket>(
          conn,
          `SELECT * FROM users WHERE id = ? FOR UPDATE`,
          [targetUserId]
        );
        if (!target) throw notFound("Pengguna tidak ditemukan");

        const currentRoles = await queryRows<RowDataPacket>(
          conn,
          `SELECT role_id FROM user_roles WHERE user_id = ?`,
          [targetUserId]
        );
        const currentRoleIds = currentRoles.map((r) => String(r.role_id));

        await ensureActiveUserManagerRemains(conn, targetUserId, body.is_active, currentRoleIds);

        await execSql(
          conn,
          `UPDATE users SET is_active = ?, row_version = row_version + 1 WHERE id = ?`,
          [body.is_active ? 1 : 0, targetUserId]
        );

        if (!body.is_active) {
          await execSql(
            conn,
            `UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`,
            [nowUtcSql(), targetUserId]
          );
        }

        await writeAuditLog(conn, {
          actorId: req.user!.id,
          action: body.is_active ? "USER_ACTIVATED" : "USER_DEACTIVATED",
          entityType: "users",
          entityId: targetUserId,
          requestId: req.requestId,
          before: { username: target.username, is_active: Boolean(target.is_active) },
          after: { username: target.username, is_active: body.is_active, reason: body.reason },
          clientIp: req.clientIp
        });

        return fetchUserDetail(conn, targetUserId);
      });

      res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  }
);

const updateUserRolesSchema = z.object({
  role_ids: z.array(z.string().min(1)).min(1),
  is_active: z.boolean().optional(),
  reason: z.string().min(3).max(300)
});

authRouter.put("/users/:id/roles", authenticateSession, requirePermission("users.manage"), async (req, res, next) => {
  try {
    const body = parseBody(updateUserRolesSchema, req.body);
    const targetUserId = String(req.params.id);

    if (targetUserId === String(req.user!.id) && body.is_active === false) {
      throw unprocessable(
        "Anda tidak dapat menonaktifkan akun Anda sendiri yang sedang digunakan.",
        "SELF_DEACTIVATE_FORBIDDEN"
      );
    }

    await withTransaction(async (conn) => {
      const target = await queryOne<RowDataPacket>(conn, `SELECT * FROM users WHERE id = ? FOR UPDATE`, [
        targetUserId
      ]);
      if (!target) throw notFound("Pengguna tidak ditemukan");

      const validRoleIds = await assertValidRoleIds(conn, body.role_ids);
      const nextIsActive = body.is_active ?? Boolean(target.is_active);
      await ensureActiveUserManagerRemains(conn, targetUserId, nextIsActive, validRoleIds);

      const beforeRoles = await queryRows<RowDataPacket>(
        conn,
        `SELECT role_id FROM user_roles WHERE user_id = ?`,
        [targetUserId]
      );
      const beforeIds = beforeRoles.map((r) => String(r.role_id));

      await execSql(conn, `DELETE FROM user_roles WHERE user_id = ?`, [targetUserId]);
      for (const rId of validRoleIds) {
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
        after: { role_ids: validRoleIds, is_active: nextIsActive, reason: body.reason },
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
    const roleId = String(req.params.id);
    await withTransaction(async (conn) => {
      const role = await queryOne<RowDataPacket>(conn, `SELECT * FROM roles WHERE id = ? FOR UPDATE`, [roleId]);
      if (!role) throw notFound("Peran tidak ditemukan");

      const uniquePermIds = [...new Set(body.permission_ids)];
      // Prevent locking out all user managers if removing users.manage from this role
      const managePerm = await queryOne<RowDataPacket>(conn, `SELECT id FROM permissions WHERE code = 'users.manage'`);
      if (managePerm && !uniquePermIds.includes(String(managePerm.id))) {
        const otherRoleManagers = await queryRows<RowDataPacket>(
          conn,
          `SELECT DISTINCT u.id
           FROM users u
           JOIN user_roles ur ON ur.user_id = u.id
           JOIN role_permissions rp ON rp.role_id = ur.role_id
           WHERE u.is_active = 1
             AND rp.permission_id = ?
             AND ur.role_id <> ?`,
          [managePerm.id, roleId]
        );
        if (otherRoleManagers.length === 0) {
          throw unprocessable(
            "Izin 'users.manage' tidak dapat dicabut dari peran ini karena tidak ada peran aktif lain yang memilikinya.",
            "LAST_ADMIN_PROTECTED"
          );
        }
      }

      const before = await queryRows<RowDataPacket>(
        conn,
        `SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ?`,
        [roleId]
      );
      await execSql(conn, `DELETE FROM role_permissions WHERE role_id = ?`, [roleId]);
      for (const pid of uniquePermIds) {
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
