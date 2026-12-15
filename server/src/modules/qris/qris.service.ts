import { PoolConnection, RowDataPacket } from "mysql2/promise";
import { DbConn, execSql, queryOne, queryRows } from "../../config/db.js";
import { dec, idrStr, NumericInput } from "../../utils/decimal.js";
import { conflict, notFound, unprocessable } from "../../utils/errors.js";
import { nextDocumentNo } from "../../utils/numberSequence.js";
import { businessDateJakarta, nowUtcSql } from "../../utils/time.js";
import { postEvent, resolveMappedAccountId } from "../accounting/accounting.service.js";
import { writeAuditLog } from "../audit/audit.service.js";

/**
 * Lists succeeded QRIS payments with remaining unsettled receivable balances (as of optional date).
 */
export async function listOutstandingQrisPayments(conn: DbConn, asOfDate?: string) {
  const dateFilter = asOfDate ? "AND p.business_date <= ?" : "";
  const settleDateFilter = asOfDate ? "AND qs.business_date <= ?" : "";
  const refundDateFilter = asOfDate ? "AND r.business_date <= ?" : "";

  const params: unknown[] = [];
  if (asOfDate) params.push(asOfDate);
  if (asOfDate) params.push(asOfDate);
  if (asOfDate) params.push(asOfDate);

  const rows = await queryRows<RowDataPacket>(
    conn,
    `SELECT p.id, p.payment_no, p.order_id, o.order_no, p.provider, p.merchant_ref, p.provider_ref,
            p.business_date, p.confirmed_at, p.amount_applied,
            COALESCE(settled.settled_gross, 0) AS settled_gross,
            COALESCE(settled.settled_fee, 0) AS settled_fee,
            COALESCE(settled.settled_net, 0) AS settled_net,
            COALESCE(ref.refund_reduced, 0) AS refund_reduced
     FROM payments p
     JOIN orders o ON o.id = p.order_id
     LEFT JOIN (
       SELECT qsi.payment_id,
              SUM(qsi.allocated_gross) AS settled_gross,
              SUM(qsi.allocated_fee) AS settled_fee,
              SUM(qsi.allocated_net) AS settled_net
       FROM qris_settlement_items qsi
       JOIN qris_settlements qs ON qs.id = qsi.settlement_id
       WHERE qs.status = 'POSTED' ${settleDateFilter}
       GROUP BY qsi.payment_id
     ) settled ON settled.payment_id = p.id
     LEFT JOIN (
       SELECT r.payment_id, SUM(r.amount) AS refund_reduced
       FROM refunds r
       WHERE r.payout_method = 'QRIS_RECEIVABLE_REDUCTION' AND r.status = 'COMPLETED' ${refundDateFilter}
       GROUP BY r.payment_id
     ) ref ON ref.payment_id = p.id
     WHERE p.method = 'QRIS' AND p.status = 'SUCCEEDED' ${dateFilter}
     ORDER BY p.business_date ASC, p.id ASC`,
    params
  );

  return rows.map((r) => {
    const gross = dec(r.amount_applied);
    const settled = dec(r.settled_gross);
    const reduced = dec(r.refund_reduced);
    const outstanding = gross.minus(settled).minus(reduced);
    return {
      payment_id: String(r.id),
      payment_no: String(r.payment_no),
      order_id: String(r.order_id),
      order_no: String(r.order_no),
      provider: String(r.provider ?? "simulated"),
      merchant_ref: r.merchant_ref ? String(r.merchant_ref) : null,
      provider_ref: r.provider_ref ? String(r.provider_ref) : null,
      business_date: String(r.business_date),
      confirmed_at: r.confirmed_at ? String(r.confirmed_at) : null,
      amount_applied: idrStr(gross),
      settled_gross: idrStr(settled),
      settled_fee: idrStr(r.settled_fee),
      settled_net: idrStr(r.settled_net),
      refund_reduced: idrStr(reduced),
      outstanding_amount: idrStr(outstanding)
    };
  });
}

export interface CreateQrisSettlementInput {
  provider: string;
  settlementRef: string;
  bankAccountId?: string;
  bankReference: string;
  businessDate?: string;
  settledAt?: string;
  items: Array<{
    paymentId: string;
    allocatedGross: NumericInput;
    allocatedFee: NumericInput;
  }>;
  actorId: string;
  postImmediately?: boolean;
  requestId?: string | null;
  clientIp?: string | null;
}

