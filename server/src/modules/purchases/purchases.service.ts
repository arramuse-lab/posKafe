import { PoolConnection, RowDataPacket } from "mysql2/promise";
import { execSql, queryOne, queryRows } from "../../config/db.js";
import {
  allocateLargestRemainder,
  dec,
  Decimal,
  factorStr,
  idrStr,
  NumericInput,
  qtyStr,
  roundIdr
} from "../../utils/decimal.js";
import { conflict, notFound, unprocessable } from "../../utils/errors.js";
import { nextDocumentNo } from "../../utils/numberSequence.js";
import { businessDateJakarta, nowUtcSql } from "../../utils/time.js";
import {
  createBusinessEvent,
  postEvent,
  resolveMappedAccountId
} from "../accounting/accounting.service.js";
import { writeAuditLog } from "../audit/audit.service.js";
import { applyStockReceipt, lockInventoryBalances } from "../inventory/inventory.service.js";

export interface PurchaseLineInput {
  ingredientId: string;
  unitId: string;
  qtyBought: NumericInput;
  unitPrice: NumericInput;
  lineDiscount?: NumericInput;
}

export interface CreatePurchaseInput {
  supplierId: string;
  supplierInvoiceNo: string;
  businessDate?: string;
  dueDate?: string;
  discountAmount?: NumericInput;
  additionalCost?: NumericInput;
  paidAtPosting?: NumericInput;
  paymentAccountId?: string | null;
  shiftId?: string | null;
  invoiceFileId?: string | null;
  discrepancyNote?: string | null;
  items: PurchaseLineInput[];
  postImmediately?: boolean;
  actorId: string;
  requestId?: string | null;
  clientIp?: string | null;
}

