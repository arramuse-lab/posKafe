import { EventEmitter } from "node:events";
import { PoolConnection } from "mysql2/promise";
import { DbConn, execSql } from "../../config/db.js";
import { nowUtcSql } from "../../utils/time.js";

export const domainEvents = new EventEmitter();
domainEvents.setMaxListeners(100);

const SENSITIVE_KEYS = new Set([
  "password",
  "password_hash",
  "token",
  "token_hash",
  "csrf_token",
  "secret",
  "webhook_secret",
  "api_key"
]);

function scrubSensitive(value: unknown): unknown {
  if (value === null || value === undefined || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(scrubSensitive);
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEYS.has(k.toLowerCase())) {
      out[k] = "[REDACTED]";
    } else {
      out[k] = scrubSensitive(v);
    }
  }
  return out;
}

export interface AuditEntryInput {
  actorId: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  requestId?: string | null;
  before?: unknown;
  after?: unknown;
  clientIp?: string | null;
}

export async function writeAuditLog(conn: DbConn, entry: AuditEntryInput): Promise<void> {
  await execSql(
    conn,
    `INSERT INTO audit_logs
      (actor_id, action, entity_type, entity_id, request_id, before_json, after_json, occurred_at, client_ip)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      entry.actorId,
      entry.action,
      entry.entityType,
      entry.entityId ?? null,
      entry.requestId ?? null,
      entry.before !== undefined ? JSON.stringify(scrubSensitive(entry.before)) : null,
      entry.after !== undefined ? JSON.stringify(scrubSensitive(entry.after)) : null,
      nowUtcSql(),
      entry.clientIp ?? null
    ]
  );
}

export async function enqueueOutboxEvent(
  conn: PoolConnection,
  topic: string,
  eventKey: string,
  payload: Record<string, unknown>
): Promise<void> {
  await execSql(
    conn,
    `INSERT INTO outbox_events (topic, event_key, payload_json, available_at)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE updated_at = CURRENT_TIMESTAMP(6)`,
    [topic, eventKey, JSON.stringify(payload), nowUtcSql()]
  );
}

/**
 * Emit real-time notifications only AFTER the MySQL transaction commits.
 */
export function notifyAfterCommit(topic: string, payload: Record<string, unknown>): void {
  domainEvents.emit(topic, payload);
}