export async function createQrisSettlement(
  conn: PoolConnection,
  input: CreateQrisSettlementInput
) {
  if (input.items.length === 0) {
    throw unprocessable("Daftar alokasi pembayaran QRIS tidak boleh kosong", "EMPTY_SETTLEMENT_ITEMS");
  }

  const bankAccId = input.bankAccountId ?? (await resolveMappedAccountId(conn, "BANK"));
  const bDate = input.businessDate ?? businessDateJakarta();
  const settledAt = input.settledAt ?? nowUtcSql();
  const settlementNo = await nextDocumentNo(conn, "QRIS_SETTLEMENT", bDate);

  let totalGross = dec(0);
  let totalFee = dec(0);

  const normalizedItems = input.items.map((it) => {
    const gross = dec(it.allocatedGross);
    const fee = dec(it.allocatedFee ?? 0);
    if (!gross.isInteger() || gross.lte(0) || !fee.isInteger() || fee.isNegative() || fee.gt(gross)) {
      throw unprocessable("Alokasi bruto harus positif dan biaya tidak boleh negatif atau melebihi bruto", "INVALID_SETTLEMENT_ALLOCATION");
    }
    totalGross = totalGross.plus(gross);
    totalFee = totalFee.plus(fee);
    return {
      paymentId: String(it.paymentId),
      gross,
      fee,
      net: gross.minus(fee)
    };
  });

  const totalNet = totalGross.minus(totalFee);

  const ins = await execSql(
    conn,
    `INSERT INTO qris_settlements
      (settlement_no, provider, settlement_ref, bank_account_id, bank_reference, settled_at, business_date, gross_amount, fee_amount, net_amount, status, verified_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?)`,
    [
      settlementNo,
      input.provider,
      input.settlementRef.trim(),
      bankAccId,
      input.bankReference.trim(),
      settledAt,
      bDate,
      idrStr(totalGross),
      idrStr(totalFee),
      idrStr(totalNet),
      input.actorId
    ]
  );
  const settlementId = String(ins.insertId);

  for (const item of normalizedItems) {
    await execSql(
      conn,
      `INSERT INTO qris_settlement_items (settlement_id, payment_id, allocated_gross, allocated_fee, allocated_net)
       VALUES (?, ?, ?, ?, ?)`,
      [settlementId, item.paymentId, idrStr(item.gross), idrStr(item.fee), idrStr(item.net)]
    );
  }

  if (input.postImmediately) {
    return postQrisSettlement(conn, {
      settlementId,
      actorId: input.actorId,
      requestId: input.requestId,
      clientIp: input.clientIp
    });
  }

  return {
    settlement_id: settlementId,
    settlement_no: settlementNo,
    status: "DRAFT",
    gross_amount: idrStr(totalGross),
    fee_amount: idrStr(totalFee),
    net_amount: idrStr(totalNet)
  };
}

/**
 * Posts a QRIS settlement document:
 * - Locks all referenced payments in ascending ID order
 * - Validates cumulative allocation <= remaining unsettled balance per payment (rejects over-allocation COMPLETELY!)
 * - Posts D 1102 Bank (net, OPERATING), D 6108 Biaya QRIS (fee) / K 1104 Piutang QRIS (gross)
 * - NEVER adds sales revenue (Section 5.3 & 12)
 */