export async function createPurchase(conn: PoolConnection, input: CreatePurchaseInput) {
  if (input.items.length === 0) {
    throw unprocessable("Faktur pembelian minimal memiliki satu baris bahan", "PURCHASE_EMPTY");
  }

  const supplier = await queryOne<RowDataPacket>(
    conn,
    `SELECT * FROM suppliers WHERE id = ? AND is_active = 1`,
    [input.supplierId]
  );
  if (!supplier) throw notFound("Pemasok tidak ditemukan atau tidak aktif");

  const dup = await queryOne<RowDataPacket>(
    conn,
    `SELECT id FROM purchases WHERE supplier_id = ? AND supplier_invoice_no = ?`,
    [input.supplierId, input.supplierInvoiceNo.trim()]
  );
  if (dup) {
    throw conflict(
      `Nomor faktur '${input.supplierInvoiceNo}' sudah tercatat untuk pemasok ${supplier.name}`,
      "DUPLICATE_SUPPLIER_INVOICE"
    );
  }

  const bDate = input.businessDate ?? businessDateJakarta();
  const dueDate = input.dueDate ?? bDate;
  const purchaseNo = await nextDocumentNo(conn, "PURCHASE", bDate);

  // Resolve unit conversion factors & line subtotals
  const preparedLines: Array<{
    lineNo: number;
    ingredientId: string;
    unitId: string;
    qtyBought: Decimal;
    factor: Decimal;
    qtyBase: Decimal;
    unitPrice: Decimal;
    lineDiscount: Decimal;
    lineNetBeforeExtra: Decimal;
  }> = [];

  let subtotal = dec(0);
  for (let i = 0; i < input.items.length; i += 1) {
    const it = input.items[i];
    const qtyBought = dec(it.qtyBought);
    const unitPrice = dec(it.unitPrice);
    const lineDiscount = dec(it.lineDiscount ?? 0);
    if (qtyBought.lte(0) || unitPrice.lt(0) || lineDiscount.lt(0)) {
      throw unprocessable("Kuantitas beli harus positif dan harga/potongan tidak boleh negatif", "INVALID_PURCHASE_LINE");
    }

    const iu = await queryOne<RowDataPacket>(
      conn,
      `SELECT factor_to_base FROM ingredient_units WHERE ingredient_id = ? AND unit_id = ? AND is_active = 1`,
      [it.ingredientId, it.unitId]
    );
    if (!iu) {
      throw unprocessable(
        `Satuan beli ID ${it.unitId} belum terkonfigurasi untuk bahan ID ${it.ingredientId}`,
        "INGREDIENT_UNIT_NOT_CONFIGURED"
      );
    }

    const factor = dec(iu.factor_to_base);
    const qtyBase = qtyBought.mul(factor);
    const lineGross = roundIdr(qtyBought.mul(unitPrice));
    if (lineDiscount.gt(lineGross)) {
      throw unprocessable("Potongan baris melebihi subtotal baris pembelian", "INVALID_LINE_DISCOUNT");
    }
    const lineNet = lineGross.minus(roundIdr(lineDiscount));
    subtotal = subtotal.plus(lineNet);

    preparedLines.push({
      lineNo: i + 1,
      ingredientId: String(it.ingredientId),
      unitId: String(it.unitId),
      qtyBought,
      factor,
      qtyBase,
      unitPrice: roundIdr(unitPrice),
      lineDiscount: roundIdr(lineDiscount),
      lineNetBeforeExtra: lineNet
    });
  }

  const headerDiscount = roundIdr(input.discountAmount ?? 0);
  const additionalCost = roundIdr(input.additionalCost ?? 0);
  if (headerDiscount.lt(0) || additionalCost.lt(0) || headerDiscount.gt(subtotal)) {
    throw unprocessable("Diskon faktur atau biaya tambahan tidak valid", "INVALID_PURCHASE_TOTALS");
  }

  const totalAmount = subtotal.minus(headerDiscount).plus(additionalCost);
  if (totalAmount.lte(0)) {
    throw unprocessable("Total pembelian harus lebih besar dari nol", "INVALID_PURCHASE_TOTALS");
  }

  const paidAtPosting = roundIdr(input.paidAtPosting ?? 0);
  if (paidAtPosting.lt(0) || paidAtPosting.gt(totalAmount)) {
    throw unprocessable("Pembayaran awal tidak boleh negatif atau melebihi total faktur", "INVALID_PAID_AMOUNT");
  }
  if (paidAtPosting.gt(0) && !input.paymentAccountId) {
    throw unprocessable("Akun sumber kas/bank wajib dipilih jika ada pembayaran saat posting", "PAYMENT_ACCOUNT_REQUIRED");
  }

  // Allocate header net adjustments (additionalCost - headerDiscount) proportionally to lines
  const netAdjustment = additionalCost.minus(headerDiscount);
  const allocMap = allocateLargestRemainder(
    netAdjustment,
    preparedLines.map((l) => ({ id: String(l.lineNo), weight: l.lineNetBeforeExtra.gt(0) ? l.lineNetBeforeExtra : dec(1) }))
  );

  const purIns = await execSql(
    conn,
    `INSERT INTO purchases
      (purchase_no, supplier_id, supplier_invoice_no, received_at, business_date, due_date,
       subtotal, discount_amount, additional_cost, total_amount, paid_at_posting,
       payment_account_id, shift_id, invoice_file_id, discrepancy_note, status, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?)`,
    [
      purchaseNo,
      input.supplierId,
      input.supplierInvoiceNo.trim(),
      nowUtcSql(),
      bDate,
      dueDate,
      idrStr(subtotal),
      idrStr(headerDiscount),
      idrStr(additionalCost),
      idrStr(totalAmount),
      idrStr(paidAtPosting),
      paidAtPosting.gt(0) ? input.paymentAccountId! : null,
      paidAtPosting.gt(0) ? (input.shiftId ?? null) : null,
      input.invoiceFileId ?? null,
      input.discrepancyNote ?? null,
      input.actorId
    ]
  );
  const purchaseId = String(purIns.insertId);

  for (const l of preparedLines) {
    const extraAdj = allocMap.get(String(l.lineNo)) ?? dec(0);
    const allocatedCost = extraAdj.gt(0) ? extraAdj : dec(0);
    const acquisitionAmt = l.lineNetBeforeExtra.plus(extraAdj);
    if (acquisitionAmt.lt(0)) {
      throw unprocessable("Nilai perolehan bersih baris pembelian tidak boleh negatif", "INVALID_ACQUISITION_AMOUNT");
    }

    await execSql(
      conn,
      `INSERT INTO purchase_items
        (purchase_id, line_no, ingredient_id, unit_id, qty_bought, factor_snapshot, qty_base,
         unit_price, line_discount, allocated_cost, acquisition_amount)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        purchaseId,
        l.lineNo,
        l.ingredientId,
        l.unitId,
        qtyStr(l.qtyBought),
        factorStr(l.factor),
        qtyStr(l.qtyBase),
        idrStr(l.unitPrice),
        idrStr(l.lineDiscount),
        idrStr(allocatedCost),
        idrStr(acquisitionAmt)
      ]
    );
  }

  if (input.postImmediately) {
    return postPurchase(conn, {
      purchaseId,
      actorId: input.actorId,
      requestId: input.requestId,
      clientIp: input.clientIp
    });
  }

  return {
    purchase_id: purchaseId,
    purchase_no: purchaseNo,
    status: "DRAFT",
    total_amount: idrStr(totalAmount),
    paid_at_posting: idrStr(paidAtPosting),
    payable_remaining: idrStr(totalAmount.minus(paidAtPosting))
  };
}

/**
 * Posts a DRAFT purchase (Goods Receipt + Invoice as one document):
 * - Validates cash/bank payment account & open shift if paying from cash drawer
 * - Receives stock into perpetual inventory (WAC) & records stock_movements
 * - Posts D 1105 Persediaan / K 1101|1102 (paid_at_posting, OPERATING) + K 2101 Utang pemasok (remainder)
 */
export async function postPurchase(
  conn: PoolConnection,
  params: {
    purchaseId: string;
    actorId: string;
    requestId?: string | null;
    clientIp?: string | null;
  }
) {
  const purchase = await queryOne<RowDataPacket>(
    conn,
    `SELECT * FROM purchases WHERE id = ? FOR UPDATE`,
    [params.purchaseId]
  );
  if (!purchase) throw notFound("Faktur pembelian tidak ditemukan");
  if (purchase.status !== "DRAFT") {
    throw conflict(`Faktur pembelian sudah berstatus ${purchase.status}`, "PURCHASE_ALREADY_POSTED");
  }

  const paidAtPosting = dec(purchase.paid_at_posting);
  const totalAmount = dec(purchase.total_amount);
  const unpaidAmount = totalAmount.minus(paidAtPosting);
  const cashDrawerAccId = await resolveMappedAccountId(conn, "CASH_DRAWER");

  if (paidAtPosting.gt(0)) {
    const payAcc = await queryOne<RowDataPacket>(
      conn,
      `SELECT id, code, is_cash_equivalent, is_active FROM accounts WHERE id = ?`,
      [purchase.payment_account_id]
    );
    if (!payAcc || !payAcc.is_active || !payAcc.is_cash_equivalent) {
      throw unprocessable("Sumber pembayaran pembelian harus berupa akun kas atau bank aktif", "INVALID_PAYMENT_ACCOUNT");
    }
    if (String(payAcc.id) === cashDrawerAccId) {
      if (!purchase.shift_id) {
        throw unprocessable("Pembayaran pembelian dari kas laci wajib menyertakan ID sif kasir aktif", "SHIFT_REQUIRED_FOR_CASH_DRAWER");
      }
      const shift = await queryOne<RowDataPacket>(conn, `SELECT status FROM shifts WHERE id = ? FOR UPDATE`, [
        purchase.shift_id
      ]);
      if (!shift || shift.status !== "OPEN") {
        throw conflict("Sif kasir tidak aktif untuk pengeluaran pembelian dari laci", "SHIFT_NOT_OPEN");
      }
    }
  }

  const items = await queryRows<RowDataPacket>(
    conn,
    `SELECT * FROM purchase_items WHERE purchase_id = ? ORDER BY line_no ASC FOR UPDATE`,
    [purchase.id]
  );

  const eventId = await createBusinessEvent(conn, {
    eventKey: `PURCHASE:${purchase.id}`,
    eventType: "PURCHASE_POSTED",
    sourceType: "PURCHASE",
    sourceId: String(purchase.id),
    businessDate: String(purchase.business_date),
    actorId: params.actorId,
    requestId: params.requestId
  });

  const balances = await lockInventoryBalances(
    conn,
    items.map((it) => String(it.ingredient_id))
  );
  const postedAt = nowUtcSql();

  for (let i = 0; i < items.length; i += 1) {
    const it = items[i];
    const rec = await applyStockReceipt(conn, {
      eventId,
      lineNo: i + 1,
      ingredientId: String(it.ingredient_id),
      movementType: "PURCHASE_RECEIPT",
      qtyIn: dec(it.qty_base),
      valueIn: dec(it.acquisition_amount),
      businessDate: String(purchase.business_date),
      occurredAt: postedAt,
      balances
    });
    await execSql(conn, `UPDATE purchase_items SET stock_movement_id = ? WHERE id = ?`, [
      rec.movementId,
      it.id
    ]);
  }

  const invAccId = await resolveMappedAccountId(conn, "INVENTORY");
  const apSupplierAccId = await resolveMappedAccountId(conn, "AP_SUPPLIER");

  const journalLines = [
    {
      accountId: invAccId,
      debit: totalAmount,
      memo: `Penerimaan bahan faktur ${purchase.supplier_invoice_no} (${purchase.purchase_no})`,
      supplierId: String(purchase.supplier_id)
    },
    ...(paidAtPosting.gt(0)
      ? [
          {
            accountId: String(purchase.payment_account_id),
            credit: paidAtPosting,
            memo: `Pembayaran tunai/bank pembelian ${purchase.purchase_no}`,
            cashFlowClass: "OPERATING" as const,
            shiftId: purchase.shift_id ? String(purchase.shift_id) : null,
            supplierId: String(purchase.supplier_id)
          }
        ]
      : []),
    ...(unpaidAmount.gt(0)
      ? [
          {
            accountId: apSupplierAccId,
            credit: unpaidAmount,
            memo: `Utang pemasok faktur ${purchase.supplier_invoice_no} (${purchase.purchase_no})`,
            supplierId: String(purchase.supplier_id)
          }
        ]
      : [])
  ];

  const posted = await postEvent(conn, {
    existingEventId: eventId,
    eventKey: `PURCHASE:${purchase.id}`,
    eventType: "PURCHASE_POSTED",
    sourceType: "PURCHASE",
    sourceId: String(purchase.id),
    businessDate: String(purchase.business_date),
    description: `Pembelian bahan ${purchase.purchase_no} (Faktur: ${purchase.supplier_invoice_no})`,
    actorId: params.actorId,
    requestId: params.requestId,
    clientIp: params.clientIp,
    lines: journalLines
  });

  await execSql(
    conn,
    `UPDATE purchases SET status = 'POSTED', approved_by = ?, posted_at = ?, row_version = row_version + 1 WHERE id = ?`,
    [params.actorId, postedAt, purchase.id]
  );

  await writeAuditLog(conn, {
    actorId: params.actorId,
    action: "PURCHASE_POSTED",
    entityType: "purchases",
    entityId: String(purchase.id),
    requestId: params.requestId,
    after: {
      purchaseNo: purchase.purchase_no,
      totalAmount: idrStr(totalAmount),
      paidAtPosting: idrStr(paidAtPosting),
      unpaidAmount: idrStr(unpaidAmount),
      journalNo: posted.journalNo
    },
    clientIp: params.clientIp
  });

  return {
    purchase_id: String(purchase.id),
    purchase_no: String(purchase.purchase_no),
    status: "POSTED",
    total_amount: idrStr(totalAmount),
    paid_at_posting: idrStr(paidAtPosting),
    payable_remaining: idrStr(unpaidAmount),
    journal_no: posted.journalNo,
    journal_entry_id: posted.journalEntryId
  };
}
