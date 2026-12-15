import { PoolConnection, RowDataPacket } from "mysql2/promise";
import { DbConn, execSql, queryOne, queryRows } from "../../config/db.js";
import {
  allocateLargestRemainder,
  costStr,
  dec,
  Decimal,
  idrStr,
  NumericInput,
  qtyStr,
  roundIdr
} from "../../utils/decimal.js";
import { conflict, notFound, unprocessable } from "../../utils/errors.js";
import { nextDocumentNo } from "../../utils/numberSequence.js";
import { nowUtcSql } from "../../utils/time.js";
import {
  createBusinessEvent,
  postEvent,
  resolveMappedAccountId
} from "../accounting/accounting.service.js";
import { consumeVerifiedApproval } from "../approvals/approvals.service.js";
import { writeAuditLog } from "../audit/audit.service.js";

export interface LockedBalance {
  id: string;
  ingredientId: string;
  ingredientName: string;
  sku: string;
  baseUnitCode: string;
  onHandQty: Decimal;
  reservedQty: Decimal;
  stockValue: Decimal;
  lastMovementAt: string | null;
  rowVersion: number;
}

/**
 * Locks inventory_balances rows in deterministic ingredient_id ASC order
 * to guarantee deadlock freedom across concurrent POS/warehouse transactions (Section 5.2 & 7.3).
 */
export async function lockInventoryBalances(
  conn: PoolConnection,
  ingredientIds: string[]
): Promise<Map<string, LockedBalance>> {
  const uniqueSorted = [...new Set(ingredientIds.map(String))].sort((a, b) =>
    BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0
  );
  if (uniqueSorted.length === 0) return new Map();

  const placeholders = uniqueSorted.map(() => "?").join(",");
  const rows = await queryRows<RowDataPacket>(
    conn,
    `SELECT ib.id, ib.ingredient_id, ib.on_hand_qty, ib.reserved_qty, ib.stock_value,
            ib.last_movement_at, ib.row_version,
            i.name AS ingredient_name, i.sku, u.code AS base_unit_code
     FROM inventory_balances ib
     JOIN ingredients i ON i.id = ib.ingredient_id
     JOIN units u ON u.id = i.base_unit_id
     WHERE ib.ingredient_id IN (${placeholders})
     ORDER BY ib.ingredient_id ASC
     FOR UPDATE`,
    uniqueSorted
  );

  const map = new Map<string, LockedBalance>();
  for (const r of rows) {
    map.set(String(r.ingredient_id), {
      id: String(r.id),
      ingredientId: String(r.ingredient_id),
      ingredientName: String(r.ingredient_name),
      sku: String(r.sku),
      baseUnitCode: String(r.base_unit_code),
      onHandQty: dec(r.on_hand_qty),
      reservedQty: dec(r.reserved_qty),
      stockValue: dec(r.stock_value),
      lastMovementAt: r.last_movement_at ? String(r.last_movement_at) : null,
      rowVersion: Number(r.row_version)
    });
  }

  for (const id of uniqueSorted) {
    if (!map.has(id)) {
      throw notFound(`Saldo bahan ID ${id} tidak ditemukan`);
    }
  }
  return map;
}

/**
 * Ensures new stock movement is not backdated prior to the last recorded movement (Section 5.5).
 */
function assertNotBackdated(balance: LockedBalance, occurredAtSql: string): void {
  if (balance.lastMovementAt && occurredAtSql < balance.lastMovementAt) {
    throw conflict(
      `Transaksi stok mundur untuk bahan ${balance.ingredientName} ditolak karena mendahului mutasi terakhir (${balance.lastMovementAt}).`,
      "STOCK_BACKDATE_FORBIDDEN"
    );
  }
}

/**
 * Computes pre-issue unit cost and exact IDR outgoing cost.
 * If stock becomes completely empty (newQty == 0), drains exact remaining stock_value
 * so quantity and value reach 0 simultaneously (Section 5.5 & Section 12).
 */
