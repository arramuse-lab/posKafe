import { PoolConnection, RowDataPacket } from "mysql2/promise";
import { DbConn, execSql, getPool, queryOne, queryRows } from "../../config/db.js";
import { dec, Decimal, idrStr } from "../../utils/decimal.js";
import { conflict, notFound, unprocessable } from "../../utils/errors.js";
import { nextDocumentNo } from "../../utils/numberSequence.js";
import { nowUtcSql } from "../../utils/time.js";
import { writeAuditLog } from "../audit/audit.service.js";

export type CashFlowClass =
  | "OPENING"
  | "OPERATING"
  | "INVESTING"
  | "FINANCING"
  | "INTERNAL_TRANSFER"
  | null;

export interface JournalLineInput {
  accountId: string;
  debit?: string | number | Decimal;
  credit?: string | number | Decimal;
  memo?: string | null;
  cashFlowClass?: CashFlowClass;
  shiftId?: string | null;
  orderId?: string | null;
  supplierId?: string | null;
}

export interface PostEventInput {
  eventKey: string;
  eventType: string;
  sourceType: string;
  sourceId: string;
  businessDate: string;
  description: string;
  actorId: string;
  requestId?: string | null;
  clientIp?: string | null;
  approvalId?: string | null;
  reversalOfId?: string | null;
  lines: JournalLineInput[];
}

export interface PostedEventResult {
  eventId: string;
  journalEntryId: string;
  journalNo: string;
  periodId: string;
  totalDebit: string;
  totalCredit: string;
}

const VALID_SOURCE_TYPES = new Set([
  "OPENING_CAPITAL",
  "TREASURY_TRANSACTION",
  "PURCHASE",
  "FULFILLMENT",
  "PAYMENT",
  "QRIS_SETTLEMENT",
  "EXPENSE",
  "PAYABLE_PAYMENT",
  "STOCK_ADJUSTMENT",
  "STOCK_COUNT",
  "REFUND",
  "MANUAL_ADJUSTMENT",
  "JOURNAL_REVERSAL",
  "ORDER_CORRECTION"
]);

/**
 * Resolves a semantic business_key from account_mappings to its account_id.
 * Prevents hardcoded account numbers across domain modules (Section 7.1).
 */
export async function resolveMappedAccountId(
  conn: DbConn,
  businessKey: string
): Promise<string> {
  const row = await queryOne<RowDataPacket>(
    conn,
    `SELECT am.account_id
     FROM account_mappings am
     JOIN accounts a ON a.id = am.account_id
     WHERE am.business_key = ? AND a.is_active = 1`,
    [businessKey]
  );
  if (!row) {
    throw unprocessable(
      `Pemetaan akun akuntansi '${businessKey}' tidak ditemukan atau tidak aktif`,
      "ACCOUNT_MAPPING_MISSING"
    );
  }
  return String(row.account_id);
}

export async function getAllAccountMappings(conn: DbConn): Promise<Map<string, string>> {
  const rows = await queryRows<RowDataPacket>(
    conn,
    `SELECT am.business_key, am.account_id
     FROM account_mappings am
     JOIN accounts a ON a.id = am.account_id
     WHERE a.is_active = 1`
  );
  const map = new Map<string, string>();
  for (const r of rows) {
    map.set(String(r.business_key), String(r.account_id));
  }
  return map;
}

/**
 * Locks and verifies an open accounting period for the given business date.
 * Logs blocked attempt to audit_logs outside the failing transaction if closed.
 */
