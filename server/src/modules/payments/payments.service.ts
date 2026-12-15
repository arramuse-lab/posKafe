import crypto from "node:crypto";
import { PoolConnection, RowDataPacket } from "mysql2/promise";
import { execSql, queryOne, queryRows } from "../../config/db.js";
import { env } from "../../config/env.js";
import { canonicalJson, hashPayload } from "../../utils/crypto.js";
import { dec, Decimal, idrStr, NumericInput } from "../../utils/decimal.js";
import { conflict, notFound, unprocessable } from "../../utils/errors.js";
import { nextDocumentNo } from "../../utils/numberSequence.js";
import { addMinutesUtcSql, businessDateJakarta, nowUtcSql } from "../../utils/time.js";
import { postEvent, resolveMappedAccountId } from "../accounting/accounting.service.js";
import { consumeVerifiedApproval } from "../approvals/approvals.service.js";
import { writeAuditLog } from "../audit/audit.service.js";
import { postStockAdjustment } from "../inventory/inventory.service.js";
import { computeOrderBillSummary, refreshOrderStatuses } from "../orders/orders.service.js";
import { getQrisAdapter, QrisWebhookPayload } from "./qris.adapter.js";

/**
 * Records a CASH payment (immediate journal D 1101 / K 1103) or initiates a QRIS payment (PENDING, NO journal yet).
 * Rejects payments exceeding remaining unheld bill (Section 5.3).
 */