export function computeIssueCost(
  onHandQty: Decimal,
  stockValue: Decimal,
  issueQty: Decimal
): { unitCost: Decimal; valueOut: Decimal } {
  if (issueQty.lte(0)) {
    throw unprocessable("Kuantitas pengeluaran stok harus positif", "INVALID_STOCK_QTY");
  }
  if (issueQty.gt(onHandQty)) {
    throw conflict("Saldo fisik stok tidak mencukupi untuk pengeluaran", "STOCK_INSUFFICIENT");
  }
  const unitCost = onHandQty.gt(0) ? stockValue.div(onHandQty) : dec(0);
  const remainingQty = onHandQty.minus(issueQty);
  if (remainingQty.isZero()) {
    return { unitCost, valueOut: stockValue };
  }
  const rawCost = roundIdr(issueQty.mul(unitCost));
  const clamped = Decimal.min(rawCost, stockValue);
  return { unitCost, valueOut: clamped };
}

/**
 * Receives stock (from purchase receipt or approved gain/restock) updating WAC.
 */
export async function applyStockReceipt(
  conn: PoolConnection,
  params: {
    eventId: string;
    lineNo: number;
    ingredientId: string;
    movementType: "PURCHASE_RECEIPT" | "STOCK_COUNT_GAIN" | "RESTOCK_CORRECTION" | "OPENING_BALANCE";
    qtyIn: Decimal;
    valueIn: Decimal;
    businessDate: string;
    occurredAt?: string;
    balances: Map<string, LockedBalance>;
  }
): Promise<{ movementId: string; unitCostSnapshot: string; qtyAfter: string; valueAfter: string }> {
  const bal = params.balances.get(params.ingredientId)!;
  const occurredAt = params.occurredAt ?? nowUtcSql();
  assertNotBackdated(bal, occurredAt);

  if (params.qtyIn.lte(0) || params.valueIn.lt(0)) {
    throw unprocessable("Kuantitas masuk harus positif dan nilai masuk tidak boleh negatif", "INVALID_RECEIPT_QTY");
  }

  const newQty = bal.onHandQty.plus(params.qtyIn);
  const newValue = bal.stockValue.plus(roundIdr(params.valueIn));
  const unitCost = newQty.gt(0) ? newValue.div(newQty) : dec(0);

  await execSql(
    conn,
    `UPDATE inventory_balances
     SET on_hand_qty = ?, stock_value = ?, last_movement_at = ?, row_version = row_version + 1
     WHERE id = ?`,
    [qtyStr(newQty), idrStr(newValue), occurredAt, bal.id]
  );

  bal.onHandQty = newQty;
  bal.stockValue = newValue;
  bal.lastMovementAt = occurredAt;
  bal.rowVersion += 1;

  const ins = await execSql(
    conn,
    `INSERT INTO stock_movements
      (event_id, ingredient_id, line_no, movement_type, qty_delta, value_delta, unit_cost_snapshot, qty_after, value_after, business_date, occurred_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      params.eventId,
      params.ingredientId,
      params.lineNo,
      params.movementType,
      qtyStr(params.qtyIn),
      idrStr(params.valueIn),
      costStr(unitCost),
      qtyStr(newQty),
      idrStr(newValue),
      params.businessDate,
      occurredAt
    ]
  );

  return {
    movementId: String(ins.insertId),
    unitCostSnapshot: costStr(unitCost),
    qtyAfter: qtyStr(newQty),
    valueAfter: idrStr(newValue)
  };
}

/**
 * Reserves ingredients across a batch of order_items when sending to kitchen.
 * Validates combined demand across all items sharing the same ingredient (Section 5.2 & 12).
 * Returns STOCK_INSUFFICIENT without exposing cost details.
 */
export async function reserveIngredientsForOrderItems(
  conn: PoolConnection,
  itemRequirements: Array<{
    orderItemId: string;
    ingredients: Array<{ ingredientId: string; qtyBase: Decimal }>;
  }>
): Promise<void> {
  const combinedByIng = new Map<string, Decimal>();
  for (const item of itemRequirements) {
    for (const req of item.ingredients) {
      const prev = combinedByIng.get(req.ingredientId) ?? dec(0);
      combinedByIng.set(req.ingredientId, prev.plus(req.qtyBase));
    }
  }

  const ingIds = [...combinedByIng.keys()];
  if (ingIds.length === 0) return;

  const balances = await lockInventoryBalances(conn, ingIds);

  const shortages: Array<{
    ingredient_id: string;
    ingredient_name: string;
    required_qty: string;
    available_qty: string;
    unit: string;
  }> = [];

  for (const [ingId, totalReq] of combinedByIng.entries()) {
    const bal = balances.get(ingId)!;
    const available = bal.onHandQty.minus(bal.reservedQty);
    if (available.lt(totalReq)) {
      shortages.push({
        ingredient_id: ingId,
        ingredient_name: bal.ingredientName,
        required_qty: qtyStr(totalReq),
        available_qty: qtyStr(available),
        unit: bal.baseUnitCode
      });
    }
  }

  if (shortages.length > 0) {
    const names = shortages.map((s) => `${s.ingredient_name} (butuh ${Number(s.required_qty)} ${s.unit}, tersedia ${Number(s.available_qty)} ${s.unit})`).join("; ");
    throw unprocessable(
      `Stok bahan tidak mencukupi: ${names}`,
      "STOCK_INSUFFICIENT",
      { shortages }
    );
  }

  // Apply reservations
  for (const [ingId, totalReq] of combinedByIng.entries()) {
    const bal = balances.get(ingId)!;
    const newReserved = bal.reservedQty.plus(totalReq);
    await execSql(
      conn,
      `UPDATE inventory_balances
       SET reserved_qty = ?, row_version = row_version + 1
       WHERE id = ?`,
      [qtyStr(newReserved), bal.id]
    );
    bal.reservedQty = newReserved;
    bal.rowVersion += 1;
  }

  for (const item of itemRequirements) {
    for (const req of item.ingredients) {
      await execSql(
        conn,
        `INSERT INTO stock_reservations (order_item_id, ingredient_id, original_qty, consumed_qty, released_qty, status)
         VALUES (?, ?, ?, 0, 0, 'ACTIVE')
         ON DUPLICATE KEY UPDATE
           original_qty = original_qty + VALUES(original_qty),
           status = 'ACTIVE',
           row_version = row_version + 1`,
        [item.orderItemId, req.ingredientId, qtyStr(req.qtyBase)]
      );
    }
  }
}

/**
 * Releases reservation quantities for a cancelled (un-cooked) portion of an order_item.
 */
export async function releaseReservationForCancellation(
  conn: PoolConnection,
  params: {
    orderItemId: string;
    cancelQtyPortions: number;
    recipeLines: Array<{ ingredientId: string; qtyBasePerPortion: Decimal }>;
  }
): Promise<void> {
  const ingIds = params.recipeLines.map((r) => r.ingredientId);
  if (ingIds.length === 0) return;

  const balances = await lockInventoryBalances(conn, ingIds);

  for (const line of params.recipeLines) {
    const releaseQty = line.qtyBasePerPortion.mul(params.cancelQtyPortions);
    const resRow = await queryOne<RowDataPacket>(
      conn,
      `SELECT * FROM stock_reservations
       WHERE order_item_id = ? AND ingredient_id = ?
       FOR UPDATE`,
      [params.orderItemId, line.ingredientId]
    );
    if (!resRow) continue;

    const remainingRes = dec(resRow.original_qty)
      .minus(dec(resRow.consumed_qty))
      .minus(dec(resRow.released_qty));
    const actualRelease = Decimal.min(releaseQty, remainingRes);
    if (actualRelease.lte(0)) continue;

    const newReleased = dec(resRow.released_qty).plus(actualRelease);
    const totalDone = dec(resRow.consumed_qty).plus(newReleased);
    const newStatus = totalDone.gte(dec(resRow.original_qty))
      ? dec(resRow.consumed_qty).gt(0)
        ? "PARTIAL"
        : "RELEASED"
      : "ACTIVE";

    await execSql(
      conn,
      `UPDATE stock_reservations
       SET released_qty = ?, status = ?, row_version = row_version + 1
       WHERE id = ?`,
      [qtyStr(newReleased), newStatus, resRow.id]
    );

    const bal = balances.get(line.ingredientId)!;
    const newBalRes = Decimal.max(dec(0), bal.reservedQty.minus(actualRelease));
    await execSql(
      conn,
      `UPDATE inventory_balances
       SET reserved_qty = ?, row_version = row_version + 1
       WHERE id = ?`,
      [qtyStr(newBalRes), bal.id]
    );
    bal.reservedQty = newBalRes;
  }
}

/**
 * Consumes reserved stock for a fulfillment document (Section 5.2 step 4 & Section 5.5).
 * Rounds total outgoing cost per ingredient per fulfillment document half-up,
 * then distributes across fulfillment items using largest-remainder with fulfillmentItemId tie-breaker.
 */
export async function consumeStockForFulfillment(
  conn: PoolConnection,
  params: {
    eventId: string;
    businessDate: string;
    items: Array<{
      fulfillmentItemId: string;
      orderItemId: string;
      qtyServed: number;
      recipeLines: Array<{ ingredientId: string; qtyBasePerPortion: Decimal }>;
    }>;
  }
): Promise<{
  totalCogs: Decimal;
  cogsByFulfillmentItem: Map<string, Decimal>;
}> {
  // Group demands by ingredient across all items in this fulfillment
  const demandsByIng = new Map<
    string,
    Array<{ fulfillmentItemId: string; orderItemId: string; qtyBase: Decimal }>
  >();

  for (const item of params.items) {
    for (const rl of item.recipeLines) {
      const qtyBase = rl.qtyBasePerPortion.mul(item.qtyServed);
      if (!demandsByIng.has(rl.ingredientId)) {
        demandsByIng.set(rl.ingredientId, []);
      }
      demandsByIng.get(rl.ingredientId)!.push({
        fulfillmentItemId: item.fulfillmentItemId,
        orderItemId: item.orderItemId,
        qtyBase
      });
    }
  }

  const ingIds = [...demandsByIng.keys()].sort((a, b) =>
    BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0
  );
  const balances = await lockInventoryBalances(conn, ingIds);

  const cogsByFulfillmentItem = new Map<string, Decimal>();
  for (const item of params.items) {
    cogsByFulfillmentItem.set(item.fulfillmentItemId, dec(0));
  }

  let totalCogs = dec(0);
  const occurredAt = nowUtcSql();
  let movementLineNo = 0;

  for (const ingId of ingIds) {
    const demands = demandsByIng.get(ingId)!;
    const totalQty = demands.reduce((acc, d) => acc.plus(d.qtyBase), dec(0));
    const bal = balances.get(ingId)!;
    assertNotBackdated(bal, occurredAt);

    if (bal.onHandQty.lt(totalQty)) {
      throw conflict(
        `Saldo fisik ${bal.ingredientName} tidak mencukupi saat penyerahan`,
        "STOCK_INSUFFICIENT"
      );
    }

    const { unitCost, valueOut } = computeIssueCost(bal.onHandQty, bal.stockValue, totalQty);
    const newOnHand = bal.onHandQty.minus(totalQty);
    const newValue = bal.stockValue.minus(valueOut);

    // Update stock_reservations for each orderItem
    let totalConsumedFromRes = dec(0);
    for (const d of demands) {
      const resRow = await queryOne<RowDataPacket>(
        conn,
        `SELECT * FROM stock_reservations
         WHERE order_item_id = ? AND ingredient_id = ?
         FOR UPDATE`,
        [d.orderItemId, ingId]
      );
      if (resRow) {
        const remainingRes = dec(resRow.original_qty)
          .minus(dec(resRow.consumed_qty))
          .minus(dec(resRow.released_qty));
        const toConsume = Decimal.min(d.qtyBase, remainingRes);
        const newConsumed = dec(resRow.consumed_qty).plus(toConsume);
        const done = newConsumed.plus(dec(resRow.released_qty));
        const status = done.gte(dec(resRow.original_qty)) ? "CONSUMED" : "ACTIVE";
        await execSql(
          conn,
          `UPDATE stock_reservations
           SET consumed_qty = ?, status = ?, row_version = row_version + 1
           WHERE id = ?`,
          [qtyStr(newConsumed), status, resRow.id]
        );
        totalConsumedFromRes = totalConsumedFromRes.plus(toConsume);
      }
    }

    const newReserved = Decimal.max(dec(0), bal.reservedQty.minus(totalConsumedFromRes));
    if (newReserved.gt(newOnHand)) {
      throw conflict(
        `Pengeluaran bahan ${bal.ingredientName} melanggar batas reservasi aktif`,
        "RESERVATION_INTEGRITY_ERROR"
      );
    }

    await execSql(
      conn,
      `UPDATE inventory_balances
       SET on_hand_qty = ?, reserved_qty = ?, stock_value = ?, last_movement_at = ?, row_version = row_version + 1
       WHERE id = ?`,
      [qtyStr(newOnHand), qtyStr(newReserved), idrStr(newValue), occurredAt, bal.id]
    );

    bal.onHandQty = newOnHand;
    bal.reservedQty = newReserved;
    bal.stockValue = newValue;
    bal.lastMovementAt = occurredAt;

    movementLineNo += 1;
    const moveIns = await execSql(
      conn,
      `INSERT INTO stock_movements
        (event_id, ingredient_id, line_no, movement_type, qty_delta, value_delta, unit_cost_snapshot, qty_after, value_after, business_date, occurred_at)
       VALUES (?, ?, ?, 'RECIPE_USAGE', ?, ?, ?, ?, ?, ?, ?)`,
      [
        params.eventId,
        ingId,
        movementLineNo,
        qtyStr(totalQty.neg()),
        idrStr(valueOut.neg()),
        costStr(unitCost),
        qtyStr(newOnHand),
        idrStr(newValue),
        params.businessDate,
        occurredAt
      ]
    );
    const movementId = String(moveIns.insertId);

    // Allocate valueOut across fulfillment items with largest-remainder + ID tie-breaker
    const allocated = allocateLargestRemainder(
      valueOut,
      demands.map((d) => ({ id: d.fulfillmentItemId, weight: d.qtyBase }))
    );

    for (const d of demands) {
      const itemCost = allocated.get(d.fulfillmentItemId) ?? dec(0);
      await execSql(
        conn,
        `INSERT INTO ingredient_usages
          (fulfillment_item_id, ingredient_id, qty_base, unit_cost_snapshot, cost_amount, stock_movement_id)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          d.fulfillmentItemId,
          ingId,
          qtyStr(d.qtyBase),
          costStr(unitCost),
          idrStr(itemCost),
          movementId
        ]
      );
      cogsByFulfillmentItem.set(
        d.fulfillmentItemId,
        (cogsByFulfillmentItem.get(d.fulfillmentItemId) ?? dec(0)).plus(itemCost)
      );
    }

    totalCogs = totalCogs.plus(valueOut);
  }

  return { totalCogs, cogsByFulfillmentItem };
}