export async function lockOpenPeriod(
  conn: PoolConnection,
  businessDate: string,
  auditContext?: { actorId: string; requestId?: string | null; clientIp?: string | null; action?: string }
): Promise<{ id: string; periodCode: string }> {
  const period = await queryOne<RowDataPacket>(
    conn,
    `SELECT id, period_code, status
     FROM accounting_periods
     WHERE ? BETWEEN starts_on AND ends_on
     FOR UPDATE`,
    [businessDate]
  );

  if (!period) {
    throw unprocessable(
      `Periode akuntansi untuk tanggal buku ${businessDate} belum tersedia`,
      "PERIOD_NOT_FOUND"
    );
  }

  if (period.status !== "OPEN") {
    if (auditContext) {
      // Write audit record on separate pool connection so it survives transaction rollback (Section 12)
      await writeAuditLog(getPool(), {
        actorId: auditContext.actorId,
        action: "PERIOD_CLOSED_REJECTED",
        entityType: "accounting_periods",
        entityId: String(period.id),
        requestId: auditContext.requestId,
        after: { businessDate, periodCode: period.period_code, attemptedAction: auditContext.action },
        clientIp: auditContext.clientIp
      });
    }
    throw conflict(
      `Periode akuntansi ${period.period_code} sudah dikunci (CLOSED). Transaksi pada tanggal ${businessDate} ditolak.`,
      "PERIOD_CLOSED"
    );
  }

  return { id: String(period.id), periodCode: String(period.period_code) };
}

/**
 * Creates a business_event record without posting a journal (used only when an event
 * must first produce stock_movements before postEvent creates the linked journal).
 * Prefer postEvent() directly whenever possible, or pass existingEventId to postEvent().
 */
