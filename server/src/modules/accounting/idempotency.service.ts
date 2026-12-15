import { PoolConnection, RowDataPacket } from "mysql2/promise";
import { execSql, queryOne, withTransaction } from "../../config/db.js";
import { hashPayload } from "../../utils/crypto.js";
import { conflict, unprocessable } from "../../utils/errors.js";
import { addHoursUtcSql } from "../../utils/time.js";

export interface IdempotentResult<T> {
  statusCode: number;
  body: T;
  resourceType?: string;
  resourceId?: string;
  replayed?: boolean;
}

/**
 * Executes a mutating domain operation inside a single MySQL transaction protected by
 * an idempotency key (Section 7.3 step 2).
 * - Identical key + identical payload hash -> replays stored response without re-running side effects.
 * - Identical key + different payload hash -> rejects with 409 IDEMPOTENCY_CONFLICT.
 */
export async function runIdempotentTransaction<T>(params: {
  actorScope: string;
  operation: string;
  requestKey: string | undefined;
  payload: unknown;
  requireKey?: boolean;
  work: (conn: PoolConnection) => Promise<{
    statusCode?: number;
    body: T;
    resourceType?: string;
    resourceId?: string;
    afterCommit?: () => void;
  }>;
}): Promise<IdempotentResult<T>> {
  const { actorScope, operation, requestKey, payload, requireKey = false, work } = params;

  if (!requestKey || !requestKey.trim()) {
    if (requireKey) {
      throw unprocessable(
        "Header Idempotency-Key wajib disertakan untuk operasi transaksi ini",
        "IDEMPOTENCY_KEY_REQUIRED"
      );
    }
    let afterCommitFn: (() => void) | undefined;
    const out = await withTransaction(async (conn) => {
      const res = await work(conn);
      afterCommitFn = res.afterCommit;
      return {
        statusCode: res.statusCode ?? 200,
        body: res.body,
        resourceType: res.resourceType,
        resourceId: res.resourceId,
        replayed: false
      };
    });
    afterCommitFn?.();
    return out;
  }

  const trimmedKey = requestKey.trim().slice(0, 128);
  const payloadHash = hashPayload(payload);
  let afterCommitFn: (() => void) | undefined;

  const result = await withTransaction<IdempotentResult<T>>(async (conn) => {
    const existing = await queryOne<RowDataPacket>(
      conn,
      `SELECT id, payload_hash, status, resource_type, resource_id, response_code, response_json
       FROM idempotency_keys
       WHERE actor_scope = ? AND operation = ? AND request_key = ?
       FOR UPDATE`,
      [actorScope, operation, trimmedKey]
    );

    if (existing) {
      if (String(existing.payload_hash) !== payloadHash) {
        throw conflict(
          "Idempotency-Key yang sama telah dipakai untuk isi permintaan yang berbeda.",
          "IDEMPOTENCY_CONFLICT"
        );
      }
      if (existing.status === "COMPLETED") {
        const parsed =
          typeof existing.response_json === "string"
            ? JSON.parse(existing.response_json)
            : existing.response_json;
        return {
          statusCode: Number(existing.response_code || 200),
          body: parsed as T,
          resourceType: existing.resource_type ? String(existing.resource_type) : undefined,
          resourceId: existing.resource_id ? String(existing.resource_id) : undefined,
          replayed: true
        };
      }
      throw conflict(
        "Permintaan dengan Idempotency-Key ini sedang diproses.",
        "IDEMPOTENCY_IN_PROGRESS"
      );
    }

    const expiresAt = addHoursUtcSql(72);
    const ins = await execSql(
      conn,
      `INSERT INTO idempotency_keys
        (actor_scope, operation, request_key, payload_hash, status, expires_at)
       VALUES (?, ?, ?, ?, 'IN_PROGRESS', ?)`,
      [actorScope, operation, trimmedKey, payloadHash, expiresAt]
    );
    const idemId = String(ins.insertId);

    const res = await work(conn);
    const statusCode = res.statusCode ?? 200;
    afterCommitFn = res.afterCommit;

    await execSql(
      conn,
      `UPDATE idempotency_keys
       SET status = 'COMPLETED',
           resource_type = ?,
           resource_id = ?,
           response_code = ?,
           response_json = ?
       WHERE id = ?`,
      [
        res.resourceType ?? null,
        res.resourceId ?? null,
        statusCode,
        JSON.stringify(res.body),
        idemId
      ]
    );

    return {
      statusCode,
      body: res.body,
      resourceType: res.resourceType,
      resourceId: res.resourceId,
      replayed: false
    };
  });

  if (!result.replayed) {
    afterCommitFn?.();
  }
  return result;
}