/**
 * Posts an approved stock adjustment (WASTE, SHRINKAGE, SURPLUS, or RESTOCK_CORRECTION).
 * Also handles waste from cooked-then-cancelled order items (consuming reservation simultaneously
 * so double issuance never happens — Section 5.2 step 5).
 */
export async function postStockAdjustment(
  conn: PoolConnection,
  params: {
    businessDate: string;
    kind: "WASTE" | "SHRINKAGE" | "SURPLUS" | "RESTOCK_CORRECTION";
    reason: string;
    approvalId: string;
    evidenceFileId?: string | null;
    orderItemId?: string | null;
    consumeReservation?: boolean;
    lines: Array<{
      ingredientId: string;
      qtyDelta: NumericInput; // negative for WASTE/SHRINKAGE, positive for SURPLUS/RESTOCK_CORRECTION
      explicitUnitCost?: NumericInput; // required when SURPLUS/RESTOCK_CORRECTION and stock is zero
    }>;
    actorId: string;
    requestId?: string | null;
    clientIp?: string | null;
    skipApprovalConsumption?: boolean; // true when called internally from stock_count/cancellation that already verified approval
  }
): Promise<{ adjustmentId: string; documentNo: string; journalNo: string; totalValue: string }> {
  if (params.lines.length === 0) {
    throw unprocessable("Penyesuaian stok minimal harus memiliki satu baris bahan", "EMPTY_ADJUSTMENT");
  }

  if (!params.skipApprovalConsumption) {
    await consumeVerifiedApproval(conn, {
      approvalId: params.approvalId,
      expectedActionType: `STOCK_ADJUSTMENT_${params.kind}`,
      expectedEntityType: "stock_adjustments",
      expectedEntityId: params.orderItemId ?? "0"
    });
  }

  const docNo = await nextDocumentNo(conn, "STOCK_ADJUSTMENT", params.businessDate);
  const postedAt = nowUtcSql();

  const adjIns = await execSql(
    conn,
    `INSERT INTO stock_adjustments
      (document_no, business_date, kind, reason, approval_id, evidence_file_id, order_item_id, status, created_by, posted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'POSTED', ?, ?)`,
    [
      docNo,
      params.businessDate,
      params.kind,
      params.reason.slice(0, 500),
      params.approvalId,
      params.evidenceFileId ?? null,
      params.orderItemId ?? null,
      params.actorId,
      postedAt
    ]
  );
  const adjustmentId = String(adjIns.insertId);

  const eventId = await createBusinessEvent(conn, {
    eventKey: `STOCK_ADJUSTMENT:${adjustmentId}`,
    eventType: `STOCK_ADJUSTMENT_${params.kind}`,
    sourceType: "STOCK_ADJUSTMENT",
    sourceId: adjustmentId,
    businessDate: params.businessDate,
    actorId: params.actorId,
    requestId: params.requestId
  });

  const ingIds = params.lines.map((l) => String(l.ingredientId));
  const balances = await lockInventoryBalances(conn, ingIds);

  let totalAbsValue = dec(0);
  let lineNo = 0;

  for (const line of params.lines) {
    lineNo += 1;
    const ingId = String(line.ingredientId);
    const bal = balances.get(ingId)!;
    const qtyDelta = dec(line.qtyDelta);

    assertNotBackdated(bal, postedAt);

    if (params.kind === "WASTE" || params.kind === "SHRINKAGE") {
      if (qtyDelta.gte(0)) {
        throw unprocessable("Kuantitas bahan rusak/selisih kurang harus bernilai negatif", "INVALID_QTY_SIGN");
      }
      const outQty = qtyDelta.abs();

      // Optionally consume active reservation on cooked-cancelled item
      let consumedRes = dec(0);
      if (params.consumeReservation && params.orderItemId) {
        const resRow = await queryOne<RowDataPacket>(
          conn,
          `SELECT * FROM stock_reservations WHERE order_item_id = ? AND ingredient_id = ? FOR UPDATE`,
          [params.orderItemId, ingId]
        );
        if (resRow) {
          const rem = dec(resRow.original_qty)
            .minus(dec(resRow.consumed_qty))
            .minus(dec(resRow.released_qty));
          consumedRes = Decimal.min(outQty, rem);
          const newConsumed = dec(resRow.consumed_qty).plus(consumedRes);
          const done = newConsumed.plus(dec(resRow.released_qty));
          const status = done.gte(dec(resRow.original_qty)) ? "CONSUMED" : "ACTIVE";
          await execSql(
            conn,
            `UPDATE stock_reservations SET consumed_qty = ?, status = ?, row_version = row_version + 1 WHERE id = ?`,
            [qtyStr(newConsumed), status, resRow.id]
          );
        }
      }

      const newOnHand = bal.onHandQty.minus(outQty);
      const newReserved = Decimal.max(dec(0), bal.reservedQty.minus(consumedRes));
      if (newOnHand.lt(0) || newOnHand.lt(newReserved)) {
        throw conflict(
          `Penyesuaian ditolak: saldo fisik ${bal.ingredientName} tidak boleh negatif atau lebih kecil dari reservasi aktif.`,
          "STOCK_BELOW_RESERVED"
        );
      }

      const { unitCost, valueOut } = computeIssueCost(bal.onHandQty, bal.stockValue, outQty);
      const newValue = bal.stockValue.minus(valueOut);

      await execSql(
        conn,
        `UPDATE inventory_balances
         SET on_hand_qty = ?, reserved_qty = ?, stock_value = ?, last_movement_at = ?, row_version = row_version + 1
         WHERE id = ?`,
        [qtyStr(newOnHand), qtyStr(newReserved), idrStr(newValue), postedAt, bal.id]
      );
      bal.onHandQty = newOnHand;
      bal.reservedQty = newReserved;
      bal.stockValue = newValue;
      bal.lastMovementAt = postedAt;

      const moveType = params.kind === "WASTE" ? "WASTE" : "STOCK_COUNT_LOSS";
      const moveIns = await execSql(
        conn,
        `INSERT INTO stock_movements
          (event_id, ingredient_id, line_no, movement_type, qty_delta, value_delta, unit_cost_snapshot, qty_after, value_after, business_date, occurred_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          eventId,
          ingId,
          lineNo,
          moveType,
          qtyStr(qtyDelta),
          idrStr(valueOut.neg()),
          costStr(unitCost),
          qtyStr(newOnHand),
          idrStr(newValue),
          params.businessDate,
          postedAt
        ]
      );

      await execSql(
        conn,
        `INSERT INTO stock_adjustment_lines
          (adjustment_id, ingredient_id, qty_delta, unit_cost, value_delta, stock_movement_id)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [adjustmentId, ingId, qtyStr(qtyDelta), costStr(unitCost), idrStr(valueOut.neg()), String(moveIns.insertId)]
      );

      totalAbsValue = totalAbsValue.plus(valueOut);
    } else {
      // SURPLUS or RESTOCK_CORRECTION
      if (qtyDelta.lte(0)) {
        throw unprocessable("Kuantitas penambahan stok harus bernilai positif", "INVALID_QTY_SIGN");
      }
      const unitCost =
        line.explicitUnitCost !== undefined
          ? dec(line.explicitUnitCost)
          : bal.onHandQty.gt(0)
            ? bal.stockValue.div(bal.onHandQty)
            : dec(0);
      if (unitCost.lte(0)) {
        throw unprocessable(
          `Biaya satuan acuan wajib diisi untuk penambahan stok ${bal.ingredientName} saat saldo nol`,
          "UNIT_COST_REQUIRED"
        );
      }
      const valueIn = roundIdr(qtyDelta.mul(unitCost));
      const moveType = params.kind === "SURPLUS" ? "STOCK_COUNT_GAIN" : "RESTOCK_CORRECTION";
      const rec = await applyStockReceipt(conn, {
        eventId,
        lineNo,
        ingredientId: ingId,
        movementType: moveType,
        qtyIn: qtyDelta,
        valueIn,
        businessDate: params.businessDate,
        occurredAt: postedAt,
        balances
      });

      await execSql(
        conn,
        `INSERT INTO stock_adjustment_lines
          (adjustment_id, ingredient_id, qty_delta, unit_cost, value_delta, stock_movement_id)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [adjustmentId, ingId, qtyStr(qtyDelta), costStr(unitCost), idrStr(valueIn), rec.movementId]
      );

      totalAbsValue = totalAbsValue.plus(valueIn);
    }
  }

  const invAccId = await resolveMappedAccountId(conn, "INVENTORY");
  let journalNo = "";

  if (totalAbsValue.gt(0)) {
    let journalLines;
    if (params.kind === "WASTE" || params.kind === "SHRINKAGE") {
      const wasteAccId = await resolveMappedAccountId(conn, "EXP_WASTE_SHRINKAGE");
      journalLines = [
        { accountId: wasteAccId, debit: totalAbsValue, memo: `${params.kind} ${docNo}: ${params.reason}` },
        { accountId: invAccId, credit: totalAbsValue, memo: `Pengurangan persediaan ${docNo}` }
      ];
    } else if (params.kind === "SURPLUS") {
      const surplusAccId = await resolveMappedAccountId(conn, "OTHER_INC_STOCK_SURPLUS");
      journalLines = [
        { accountId: invAccId, debit: totalAbsValue, memo: `Penambahan selisih stok lebih ${docNo}` },
        { accountId: surplusAccId, credit: totalAbsValue, memo: `Selisih stok lebih disetujui ${docNo}` }
      ];
    } else {
      const cogsAccId = await resolveMappedAccountId(conn, "COGS_DIRECT");
      journalLines = [
        { accountId: invAccId, debit: totalAbsValue, memo: `Pemulihan bahan koreksi ${docNo}` },
        { accountId: cogsAccId, credit: totalAbsValue, memo: `Pembalikan HPP atas koreksi sah ${docNo}` }
      ];
    }

    const posted = await postEvent(conn, {
      existingEventId: eventId,
      eventKey: `STOCK_ADJUSTMENT:${adjustmentId}`,
      eventType: `STOCK_ADJUSTMENT_${params.kind}`,
      sourceType: "STOCK_ADJUSTMENT",
      sourceId: adjustmentId,
      businessDate: params.businessDate,
      description: `Penyesuaian stok ${params.kind} ${docNo}: ${params.reason}`,
      actorId: params.actorId,
      approvalId: params.approvalId,
      requestId: params.requestId,
      clientIp: params.clientIp,
      lines: journalLines
    });
    journalNo = posted.journalNo;
  }

  await writeAuditLog(conn, {
    actorId: params.actorId,
    action: "STOCK_ADJUSTMENT_POSTED",
    entityType: "stock_adjustments",
    entityId: adjustmentId,
    requestId: params.requestId,
    after: { docNo, kind: params.kind, totalValue: idrStr(totalAbsValue), journalNo },
    clientIp: params.clientIp
  });

  return {
    adjustmentId,
    documentNo: docNo,
    journalNo,
    totalValue: idrStr(totalAbsValue)
  };
}

/**
 * Helper to fetch inventory balances list with WAC and available stock.
 */
export async function listInventoryBalances(conn: DbConn, search?: string): Promise<RowDataPacket[]> {
  const params: unknown[] = [];
  let where = "WHERE i.is_active = 1";
  if (search && search.trim()) {
    where += " AND (i.name LIKE ? OR i.sku LIKE ?)";
    const pattern = `%${search.trim()}%`;
    params.push(pattern, pattern);
  }
  return queryRows<RowDataPacket>(
    conn,
    `SELECT ib.id, ib.ingredient_id, i.sku, i.name, u.code AS base_unit_code, u.name AS base_unit_name,
            i.minimum_qty, ib.on_hand_qty, ib.reserved_qty,
            (ib.on_hand_qty - ib.reserved_qty) AS available_qty,
            ib.stock_value,
            CASE WHEN ib.on_hand_qty > 0 THEN ROUND(ib.stock_value / ib.on_hand_qty, 4) ELSE 0 END AS avg_unit_cost,
            ib.last_movement_at, ib.row_version
     FROM inventory_balances ib
     JOIN ingredients i ON i.id = ib.ingredient_id
     JOIN units u ON u.id = i.base_unit_id
     ${where}
     ORDER BY i.name ASC`,
    params
  );
}