export async function createBusinessEvent(
  conn: PoolConnection,
  input: {
    eventKey: string;
    eventType: string;
    sourceType: string;
    sourceId: string;
    businessDate: string;
    actorId: string;
    requestId?: string | null;
  }
): Promise<string> {
  if (!VALID_SOURCE_TYPES.has(input.sourceType)) {
    throw unprocessable(`Tipe sumber kejadian tidak dikenal: ${input.sourceType}`, "INVALID_SOURCE_TYPE");
  }

  const res = await execSql(
    conn,
    `INSERT INTO business_events
      (event_key, event_type, source_type, source_id, business_date, occurred_at, actor_id, request_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.eventKey,
      input.eventType,
      input.sourceType,
      input.sourceId,
      input.businessDate,
      nowUtcSql(),
      input.actorId,
      input.requestId ?? null
    ]
  );
  return String(res.insertId);
}

/**
 * SINGLE CENTRALIZED POSTING SERVICE (Section 7.3)
 * Validates open period, active postable accounts, cash-flow classification, exact integer IDR,
 * strictly positive single-sided lines, and exact debit === credit balance inside the caller's
 * MySQL transaction.
 */
export async function postEvent(
  conn: PoolConnection,
  input: PostEventInput & { existingEventId?: string }
): Promise<PostedEventResult> {
  if (!VALID_SOURCE_TYPES.has(input.sourceType)) {
    throw unprocessable(`Tipe sumber kejadian tidak sah: ${input.sourceType}`, "INVALID_SOURCE_TYPE");
  }

  // Filter out zero-value lines per Section 7.2 ("Hilangkan sisi bernilai nol")
  const activeLines = input.lines
    .map((line) => {
      const debit = dec(line.debit ?? 0);
      const credit = dec(line.credit ?? 0);
      return { ...line, debit, credit };
    })
    .filter((l) => !(l.debit.isZero() && l.credit.isZero()));

  if (activeLines.length < 2) {
    throw unprocessable(
      "Jurnal akuntansi minimal harus memiliki 2 baris yang seimbang",
      "JOURNAL_MIN_LINES"
    );
  }

  // Lock & validate open accounting period
  const period = await lockOpenPeriod(conn, input.businessDate, {
    actorId: input.actorId,
    requestId: input.requestId,
    clientIp: input.clientIp,
    action: input.eventType
  });

  // Load and verify all referenced accounts
  const accountIdSet = [...new Set(activeLines.map((l) => String(l.accountId)))];
  const placeholders = accountIdSet.map(() => "?").join(",");
  const accountRows = await queryRows<RowDataPacket>(
    conn,
    `SELECT id, code, name, is_postable, is_cash_equivalent, is_active
     FROM accounts
     WHERE id IN (${placeholders})`,
    accountIdSet
  );
  const accountMap = new Map<string, RowDataPacket>();
  for (const row of accountRows) {
    accountMap.set(String(row.id), row);
  }

  let totalDebit = dec(0);
  let totalCredit = dec(0);

  for (const line of activeLines) {
    const acc = accountMap.get(String(line.accountId));
    if (!acc) {
      throw unprocessable(`Akun ID ${line.accountId} tidak ditemukan`, "INVALID_ACCOUNT");
    }
    if (!acc.is_active || !acc.is_postable) {
      throw unprocessable(
        `Akun ${acc.code} (${acc.name}) tidak aktif atau bukan akun detail yang dapat diposting`,
        "ACCOUNT_NOT_POSTABLE"
      );
    }
    if (!line.debit.isInteger() || !line.credit.isInteger()) {
      throw unprocessable(
        "Seluruh nominal jurnal harus dalam rupiah penuh (bilangan bulat)",
        "JOURNAL_NON_INTEGER_IDR"
      );
    }
    if (line.debit.isNegative() || line.credit.isNegative()) {
      throw unprocessable("Nominal debit dan kredit tidak boleh negatif", "JOURNAL_NEGATIVE_AMOUNT");
    }
    const bothPositive = line.debit.gt(0) && line.credit.gt(0);
    const bothZero = line.debit.isZero() && line.credit.isZero();
    if (bothPositive || bothZero) {
      throw unprocessable(
        "Setiap baris jurnal harus mengisi tepat satu sisi positif (debit atau kredit)",
        "JOURNAL_INVALID_LINE_SIDES"
      );
    }

    const isCash = Number(acc.is_cash_equivalent) === 1;
    if (isCash && !line.cashFlowClass) {
      throw unprocessable(
        `Baris kas/bank (${acc.code}) wajib menyertakan klasifikasi arus kas`,
        "CASH_FLOW_CLASS_REQUIRED"
      );
    }
    if (!isCash && line.cashFlowClass) {
      throw unprocessable(
        `Baris non-kas/bank (${acc.code}) harus memiliki klasifikasi arus kas NULL`,
        "CASH_FLOW_CLASS_FORBIDDEN"
      );
    }

    totalDebit = totalDebit.plus(line.debit);
    totalCredit = totalCredit.plus(line.credit);
  }

  if (!totalDebit.equals(totalCredit)) {
    throw unprocessable(
      `Jurnal tidak seimbang: total debit Rp${totalDebit.toFixed(0)} != total kredit Rp${totalCredit.toFixed(0)}`,
      "JOURNAL_UNBALANCED",
      { totalDebit: totalDebit.toFixed(0), totalCredit: totalCredit.toFixed(0) }
    );
  }

  const eventId =
    input.existingEventId ??
    (await createBusinessEvent(conn, {
      eventKey: input.eventKey,
      eventType: input.eventType,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      businessDate: input.businessDate,
      actorId: input.actorId,
      requestId: input.requestId
    }));

  const journalNo = await nextDocumentNo(conn, "JOURNAL", input.businessDate);
  const postedAt = nowUtcSql();

  const jeInsert = await execSql(
    conn,
    `INSERT INTO journal_entries
      (journal_no, event_id, period_id, entry_date, description, status, posted_at, posted_by, reversal_of_id, approval_id)
     VALUES (?, ?, ?, ?, ?, 'POSTED', ?, ?, ?, ?)`,
    [
      journalNo,
      eventId,
      period.id,
      input.businessDate,
      input.description.slice(0, 500),
      postedAt,
      input.actorId,
      input.reversalOfId ?? null,
      input.approvalId ?? null
    ]
  );
  const journalEntryId = String(jeInsert.insertId);

  for (let idx = 0; idx < activeLines.length; idx += 1) {
    const line = activeLines[idx];
    const acc = accountMap.get(String(line.accountId))!;
    const isCash = Number(acc.is_cash_equivalent) === 1;
    await execSql(
      conn,
      `INSERT INTO journal_lines
        (journal_entry_id, line_no, account_id, debit, credit, memo, cash_flow_class, shift_id, order_id, supplier_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        journalEntryId,
        idx + 1,
        line.accountId,
        idrStr(line.debit),
        idrStr(line.credit),
        line.memo ? line.memo.slice(0, 255) : null,
        isCash ? line.cashFlowClass ?? null : null,
        line.shiftId ?? null,
        line.orderId ?? null,
        line.supplierId ?? null
      ]
    );
  }

  await writeAuditLog(conn, {
    actorId: input.actorId,
    action: "JOURNAL_POSTED",
    entityType: "journal_entries",
    entityId: journalEntryId,
    requestId: input.requestId,
    after: {
      journalNo,
      eventType: input.eventType,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      entryDate: input.businessDate,
      totalDebit: idrStr(totalDebit),
      totalCredit: idrStr(totalCredit),
      lineCount: activeLines.length
    },
    clientIp: input.clientIp
  });

  return {
    eventId,
    journalEntryId,
    journalNo,
    periodId: period.id,
    totalDebit: idrStr(totalDebit),
    totalCredit: idrStr(totalCredit)
  };
}

