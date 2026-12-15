import { PoolConnection, RowDataPacket } from "mysql2/promise";
import { DbConn, execSql, queryOne, queryRows } from "../../config/db.js";
import { dec, idrStr, NumericInput } from "../../utils/decimal.js";
import { conflict, notFound, unprocessable } from "../../utils/errors.js";
import { nextDocumentNo } from "../../utils/numberSequence.js";
import { businessDateJakarta, nowUtcSql } from "../../utils/time.js";
import { postEvent, resolveMappedAccountId } from "../accounting/accounting.service.js";
import { consumeVerifiedApproval, createApprovalRequest } from "../approvals/approvals.service.js";
import { writeAuditLog } from "../audit/audit.service.js";

/**
 * Opens a cashier shift on a register.
 * Opening cash is an existing balance — opening a shift NEVER creates a capital or sales journal (Section 5.1 & 7.2).
 */
export async function openShift(
  conn: PoolConnection,
  params: {
    registerId: string;
    cashierId: string;
    openingCash: NumericInput;
    businessDate?: string;
    requestId?: string | null;
    clientIp?: string | null;
  }
): Promise<RowDataPacket> {
  const reg = await queryOne<RowDataPacket>(
    conn,
    `SELECT * FROM registers WHERE id = ? AND is_active = 1 FOR UPDATE`,
    [params.registerId]
  );
  if (!reg) throw notFound("Laci kasir tidak ditemukan atau tidak aktif");

  const existing = await queryOne<RowDataPacket>(
    conn,
    `SELECT id, shift_no FROM shifts WHERE register_id = ? AND status IN ('OPEN', 'COUNTED') FOR UPDATE`,
    [params.registerId]
  );
  if (existing) {
    throw conflict(
      `Laci ${reg.name} masih memiliki sif aktif (${existing.shift_no}). Tutup sif tersebut terlebih dahulu.`,
      "SHIFT_ALREADY_OPEN"
    );
  }

  const opening = dec(params.openingCash);
  if (opening.isNegative() || !opening.isInteger()) {
    throw unprocessable("Saldo kas awal harus berupa angka rupiah non-negatif", "INVALID_OPENING_CASH");
  }

  const bDate = params.businessDate ?? businessDateJakarta();
  const shiftNo = await nextDocumentNo(conn, "SHIFT", bDate);
  const openedAt = nowUtcSql();

  const ins = await execSql(
    conn,
    `INSERT INTO shifts (shift_no, register_id, cashier_id, business_date, opened_at, opening_cash, status)
     VALUES (?, ?, ?, ?, ?, ?, 'OPEN')`,
    [shiftNo, params.registerId, params.cashierId, bDate, openedAt, idrStr(opening)]
  );
  const shiftId = String(ins.insertId);

  await writeAuditLog(conn, {
    actorId: params.cashierId,
    action: "SHIFT_OPENED",
    entityType: "shifts",
    entityId: shiftId,
    requestId: params.requestId,
    after: { shiftNo, registerId: params.registerId, openingCash: idrStr(opening), businessDate: bDate },
    clientIp: params.clientIp
  });

  const created = await queryOne<RowDataPacket>(conn, `SELECT * FROM shifts WHERE id = ?`, [shiftId]);
  return created!;
}

/**
 * Computes exact shift cash drawer reconciliation from POSTED journal lines bound to shift_id
 * plus QRIS summary, open orders, pending QRIS, cancellations, and refunds (Section 5.1 & 8).
 */
