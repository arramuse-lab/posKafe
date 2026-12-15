import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import multer from "multer";
import { RowDataPacket } from "mysql2/promise";
import { z } from "zod";
import { execSql, getPool, queryOne, queryRows, withTransaction } from "../../config/db.js";
import { env } from "../../config/env.js";
import { authenticateSession, requirePermission } from "../../middleware/auth.js";
import { sha256Hex } from "../../utils/crypto.js";
import { conflict, notFound, unprocessable } from "../../utils/errors.js";
import { parseBody } from "../../utils/validation.js";
import { writeAuditLog } from "../audit/audit.service.js";

export const settingsRouter = Router();

const ALLOWED_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/pdf"
]);

function hasValidMagicBytes(buf: Buffer, mime: string): boolean {
  if (buf.length < 4) return false;
  if (mime === "image/png") {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mime === "image/jpeg") {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === "image/webp") {
    return buf.length >= 12 && buf.slice(0, 4).toString("ascii") === "RIFF" && buf.slice(8, 12).toString("ascii") === "WEBP";
  }
  if (mime === "application/pdf") {
    return buf.slice(0, 4).toString("ascii") === "%PDF";
  }
  return false;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.maxUploadBytes }
});

settingsRouter.get("/settings", authenticateSession, async (_req, res, next) => {
  try {
    const row = await queryOne<RowDataPacket>(getPool(), `SELECT * FROM restaurant_settings ORDER BY id ASC LIMIT 1`);
    if (!row) throw notFound("Pengaturan restoran belum diinisialisasi");
    res.json({
      data: {
        ...row,
        id: String(row.id),
        logo_file_id: row.logo_file_id ? String(row.logo_file_id) : null,
        tax_enabled: Boolean(row.tax_enabled),
        service_enabled: Boolean(row.service_enabled)
      }
    });
  } catch (err) {
    next(err);
  }
});

const updateSettingsSchema = z.object({
  name: z.string().min(2).max(150),
  address: z.string().min(4).max(500),
  phone: z.string().min(4).max(40),
  timezone: z.string().min(3).max(64).default("Asia/Jakarta"),
  receipt_footer: z.string().max(255),
  receipt_width_mm: z.union([z.literal(58), z.literal(80)]),
  logo_file_id: z.string().nullable().optional(),
  document_format_json: z.record(z.string()).optional(),
  row_version: z.number().int().positive(),
  reason: z.string().min(3).max(300)
});

settingsRouter.put(
  "/settings",
  authenticateSession,
  requirePermission("settings.manage"),
  async (req, res, next) => {
    try {
      const body = parseBody(updateSettingsSchema, req.body);
      const updated = await withTransaction(async (conn) => {
        const cur = await queryOne<RowDataPacket>(
          conn,
          `SELECT * FROM restaurant_settings ORDER BY id ASC LIMIT 1 FOR UPDATE`
        );
        if (!cur) throw notFound("Pengaturan tidak ditemukan");
        if (Number(cur.row_version) !== body.row_version) {
          throw conflict("Pengaturan telah diubah oleh pengguna lain. Muat ulang halaman.", "VERSION_CONFLICT");
        }

        await execSql(
          conn,
          `UPDATE restaurant_settings
           SET name = ?, address = ?, phone = ?, timezone = ?, receipt_footer = ?,
               receipt_width_mm = ?, logo_file_id = ?, document_format_json = ?,
               row_version = row_version + 1
           WHERE id = ?`,
          [
            body.name.trim(),
            body.address.trim(),
            body.phone.trim(),
            body.timezone,
            body.receipt_footer.trim(),
            body.receipt_width_mm,
            body.logo_file_id ?? cur.logo_file_id,
            body.document_format_json ? JSON.stringify(body.document_format_json) : cur.document_format_json,
            cur.id
          ]
        );

        await writeAuditLog(conn, {
          actorId: req.user!.id,
          action: "SETTINGS_UPDATED",
          entityType: "restaurant_settings",
          entityId: String(cur.id),
          requestId: req.requestId,
          before: cur,
          after: { ...body },
          clientIp: req.clientIp
        });

        return queryOne<RowDataPacket>(conn, `SELECT * FROM restaurant_settings WHERE id = ?`, [cur.id]);
      });

      res.json({ data: { ...updated, id: String(updated!.id) } });
    } catch (err) {
      next(err);
    }
  }
);