/**
 * Reverses a POSTED journal entry by creating a counter-entry on the specified business date.
 * Neither the original journal nor the reversal is deleted (Section 7.3 step 8).
 */
export async function reverseJournalEntry(
  conn: PoolConnection,
  params: {
    originalJournalId: string;
    businessDate: string;
    reason: string;
    actorId: string;
    approvalId: string;
    requestId?: string | null;
    clientIp?: string | null;
  }
): Promise<PostedEventResult> {
  const original = await queryOne<RowDataPacket>(
    conn,
    `SELECT je.id, je.journal_no, je.description, je.reversal_of_id
     FROM journal_entries je
     WHERE je.id = ?
     FOR UPDATE`,
    [params.originalJournalId]
  );

  if (!original) {
    throw notFound("Jurnal asli tidak ditemukan");
  }

  const alreadyReversed = await queryOne<RowDataPacket>(
    conn,
    `SELECT id FROM journal_entries WHERE reversal_of_id = ?`,
    [params.originalJournalId]
  );
  if (alreadyReversed) {
    throw conflict("Jurnal ini sudah pernah dibalik sebelumnya", "JOURNAL_ALREADY_REVERSED");
  }

  const origLines = await queryRows<RowDataPacket>(
    conn,
    `SELECT account_id, debit, credit, memo, cash_flow_class, shift_id, order_id, supplier_id
     FROM journal_lines
     WHERE journal_entry_id = ?
     ORDER BY line_no ASC`,
    [params.originalJournalId]
  );

  const reversedLines: JournalLineInput[] = origLines.map((l) => ({
    accountId: String(l.account_id),
    debit: String(l.credit),
    credit: String(l.debit),
    memo: `Pembalik ${original.journal_no}: ${params.reason}`,
    cashFlowClass: l.cash_flow_class ? (String(l.cash_flow_class) as CashFlowClass) : null,
    shiftId: l.shift_id ? String(l.shift_id) : null,
    orderId: l.order_id ? String(l.order_id) : null,
    supplierId: l.supplier_id ? String(l.supplier_id) : null
  }));

  return postEvent(conn, {
    eventKey: `JOURNAL_REVERSAL:${params.originalJournalId}`,
    eventType: "JOURNAL_REVERSAL",
    sourceType: "JOURNAL_REVERSAL",
    sourceId: params.originalJournalId,
    businessDate: params.businessDate,
    description: `Jurnal pembalik ${original.journal_no} — ${params.reason}`,
    actorId: params.actorId,
    approvalId: params.approvalId,
    reversalOfId: params.originalJournalId,
    requestId: params.requestId,
    clientIp: params.clientIp,
    lines: reversedLines
  });
}