export async function postQrisSettlement(
  conn: PoolConnection,
  params: {
    settlementId: string;
    actorId: string;
    requestId?: string | null;
    clientIp?: string | null;
  }
) {
  const settlement = await queryOne<RowDataPacket>(
    conn,
    `SELECT * FROM qris_settlements WHERE id = ? FOR UPDATE`,
    [params.settlementId]
  );
  if (!settlement) throw notFound("Dokumen pencairan QRIS tidak ditemukan");
  if (settlement.status !== "DRAFT") {
    throw conflict(`Dokumen pencairan sudah berstatus ${settlement.status}`, "SETTLEMENT_ALREADY_POSTED");
  }

  const items = await queryRows<RowDataPacket>(
    conn,
    `SELECT * FROM qris_settlement_items WHERE settlement_id = ? ORDER BY payment_id ASC FOR UPDATE`,
    [params.settlementId]
  );
  if (items.length === 0) {
    throw unprocessable("Dokumen pencairan tidak memiliki item alokasi", "EMPTY_SETTLEMENT_ITEMS");
  }

  // Lock referenced payments in sorted order and verify cumulative allocation caps
  for (const it of items) {
    const pay = await queryOne<RowDataPacket>(
      conn,
      `SELECT * FROM payments WHERE id = ? FOR UPDATE`,
      [it.payment_id]
    );
    if (!pay || pay.method !== "QRIS" || pay.status !== "SUCCEEDED") {
      throw conflict(`Pembayaran ID ${it.payment_id} bukan pembayaran QRIS yang berhasil`, "INVALID_QRIS_PAYMENT");
    }

    const priorSettledRow = await queryOne<RowDataPacket>(
      conn,
      `SELECT COALESCE(SUM(qsi.allocated_gross), 0) AS settled
       FROM qris_settlement_items qsi
       JOIN qris_settlements qs ON qs.id = qsi.settlement_id
       WHERE qsi.payment_id = ? AND qs.status = 'POSTED'`,
      [pay.id]
    );
    const priorRefundRow = await queryOne<RowDataPacket>(
      conn,
      `SELECT COALESCE(SUM(amount), 0) AS reduced
       FROM refunds
       WHERE payment_id = ? AND payout_method = 'QRIS_RECEIVABLE_REDUCTION' AND status = 'COMPLETED'`,
      [pay.id]
    );

    const remainingUnsettled = dec(pay.amount_applied)
      .minus(dec(priorSettledRow!.settled))
      .minus(dec(priorRefundRow!.reduced));
    const requestedAlloc = dec(it.allocated_gross);

    if (requestedAlloc.gt(remainingUnsettled)) {
      throw conflict(
        `Alokasi pencairan QRIS (Rp${idrStr(requestedAlloc)}) untuk ${pay.payment_no} melebihi sisa piutang belum cair (Rp${idrStr(remainingUnsettled)}). Seluruh dokumen ditolak.`,
        "QRIS_OVER_ALLOCATION"
      );
    }
  }

  const gross = dec(settlement.gross_amount);
  const fee = dec(settlement.fee_amount);
  const net = dec(settlement.net_amount);

  const arQrisAccId = await resolveMappedAccountId(conn, "AR_QRIS");
  const feeAccId = await resolveMappedAccountId(conn, "EXP_QRIS_FEE");

  const posted = await postEvent(conn, {
    eventKey: `QRIS_SETTLEMENT:${settlement.id}`,
    eventType: "QRIS_SETTLEMENT_POSTED",
    sourceType: "QRIS_SETTLEMENT",
    sourceId: String(settlement.id),
    businessDate: String(settlement.business_date),
    description: `Pencairan dana QRIS ${settlement.settlement_no} (Ref: ${settlement.settlement_ref})`,
    actorId: params.actorId,
    requestId: params.requestId,
    clientIp: params.clientIp,
    lines: [
      ...(net.gt(0)
        ? [
            {
              accountId: String(settlement.bank_account_id),
              debit: net,
              memo: `Dana neto pencairan QRIS masuk bank (${settlement.bank_reference})`,
              cashFlowClass: "OPERATING" as const
            }
          ]
        : []),
      ...(fee.gt(0)
        ? [
            {
              accountId: feeAccId,
              debit: fee,
              memo: `Biaya MDR/pencairan QRIS ${settlement.settlement_ref}`
            }
          ]
        : []),
      {
        accountId: arQrisAccId,
        credit: gross,
        memo: `Pelunasan piutang QRIS bruto ${settlement.settlement_ref}`
      }
    ]
  });

  await execSql(
    conn,
    `UPDATE qris_settlements
     SET status = 'POSTED', verified_by = ?, posted_at = ?, row_version = row_version + 1
     WHERE id = ?`,
    [params.actorId, nowUtcSql(), settlement.id]
  );

  await writeAuditLog(conn, {
    actorId: params.actorId,
    action: "QRIS_SETTLEMENT_POSTED",
    entityType: "qris_settlements",
    entityId: String(settlement.id),
    requestId: params.requestId,
    after: {
      settlementNo: settlement.settlement_no,
      gross: idrStr(gross),
      fee: idrStr(fee),
      net: idrStr(net),
      journalNo: posted.journalNo
    },
    clientIp: params.clientIp
  });

  return {
    settlement_id: String(settlement.id),
    settlement_no: String(settlement.settlement_no),
    status: "POSTED",
    gross_amount: idrStr(gross),
    fee_amount: idrStr(fee),
    net_amount: idrStr(net),
    journal_no: posted.journalNo,
    journal_entry_id: posted.journalEntryId
  };
}
