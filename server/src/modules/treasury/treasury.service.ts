import { PoolConnection, RowDataPacket } from "mysql2/promise";
import { execSql, queryOne, queryRows } from "../../config/db.js";
import { dec, idrStr, NumericInput, roundIdr } from "../../utils/decimal.js";
import { conflict, notFound, unprocessable } from "../../utils/errors.js";
import { nextDocumentNo } from "../../utils/numberSequence.js";
import { businessDateJakarta, nowUtcSql } from "../../utils/time.js";
import {
  CashFlowClass,
  JournalLineInput,
  postEvent,
  resolveMappedAccountId
} from "../accounting/accounting.service.js";
import { consumeVerifiedApproval, createApprovalRequest } from "../approvals/approvals.service.js";
import { writeAuditLog } from "../audit/audit.service.js";

export type TreasuryKind =
  | "OPENING_CAPITAL"
  | "CAPITAL_INJECTION"
  | "OWNER_DRAW"
  | "CASH_TO_BANK"
  | "BANK_TO_CASH"
  | "CASH_SHORTAGE"
  | "CASH_SURPLUS";

export async function createAndPostTreasuryTransaction(
  conn: PoolConnection,
  params: {
    kind: TreasuryKind;
    amount: NumericInput;
    sourceAccountId?: string | null;
    destinationAccountId?: string | null;
    sourceShiftId?: string | null;
    destinationShiftId?: string | null;
    businessDate?: string;
    reason: string;
    evidenceFileId?: string | null;
    approvalId?: string | null;
    actorId: string;
    requestId?: string | null;
    clientIp?: string | null;
  }
) {
  const amount = roundIdr(params.amount);
  if (amount.lte(0)) {
    throw unprocessable("Nominal transaksi kas/bank/modal harus positif", "INVALID_TREASURY_AMOUNT");
  }

  const cashAccId = await resolveMappedAccountId(conn, "CASH_DRAWER");
  const bankAccId = await resolveMappedAccountId(conn, "BANK");
  const equityAccId = await resolveMappedAccountId(conn, "OWNER_EQUITY");
  const drawAccId = await resolveMappedAccountId(conn, "OWNER_DRAW");
  const shortageAccId = await resolveMappedAccountId(conn, "EXP_CASH_SHORTAGE");
  const surplusAccId = await resolveMappedAccountId(conn, "OTHER_INC_CASH_SURPLUS");

  const bDate = params.businessDate ?? businessDateJakarta();
  const docNo = await nextDocumentNo(conn, "TREASURY", bDate);
  const nowSql = nowUtcSql();

  let srcAccId = params.sourceAccountId ?? null;
  let dstAccId = params.destinationAccountId ?? null;
  let lines: JournalLineInput[] = [];

  if (params.kind === "OPENING_CAPITAL" || params.kind === "CAPITAL_INJECTION") {
    dstAccId = dstAccId ?? cashAccId;
    srcAccId = equityAccId;
    const cfClass: CashFlowClass = params.kind === "OPENING_CAPITAL" ? "OPENING" : "FINANCING";
    lines = [
      {
        accountId: dstAccId,
        debit: amount,
        memo: `${params.kind === "OPENING_CAPITAL" ? "Saldo kas pembukaan" : "Setoran modal pemilik"} ${docNo}: ${params.reason}`,
        cashFlowClass: cfClass,
        shiftId: params.destinationShiftId ?? null
      },
      {
        accountId: equityAccId,
        credit: amount,
        memo: `Modal pemilik ${docNo}: ${params.reason}`
      }
    ];
  } else if (params.kind === "OWNER_DRAW") {
    srcAccId = srcAccId ?? bankAccId;
    dstAccId = drawAccId;
    lines = [
      {
        accountId: drawAccId,
        debit: amount,
        memo: `Penarikan pemilik ${docNo}: ${params.reason}`
      },
      {
        accountId: srcAccId,
        credit: amount,
        memo: `Pengeluaran kas/bank penarikan pemilik ${docNo}`,
        cashFlowClass: "FINANCING",
        shiftId: params.sourceShiftId ?? null
      }
    ];
  } else if (params.kind === "CASH_TO_BANK") {
    srcAccId = srcAccId ?? cashAccId;
    dstAccId = dstAccId ?? bankAccId;
    lines = [
      {
        accountId: dstAccId,
        debit: amount,
        memo: `Setoran kas ke bank ${docNo}: ${params.reason}`,
        cashFlowClass: "INTERNAL_TRANSFER",
        shiftId: params.destinationShiftId ?? null
      },
      {
        accountId: srcAccId,
        credit: amount,
        memo: `Kas laci disetor ke bank ${docNo}: ${params.reason}`,
        cashFlowClass: "INTERNAL_TRANSFER",
        shiftId: params.sourceShiftId ?? null
      }
    ];
  } else if (params.kind === "BANK_TO_CASH") {
    srcAccId = srcAccId ?? bankAccId;
    dstAccId = dstAccId ?? cashAccId;
    lines = [
      {
        accountId: dstAccId,
        debit: amount,
        memo: `Tarik tunai dari bank ke kas ${docNo}: ${params.reason}`,
        cashFlowClass: "INTERNAL_TRANSFER",
        shiftId: params.destinationShiftId ?? null
      },
      {
        accountId: srcAccId,
        credit: amount,
        memo: `Pengeluaran bank untuk kas laci ${docNo}: ${params.reason}`,
        cashFlowClass: "INTERNAL_TRANSFER",
        shiftId: params.sourceShiftId ?? null
      }
    ];
  } else if (params.kind === "CASH_SHORTAGE") {
    srcAccId = srcAccId ?? cashAccId;
    dstAccId = shortageAccId;
    lines = [
      { accountId: shortageAccId, debit: amount, memo: `Selisih kas kurang ${docNo}: ${params.reason}`, shiftId: params.sourceShiftId ?? null },
      { accountId: srcAccId, credit: amount, memo: `Pengurangan kas laci ${docNo}`, cashFlowClass: "OPERATING", shiftId: params.sourceShiftId ?? null }
    ];
  } else if (params.kind === "CASH_SURPLUS") {
    srcAccId = surplusAccId;
    dstAccId = dstAccId ?? cashAccId;
    lines = [
      { accountId: dstAccId, debit: amount, memo: `Penambahan kas laci ${docNo}`, cashFlowClass: "OPERATING", shiftId: params.destinationShiftId ?? null },
      { accountId: surplusAccId, credit: amount, memo: `Selisih kas lebih disetujui ${docNo}: ${params.reason}`, shiftId: params.destinationShiftId ?? null }
    ];
  }

  const ins = await execSql(
    conn,
    `INSERT INTO treasury_transactions
      (document_no, kind, source_account_id, destination_account_id, amount,
       source_shift_id, destination_shift_id, business_date, reason, evidence_file_id, approval_id, status, created_by, posted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'POSTED', ?, ?)`,
    [
      docNo,
      params.kind,
      srcAccId,
      dstAccId,
      idrStr(amount),
      params.sourceShiftId ?? null,
      params.destinationShiftId ?? null,
      bDate,
      params.reason.slice(0, 500),
      params.evidenceFileId ?? null,
      params.approvalId ?? null,
      params.actorId,
      nowSql
    ]
  );
  const treasuryId = String(ins.insertId);

  const posted = await postEvent(conn, {
    eventKey: `TREASURY:${treasuryId}`,
    eventType: `TREASURY_${params.kind}`,
    sourceType: params.kind === "OPENING_CAPITAL" ? "OPENING_CAPITAL" : "TREASURY_TRANSACTION",
    sourceId: treasuryId,
    businessDate: bDate,
    description: `${params.kind} ${docNo}: ${params.reason}`,
    actorId: params.actorId,
    approvalId: params.approvalId ?? null,
    requestId: params.requestId,
    clientIp: params.clientIp,
    lines
  });

  await writeAuditLog(conn, {
    actorId: params.actorId,
    action: `TREASURY_${params.kind}_POSTED`,
    entityType: "treasury_transactions",
    entityId: treasuryId,
    requestId: params.requestId,
    after: { docNo, kind: params.kind, amount: idrStr(amount), journalNo: posted.journalNo },
    clientIp: params.clientIp
  });

  return {
    treasury_id: treasuryId,
    document_no: docNo,
    kind: params.kind,
    amount: idrStr(amount),
    journal_no: posted.journalNo,
    journal_entry_id: posted.journalEntryId
  };
}