settingsRouter.get("/registers", authenticateSession, async (_req, res, next) => {
  try {
    const rows = await queryRows<RowDataPacket>(
      getPool(),
      `SELECT r.id, r.code, r.name, r.cash_account_id, a.code AS cash_account_code, a.name AS cash_account_name, r.is_active
       FROM registers r
       JOIN accounts a ON a.id = r.cash_account_id
       ORDER BY r.code ASC`
    );
    res.json({
      data: rows.map((r) => ({
        ...r,
        id: String(r.id),
        cash_account_id: String(r.cash_account_id),
        is_active: Boolean(r.is_active)
      }))
    });
  } catch (err) {
    next(err);
  }
});

const createRegisterSchema = z.object({
  code: z.string().min(2).max(32),
  name: z.string().min(2).max(100),
  cash_account_id: z.string().min(1)
});

settingsRouter.post(
  "/registers",
  authenticateSession,
  requirePermission("settings.manage"),
  async (req, res, next) => {
    try {
      const body = parseBody(createRegisterSchema, req.body);
      const id = await withTransaction(async (conn) => {
        const ins = await execSql(
          conn,
          `INSERT INTO registers (code, name, cash_account_id, is_active) VALUES (?, ?, ?, 1)`,
          [body.code.trim().toUpperCase(), body.name.trim(), body.cash_account_id]
        );
        const regId = String(ins.insertId);
        await writeAuditLog(conn, {
          actorId: req.user!.id,
          action: "REGISTER_CREATED",
          entityType: "registers",
          entityId: regId,
          requestId: req.requestId,
          after: body,
          clientIp: req.clientIp
        });
        return regId;
      });
      res.status(201).json({ data: { id } });
    } catch (err) {
      next(err);
    }
  }
);

// Private evidence/logo uploads outside public directory (Section 10)
settingsRouter.post(
  "/files",
  authenticateSession,
  upload.single("file"),
  async (req, res, next) => {
    try {
      const file = req.file;
      if (!file) throw unprocessable("Berkas unggahan wajib disertakan", "FILE_REQUIRED");
      if (!ALLOWED_MIMES.has(file.mimetype)) {
        throw unprocessable("Tipe berkas tidak diizinkan (hanya PNG, JPG, WEBP, atau PDF)", "INVALID_FILE_TYPE");
      }
      if (!hasValidMagicBytes(file.buffer, file.mimetype)) {
        throw unprocessable("Isi berkas tidak sesuai dengan tipe MIME yang dinyatakan", "FILE_CONTENT_MISMATCH");
      }

      fs.mkdirSync(env.storageDir, { recursive: true });
      const ext = file.mimetype === "application/pdf" ? ".pdf" : file.mimetype === "image/png" ? ".png" : file.mimetype === "image/webp" ? ".webp" : ".jpg";
      const storageKey = `${Date.now()}-${crypto.randomBytes(12).toString("hex")}${ext}`;
      const fullPath = path.join(env.storageDir, storageKey);
      fs.writeFileSync(fullPath, file.buffer, { mode: 0o600 });

      const digest = sha256Hex(file.buffer);
      const record = await withTransaction(async (conn) => {
        const ins = await execSql(
          conn,
          `INSERT INTO files (storage_key, original_name, mime_type, byte_size, sha256, uploaded_by)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [storageKey, file.originalname.slice(0, 255), file.mimetype, file.size, digest, req.user!.id]
        );
        return {
          id: String(ins.insertId),
          original_name: file.originalname,
          mime_type: file.mimetype,
          byte_size: file.size,
          sha256: digest
        };
      });

      res.status(201).json({ data: record });
    } catch (err) {
      next(err);
    }
  }
);

settingsRouter.get("/files/:id", authenticateSession, async (req, res, next) => {
  try {
    const row = await queryOne<RowDataPacket>(getPool(), `SELECT * FROM files WHERE id = ?`, [req.params.id]);
    if (!row) throw notFound("Berkas bukti tidak ditemukan");

    const fullPath = path.resolve(env.storageDir, path.basename(String(row.storage_key)));
    if (!fullPath.startsWith(path.resolve(env.storageDir)) || !fs.existsSync(fullPath)) {
      throw notFound("Berkas fisik tidak ditemukan di penyimpanan privat");
    }

    res.setHeader("Content-Type", String(row.mime_type));
    res.setHeader("Content-Disposition", `inline; filename="${String(row.original_name).replace(/"/g, "")}"`);
    res.sendFile(fullPath);
  } catch (err) {
    next(err);
  }
});