export async function computeShiftReconciliation(conn: DbConn, shiftId: string) {
  const shift = await queryOne<RowDataPacket>(
    conn,
    `SELECT s.*, r.code AS register_code, r.name AS register_name, r.cash_account_id,
            u.full_name AS cashier_name, chk.full_name AS checked_by_name
     FROM shifts s
     JOIN registers r ON r.id = s.register_id
     JOIN users u ON u.id = s.cashier_id
     LEFT JOIN users chk ON chk.id = s.checked_by
     WHERE s.id = ?`,
    [shiftId]
  );
  if (!shift) throw notFound("Sif tidak ditemukan");

  // Drawer movements from POSTED journals strictly on the register's cash account for this shift_id
  const movementRow = await queryOne<RowDataPacket>(
    conn,
    `SELECT
       COALESCE(SUM(jl.debit), 0) AS cash_in_total,
       COALESCE(SUM(jl.credit), 0) AS cash_out_total
     FROM journal_lines jl
     JOIN journal_entries je ON je.id = jl.journal_entry_id
     WHERE je.status = 'POSTED'
       AND jl.account_id = ?
       AND jl.shift_id = ?
       AND (jl.cash_flow_class IS NULL OR jl.cash_flow_class <> 'OPENING')`,
    [shift.cash_account_id, shiftId]
  );

  // Detailed breakdown by event type
  const breakdownRows = await queryRows<RowDataPacket>(
    conn,
    `SELECT be.event_type,
            COALESCE(SUM(jl.debit), 0) AS debit_total,
            COALESCE(SUM(jl.credit), 0) AS credit_total,
            COUNT(DISTINCT je.id) AS entry_count
     FROM journal_lines jl
     JOIN journal_entries je ON je.id = jl.journal_entry_id
     JOIN business_events be ON be.id = je.event_id
     WHERE je.status = 'POSTED'
       AND jl.account_id = ?
       AND jl.shift_id = ?
       AND (jl.cash_flow_class IS NULL OR jl.cash_flow_class <> 'OPENING')
     GROUP BY be.event_type`,
    [shift.cash_account_id, shiftId]
  );

  // Informative cash change total & QRIS totals (QRIS never enters cash drawer!)
  const paySummary = await queryRows<RowDataPacket>(
    conn,
    `SELECT method, status,
            COUNT(*) AS tx_count,
            COALESCE(SUM(amount_applied), 0) AS amount_applied_total,
            COALESCE(SUM(COALESCE(cash_received, 0)), 0) AS cash_received_total,
            COALESCE(SUM(COALESCE(change_given, 0)), 0) AS change_given_total
     FROM payments
     WHERE shift_id = ?
     GROUP BY method, status`,
    [shiftId]
  );

  const openOrders = await queryRows<RowDataPacket>(
    conn,
    `SELECT o.id, o.order_no, o.status, o.payment_status, dt.table_no
     FROM orders o
     LEFT JOIN dining_tables dt ON dt.id = o.table_id
     WHERE o.shift_id = ? AND o.status NOT IN ('CLOSED', 'CANCELLED')`,
    [shiftId]
  );

  const pendingQris = await queryRows<RowDataPacket>(
    conn,
    `SELECT id, payment_no, order_id, amount_applied, status, merchant_ref
     FROM payments
     WHERE shift_id = ? AND method = 'QRIS' AND status IN ('PENDING', 'NEEDS_VERIFICATION')`,
    [shiftId]
  );

  const cancellationsRow = await queryOne<RowDataPacket>(
    conn,
    `SELECT COUNT(*) AS cnt
     FROM order_cancellations oc
     JOIN order_items oi ON oi.id = oc.order_item_id
     JOIN orders o ON o.id = oi.order_id
     WHERE o.shift_id = ?`,
    [shiftId]
  );

  const refundsRow = await queryOne<RowDataPacket>(
    conn,
    `SELECT COUNT(*) AS cnt, COALESCE(SUM(amount), 0) AS total_amount
     FROM refunds
     WHERE shift_id = ? AND status = 'COMPLETED'`,
    [shiftId]
  );

  const openingCash = dec(shift.opening_cash);
  const cashIn = dec(movementRow!.cash_in_total);
  const cashOut = dec(movementRow!.cash_out_total);
  const expectedCash = openingCash.plus(cashIn).minus(cashOut);
  const countedCash = shift.counted_cash !== null ? dec(shift.counted_cash) : null;
  const variance = countedCash !== null ? countedCash.minus(expectedCash) : null;

  return {
    shift: {
      id: String(shift.id),
      shift_no: String(shift.shift_no),
      register_id: String(shift.register_id),
      register_code: String(shift.register_code),
      register_name: String(shift.register_name),
      cash_account_id: String(shift.cash_account_id),
      cashier_id: String(shift.cashier_id),
      cashier_name: String(shift.cashier_name),
      checked_by_name: shift.checked_by_name ? String(shift.checked_by_name) : null,
      business_date: String(shift.business_date),
      opened_at: String(shift.opened_at),
      closed_at: shift.closed_at ? String(shift.closed_at) : null,
      status: String(shift.status),
      opening_cash: idrStr(openingCash),
      expected_cash: idrStr(expectedCash),
      counted_cash: countedCash !== null ? idrStr(countedCash) : null,
      variance: variance !== null ? idrStr(variance) : null,
      variance_approval_id: shift.variance_approval_id ? String(shift.variance_approval_id) : null,
      handover_note: shift.handover_note ? String(shift.handover_note) : null
    },
    cash_drawer: {
      opening_cash: idrStr(openingCash),
      cash_in: idrStr(cashIn),
      cash_out: idrStr(cashOut),
      expected_cash: idrStr(expectedCash),
      counted_cash: countedCash !== null ? idrStr(countedCash) : null,
      variance: variance !== null ? idrStr(variance) : null,
      breakdown: breakdownRows.map((b) => ({
        event_type: String(b.event_type),
        debit_total: String(b.debit_total),
        credit_total: String(b.credit_total),
        entry_count: Number(b.entry_count)
      }))
    },
    payment_summary: paySummary.map((p) => ({
      method: String(p.method),
      status: String(p.status),
      tx_count: Number(p.tx_count),
      amount_applied_total: String(p.amount_applied_total),
      cash_received_total: String(p.cash_received_total),
      change_given_total: String(p.change_given_total)
    })),
    open_orders: openOrders.map((o) => ({
      id: String(o.id),
      order_no: String(o.order_no),
      status: String(o.status),
      payment_status: String(o.payment_status),
      table_no: o.table_no ? String(o.table_no) : null
    })),
    pending_qris_payments: pendingQris.map((p) => ({
      id: String(p.id),
      payment_no: String(p.payment_no),
      order_id: String(p.order_id),
      amount_applied: String(p.amount_applied),
      status: String(p.status),
      merchant_ref: p.merchant_ref ? String(p.merchant_ref) : null
    })),
    cancellations_count: Number(cancellationsRow!.cnt),
    refunds_completed_count: Number(refundsRow!.cnt),
    refunds_completed_amount: String(refundsRow!.total_amount)
  };
}

