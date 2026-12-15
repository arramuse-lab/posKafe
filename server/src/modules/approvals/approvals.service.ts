import { PoolConnection, RowDataPacket } from "mysql2/promise";
import { execSql, getPool, queryOne } from "../../config/db.js";
import { hashPayload } from "../../utils/crypto.js";
import { idrStr, NumericInput } from "../../utils/decimal.js";
import { conflict, forbidden, notFound, unprocessable } from "../../utils/errors.js";
import { nowUtcSql } from "../../utils/time.js";
import { writeAuditLog } from "../audit/audit.service.js";

export interface CreateApprovalInput {
  actionType: string;
  entityType: string;
  entityId: string;
  entityVersion?: number;
  payload: unknown;
  amount?: NumericInput;
  requestedBy: string;
  reason: string;
  requestId?: string | null;
  clientIp?: string | null;
}

export async function createApprovalRequest(
  conn: PoolConnection,
  input: CreateApprovalInput
): Promise<{ id: string; payloadHash: string }> {
  if (!input.reason || input.reason.trim().length < 3) {
    throw unprocessable("Alasan persetujuan wajib diisi minimal 3 karakter", "APPROVAL_REASON_REQUIRED");
  }
  const payloadHash = hashPayload(input.payload);
  const res = await execSql(
    conn,
    `INSERT INTO approvals
      (action_type, entity_type, entity_id, entity_version, payload_hash, amount, requested_by, reason, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')`,
    [
      input.actionType,
      input.entityType,
      input.entityId,
      input.entityVersion ?? 1,
      payloadHash,
      idrStr(input.amount ?? 0),
      input.requestedBy,
      input.reason.trim().slice(0, 500)
    ]
  );
  const approvalId = String(res.insertId);
  await writeAuditLog(conn, {
    actorId: input.requestedBy,
    action: "APPROVAL_REQUESTED",
    entityType: "approvals",
    entityId: approvalId,
    requestId: input.requestId,
    after: {
      actionType: input.actionType,
      entityType: input.entityType,
      entityId: input.entityId,
      amount: idrStr(input.amount ?? 0),
      reason: input.reason
    },
    clientIp: input.clientIp
  });
  return { id: approvalId, payloadHash };
}

export async function decideApproval(
  conn: PoolConnection,
  params: {
    approvalId: string;
    decidedBy: string;
    decision: "APPROVED" | "REJECTED";
    decisionNote?: string | null;
    requestId?: string | null;
    clientIp?: string | null;
  }
): Promise<RowDataPacket> {
  const row = await queryOne<RowDataPacket>(
    conn,
    `SELECT * FROM approvals WHERE id = ? FOR UPDATE`,
    [params.approvalId]
  );
  if (!row) {
    throw notFound("Permintaan persetujuan tidak ditemukan");
  }
  if (row.status !== "PENDING") {
    throw conflict(`Permintaan persetujuan sudah berstatus ${row.status}`, "APPROVAL_ALREADY_DECIDED");
  }
  if (String(row.requested_by) === String(params.decidedBy)) {
    // Log blocked self-approval outside rollback so audit retains evidence (Section 12)
    await writeAuditLog(getPool(), {
      actorId: params.decidedBy,
      action: "SELF_APPROVAL_REJECTED",
      entityType: "approvals",
      entityId: String(row.id),
      requestId: params.requestId,
      after: {
        actionType: row.action_type,
        entityType: row.entity_type,
        entityId: String(row.entity_id),
        attemptedDecision: params.decision
      },
      clientIp: params.clientIp
    });
    throw forbidden(
      "Persetujuan tidak boleh diberikan oleh pembuat permintaan yang sama (pemisahan tugas).",
      "SELF_APPROVAL_FORBIDDEN"
    );
  }

  const decidedAt = nowUtcSql();
  await execSql(
    conn,
    `UPDATE approvals
     SET status = ?, decided_by = ?, decided_at = ?, decision_note = ?, row_version = row_version + 1
     WHERE id = ?`,
    [params.decision, params.decidedBy, decidedAt, params.decisionNote ?? null, row.id]
  );

  await writeAuditLog(conn, {
    actorId: params.decidedBy,
    action: params.decision === "APPROVED" ? "APPROVAL_APPROVED" : "APPROVAL_REJECTED",
    entityType: "approvals",
    entityId: String(row.id),
    requestId: params.requestId,
    before: { status: row.status },
    after: { status: params.decision, decisionNote: params.decisionNote ?? null },
    clientIp: params.clientIp
  });

  const updated = await queryOne<RowDataPacket>(conn, `SELECT * FROM approvals WHERE id = ?`, [row.id]);
  return updated!;
}

/**
 * Verifies an approval before posting a sensitive action:
 * - Must exist and be APPROVED
 * - Must match actionType, entityType, entityId, payloadHash (and entityVersion if provided)
 * - Maker !== checker
 * Marks approval as USED so it cannot be replayed.
 */
export async function consumeVerifiedApproval(
  conn: PoolConnection,
  params: {
    approvalId: string;
    expectedActionType: string;
    expectedEntityType: string;
    expectedEntityId: string;
    expectedPayload?: unknown;
    expectedEntityVersion?: number;
    actorId?: string;
    disallowApproverSameAsRequester?: boolean;
  }
): Promise<RowDataPacket> {
  const row = await queryOne<RowDataPacket>(
    conn,
    `SELECT * FROM approvals WHERE id = ? FOR UPDATE`,
    [params.approvalId]
  );
  if (!row) {
    throw notFound("Dokumen persetujuan tidak ditemukan");
  }
  if (row.status !== "APPROVED") {
    throw conflict(
      `Persetujuan #${row.id} berstatus ${row.status}, belum disetujui atau sudah digunakan`,
      "APPROVAL_NOT_APPROVED"
    );
  }
  if (
    String(row.action_type) !== params.expectedActionType ||
    String(row.entity_type) !== params.expectedEntityType ||
    String(row.entity_id) !== String(params.expectedEntityId)
  ) {
    throw conflict(
      "Persetujuan tidak cocok dengan dokumen atau jenis aksi yang diajukan",
      "APPROVAL_ENTITY_MISMATCH"
    );
  }
  if (!row.decided_by || String(row.decided_by) === String(row.requested_by)) {
    throw forbidden("Persetujuan tidak memenuhi pemisahan pemohon dan pemeriksa", "SELF_APPROVAL_FORBIDDEN");
  }
  if (params.expectedEntityVersion !== undefined && Number(row.entity_version) !== params.expectedEntityVersion) {
    await execSql(conn, `UPDATE approvals SET status = 'INVALIDATED', row_version = row_version + 1 WHERE id = ?`, [
      row.id
    ]);
    throw conflict(
      "Dokumen telah berubah sejak persetujuan dibuat. Ajukan persetujuan ulang.",
      "APPROVAL_INVALIDATED_VERSION"
    );
  }
  if (params.expectedPayload !== undefined) {
    const actualHash = hashPayload(params.expectedPayload);
    if (String(row.payload_hash) !== actualHash) {
      await execSql(conn, `UPDATE approvals SET status = 'INVALIDATED', row_version = row_version + 1 WHERE id = ?`, [
        row.id
      ]);
      throw conflict(
        "Nominal atau isi dokumen berbeda dari data yang disetujui. Persetujuan dibatalkan otomatis.",
        "APPROVAL_PAYLOAD_MISMATCH"
      );
    }
  }

  await execSql(conn, `UPDATE approvals SET status = 'USED', row_version = row_version + 1 WHERE id = ?`, [
    row.id
  ]);

  return row;
}