export async function createOrderPayment(
  conn: PoolConnection,
  params: {
    orderId: string;
    shiftId: string;
    method: "CASH" | "QRIS";
    amountApplied: NumericInput;
    cashReceived?: NumericInput | null;
    provider?: string | null;
    businessDate?: string;
    actorId: string;
    requestId?: string | null;
    clientIp?: string | null;
  }
) {
  const shift = await queryOne<RowDataPacket>(
    conn,
    `SELECT s.*, r.cash_account_id
     FROM shifts s JOIN registers r ON r.id = s.register_id
     WHERE s.id = ? FOR UPDATE`,
    [params.shiftId]
  );
  if (!shift || shift.status !== "OPEN") {
    throw conflict("Sif kasir tidak aktif. Pembayaran hanya dapat dicatat pada sif terbuka.", "SHIFT_NOT_OPEN");
  }

  const order = await queryOne<RowDataPacket>(conn, `SELECT * FROM orders WHERE id = ? FOR UPDATE`, [
    params.orderId
  ]);
  if (!order) throw notFound("Pesanan tidak ditemukan");
  if (order.status === "CLOSED" || order.status === "CANCELLED") {
    throw conflict(`Pesanan berstatus ${order.status} tidak menerima pembayaran baru`, "ORDER_FINALIZED");
  }

  const summary = await computeOrderBillSummary(conn, params.orderId);
  const billed = dec(summary.billedTotal);
  const availableToPay = dec(summary.availableToPay);
  if (billed.lte(0)) {
    throw conflict(
      "Tagihan belum terbentuk. Pastikan menu sudah dikonfirmasi tersaji sebelum menerima pembayaran.",
      "ORDER_UNBILLED"
    );
  }

  const amount = dec(params.amountApplied);
  if (!amount.isInteger() || amount.lte(0)) {
    throw unprocessable("Nominal pembayaran harus berupa angka rupiah positif", "INVALID_PAYMENT_AMOUNT");
  }
  if (amount.gt(availableToPay)) {
    throw conflict(
      `Nominal pembayaran Rp${amount.toFixed(0)} melebihi sisa tagihan tersedia Rp${availableToPay.toFixed(0)} (sedang ditahan QRIS: Rp${summary.pendingHoldTotal}).`,
      "PAYMENT_EXCEEDS_BILL"
    );
  }

  const bDate = params.businessDate ?? String(order.business_date);
  const paymentNo = await nextDocumentNo(conn, "PAYMENT", bDate);
  const nowSql = nowUtcSql();

  if (params.method === "CASH") {
    const cashReceived = params.cashReceived !== undefined && params.cashReceived !== null
      ? dec(params.cashReceived)
      : amount;
    if (!cashReceived.isInteger() || cashReceived.lt(amount)) {
      throw unprocessable(
        `Uang tunai diterima (Rp${cashReceived.toFixed(0)}) lebih kecil dari nominal dibayarkan (Rp${amount.toFixed(0)})`,
        "CASH_RECEIVED_INSUFFICIENT"
      );
    }
    const changeGiven = cashReceived.minus(amount);

    const ins = await execSql(
      conn,
      `INSERT INTO payments
        (payment_no, order_id, shift_id, method, amount_applied, cash_received, change_given, status, business_date, confirmed_at, confirmed_by)
       VALUES (?, ?, ?, 'CASH', ?, ?, ?, 'SUCCEEDED', ?, ?, ?)`,
      [
        paymentNo,
        params.orderId,
        params.shiftId,
        idrStr(amount),
        idrStr(cashReceived),
        idrStr(changeGiven),
        bDate,
        nowSql,
        params.actorId
      ]
    );
    const paymentId = String(ins.insertId);

    const cashAccId = String(shift.cash_account_id);
    const arAccId = await resolveMappedAccountId(conn, "AR_CUSTOMER");

    const posted = await postEvent(conn, {
      eventKey: `PAYMENT_CASH:${paymentId}`,
      eventType: "PAYMENT_CASH_RECEIVED",
      sourceType: "PAYMENT",
      sourceId: paymentId,
      businessDate: bDate,
      description: `Pelunasan tunai ${order.order_no} (${paymentNo})`,
      actorId: params.actorId,
      requestId: params.requestId,
      clientIp: params.clientIp,
      lines: [
        {
          accountId: cashAccId,
          debit: amount,
          memo: `Kas masuk tunai ${order.order_no} (terima Rp${idrStr(cashReceived)}, kembali Rp${idrStr(changeGiven)})`,
          cashFlowClass: "OPERATING",
          shiftId: params.shiftId,
          orderId: params.orderId
        },
        {
          accountId: arAccId,
          credit: amount,
          memo: `Pelunasan piutang pelanggan ${order.order_no}`,
          orderId: params.orderId
        }
      ]
    });

    await refreshOrderStatuses(conn, params.orderId);
    const newSummary = await computeOrderBillSummary(conn, params.orderId);

    return {
      payment_id: paymentId,
      payment_no: paymentNo,
      method: "CASH",
      status: "SUCCEEDED",
      amount_applied: idrStr(amount),
      cash_received: idrStr(cashReceived),
      change_given: idrStr(changeGiven),
      remaining_bill: newSummary.remainingBill,
      journal_no: posted.journalNo,
      journal_entry_id: posted.journalEntryId
    };
  }

  // QRIS initiation -> PENDING (holds amount_applied; NO journal created until verified/webhook SUCCEEDED!)
  const providerName = params.provider || env.qrisProvider;
  const adapter = getQrisAdapter(providerName);
  const merchantRef = `QR-${paymentNo}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
  const expiresAtSql = addMinutesUtcSql(15);
  const charge = await adapter.createDynamicQr({
    merchantRef,
    amountIdr: idrStr(amount),
    orderNo: String(order.order_no),
    expiresAtIso: expiresAtSql
  });

  const ins = await execSql(
    conn,
    `INSERT INTO payments
      (payment_no, order_id, shift_id, method, amount_applied, provider, merchant_ref, qr_payload, expires_at, status, business_date)
     VALUES (?, ?, ?, 'QRIS', ?, ?, ?, ?, ?, 'PENDING', ?)`,
    [
      paymentNo,
      params.orderId,
      params.shiftId,
      idrStr(amount),
      charge.provider,
      merchantRef,
      charge.qrPayload,
      expiresAtSql,
      bDate
    ]
  );
  const paymentId = String(ins.insertId);

  await writeAuditLog(conn, {
    actorId: params.actorId,
    action: "QRIS_PAYMENT_INITIATED",
    entityType: "payments",
    entityId: paymentId,
    requestId: params.requestId,
    after: { paymentNo, orderId: params.orderId, amountApplied: idrStr(amount), merchantRef, provider: charge.provider },
    clientIp: params.clientIp
  });

  const newSummary = await computeOrderBillSummary(conn, params.orderId);
  return {
    payment_id: paymentId,
    payment_no: paymentNo,
    method: "QRIS",
    status: "PENDING",
    provider: charge.provider,
    merchant_ref: merchantRef,
    qr_payload: charge.qrPayload,
    expires_at: expiresAtSql,
    amount_applied: idrStr(amount),
    remaining_bill: newSummary.remainingBill,
    available_to_pay: newSummary.availableToPay
  };
}

/**
 * Confirms a PENDING/NEEDS_VERIFICATION QRIS payment and posts D 1104 AR QRIS / K 1103 AR Customer.
 * Internal shared routine used by both verified webhook handler and authorized manual verification.
 */
async function finalizeQrisSuccess(
  conn: PoolConnection,
  params: {
    payment: RowDataPacket;
    providerRef: string;
    actorId: string;
    evidenceFileId?: string | null;
    requestId?: string | null;
    clientIp?: string | null;
  }
): Promise<{ journalNo: string; journalEntryId: string }> {
  const nowSql = nowUtcSql();
  await execSql(
    conn,
    `UPDATE payments
     SET status = 'SUCCEEDED',
         provider_ref = ?,
         confirmed_at = ?,
         confirmed_by = ?,
         evidence_file_id = COALESCE(?, evidence_file_id),
         row_version = row_version + 1
     WHERE id = ?`,
    [params.providerRef, nowSql, params.actorId, params.evidenceFileId ?? null, params.payment.id]
  );

  const arQrisAccId = await resolveMappedAccountId(conn, "AR_QRIS");
  const arCustAccId = await resolveMappedAccountId(conn, "AR_CUSTOMER");

  const posted = await postEvent(conn, {
    eventKey: `PAYMENT_QRIS:${params.payment.id}`,
    eventType: "PAYMENT_QRIS_CONFIRMED",
    sourceType: "PAYMENT",
    sourceId: String(params.payment.id),
    businessDate: String(params.payment.business_date),
    description: `Konfirmasi pembayaran QRIS ${params.payment.payment_no} (Ref: ${params.providerRef})`,
    actorId: params.actorId,
    requestId: params.requestId,
    clientIp: params.clientIp,
    lines: [
      {
        accountId: arQrisAccId,
        debit: String(params.payment.amount_applied),
        memo: `Piutang QRIS ${params.payment.payment_no} (${params.providerRef})`,
        orderId: String(params.payment.order_id)
      },
      {
        accountId: arCustAccId,
        credit: String(params.payment.amount_applied),
        memo: `Pelunasan piutang pelanggan via QRIS ${params.payment.payment_no}`,
        orderId: String(params.payment.order_id)
      }
    ]
  });

  await refreshOrderStatuses(conn, String(params.payment.order_id));

  return { journalNo: posted.journalNo, journalEntryId: posted.journalEntryId };
}

/**
 * Processes an incoming QRIS webhook notification (Section 5.3 & Section 12):
 * - Validates HMAC signature, merchant_id, currency, amount
 * - Deduplicates by (provider, external_event_id)
 * - Handles duplicate, out-of-order, or late confirmation on already-closed/overpaid bills by
 *   recording QUEUED_RECONCILIATION without creating a second journal!
 */
export async function processQrisWebhook(
  conn: PoolConnection,
  params: {
    provider: string;
    signatureHeader: string;
    payload: QrisWebhookPayload;
    systemActorId: string;
    requestId?: string | null;
    clientIp?: string | null;
  }
) {
  const adapter = getQrisAdapter(params.provider);
  const rawCanonical = canonicalJson(params.payload);
  const payloadDigest = hashPayload(params.payload);

  // Deduplicate exact external_event_id first
  const existingNotif = await queryOne<RowDataPacket>(
    conn,
    `SELECT * FROM payment_notifications WHERE provider = ? AND external_event_id = ? FOR UPDATE`,
    [params.provider, params.payload.event_id]
  );
  if (existingNotif) {
    return {
      notification_id: String(existingNotif.id),
      processing_status: "DUPLICATE_IGNORED",
      verification_status: String(existingNotif.verification_status),
      payment_id: existingNotif.payment_id ? String(existingNotif.payment_id) : null
    };
  }

  const sigValid = adapter.verifyWebhookSignature(rawCanonical, params.signatureHeader);
  if (!sigValid) {
    const ins = await execSql(
      conn,
      `INSERT INTO payment_notifications
        (provider, external_event_id, payload_hash, raw_payload_json, verification_status, processing_status, processing_note, processed_at)
       VALUES (?, ?, ?, ?, 'INVALID_SIGNATURE', 'REJECTED', 'Tanda tangan HMAC webhook tidak valid', ?)`,
      [params.provider, params.payload.event_id, payloadDigest, JSON.stringify(params.payload), nowUtcSql()]
    );
    return {
      notification_id: String(ins.insertId),
      verification_status: "INVALID_SIGNATURE",
      processing_status: "REJECTED"
    };
  }

  const meta = adapter.validateWebhookMetadata(params.payload);
  const payment = await queryOne<RowDataPacket>(
    conn,
    `SELECT * FROM payments WHERE merchant_ref = ? FOR UPDATE`,
    [params.payload.merchant_ref]
  );

  if (!meta.valid || !payment) {
    const note = !meta.valid ? meta.reason : `Referensi merchant ${params.payload.merchant_ref} tidak ditemukan`;
    const ins = await execSql(
      conn,
      `INSERT INTO payment_notifications
        (provider, external_event_id, payment_id, payload_hash, raw_payload_json, verification_status, processing_status, processing_note, processed_at)
       VALUES (?, ?, ?, ?, ?, 'MISMATCH', 'QUEUED_RECONCILIATION', ?, ?)`,
      [
        params.provider,
        params.payload.event_id,
        payment ? payment.id : null,
        payloadDigest,
        JSON.stringify(params.payload),
        note ?? "Metadata tidak cocok",
        nowUtcSql()
      ]
    );
    return {
      notification_id: String(ins.insertId),
      verification_status: "MISMATCH",
      processing_status: "QUEUED_RECONCILIATION",
      note
    };
  }

  // Check amount exact match
  if (!dec(params.payload.amount).equals(dec(payment.amount_applied))) {
    const note = `Nominal webhook Rp${params.payload.amount} tidak cocok dengan tagihan QRIS Rp${payment.amount_applied}`;
    const ins = await execSql(
      conn,
      `INSERT INTO payment_notifications
        (provider, external_event_id, payment_id, payload_hash, raw_payload_json, verification_status, processing_status, processing_note, processed_at)
       VALUES (?, ?, ?, ?, ?, 'MISMATCH', 'QUEUED_RECONCILIATION', ?, ?)`,
      [params.provider, params.payload.event_id, payment.id, payloadDigest, JSON.stringify(params.payload), note, nowUtcSql()]
    );
    return {
      notification_id: String(ins.insertId),
      verification_status: "MISMATCH",
      processing_status: "QUEUED_RECONCILIATION",
      note
    };
  }

  const order = await queryOne<RowDataPacket>(conn, `SELECT * FROM orders WHERE id = ? FOR UPDATE`, [
    payment.order_id
  ]);

  // Handle late / duplicate / out-of-order notifications cleanly
  if (payment.status === "SUCCEEDED") {
    const ins = await execSql(
      conn,
      `INSERT INTO payment_notifications
        (provider, external_event_id, payment_id, payload_hash, raw_payload_json, verification_status, processing_status, processing_note, processed_at)
       VALUES (?, ?, ?, ?, ?, 'VERIFIED', 'DUPLICATE_IGNORED', 'Pembayaran sudah berstatus BERHASIL sebelumnya', ?)`,
      [params.provider, params.payload.event_id, payment.id, payloadDigest, JSON.stringify(params.payload), nowUtcSql()]
    );
    return {
      notification_id: String(ins.insertId),
      payment_id: String(payment.id),
      verification_status: "VERIFIED",
      processing_status: "DUPLICATE_IGNORED"
    };
  }

  // Late SUCCEEDED webhook for already-closed/cancelled/paid order or expired/failed payment -> Reconciliation Queue!
  if (params.payload.status === "SUCCEEDED") {
    const summary = await computeOrderBillSummary(conn, String(payment.order_id));
    const remaining = dec(summary.remainingBill);
    const isOrderClosedOrOverpaid =
      order!.status === "CLOSED" ||
      order!.status === "CANCELLED" ||
      remaining.lt(dec(payment.amount_applied)) ||
      payment.status === "EXPIRED" ||
      payment.status === "FAILED";

    if (isOrderClosedOrOverpaid) {
      const note = `Notifikasi SUCCEEDED terlambat untuk pembayaran berstatus ${payment.status} / pesanan berstatus ${order!.status} (sisa tagihan Rp${remaining.toFixed(0)}). Dimasukkan antrean rekonsiliasi tanpa jurnal ganda.`;
      if (payment.status === "PENDING") {
        await execSql(
          conn,
          `UPDATE payments SET status = 'NEEDS_VERIFICATION', row_version = row_version + 1 WHERE id = ?`,
          [payment.id]
        );
      }
      const ins = await execSql(
        conn,
        `INSERT INTO payment_notifications
          (provider, external_event_id, payment_id, payload_hash, raw_payload_json, verification_status, processing_status, processing_note, processed_at)
         VALUES (?, ?, ?, ?, ?, 'VERIFIED', 'QUEUED_RECONCILIATION', ?, ?)`,
        [params.provider, params.payload.event_id, payment.id, payloadDigest, JSON.stringify(params.payload), note, nowUtcSql()]
      );
      return {
        notification_id: String(ins.insertId),
        payment_id: String(payment.id),
        verification_status: "VERIFIED",
        processing_status: "QUEUED_RECONCILIATION",
        note
      };
    }

    const posted = await finalizeQrisSuccess(conn, {
      payment,
      providerRef: params.payload.provider_ref,
      actorId: params.systemActorId,
      requestId: params.requestId,
      clientIp: params.clientIp
    });

    const ins = await execSql(
      conn,
      `INSERT INTO payment_notifications
        (provider, external_event_id, payment_id, payload_hash, raw_payload_json, verification_status, processing_status, processing_note, processed_at)
       VALUES (?, ?, ?, ?, ?, 'VERIFIED', 'PROCESSED', ?, ?)`,
      [
        params.provider,
        params.payload.event_id,
        payment.id,
        payloadDigest,
        JSON.stringify(params.payload),
        `Berhasil diposting ke jurnal ${posted.journalNo}`,
        nowUtcSql()
      ]
    );
    return {
      notification_id: String(ins.insertId),
      payment_id: String(payment.id),
      verification_status: "VERIFIED",
      processing_status: "PROCESSED",
      journal_no: posted.journalNo
    };
  }

  // FAILED or EXPIRED status from webhook
  if (payment.status === "PENDING" || payment.status === "NEEDS_VERIFICATION") {
    await execSql(
      conn,
      `UPDATE payments SET status = ?, provider_ref = COALESCE(provider_ref, ?), row_version = row_version + 1 WHERE id = ?`,
      [params.payload.status, params.payload.provider_ref, payment.id]
    );
  }
  const ins = await execSql(
    conn,
    `INSERT INTO payment_notifications
      (provider, external_event_id, payment_id, payload_hash, raw_payload_json, verification_status, processing_status, processing_note, processed_at)
     VALUES (?, ?, ?, ?, ?, 'VERIFIED', 'PROCESSED', ?, ?)`,
    [
      params.provider,
      params.payload.event_id,
      payment.id,
      payloadDigest,
      JSON.stringify(params.payload),
      `Status pembayaran diperbarui menjadi ${params.payload.status}`,
      nowUtcSql()
    ]
  );

  return {
    notification_id: String(ins.insertId),
    payment_id: String(payment.id),
    verification_status: "VERIFIED",
    processing_status: "PROCESSED",
    status: params.payload.status
  };
}

/**
 * Authorized verification of a PENDING/NEEDS_VERIFICATION QRIS payment (either simulated check
 * or manual merchant proof verification with unique provider_ref — Section 5.3).
 */
export async function verifyQrisPaymentManual(
  conn: PoolConnection,
  params: {
    paymentId: string;
    outcome: "SUCCEEDED" | "FAILED" | "EXPIRED";
    providerRef?: string | null;
    evidenceFileId?: string | null;
    actorId: string;
    requestId?: string | null;
    clientIp?: string | null;
  }
) {
  const payment = await queryOne<RowDataPacket>(conn, `SELECT * FROM payments WHERE id = ? FOR UPDATE`, [
    params.paymentId
  ]);
  if (!payment) throw notFound("Pembayaran tidak ditemukan");
  if (payment.method !== "QRIS") {
    throw unprocessable("Verifikasi hanya berlaku untuk pembayaran QRIS", "NOT_QRIS_PAYMENT");
  }
  if (payment.status === "SUCCEEDED") {
    return { payment_id: params.paymentId, status: "SUCCEEDED", already_confirmed: true };
  }
  if (payment.status !== "PENDING" && payment.status !== "NEEDS_VERIFICATION") {
    throw conflict(`Pembayaran QRIS berstatus ${payment.status} tidak dapat diverifikasi ulang`, "INVALID_PAYMENT_STATE");
  }

  if (params.outcome === "SUCCEEDED") {
    if (!params.providerRef || params.providerRef.trim().length < 4) {
      throw unprocessable(
        "Nomor referensi transaksi merchant (provider_ref) unik wajib diisi untuk konfirmasi QRIS",
        "PROVIDER_REF_REQUIRED"
      );
    }
    const order = await queryOne<RowDataPacket>(conn, `SELECT * FROM orders WHERE id = ? FOR UPDATE`, [
      payment.order_id
    ]);
    const summary = await computeOrderBillSummary(conn, String(payment.order_id));
    if (order!.status === "CLOSED" || dec(summary.remainingBill).lt(dec(payment.amount_applied))) {
      throw conflict("Tagihan sudah lunas/tertutup; lakukan rekonsiliasi manual untuk mencegah pembayaran ganda", "ORDER_ALREADY_PAID");
    }

    const posted = await finalizeQrisSuccess(conn, {
      payment,
      providerRef: params.providerRef.trim(),
      actorId: params.actorId,
      evidenceFileId: params.evidenceFileId ?? null,
      requestId: params.requestId,
      clientIp: params.clientIp
    });

    await writeAuditLog(conn, {
      actorId: params.actorId,
      action: "QRIS_PAYMENT_VERIFIED_SUCCEEDED",
      entityType: "payments",
      entityId: params.paymentId,
      requestId: params.requestId,
      after: { providerRef: params.providerRef.trim(), journalNo: posted.journalNo },
      clientIp: params.clientIp
    });

    return {
      payment_id: params.paymentId,
      status: "SUCCEEDED",
      provider_ref: params.providerRef.trim(),
      journal_no: posted.journalNo
    };
  }

  await execSql(
    conn,
    `UPDATE payments SET status = ?, confirmed_by = ?, row_version = row_version + 1 WHERE id = ?`,
    [params.outcome, params.actorId, params.paymentId]
  );

  await writeAuditLog(conn, {
    actorId: params.actorId,
    action: `QRIS_PAYMENT_MARKED_${params.outcome}`,
    entityType: "payments",
    entityId: params.paymentId,
    requestId: params.requestId,
    after: { outcome: params.outcome },
    clientIp: params.clientIp
  });

  return { payment_id: params.paymentId, status: params.outcome };
}

/**
 * Authorizes and optionally completes a Refund (Section 5.3 & 7.2):
 * - Enforces maker-checker approval
 * - Enforces cumulative refund amount <= payment.amount_applied AND cumulative item qty <= fulfillment_item.qty
 * - Step A (Authorization): D 4103 Retur penjualan / K 2104 Utang pengembalian dana
 * - Step B (If payout_confirmed=true): D 2104 Utang pengembalian dana / K 1101|1102|1104
 *   (Uses 1104 ONLY if provider reduces still-unsettled QRIS receivable!)
 * - Consumed food is NOT auto-restocked; restock happens ONLY if restock_authorized=true with evidence!
 */
export async function createRefund(
  conn: PoolConnection,
  params: {
    orderId: string;
    paymentId: string;
    approvalId: string;
    shiftId?: string | null;
    payoutMethod: "CASH" | "BANK" | "QRIS_RECEIVABLE_REDUCTION";
    reason: string;
    items: Array<{
      fulfillmentItemId: string;
      qty: number;
      amount: NumericInput;
      restockAuthorized?: boolean;
    }>;
    payoutConfirmed: boolean;
    providerRef?: string | null;
    evidenceFileId?: string | null;
    businessDate?: string;
    actorId: string;
    requestId?: string | null;
    clientIp?: string | null;
  }
) {
  if (params.items.length === 0) {
    throw unprocessable("Item pengembalian dana tidak boleh kosong", "REFUND_ITEMS_EMPTY");
  }

  const order = await queryOne<RowDataPacket>(conn, `SELECT * FROM orders WHERE id = ? FOR UPDATE`, [
    params.orderId
  ]);
  if (!order) throw notFound("Pesanan tidak ditemukan");

  const payment = await queryOne<RowDataPacket>(
    conn,
    `SELECT * FROM payments WHERE id = ? AND order_id = ? FOR UPDATE`,
    [params.paymentId, params.orderId]
  );
  if (!payment || payment.status !== "SUCCEEDED") {
    throw conflict("Pembayaran asli tidak ditemukan atau belum berstatus BERHASIL", "INVALID_REFUND_PAYMENT");
  }

  const totalRefundAmount = params.items.reduce((acc, i) => acc.plus(dec(i.amount)), dec(0));
  if (!totalRefundAmount.isInteger() || totalRefundAmount.lte(0)) {
    throw unprocessable("Total nominal pengembalian dana harus rupiah bulat positif", "INVALID_REFUND_AMOUNT");
  }

  // Verify maker-checker approval
  await consumeVerifiedApproval(conn, {
    approvalId: params.approvalId,
    expectedActionType: "REFUND",
    expectedEntityType: "orders",
    expectedEntityId: params.orderId,
    expectedPayload: {
      orderId: params.orderId,
      paymentId: params.paymentId,
      payoutMethod: params.payoutMethod,
      amount: idrStr(totalRefundAmount)
    }
  });

  // Check cumulative refund cap on this payment
  const prevPayRefund = await queryOne<RowDataPacket>(
    conn,
    `SELECT COALESCE(SUM(amount), 0) AS total_refunded
     FROM refunds
     WHERE payment_id = ? AND status IN ('AUTHORIZED', 'PENDING_PAYOUT', 'COMPLETED')`,
    [params.paymentId]
  );
  const maxRemainingOnPayment = dec(payment.amount_applied).minus(dec(prevPayRefund!.total_refunded));
  if (totalRefundAmount.gt(maxRemainingOnPayment)) {
    throw conflict(
      `Nominal refund Rp${idrStr(totalRefundAmount)} melampaui sisa hak refund pembayaran ini (maksimal Rp${idrStr(maxRemainingOnPayment)}).`,
      "REFUND_EXCEEDS_PAYMENT"
    );
  }

  // Validate per fulfillment_item cumulative qty & amount
  const validatedItems: Array<{
    fi: RowDataPacket;
    qty: number;
    amount: Decimal;
    restockAuthorized: boolean;
  }> = [];

  for (const item of params.items) {
    const fi = await queryOne<RowDataPacket>(
      conn,
      `SELECT fi.*, f.order_id
       FROM fulfillment_items fi
       JOIN fulfillments f ON f.id = fi.fulfillment_id
       WHERE fi.id = ? FOR UPDATE`,
      [item.fulfillmentItemId]
    );
    if (!fi || String(fi.order_id) !== String(params.orderId)) {
      throw notFound(`Item tersaji ID ${item.fulfillmentItemId} tidak ditemukan pada pesanan ini`);
    }
    const prevFiRefund = await queryOne<RowDataPacket>(
      conn,
      `SELECT COALESCE(SUM(ri.qty), 0) AS qty_ref, COALESCE(SUM(ri.amount), 0) AS amt_ref
       FROM refund_items ri
       JOIN refunds r ON r.id = ri.refund_id
       WHERE ri.fulfillment_item_id = ? AND r.status IN ('AUTHORIZED', 'PENDING_PAYOUT', 'COMPLETED')`,
      [fi.id]
    );
    const remQty = Number(fi.qty) - Number(prevFiRefund!.qty_ref);
    const remAmt = dec(fi.net_amount).minus(dec(prevFiRefund!.amt_ref));
    const reqAmt = dec(item.amount);
    if (item.qty > remQty || reqAmt.gt(remAmt)) {
      throw conflict(
        `Refund item melebihi sisa porsi/nilai yang berhak direfund (sisa ${remQty} porsi, Rp${idrStr(remAmt)})`,
        "REFUND_ITEM_EXCEEDS_LIMIT"
      );
    }
    validatedItems.push({
      fi,
      qty: item.qty,
      amount: reqAmt,
      restockAuthorized: Boolean(item.restockAuthorized)
    });
  }

  // If QRIS_RECEIVABLE_REDUCTION, ensure unsettled QRIS receivable balance covers refund!
  if (params.payoutMethod === "QRIS_RECEIVABLE_REDUCTION") {
    if (payment.method !== "QRIS") {
      throw unprocessable("Pengurangan piutang QRIS hanya berlaku untuk pembayaran QRIS", "INVALID_REFUND_METHOD");
    }
    const settledRow = await queryOne<RowDataPacket>(
      conn,
      `SELECT COALESCE(SUM(qsi.allocated_gross), 0) AS settled
       FROM qris_settlement_items qsi
       JOIN qris_settlements qs ON qs.id = qsi.settlement_id
       WHERE qsi.payment_id = ? AND qs.status = 'POSTED'`,
      [params.paymentId]
    );
    const unsettled = dec(payment.amount_applied).minus(dec(settledRow!.settled));
    if (totalRefundAmount.gt(unsettled)) {
      throw conflict(
        `Piutang QRIS yang masih terbuka (Rp${idrStr(unsettled)}) tidak cukup untuk pengurangan langsung. Gunakan pengembalian via Bank atau Kas.`,
        "QRIS_UNSETTLED_INSUFFICIENT"
      );
    }
  }

  let drawerCashAccId: string | null = null;
  if (params.payoutMethod === "CASH") {
    if (!params.shiftId) {
      throw unprocessable("ID sif kasir wajib diisi untuk pengembalian dana tunai dari laci", "SHIFT_REQUIRED");
    }
    const shift = await queryOne<RowDataPacket>(
      conn,
      `SELECT s.*, r.cash_account_id FROM shifts s JOIN registers r ON r.id = s.register_id WHERE s.id = ? FOR UPDATE`,
      [params.shiftId]
    );
    if (!shift || shift.status !== "OPEN") {
      throw conflict("Sif kasir tidak aktif untuk pengeluaran refund tunai", "SHIFT_NOT_OPEN");
    }
    drawerCashAccId = String(shift.cash_account_id);
  }

  const bDate = params.businessDate ?? businessDateJakarta();
  const refundNo = await nextDocumentNo(conn, "REFUND", bDate);
  const nowSql = nowUtcSql();

  const refundIns = await execSql(
    conn,
    `INSERT INTO refunds
      (refund_no, order_id, payment_id, approval_id, shift_id, payout_method, amount, status, reason, business_date, provider_ref, completed_at, evidence_file_id, requested_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      refundNo,
      params.orderId,
      params.paymentId,
      params.approvalId,
      params.shiftId ?? null,
      params.payoutMethod,
      idrStr(totalRefundAmount),
      params.payoutConfirmed ? "COMPLETED" : "AUTHORIZED",
      params.reason.slice(0, 500),
      bDate,
      params.providerRef ?? null,
      params.payoutConfirmed ? nowSql : null,
      params.evidenceFileId ?? null,
      params.actorId
    ]
  );
  const refundId = String(refundIns.insertId);

  // Journal 1: Recognition of authorized refund liability (D 4103 Retur / K 2104 Utang pengembalian dana)
  const returnAccId = await resolveMappedAccountId(conn, "SALES_RETURN");
  const refundPayableAccId = await resolveMappedAccountId(conn, "REFUND_PAYABLE");

  const authJournal = await postEvent(conn, {
    eventKey: `REFUND_AUTH:${refundId}`,
    eventType: "REFUND_AUTHORIZED",
    sourceType: "REFUND",
    sourceId: refundId,
    businessDate: bDate,
    description: `Pengesahan retur & kewajiban refund ${refundNo} (${order.order_no})`,
    actorId: params.actorId,
    approvalId: params.approvalId,
    requestId: params.requestId,
    clientIp: params.clientIp,
    lines: [
      { accountId: returnAccId, debit: totalRefundAmount, memo: `Retur penjualan ${refundNo}: ${params.reason}`, orderId: params.orderId },
      { accountId: refundPayableAccId, credit: totalRefundAmount, memo: `Kewajiban pengembalian dana ${refundNo}`, orderId: params.orderId }
    ]
  });

  // Optional restock ONLY if explicitly authorized with historical ingredient usage cost
  for (const vi of validatedItems) {
    let adjId: string | null = null;
    if (vi.restockAuthorized) {
      const usages = await queryRows<RowDataPacket>(
        conn,
        `SELECT ingredient_id, qty_base, unit_cost_snapshot FROM ingredient_usages WHERE fulfillment_item_id = ?`,
        [vi.fi.id]
      );
      if (usages.length > 0) {
        const ratio = dec(vi.qty).div(dec(vi.fi.qty));
        const adj = await postStockAdjustment(conn, {
          businessDate: bDate,
          kind: "RESTOCK_CORRECTION",
          reason: `Pemulihan bahan atas koreksi sah refund ${refundNo}`,
          approvalId: params.approvalId,
          evidenceFileId: params.evidenceFileId ?? null,
          skipApprovalConsumption: true,
          lines: usages.map((u) => ({
            ingredientId: String(u.ingredient_id),
            qtyDelta: dec(u.qty_base).mul(ratio),
            explicitUnitCost: String(u.unit_cost_snapshot)
          })),
          actorId: params.actorId,
          requestId: params.requestId,
          clientIp: params.clientIp
        });
        adjId = adj.adjustmentId;
      }
    }

    await execSql(
      conn,
      `INSERT INTO refund_items (refund_id, fulfillment_item_id, qty, amount, restock_authorized, adjustment_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [refundId, vi.fi.id, vi.qty, idrStr(vi.amount), vi.restockAuthorized ? 1 : 0, adjId]
    );
  }

  let payoutJournalNo: string | null = null;
  if (params.payoutConfirmed) {
    let creditAccId: string;
    let cfClass: "OPERATING" | null = "OPERATING";
    let shiftForLine: string | null = null;

    if (params.payoutMethod === "CASH") {
      creditAccId = drawerCashAccId!;
      shiftForLine = params.shiftId!;
    } else if (params.payoutMethod === "BANK") {
      creditAccId = await resolveMappedAccountId(conn, "BANK");
    } else {
      creditAccId = await resolveMappedAccountId(conn, "AR_QRIS");
      cfClass = null;
    }

    const payoutPosted = await postEvent(conn, {
      eventKey: `REFUND_PAYOUT:${refundId}`,
      eventType: "REFUND_COMPLETED",
      sourceType: "REFUND",
      sourceId: refundId,
      businessDate: bDate,
      description: `Pengeluaran dana refund ${refundNo} via ${params.payoutMethod}`,
      actorId: params.actorId,
      approvalId: params.approvalId,
      requestId: params.requestId,
      clientIp: params.clientIp,
      lines: [
        { accountId: refundPayableAccId, debit: totalRefundAmount, memo: `Pelunasan kewajiban refund ${refundNo}`, orderId: params.orderId },
        {
          accountId: creditAccId,
          credit: totalRefundAmount,
          memo: `Pengembalian dana ${refundNo} (${params.payoutMethod})`,
          cashFlowClass: cfClass,
          shiftId: shiftForLine,
          orderId: params.orderId
        }
      ]
    });
    payoutJournalNo = payoutPosted.journalNo;
  }

  return {
    refund_id: refundId,
    refund_no: refundNo,
    amount: idrStr(totalRefundAmount),
    status: params.payoutConfirmed ? "COMPLETED" : "AUTHORIZED",
    auth_journal_no: authJournal.journalNo,
    payout_journal_no: payoutJournalNo
  };
}