/**
 * Step 1 of closing shift: cashier counts physical cash blind FIRST, then system reveals expected cash & variance.
 * If variance != 0, creates a maker-checker approval request automatically.
 */
export async function countShiftCash(
  conn: PoolConnection,
  params: {
    shiftId: string;
    countedCash: NumericInput;
    note?: string | null;
    actorId: string;
    requestId?: string | null;
    clientIp?: string | null;
  }
) {
  const shift = await queryOne<RowDataPacket>(conn, `SELECT * FROM shifts WHERE id = ? FOR UPDATE`, [
    params.shiftId
  ]);
  if (!shift) throw notFound("Sif tidak ditemukan");
  if (shift.status === "CLOSED") {
    throw conflict("Sif sudah ditutup dan dikunci", "SHIFT_ALREADY_CLOSED");
  }

  const counted = dec(params.countedCash);
  if (counted.isNegative() || !counted.isInteger()) {
    throw unprocessable("Kas fisik hasil hitung harus bilangan bulat non-negatif", "INVALID_COUNTED_CASH");
  }

  const recon = await computeShiftReconciliation(conn, params.shiftId);
  const expected = dec(recon.cash_drawer.expected_cash);
  const variance = counted.minus(expected);

  let approvalId: string | null = null;
  if (!variance.isZero()) {
    const approval = await createApprovalRequest(conn, {
      actionType: "SHIFT_VARIANCE",
      entityType: "shifts",
      entityId: params.shiftId,
      entityVersion: Number(shift.row_version) + 1,
      payload: {
        shiftId: params.shiftId,
        expectedCash: idrStr(expected),
        countedCash: idrStr(counted),
        variance: idrStr(variance)
      },
      amount: variance.abs(),
      requestedBy: params.actorId,
      reason:
        params.note && params.note.trim().length >= 3
          ? params.note.trim()
          : `Selisih kas penutupan sif ${shift.shift_no}: ${variance.gt(0) ? "lebih" : "kurang"} Rp${variance.abs().toFixed(0)}`,
      requestId: params.requestId,
      clientIp: params.clientIp
    });
    approvalId = approval.id;
  }

  await execSql(
    conn,
    `UPDATE shifts
     SET expected_cash = ?, counted_cash = ?, variance = ?, status = 'COUNTED',
         variance_approval_id = ?, handover_note = COALESCE(?, handover_note),
         row_version = row_version + 1
     WHERE id = ?`,
    [idrStr(expected), idrStr(counted), idrStr(variance), approvalId, params.note ?? null, params.shiftId]
  );

  await writeAuditLog(conn, {
    actorId: params.actorId,
    action: "SHIFT_CASH_COUNTED",
    entityType: "shifts",
    entityId: params.shiftId,
    requestId: params.requestId,
    after: {
      expectedCash: idrStr(expected),
      countedCash: idrStr(counted),
      variance: idrStr(variance),
      varianceApprovalId: approvalId
    },
    clientIp: params.clientIp
  });

  return computeShiftReconciliation(conn, params.shiftId);
}