/**
 * Manual Adjusting Journal Entry with mandatory maker-checker approval (Section 3 & 7).
 */
export async function createManualAdjustment(
  conn: PoolConnection,
  params: {
    businessDate: string;
    reason: string;
    evidenceFileId?: string | null;
    lines: Array<{
      accountId: string;
      debit?: NumericInput;
      credit?: NumericInput;
      memo?: string | null;
      cashFlowClass?: CashFlowClass;
    }>;
    actorId: string;
    requestId?: string | null;
    clientIp?: string | null;
  }
) {
  if (params.lines.length < 2) {
    throw unprocessable("Jurnal penyesuaian minimal memerlukan 2 baris", "JOURNAL_MIN_LINES");
  }
  let sumD = dec(0);
  let sumC = dec(0);
  for (const l of params.lines) {
    const d = dec(l.debit ?? 0);
    const c = dec(l.credit ?? 0);
    if (!d.isInteger() || !c.isInteger() || d.isNegative() || c.isNegative()) {
      throw unprocessable("Nominal jurnal penyesuaian harus rupiah bulat non-negatif", "INVALID_MANUAL_LINE");
    }
    sumD = sumD.plus(d);
    sumC = sumC.plus(c);
  }
  if (!sumD.equals(sumC) || sumD.lte(0)) {
    throw unprocessable("Total debit dan kredit jurnal penyesuaian harus sama dan positif", "JOURNAL_UNBALANCED");
  }

  const docNo = await nextDocumentNo(conn, "MANUAL_ADJUSTMENT", params.businessDate);
  const ins = await execSql(
    conn,
    `INSERT INTO manual_adjustments
      (document_no, reason, business_date, evidence_file_id, requested_by, status)
     VALUES (?, ?, ?, ?, ?, 'PENDING_APPROVAL')`,
    [docNo, params.reason.slice(0, 500), params.businessDate, params.evidenceFileId ?? null, params.actorId]
  );
  const adjId = String(ins.insertId);

  for (let i = 0; i < params.lines.length; i += 1) {
    const l = params.lines[i];
    await execSql(
      conn,
      `INSERT INTO manual_adjustment_lines (adjustment_id, line_no, account_id, debit, credit, memo, cash_flow_class)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [adjId, i + 1, l.accountId, idrStr(l.debit ?? 0), idrStr(l.credit ?? 0), l.memo ?? null, l.cashFlowClass ?? null]
    );
  }

  const approval = await createApprovalRequest(conn, {
    actionType: "MANUAL_ADJUSTMENT",
    entityType: "manual_adjustments",
    entityId: adjId,
    entityVersion: 1,
    payload: {
      adjustmentId: adjId,
      businessDate: params.businessDate,
      total: idrStr(sumD),
      lines: params.lines.map((l) => ({
        accountId: String(l.accountId),
        debit: idrStr(l.debit ?? 0),
        credit: idrStr(l.credit ?? 0)
      }))
    },
    amount: sumD,
    requestedBy: params.actorId,
    reason: params.reason,
    requestId: params.requestId,
    clientIp: params.clientIp
  });

  await execSql(conn, `UPDATE manual_adjustments SET approval_id = ? WHERE id = ?`, [approval.id, adjId]);

  return {
    adjustment_id: adjId,
    document_no: docNo,
    approval_id: approval.id,
    status: "PENDING_APPROVAL",
    total_amount: idrStr(sumD)
  };
}

export async function postManualAdjustment(
  conn: PoolConnection,
  params: {
    adjustmentId: string;
    actorId: string;
    requestId?: string | null;
    clientIp?: string | null;
  }
) {
  const adj = await queryOne<RowDataPacket>(
    conn,
    `SELECT * FROM manual_adjustments WHERE id = ? FOR UPDATE`,
    [params.adjustmentId]
  );
  if (!adj) throw notFound("Dokumen jurnal penyesuaian tidak ditemukan");
  if (adj.status === "POSTED") throw conflict("Jurnal penyesuaian sudah diposting", "ALREADY_POSTED");
  if (!adj.approval_id) throw conflict("Jurnal penyesuaian belum memiliki persetujuan", "APPROVAL_REQUIRED");

  const lines = await queryRows<RowDataPacket>(
    conn,
    `SELECT * FROM manual_adjustment_lines WHERE adjustment_id = ? ORDER BY line_no ASC`,
    [adj.id]
  );
  const sumD = lines.reduce((acc, l) => acc.plus(dec(l.debit)), dec(0));

  await consumeVerifiedApproval(conn, {
    approvalId: String(adj.approval_id),
    expectedActionType: "MANUAL_ADJUSTMENT",
    expectedEntityType: "manual_adjustments",
    expectedEntityId: String(adj.id),
    expectedPayload: {
      adjustmentId: String(adj.id),
      businessDate: String(adj.business_date),
      total: idrStr(sumD),
      lines: lines.map((l) => ({
        accountId: String(l.account_id),
        debit: String(l.debit),
        credit: String(l.credit)
      }))
    }
  });

  const posted = await postEvent(conn, {
    eventKey: `MANUAL_ADJUSTMENT:${adj.id}`,
    eventType: "MANUAL_ADJUSTMENT_POSTED",
    sourceType: "MANUAL_ADJUSTMENT",
    sourceId: String(adj.id),
    businessDate: String(adj.business_date),
    description: `Jurnal penyesuaian ${adj.document_no}: ${adj.reason}`,
    actorId: params.actorId,
    approvalId: String(adj.approval_id),
    requestId: params.requestId,
    clientIp: params.clientIp,
    lines: lines.map((l) => ({
      accountId: String(l.account_id),
      debit: String(l.debit),
      credit: String(l.credit),
      memo: l.memo ? String(l.memo) : String(adj.reason),
      cashFlowClass: l.cash_flow_class ? (String(l.cash_flow_class) as CashFlowClass) : null
    }))
  });

  await execSql(
    conn,
    `UPDATE manual_adjustments SET status = 'POSTED', posted_at = ?, row_version = row_version + 1 WHERE id = ?`,
    [nowUtcSql(), adj.id]
  );

  return {
    adjustment_id: String(adj.id),
    document_no: String(adj.document_no),
    status: "POSTED",
    journal_no: posted.journalNo,
    journal_entry_id: posted.journalEntryId
  };
}