/**
 * Step 2 of closing shift: locks the shift permanently after verifying physical count,
 * open orders / pending QRIS checks, and variance approval (posting shortage/surplus journal if variance != 0).
 */
export async function closeShift(
  conn: PoolConnection,
  params: {
    shiftId: string;
    handoverNote?: string | null;
    allowOpenOrdersHandover?: boolean;
    actorId: string;
    requestId?: string | null;
    clientIp?: string | null;
  }
) {
  const shift = await queryOne<RowDataPacket>(conn, `SELECT * FROM shifts WHERE id = ? FOR UPDATE`, [
    params.shiftId
  ]);
  if (!shift) throw notFound("Sif tidak ditemukan");
  if (shift.status === "CLOSED") {
    throw conflict("Sif sudah ditutup sebelumnya", "SHIFT_ALREADY_CLOSED");
  }
  if (shift.counted_cash === null) {
    throw unprocessable("Masukkan perhitungan kas fisik terlebih dahulu sebelum menutup sif", "SHIFT_NOT_COUNTED");
  }

  const recon = await computeShiftReconciliation(conn, params.shiftId);
  if (recon.pending_qris_payments.length > 0) {
    throw conflict(
      `Masih ada ${recon.pending_qris_payments.length} pembayaran QRIS berstatus tertunda/perlu verifikasi pada sif ini.`,
      "SHIFT_PENDING_QRIS"
    );
  }
  if (recon.open_orders.length > 0 && !params.allowOpenOrdersHandover) {
    throw conflict(
      `Masih ada ${recon.open_orders.length} pesanan terbuka pada sif ini. Selesaikan pesanan atau konfirmasi berita acara serah terima tagihan.`,
      "SHIFT_OPEN_ORDERS"
    );
  }

  // Recompute expected cash at exact close time to detect late changes
  const expected = dec(recon.cash_drawer.expected_cash);
  const counted = dec(shift.counted_cash);
  const variance = counted.minus(expected);

  let checkedBy: string | null = null;
  let varianceJournalNo: string | null = null;

  if (!variance.isZero()) {
    if (!shift.variance_approval_id) {
      throw conflict("Selisih kas sif memerlukan persetujuan manajer/pemilik terlebih dahulu", "VARIANCE_APPROVAL_REQUIRED");
    }
    const approval = await consumeVerifiedApproval(conn, {
      approvalId: String(shift.variance_approval_id),
      expectedActionType: "SHIFT_VARIANCE",
      expectedEntityType: "shifts",
      expectedEntityId: params.shiftId,
      expectedPayload: {
        shiftId: params.shiftId,
        expectedCash: idrStr(expected),
        countedCash: idrStr(counted),
        variance: idrStr(variance)
      }
    });
    checkedBy = String(approval.decided_by);

    const reg = await queryOne<RowDataPacket>(conn, `SELECT cash_account_id FROM registers WHERE id = ?`, [
      shift.register_id
    ]);
    const cashAccId = String(reg!.cash_account_id);
    const absVar = variance.abs();

    if (variance.isNegative()) {
      const shortageAccId = await resolveMappedAccountId(conn, "EXP_CASH_SHORTAGE");
      const posted = await postEvent(conn, {
        eventKey: `SHIFT_VARIANCE:${params.shiftId}`,
        eventType: "SHIFT_CASH_SHORTAGE",
        sourceType: "TREASURY_TRANSACTION",
        sourceId: params.shiftId,
        businessDate: String(shift.business_date),
        description: `Selisih kas kurang tutup sif ${shift.shift_no}`,
        actorId: params.actorId,
        approvalId: String(shift.variance_approval_id),
        requestId: params.requestId,
        clientIp: params.clientIp,
        lines: [
          { accountId: shortageAccId, debit: absVar, memo: `Selisih kas kurang sif ${shift.shift_no}`, shiftId: params.shiftId },
          { accountId: cashAccId, credit: absVar, memo: `Penyesuaian kas fisik sif ${shift.shift_no}`, cashFlowClass: "OPERATING", shiftId: params.shiftId }
        ]
      });
      varianceJournalNo = posted.journalNo;
    } else {
      const surplusAccId = await resolveMappedAccountId(conn, "OTHER_INC_CASH_SURPLUS");
      const posted = await postEvent(conn, {
        eventKey: `SHIFT_VARIANCE:${params.shiftId}`,
        eventType: "SHIFT_CASH_SURPLUS",
        sourceType: "TREASURY_TRANSACTION",
        sourceId: params.shiftId,
        businessDate: String(shift.business_date),
        description: `Selisih kas lebih tutup sif ${shift.shift_no}`,
        actorId: params.actorId,
        approvalId: String(shift.variance_approval_id),
        requestId: params.requestId,
        clientIp: params.clientIp,
        lines: [
          { accountId: cashAccId, debit: absVar, memo: `Penyesuaian kas fisik lebih sif ${shift.shift_no}`, cashFlowClass: "OPERATING", shiftId: params.shiftId },
          { accountId: surplusAccId, credit: absVar, memo: `Selisih kas lebih disetujui sif ${shift.shift_no}`, shiftId: params.shiftId }
        ]
      });
      varianceJournalNo = posted.journalNo;
    }
  }

  const closedAt = nowUtcSql();
  await execSql(
    conn,
    `UPDATE shifts
     SET expected_cash = ?, variance = ?, status = 'CLOSED', closed_at = ?,
         checked_by = COALESCE(?, checked_by),
         handover_note = COALESCE(?, handover_note),
         row_version = row_version + 1
     WHERE id = ?`,
    [idrStr(expected), idrStr(variance), closedAt, checkedBy, params.handoverNote ?? null, params.shiftId]
  );

  await writeAuditLog(conn, {
    actorId: params.actorId,
    action: "SHIFT_CLOSED",
    entityType: "shifts",
    entityId: params.shiftId,
    requestId: params.requestId,
    after: {
      expectedCash: idrStr(expected),
      countedCash: idrStr(counted),
      variance: idrStr(variance),
      varianceJournalNo,
      handoverNote: params.handoverNote ?? null
    },
    clientIp: params.clientIp
  });

  const finalRecon = await computeShiftReconciliation(conn, params.shiftId);
  return { ...finalRecon, variance_journal_no: varianceJournalNo };
}
