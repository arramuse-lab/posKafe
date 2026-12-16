import { PoolConnection, RowDataPacket } from "mysql2/promise";
import { DbConn, execSql, queryOne, queryRows } from "../../config/db.js";
import {
  allocateLargestRemainder,
  dec,
  Decimal,
  idrStr,
  NumericInput
} from "../../utils/decimal.js";
import { conflict, notFound, unprocessable } from "../../utils/errors.js";
import { nextDocumentNo } from "../../utils/numberSequence.js";
import { businessDateJakarta, formatDateTimeWib, nowUtcSql } from "../../utils/time.js";
import {
  createBusinessEvent,
  postEvent,
  resolveMappedAccountId
} from "../accounting/accounting.service.js";
import { consumeVerifiedApproval } from "../approvals/approvals.service.js";
import { enqueueOutboxEvent, writeAuditLog } from "../audit/audit.service.js";
import {
  consumeStockForFulfillment,
  postStockAdjustment,
  releaseReservationForCancellation,
  reserveIngredientsForOrderItems
} from "../inventory/inventory.service.js";
import {
  getActiveRecipeLines,
  getRecipeLinesByVersionId
} from "../recipes/recipes.service.js";

export async function createOrder(
  conn: PoolConnection,
  params: {
    shiftId: string;
    serviceType: "DINE_IN" | "TAKEAWAY";
    tableId?: string | null;
    notes?: string | null;
    businessDate?: string;
    actorId: string;
    requestId?: string | null;
    clientIp?: string | null;
  }
): Promise<RowDataPacket> {
  const shift = await queryOne<RowDataPacket>(
    conn,
    `SELECT * FROM shifts WHERE id = ? FOR UPDATE`,
    [params.shiftId]
  );
  if (!shift || shift.status !== "OPEN") {
    throw conflict("Sif kasir tidak aktif. Buka sif terlebih dahulu sebelum membuat pesanan.", "SHIFT_NOT_OPEN");
  }

  if (params.serviceType === "DINE_IN") {
    if (!params.tableId) {
      throw unprocessable("Nomor meja wajib dipilih untuk layanan makan di tempat", "TABLE_REQUIRED");
    }
    const table = await queryOne<RowDataPacket>(
      conn,
      `SELECT * FROM dining_tables WHERE id = ? AND is_active = 1 FOR UPDATE`,
      [params.tableId]
    );
    if (!table) throw notFound("Meja tidak ditemukan atau tidak aktif");

    const activeOrder = await queryOne<RowDataPacket>(
      conn,
      `SELECT id, order_no FROM orders WHERE active_table_id = ? FOR UPDATE`,
      [params.tableId]
    );
    if (activeOrder) {
      throw conflict(
        `Meja ${table.table_no} sudah memiliki pesanan aktif (${activeOrder.order_no}). Tambahkan item ke pesanan yang ada.`,
        "TABLE_ALREADY_OCCUPIED"
      );
    }
  }

  const bDate = params.businessDate ?? businessDateJakarta();
  const orderNo = await nextDocumentNo(conn, "ORDER", bDate);
  const openedAt = nowUtcSql();

  const ins = await execSql(
    conn,
    `INSERT INTO orders
      (order_no, shift_id, table_id, service_type, opened_by, opened_at, status, payment_status, business_date, notes)
     VALUES (?, ?, ?, ?, ?, ?, 'DRAFT', 'UNBILLED', ?, ?)`,
    [
      orderNo,
      params.shiftId,
      params.serviceType === "DINE_IN" ? params.tableId! : null,
      params.serviceType,
      params.actorId,
      openedAt,
      bDate,
      params.notes ?? null
    ]
  );
  const orderId = String(ins.insertId);

  await writeAuditLog(conn, {
    actorId: params.actorId,
    action: "ORDER_CREATED",
    entityType: "orders",
    entityId: orderId,
    requestId: params.requestId,
    after: { orderNo, shiftId: params.shiftId, serviceType: params.serviceType, tableId: params.tableId ?? null },
    clientIp: params.clientIp
  });

  return (await queryOne<RowDataPacket>(conn, `SELECT * FROM orders WHERE id = ?`, [orderId]))!;
}

export async function addOrderItems(
  conn: PoolConnection,
  params: {
    orderId: string;
    items: Array<{
      menuItemId: string;
      qty: number;
      discountAmount?: NumericInput;
      approvalId?: string | null;
      notes?: string | null;
    }>;
    actorId: string;
    requestId?: string | null;
    clientIp?: string | null;
  }
): Promise<RowDataPacket[]> {
  if (params.items.length === 0) {
    throw unprocessable("Daftar item pesanan tidak boleh kosong", "EMPTY_ORDER_ITEMS");
  }

  const order = await queryOne<RowDataPacket>(conn, `SELECT * FROM orders WHERE id = ? FOR UPDATE`, [
    params.orderId
  ]);
  if (!order) throw notFound("Pesanan tidak ditemukan");
  if (order.status === "CLOSED" || order.status === "CANCELLED") {
    throw conflict(`Pesanan berstatus ${order.status} tidak dapat ditambah item baru`, "ORDER_FINALIZED");
  }

  const maxLineRow = await queryOne<RowDataPacket>(
    conn,
    `SELECT COALESCE(MAX(line_no), 0) AS max_line FROM order_items WHERE order_id = ?`,
    [params.orderId]
  );
  let lineNo = Number(maxLineRow!.max_line);
  const insertedIds: string[] = [];

  for (const item of params.items) {
    if (!Number.isInteger(item.qty) || item.qty <= 0) {
      throw unprocessable("Jumlah porsi harus bilangan bulat positif", "INVALID_QTY");
    }

    const menu = await queryOne<RowDataPacket>(
      conn,
      `SELECT id, name, sale_price, is_active FROM menu_items WHERE id = ?`,
      [item.menuItemId]
    );
    if (!menu || !menu.is_active) {
      throw unprocessable(`Menu ID ${item.menuItemId} tidak ditemukan atau nonaktif`, "MENU_INACTIVE");
    }

    const { recipeVersionId } = await getActiveRecipeLines(conn, item.menuItemId);
    const unitPrice = dec(menu.sale_price);
    const lineGross = unitPrice.mul(item.qty);
    const discount = dec(item.discountAmount ?? 0);

    if (discount.isNegative() || !discount.isInteger() || discount.gt(lineGross)) {
      throw unprocessable("Diskon harus berupa rupiah valid dan tidak melebihi subtotal item", "INVALID_DISCOUNT");
    }

    if (discount.gt(0)) {
      if (!item.approvalId) {
        throw conflict("Diskon penjualan memerlukan persetujuan manajer/pemilik terlebih dahulu", "DISCOUNT_APPROVAL_REQUIRED");
      }
      await consumeVerifiedApproval(conn, {
        approvalId: item.approvalId,
        expectedActionType: "ORDER_DISCOUNT",
        expectedEntityType: "orders",
        expectedEntityId: params.orderId,
        expectedPayload: {
          orderId: params.orderId,
          menuItemId: item.menuItemId,
          qty: item.qty,
          discountAmount: idrStr(discount)
        }
      });
    }

    lineNo += 1;
    const ins = await execSql(
      conn,
      `INSERT INTO order_items
        (order_id, line_no, menu_item_id, recipe_version_id, name_snapshot, unit_price, qty_ordered, discount_amount, approval_id, notes, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT')`,
      [
        params.orderId,
        lineNo,
        menu.id,
        recipeVersionId,
        menu.name,
        idrStr(unitPrice),
        item.qty,
        idrStr(discount),
        item.approvalId ?? null,
        item.notes ? item.notes.trim().slice(0, 255) : null
      ]
    );
    insertedIds.push(String(ins.insertId));
  }

  await execSql(conn, `UPDATE orders SET row_version = row_version + 1 WHERE id = ?`, [params.orderId]);

  const ph = insertedIds.map(() => "?").join(",");
  return queryRows<RowDataPacket>(conn, `SELECT * FROM order_items WHERE id IN (${ph}) ORDER BY line_no ASC`, insertedIds);
}

/**
 * Sends all DRAFT items on an order to the kitchen:
 * - Locks inventory_balances in consistent ingredient_id ASC order
 * - Validates combined demand across all items in the batch
 * - Creates stock_reservations (does NOT deduct stock or create journal yet!)
 * - Creates a kitchen_ticket (flagged is_addition if order already had prior tickets)
 * - Enqueues outbox_event for SSE push after commit
 */
export async function sendOrderToKitchen(
  conn: PoolConnection,
  params: {
    orderId: string;
    actorId: string;
    requestId?: string | null;
    clientIp?: string | null;
  }
): Promise<{
  ticket: RowDataPacket;
  ticketItems: RowDataPacket[];
  outboxPayload: Record<string, unknown>;
}> {
  const order = await queryOne<RowDataPacket>(conn, `SELECT * FROM orders WHERE id = ? FOR UPDATE`, [
    params.orderId
  ]);
  if (!order) throw notFound("Pesanan tidak ditemukan");
  if (order.status === "CLOSED" || order.status === "CANCELLED") {
    throw conflict("Pesanan sudah selesai/dibatalkan", "ORDER_FINALIZED");
  }

  const draftItems = await queryRows<RowDataPacket>(
    conn,
    `SELECT * FROM order_items WHERE order_id = ? AND status = 'DRAFT' ORDER BY id ASC FOR UPDATE`,
    [params.orderId]
  );
  if (draftItems.length === 0) {
    throw unprocessable("Tidak ada item draf baru untuk dikirim ke dapur", "NO_DRAFT_ITEMS");
  }

  // Build ingredient requirements from the snapshotted recipe_version_id on each item
  const itemReqs: Array<{
    orderItemId: string;
    ingredients: Array<{ ingredientId: string; qtyBase: Decimal }>;
  }> = [];

  for (const oi of draftItems) {
    const rLines = await getRecipeLinesByVersionId(conn, String(oi.recipe_version_id));
    if (rLines.length === 0) {
      throw unprocessable(`Resep untuk ${oi.name_snapshot} tidak memiliki bahan`, "RECIPE_EMPTY");
    }
    itemReqs.push({
      orderItemId: String(oi.id),
      ingredients: rLines.map((rl) => ({
        ingredientId: rl.ingredientId,
        qtyBase: rl.qtyBasePerPortion.mul(Number(oi.qty_ordered))
      }))
    });
  }

  // Atomic sorted lock + combined shortage check + reservation creation
  await reserveIngredientsForOrderItems(conn, itemReqs);

  // Check if this is an add-on ticket (order already has previous tickets)
  const priorTickets = await queryOne<RowDataPacket>(
    conn,
    `SELECT COUNT(*) AS cnt FROM kitchen_tickets WHERE order_id = ?`,
    [params.orderId]
  );
  const isAddition = Number(priorTickets!.cnt) > 0;

  const ticketNo = await nextDocumentNo(conn, "TICKET", String(order.business_date));
  const sentAt = nowUtcSql();

  const ticketIns = await execSql(
    conn,
    `INSERT INTO kitchen_tickets (ticket_no, order_id, is_addition, sent_at, status)
     VALUES (?, ?, ?, ?, 'QUEUED')`,
    [ticketNo, params.orderId, isAddition ? 1 : 0, sentAt]
  );
  const ticketId = String(ticketIns.insertId);

  for (const oi of draftItems) {
    await execSql(
      conn,
      `UPDATE order_items SET status = 'SENT', row_version = row_version + 1 WHERE id = ?`,
      [oi.id]
    );
    await execSql(
      conn,
      `INSERT INTO kitchen_ticket_items (ticket_id, order_item_id, qty, qty_ready, qty_served, qty_cancelled, status)
       VALUES (?, ?, ?, 0, 0, 0, 'QUEUED')`,
      [ticketId, oi.id, oi.qty_ordered]
    );
  }

  const nextOrderStatus = order.status === "DRAFT" ? "SENT" : order.status;
  await execSql(
    conn,
    `UPDATE orders SET status = ?, row_version = row_version + 1 WHERE id = ?`,
    [nextOrderStatus, params.orderId]
  );

  const outboxPayload = {
    type: "TICKET_CREATED",
    ticket_id: ticketId,
    ticket_no: ticketNo,
    order_id: params.orderId,
    order_no: String(order.order_no),
    is_addition: isAddition,
    sent_at: sentAt
  };
  await enqueueOutboxEvent(conn, "kitchen:update", `TICKET_CREATED:${ticketId}`, outboxPayload);

  await writeAuditLog(conn, {
    actorId: params.actorId,
    action: "ORDER_SENT_TO_KITCHEN",
    entityType: "kitchen_tickets",
    entityId: ticketId,
    requestId: params.requestId,
    after: { orderId: params.orderId, ticketNo, isAddition, itemCount: draftItems.length },
    clientIp: params.clientIp
  });

  const ticket = (await queryOne<RowDataPacket>(conn, `SELECT * FROM kitchen_tickets WHERE id = ?`, [ticketId]))!;
  const ticketItems = await queryRows<RowDataPacket>(
    conn,
    `SELECT kti.*, oi.name_snapshot, oi.notes, oi.unit_price
     FROM kitchen_ticket_items kti
     JOIN order_items oi ON oi.id = kti.order_item_id
     WHERE kti.ticket_id = ?
     ORDER BY kti.id ASC`,
    [ticketId]
  );

  return { ticket, ticketItems, outboxPayload };
}

export async function updateKitchenTicketStatus(
  conn: PoolConnection,
  params: {
    ticketId: string;
    targetStatus: "IN_PROGRESS" | "READY";
    actorId: string;
    requestId?: string | null;
    clientIp?: string | null;
  }
): Promise<{ ticket: RowDataPacket; outboxPayload: Record<string, unknown> }> {
  const ticket = await queryOne<RowDataPacket>(
    conn,
    `SELECT * FROM kitchen_tickets WHERE id = ? FOR UPDATE`,
    [params.ticketId]
  );
  if (!ticket) throw notFound("Tiket dapur tidak ditemukan");

  const nowSql = nowUtcSql();
  if (params.targetStatus === "IN_PROGRESS") {
    if (ticket.status !== "QUEUED") {
      throw conflict(`Tiket berstatus ${ticket.status} tidak dapat dimulai ulang`, "INVALID_TICKET_TRANSITION");
    }
    await execSql(
      conn,
      `UPDATE kitchen_tickets
       SET status = 'IN_PROGRESS', started_at = ?, kitchen_user_id = ?, row_version = row_version + 1
       WHERE id = ?`,
      [nowSql, params.actorId, ticket.id]
    );
    await execSql(
      conn,
      `UPDATE kitchen_ticket_items
       SET status = 'IN_PROGRESS', row_version = row_version + 1
       WHERE ticket_id = ? AND status = 'QUEUED'`,
      [ticket.id]
    );
    await execSql(
      conn,
      `UPDATE orders SET status = CASE WHEN status = 'SENT' THEN 'IN_PROGRESS' ELSE status END, row_version = row_version + 1 WHERE id = ?`,
      [ticket.order_id]
    );
  } else {
    if (ticket.status !== "QUEUED" && ticket.status !== "IN_PROGRESS") {
      throw conflict(`Tiket berstatus ${ticket.status} tidak dapat ditandai siap`, "INVALID_TICKET_TRANSITION");
    }
    await execSql(
      conn,
      `UPDATE kitchen_tickets
       SET status = 'READY', started_at = COALESCE(started_at, ?), ready_at = ?, kitchen_user_id = ?, row_version = row_version + 1
       WHERE id = ?`,
      [nowSql, nowSql, params.actorId, ticket.id]
    );
    await execSql(
      conn,
      `UPDATE kitchen_ticket_items
       SET status = CASE WHEN (qty_served + qty_cancelled) < qty THEN 'READY' ELSE status END,
           qty_ready = qty - qty_cancelled,
           row_version = row_version + 1
       WHERE ticket_id = ? AND status IN ('QUEUED', 'IN_PROGRESS')`,
      [ticket.id]
    );
  }

  const outboxPayload = {
    type: "TICKET_STATUS_UPDATED",
    ticket_id: String(ticket.id),
    ticket_no: String(ticket.ticket_no),
    order_id: String(ticket.order_id),
    status: params.targetStatus,
    updated_at: nowSql
  };
  await enqueueOutboxEvent(
    conn,
    "kitchen:update",
    `TICKET_${params.targetStatus}:${ticket.id}:${nowSql}`,
    outboxPayload
  );

  await writeAuditLog(conn, {
    actorId: params.actorId,
    action: params.targetStatus === "IN_PROGRESS" ? "KITCHEN_TICKET_STARTED" : "KITCHEN_TICKET_READY",
    entityType: "kitchen_tickets",
    entityId: String(ticket.id),
    requestId: params.requestId,
    before: { status: ticket.status },
    after: { status: params.targetStatus },
    clientIp: params.clientIp
  });

  const updated = (await queryOne<RowDataPacket>(conn, `SELECT * FROM kitchen_tickets WHERE id = ?`, [ticket.id]))!;
  return { ticket: updated, outboxPayload };
}

/**
 * Confirms delivery of menu portions to the customer (Fulfillment — Section 5.2 step 4 & Section 7.2):
 * In ONE MySQL transaction:
 * 1. Validates remaining unserved/uncancelled qty on ticket_items & order_items
 * 2. Allocates item discount cleanly across served portions with zero rupiah drift
 * 3. Creates fulfillments + fulfillment_items
 * 4. Consumes stock_reservations & deducts perpetual inventory (WAC) storing ingredient_usages & stock_movements
 * 5. Posts ONE compound journal:
 *      D 1103 Piutang pelanggan (net)
 *      D 4102 Diskon penjualan (discount, if > 0)
 *      D 5101 HPP bahan langsung (totalCogs)
 *      K 4101 Penjualan makanan dan minuman (gross)
 *      K 1105 Persediaan bahan (totalCogs)
 */
export async function fulfillOrderItems(
  conn: PoolConnection,
  params: {
    orderId: string;
    items: Array<{ ticketItemId: string; qty: number }>;
    businessDate?: string;
    actorId: string;
    requestId?: string | null;
    clientIp?: string | null;
  }
) {
  if (params.items.length === 0) {
    throw unprocessable("Daftar item penyerahan tidak boleh kosong", "EMPTY_FULFILLMENT");
  }

  const order = await queryOne<RowDataPacket>(conn, `SELECT * FROM orders WHERE id = ? FOR UPDATE`, [
    params.orderId
  ]);
  if (!order) throw notFound("Pesanan tidak ditemukan");
  if (order.status === "CLOSED" || order.status === "CANCELLED") {
    throw conflict(`Pesanan berstatus ${order.status} tidak dapat diserahkan lagi`, "ORDER_FINALIZED");
  }

  const sortedItems = [...params.items].sort((a, b) =>
    BigInt(a.ticketItemId) < BigInt(b.ticketItemId) ? -1 : 1
  );

  // Lock ticket items & order items
  const resolved: Array<{
    ticketItem: RowDataPacket;
    orderItem: RowDataPacket;
    qty: number;
    gross: Decimal;
    discountAlloc: Decimal;
    net: Decimal;
    recipeLines: Array<{ ingredientId: string; qtyBasePerPortion: Decimal }>;
  }> = [];

  let totalGross = dec(0);
  let totalDiscount = dec(0);
  let totalNet = dec(0);

  for (const reqItem of sortedItems) {
    if (!Number.isInteger(reqItem.qty) || reqItem.qty <= 0) {
      throw unprocessable("Jumlah porsi yang diserahkan harus bilangan bulat positif", "INVALID_FULFILL_QTY");
    }

    const ti = await queryOne<RowDataPacket>(
      conn,
      `SELECT kti.*, kt.order_id
       FROM kitchen_ticket_items kti
       JOIN kitchen_tickets kt ON kt.id = kti.ticket_id
       WHERE kti.id = ? FOR UPDATE`,
      [reqItem.ticketItemId]
    );
    if (!ti || String(ti.order_id) !== String(params.orderId)) {
      throw notFound(`Baris tiket dapur ID ${reqItem.ticketItemId} tidak ditemukan pada pesanan ini`);
    }

    const oi = await queryOne<RowDataPacket>(
      conn,
      `SELECT * FROM order_items WHERE id = ? FOR UPDATE`,
      [ti.order_item_id]
    );
    if (!oi) throw notFound("Item pesanan tidak ditemukan");

    const tiRemaining = Number(ti.qty) - Number(ti.qty_served) - Number(ti.qty_cancelled);
    const oiRemaining = Number(oi.qty_ordered) - Number(oi.qty_served) - Number(oi.qty_cancelled);
    if (reqItem.qty > tiRemaining || reqItem.qty > oiRemaining) {
      throw conflict(
        `Jumlah diserahkan (${reqItem.qty}) melebihi sisa porsi belum tersaji (${Math.min(tiRemaining, oiRemaining)}) untuk ${oi.name_snapshot}`,
        "FULFILL_QTY_EXCEEDS_ORDERED"
      );
    }

    const unitPrice = dec(oi.unit_price);
    const gross = unitPrice.mul(reqItem.qty);

    // Allocate item-level discount proportionally across non-cancelled portions without rupiah drift
    const alreadyAllocatedRow = await queryOne<RowDataPacket>(
      conn,
      `SELECT COALESCE(SUM(discount_allocated), 0) AS alloc FROM fulfillment_items WHERE order_item_id = ?`,
      [oi.id]
    );
    const alreadyAlloc = dec(alreadyAllocatedRow!.alloc);
    const remainingDiscount = Decimal.max(dec(0), dec(oi.discount_amount).minus(alreadyAlloc));
    let discountAlloc = dec(0);
    if (remainingDiscount.gt(0)) {
      if (reqItem.qty === oiRemaining) {
        discountAlloc = remainingDiscount;
      } else {
        const allocMap = allocateLargestRemainder(remainingDiscount, [
          { id: "1", weight: reqItem.qty },
          { id: "2", weight: oiRemaining - reqItem.qty }
        ]);
        discountAlloc = allocMap.get("1") ?? dec(0);
      }
    }

    const net = gross.minus(discountAlloc);
    const recipeLines = await getRecipeLinesByVersionId(conn, String(oi.recipe_version_id));

    resolved.push({
      ticketItem: ti,
      orderItem: oi,
      qty: reqItem.qty,
      gross,
      discountAlloc,
      net,
      recipeLines
    });

    totalGross = totalGross.plus(gross);
    totalDiscount = totalDiscount.plus(discountAlloc);
    totalNet = totalNet.plus(net);
  }

  const bDate = params.businessDate ?? String(order.business_date);
  const fulfillmentNo = await nextDocumentNo(conn, "FULFILLMENT", bDate);
  const servedAt = nowUtcSql();

  const fulIns = await execSql(
    conn,
    `INSERT INTO fulfillments
      (fulfillment_no, order_id, served_by, served_at, business_date, gross_amount, discount_amount, net_amount, total_cogs)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`,
    [
      fulfillmentNo,
      params.orderId,
      params.actorId,
      servedAt,
      bDate,
      idrStr(totalGross),
      idrStr(totalDiscount),
      idrStr(totalNet)
    ]
  );
  const fulfillmentId = String(fulIns.insertId);

  const eventId = await createBusinessEvent(conn, {
    eventKey: `FULFILLMENT:${fulfillmentId}`,
    eventType: "ORDER_FULFILLMENT",
    sourceType: "FULFILLMENT",
    sourceId: fulfillmentId,
    businessDate: bDate,
    actorId: params.actorId,
    requestId: params.requestId
  });

  const fulfillmentItemPayloads: Array<{
    fulfillmentItemId: string;
    orderItemId: string;
    qtyServed: number;
    recipeLines: Array<{ ingredientId: string; qtyBasePerPortion: Decimal }>;
  }> = [];

  for (const r of resolved) {
    const fiIns = await execSql(
      conn,
      `INSERT INTO fulfillment_items
        (fulfillment_id, order_item_id, ticket_item_id, qty, price_snapshot, discount_allocated, net_amount, cogs_amount)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
      [
        fulfillmentId,
        r.orderItem.id,
        r.ticketItem.id,
        r.qty,
        idrStr(r.orderItem.unit_price),
        idrStr(r.discountAlloc),
        idrStr(r.net)
      ]
    );
    const fiId = String(fiIns.insertId);
    fulfillmentItemPayloads.push({
      fulfillmentItemId: fiId,
      orderItemId: String(r.orderItem.id),
      qtyServed: r.qty,
      recipeLines: r.recipeLines
    });

    const newTiServed = Number(r.ticketItem.qty_served) + r.qty;
    const tiDone = newTiServed + Number(r.ticketItem.qty_cancelled) >= Number(r.ticketItem.qty);
    await execSql(
      conn,
      `UPDATE kitchen_ticket_items
       SET qty_served = ?, status = ?, row_version = row_version + 1
       WHERE id = ?`,
      [newTiServed, tiDone ? "SERVED" : "PARTIALLY_SERVED", r.ticketItem.id]
    );

    const newOiServed = Number(r.orderItem.qty_served) + r.qty;
    const oiDone = newOiServed + Number(r.orderItem.qty_cancelled) >= Number(r.orderItem.qty_ordered);
    await execSql(
      conn,
      `UPDATE order_items
       SET qty_served = ?, status = ?, row_version = row_version + 1
       WHERE id = ?`,
      [newOiServed, oiDone ? "SERVED" : "PARTIALLY_SERVED", r.orderItem.id]
    );
  }

  // Consume reservations + perpetual inventory + calculate exact COGS
  const { totalCogs, cogsByFulfillmentItem } = await consumeStockForFulfillment(conn, {
    eventId,
    businessDate: bDate,
    items: fulfillmentItemPayloads
  });

  // Update COGS snapshots on fulfillment_items and fulfillments header
  for (const [fiId, cogsAmt] of cogsByFulfillmentItem.entries()) {
    await execSql(conn, `UPDATE fulfillment_items SET cogs_amount = ? WHERE id = ?`, [
      idrStr(cogsAmt),
      fiId
    ]);
  }
  await execSql(conn, `UPDATE fulfillments SET total_cogs = ? WHERE id = ?`, [
    idrStr(totalCogs),
    fulfillmentId
  ]);

  // Update parent kitchen_tickets statuses
  const affectedTicketIds = [...new Set(resolved.map((r) => String(r.ticketItem.ticket_id)))];
  for (const tId of affectedTicketIds) {
    const remRow = await queryOne<RowDataPacket>(
      conn,
      `SELECT COUNT(*) AS cnt FROM kitchen_ticket_items WHERE ticket_id = ? AND (qty_served + qty_cancelled) < qty`,
      [tId]
    );
    if (Number(remRow!.cnt) === 0) {
      await execSql(
        conn,
        `UPDATE kitchen_tickets SET status = 'SERVED', row_version = row_version + 1 WHERE id = ?`,
        [tId]
      );
    }
  }

  // Recompute order status & payment_status
  await refreshOrderStatuses(conn, params.orderId);

  // Post SINGLE compound journal for Sales + COGS (Section 7.2)
  const arAccId = await resolveMappedAccountId(conn, "AR_CUSTOMER");
  const salesAccId = await resolveMappedAccountId(conn, "SALES_REVENUE");
  const discAccId = await resolveMappedAccountId(conn, "SALES_DISCOUNT");
  const cogsAccId = await resolveMappedAccountId(conn, "COGS_DIRECT");
  const invAccId = await resolveMappedAccountId(conn, "INVENTORY");

  const journalLines = [
    { accountId: arAccId, debit: totalNet, memo: `Tagihan pelanggan ${order.order_no} (${fulfillmentNo})`, orderId: params.orderId },
    ...(totalDiscount.gt(0)
      ? [{ accountId: discAccId, debit: totalDiscount, memo: `Diskon penjualan ${order.order_no}`, orderId: params.orderId }]
      : []),
    ...(totalCogs.gt(0)
      ? [{ accountId: cogsAccId, debit: totalCogs, memo: `HPP bahan langsung ${fulfillmentNo}`, orderId: params.orderId }]
      : []),
    { accountId: salesAccId, credit: totalGross, memo: `Penjualan menu tersaji ${order.order_no} (${fulfillmentNo})`, orderId: params.orderId },
    ...(totalCogs.gt(0)
      ? [{ accountId: invAccId, credit: totalCogs, memo: `Pemakaian persediaan resep ${fulfillmentNo}`, orderId: params.orderId }]
      : [])
  ];

  const posted = await postEvent(conn, {
    existingEventId: eventId,
    eventKey: `FULFILLMENT:${fulfillmentId}`,
    eventType: "ORDER_FULFILLMENT",
    sourceType: "FULFILLMENT",
    sourceId: fulfillmentId,
    businessDate: bDate,
    description: `Penyerahan menu ${order.order_no} (${fulfillmentNo})`,
    actorId: params.actorId,
    requestId: params.requestId,
    clientIp: params.clientIp,
    lines: journalLines
  });

  const billSummary = await computeOrderBillSummary(conn, params.orderId);

  const outboxPayload = {
    type: "ORDER_FULFILLED",
    order_id: params.orderId,
    fulfillment_id: fulfillmentId,
    fulfillment_no: fulfillmentNo,
    served_at: servedAt
  };
  await enqueueOutboxEvent(conn, "kitchen:update", `FULFILLED:${fulfillmentId}`, outboxPayload);

  return {
    fulfillment_id: fulfillmentId,
    fulfillment_no: fulfillmentNo,
    gross_amount: idrStr(totalGross),
    discount_amount: idrStr(totalDiscount),
    net_amount: idrStr(totalNet),
    total_cogs: idrStr(totalCogs),
    journal_no: posted.journalNo,
    journal_entry_id: posted.journalEntryId,
    billed_total: billSummary.billedTotal,
    paid_total: billSummary.paidTotal,
    remaining_bill: billSummary.remainingBill,
    outboxPayload
  };
}

/**
 * Cancels unserved portions of an order_item with maker-checker approval (Section 5.2 step 5):
 * - alreadyCooked = false: releases unused stock_reservations (no expense, no sales)
 * - alreadyCooked = true : consumes reservation & posts ONE WASTE adjustment (D 6109 / K 1105), no sales, no double deduction!
 */
export async function cancelOrderItem(
  conn: PoolConnection,
  params: {
    orderId: string;
    orderItemId: string;
    qty: number;
    alreadyCooked: boolean;
    reason: string;
    approvalId: string;
    evidenceFileId?: string | null;
    businessDate?: string;
    actorId: string;
    requestId?: string | null;
    clientIp?: string | null;
  }
) {
  if (!Number.isInteger(params.qty) || params.qty <= 0) {
    throw unprocessable("Jumlah porsi yang dibatalkan harus positif", "INVALID_CANCEL_QTY");
  }

  const order = await queryOne<RowDataPacket>(conn, `SELECT * FROM orders WHERE id = ? FOR UPDATE`, [
    params.orderId
  ]);
  if (!order) throw notFound("Pesanan tidak ditemukan");
  if (order.status === "CLOSED" || order.status === "CANCELLED") {
    throw conflict("Pesanan sudah ditutup atau dibatalkan", "ORDER_FINALIZED");
  }

  const oi = await queryOne<RowDataPacket>(
    conn,
    `SELECT * FROM order_items WHERE id = ? AND order_id = ? FOR UPDATE`,
    [params.orderItemId, params.orderId]
  );
  if (!oi) throw notFound("Item pesanan tidak ditemukan");

  const remainingUnserved = Number(oi.qty_ordered) - Number(oi.qty_served) - Number(oi.qty_cancelled);
  if (params.qty > remainingUnserved) {
    throw conflict(
      `Hanya ${remainingUnserved} porsi yang belum tersaji dan dapat dibatalkan. Untuk porsi yang sudah tersaji gunakan prosedur refund/koreksi.`,
      "CANCEL_EXCEEDS_UNSERVED"
    );
  }

  await consumeVerifiedApproval(conn, {
    approvalId: params.approvalId,
    expectedActionType: params.alreadyCooked ? "ORDER_CANCEL_WASTE" : "ORDER_CANCEL",
    expectedEntityType: "order_items",
    expectedEntityId: params.orderItemId,
    expectedPayload: {
      orderId: params.orderId,
      orderItemId: params.orderItemId,
      qty: params.qty,
      alreadyCooked: params.alreadyCooked
    }
  });

  const recipeLines = await getRecipeLinesByVersionId(conn, String(oi.recipe_version_id));
  let wasteAdjustmentId: string | null = null;
  let wasteJournalNo: string | null = null;

  if (oi.status !== "DRAFT") {
    if (params.alreadyCooked) {
      // Cooked & cannot be reused: consume reservation + record single WASTE adjustment (D 6109 / K 1105)
      const adj = await postStockAdjustment(conn, {
        businessDate: params.businessDate ?? String(order.business_date),
        kind: "WASTE",
        reason: `Batal setelah dimasak (${order.order_no} - ${oi.name_snapshot} x${params.qty}): ${params.reason}`,
        approvalId: params.approvalId,
        evidenceFileId: params.evidenceFileId ?? null,
        orderItemId: params.orderItemId,
        consumeReservation: true,
        skipApprovalConsumption: true,
        lines: recipeLines.map((rl) => ({
          ingredientId: rl.ingredientId,
          qtyDelta: rl.qtyBasePerPortion.mul(params.qty).neg()
        })),
        actorId: params.actorId,
        requestId: params.requestId,
        clientIp: params.clientIp
      });
      wasteAdjustmentId = adj.adjustmentId;
      wasteJournalNo = adj.journalNo;
    } else {
      // Not cooked: release reservations cleanly
      await releaseReservationForCancellation(conn, {
        orderItemId: params.orderItemId,
        cancelQtyPortions: params.qty,
        recipeLines
      });
    }

    // Update kitchen_ticket_items cancelled qty
    const ticketItems = await queryRows<RowDataPacket>(
      conn,
      `SELECT * FROM kitchen_ticket_items WHERE order_item_id = ? ORDER BY id DESC FOR UPDATE`,
      [params.orderItemId]
    );
    let toCancel = params.qty;
    for (const ti of ticketItems) {
      if (toCancel <= 0) break;
      const tiRem = Number(ti.qty) - Number(ti.qty_served) - Number(ti.qty_cancelled);
      const take = Math.min(tiRem, toCancel);
      if (take > 0) {
        const newCancelled = Number(ti.qty_cancelled) + take;
        const done = Number(ti.qty_served) + newCancelled >= Number(ti.qty);
        const newStatus = done
          ? Number(ti.qty_served) > 0
            ? "SERVED"
            : "CANCELLED"
          : String(ti.status);
        await execSql(
          conn,
          `UPDATE kitchen_ticket_items
           SET qty_cancelled = ?, qty_ready = LEAST(qty_ready, qty - ?), status = ?, row_version = row_version + 1
           WHERE id = ?`,
          [newCancelled, newCancelled, newStatus, ti.id]
        );
        toCancel -= take;
      }
    }
  }

  const newOiCancelled = Number(oi.qty_cancelled) + params.qty;
  const allDone = Number(oi.qty_served) + newOiCancelled >= Number(oi.qty_ordered);
  const newOiStatus = allDone
    ? Number(oi.qty_served) > 0
      ? "SERVED"
      : "CANCELLED"
    : String(oi.status);

  await execSql(
    conn,
    `UPDATE order_items SET qty_cancelled = ?, status = ?, row_version = row_version + 1 WHERE id = ?`,
    [newOiCancelled, newOiStatus, params.orderItemId]
  );

  const cancelIns = await execSql(
    conn,
    `INSERT INTO order_cancellations
      (order_item_id, qty, reason, approval_id, waste_adjustment_id, cancelled_at, cancelled_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      params.orderItemId,
      params.qty,
      params.reason.slice(0, 500),
      params.approvalId,
      wasteAdjustmentId,
      nowUtcSql(),
      params.actorId
    ]
  );

  await refreshOrderStatuses(conn, params.orderId);

  await writeAuditLog(conn, {
    actorId: params.actorId,
    action: "ORDER_ITEM_CANCELLED",
    entityType: "order_cancellations",
    entityId: String(cancelIns.insertId),
    requestId: params.requestId,
    after: {
      orderId: params.orderId,
      orderItemId: params.orderItemId,
      qty: params.qty,
      alreadyCooked: params.alreadyCooked,
      wasteAdjustmentId,
      wasteJournalNo
    },
    clientIp: params.clientIp
  });

  return {
    cancellation_id: String(cancelIns.insertId),
    waste_adjustment_id: wasteAdjustmentId,
    waste_journal_no: wasteJournalNo
  };
}

export async function computeOrderBillSummary(conn: DbConn, orderId: string) {
  const fulRow = await queryOne<RowDataPacket>(
    conn,
    `SELECT COALESCE(SUM(gross_amount), 0) AS gross_total,
            COALESCE(SUM(discount_amount), 0) AS discount_total,
            COALESCE(SUM(net_amount), 0) AS billed_total,
            COALESCE(SUM(total_cogs), 0) AS cogs_total
     FROM fulfillments WHERE order_id = ?`,
    [orderId]
  );
  const paidRow = await queryOne<RowDataPacket>(
    conn,
    `SELECT COALESCE(SUM(CASE WHEN status = 'SUCCEEDED' THEN amount_applied ELSE 0 END), 0) AS paid_total,
            COALESCE(SUM(CASE WHEN status IN ('PENDING', 'NEEDS_VERIFICATION') THEN amount_applied ELSE 0 END), 0) AS pending_hold_total,
            SUM(CASE WHEN status IN ('PENDING', 'NEEDS_VERIFICATION') THEN 1 ELSE 0 END) AS pending_count
     FROM payments WHERE order_id = ?`,
    [orderId]
  );

  const billed = dec(fulRow!.billed_total);
  const paid = dec(paidRow!.paid_total);
  const pendingHold = dec(paidRow!.pending_hold_total);
  const remaining = Decimal.max(dec(0), billed.minus(paid));
  const availableToPay = Decimal.max(dec(0), billed.minus(paid).minus(pendingHold));

  return {
    grossTotal: idrStr(fulRow!.gross_total),
    discountTotal: idrStr(fulRow!.discount_total),
    billedTotal: idrStr(billed),
    cogsTotal: idrStr(fulRow!.cogs_total),
    paidTotal: idrStr(paid),
    pendingHoldTotal: idrStr(pendingHold),
    pendingCount: Number(paidRow!.pending_count ?? 0),
    remainingBill: idrStr(remaining),
    availableToPay: idrStr(availableToPay)
  };
}

export async function refreshOrderStatuses(conn: PoolConnection, orderId: string): Promise<void> {
  const items = await queryRows<RowDataPacket>(conn, `SELECT * FROM order_items WHERE order_id = ?`, [orderId]);
  const summary = await computeOrderBillSummary(conn, orderId);

  let anyDraft = false;
  let anyRemaining = false;
  let totalServed = 0;
  for (const oi of items) {
    if (oi.status === "DRAFT") anyDraft = true;
    totalServed += Number(oi.qty_served);
    if (Number(oi.qty_served) + Number(oi.qty_cancelled) < Number(oi.qty_ordered)) {
      anyRemaining = true;
    }
  }

  let orderStatus = "SENT";
  if (items.length === 0 || (anyDraft && totalServed === 0 && items.every((i) => i.status === "DRAFT"))) {
    orderStatus = "DRAFT";
  } else if (!anyRemaining && totalServed > 0) {
    orderStatus = "SERVED";
  } else if (totalServed > 0) {
    orderStatus = "PARTIALLY_SERVED";
  } else {
    orderStatus = "SENT";
  }

  let paymentStatus = "UNBILLED";
  const billed = dec(summary.billedTotal);
  const paid = dec(summary.paidTotal);
  if (billed.gt(0)) {
    if (paid.gte(billed)) {
      paymentStatus = "PAID";
    } else if (paid.gt(0)) {
      paymentStatus = "PARTIALLY_PAID";
    } else {
      paymentStatus = "UNPAID";
    }
  }

  await execSql(
    conn,
    `UPDATE orders SET status = ?, payment_status = ?, row_version = row_version + 1 WHERE id = ?`,
    [orderStatus, paymentStatus, orderId]
  );
}

/**
 * Closes an order ONLY when:
 * - All items are served or cancelled (no remaining unserved items, no unsent draft items)
 * - Remaining bill is 0
 * - Zero pending / needs_verification QRIS payments
 * If all items were cancelled (0 served) -> sets status = 'CANCELLED' without receipt.
 * Otherwise -> sets status = 'CLOSED' and issues ONE unique immutable receipt snapshot!
 */
export async function closeOrder(
  conn: PoolConnection,
  params: {
    orderId: string;
    actorId: string;
    requestId?: string | null;
    clientIp?: string | null;
  }
) {
  const order = await queryOne<RowDataPacket>(conn, `SELECT * FROM orders WHERE id = ? FOR UPDATE`, [
    params.orderId
  ]);
  if (!order) throw notFound("Pesanan tidak ditemukan");
  if (order.status === "CLOSED" || order.status === "CANCELLED") {
    const existingReceipt = await queryOne<RowDataPacket>(
      conn,
      `SELECT * FROM receipts WHERE order_id = ?`,
      [params.orderId]
    );
    return {
      order_id: params.orderId,
      status: String(order.status),
      receipt: existingReceipt
        ? {
            id: String(existingReceipt.id),
            receipt_no: String(existingReceipt.receipt_no),
            reprint_count: Number(existingReceipt.reprint_count),
            snapshot:
              typeof existingReceipt.snapshot_json === "string"
                ? JSON.parse(existingReceipt.snapshot_json)
                : existingReceipt.snapshot_json
          }
        : null
    };
  }

  const items = await queryRows<RowDataPacket>(
    conn,
    `SELECT * FROM order_items WHERE order_id = ? FOR UPDATE`,
    [params.orderId]
  );

  let totalServed = 0;
  for (const oi of items) {
    if (oi.status === "DRAFT") {
      throw conflict("Masih ada item draf yang belum dikirim ke dapur atau dibatalkan", "ORDER_HAS_DRAFT_ITEMS");
    }
    const rem = Number(oi.qty_ordered) - Number(oi.qty_served) - Number(oi.qty_cancelled);
    if (rem > 0) {
      throw conflict(
        `Masih ada ${rem} porsi '${oi.name_snapshot}' yang belum diserahkan atau dibatalkan`,
        "ORDER_ITEMS_UNFINISHED"
      );
    }
    totalServed += Number(oi.qty_served);
  }

  const summary = await computeOrderBillSummary(conn, params.orderId);
  if (summary.pendingCount > 0) {
    throw conflict(
      "Masih ada pembayaran QRIS yang belum pasti (MENUNGGU/PERLU_VERIFIKASI). Verifikasi sebelum menutup pesanan.",
      "ORDER_HAS_PENDING_PAYMENT"
    );
  }
  if (dec(summary.remainingBill).gt(0)) {
    throw conflict(
      `Tagihan belum lunas. Sisa tagihan Rp${summary.remainingBill}`,
      "ORDER_UNPAID"
    );
  }

  const closedAt = nowUtcSql();

  if (totalServed === 0) {
    await execSql(
      conn,
      `UPDATE orders SET status = 'CANCELLED', closed_at = ?, row_version = row_version + 1 WHERE id = ?`,
      [closedAt, params.orderId]
    );
    await writeAuditLog(conn, {
      actorId: params.actorId,
      action: "ORDER_CANCELLED_CLOSED",
      entityType: "orders",
      entityId: params.orderId,
      requestId: params.requestId,
      clientIp: params.clientIp
    });
    return { order_id: params.orderId, status: "CANCELLED", receipt: null };
  }

  // Issue ONE unique immutable receipt snapshot
  const settings = await queryOne<RowDataPacket>(conn, `SELECT * FROM restaurant_settings ORDER BY id ASC LIMIT 1`);
  const cashier = await queryOne<RowDataPacket>(conn, `SELECT full_name FROM users WHERE id = ?`, [params.actorId]);
  const table = order.table_id
    ? await queryOne<RowDataPacket>(conn, `SELECT table_no, area FROM dining_tables WHERE id = ?`, [order.table_id])
    : null;
  const payments = await queryRows<RowDataPacket>(
    conn,
    `SELECT payment_no, method, amount_applied, cash_received, change_given, provider_ref, confirmed_at
     FROM payments WHERE order_id = ? AND status = 'SUCCEEDED' ORDER BY id ASC`,
    [params.orderId]
  );

  const servedLines = items
    .filter((i) => Number(i.qty_served) > 0)
    .map((i) => {
      const gross = dec(i.unit_price).mul(Number(i.qty_served));
      return {
        name: String(i.name_snapshot),
        qty: Number(i.qty_served),
        unit_price: String(i.unit_price),
        discount: String(i.discount_amount),
        subtotal: idrStr(gross.minus(dec(i.discount_amount)))
      };
    });

  const receiptNo = await nextDocumentNo(conn, "RECEIPT", String(order.business_date));
  const snapshot = {
    receipt_no: receiptNo,
    order_no: String(order.order_no),
    business_date: String(order.business_date),
    issued_at_utc: closedAt,
    issued_at_wib: formatDateTimeWib(closedAt),
    restaurant: {
      name: String(settings?.name ?? "Restoran Omon Omon"),
      address: String(settings?.address ?? ""),
      phone: String(settings?.phone ?? ""),
      footer: String(settings?.receipt_footer ?? ""),
      width_mm: Number(settings?.receipt_width_mm ?? 80)
    },
    cashier_name: String(cashier?.full_name ?? "Kasir"),
    service_type: String(order.service_type),
    table_no: table ? String(table.table_no) : null,
    items: servedLines,
    gross_total: summary.grossTotal,
    discount_total: summary.discountTotal,
    net_total: summary.billedTotal,
    payments: payments.map((p) => ({
      payment_no: String(p.payment_no),
      method: String(p.method),
      amount_applied: String(p.amount_applied),
      cash_received: p.cash_received !== null ? String(p.cash_received) : null,
      change_given: p.change_given !== null ? String(p.change_given) : null,
      provider_ref: p.provider_ref ? String(p.provider_ref) : null
    }))
  };

  const recIns = await execSql(
    conn,
    `INSERT INTO receipts (receipt_no, order_id, issued_at, issued_by, reprint_count, snapshot_json)
     VALUES (?, ?, ?, ?, 0, ?)`,
    [receiptNo, params.orderId, closedAt, params.actorId, JSON.stringify(snapshot)]
  );

  await execSql(
    conn,
    `UPDATE orders SET status = 'CLOSED', payment_status = 'PAID', closed_at = ?, row_version = row_version + 1 WHERE id = ?`,
    [closedAt, params.orderId]
  );

  await writeAuditLog(conn, {
    actorId: params.actorId,
    action: "ORDER_CLOSED_RECEIPT_ISSUED",
    entityType: "receipts",
    entityId: String(recIns.insertId),
    requestId: params.requestId,
    after: { orderId: params.orderId, receiptNo, netTotal: summary.billedTotal },
    clientIp: params.clientIp
  });

  return {
    order_id: params.orderId,
    status: "CLOSED",
    receipt: {
      id: String(recIns.insertId),
      receipt_no: receiptNo,
      reprint_count: 0,
      is_copy: false,
      snapshot
    }
  };
}

export async function getOrderDetail(conn: DbConn, orderId: string, canViewCost = false) {
  const order = await queryOne<RowDataPacket>(
    conn,
    `SELECT o.*, dt.table_no, dt.area, u.full_name AS opened_by_name, s.shift_no
     FROM orders o
     LEFT JOIN dining_tables dt ON dt.id = o.table_id
     JOIN users u ON u.id = o.opened_by
     JOIN shifts s ON s.id = o.shift_id
     WHERE o.id = ?`,
    [orderId]
  );
  if (!order) throw notFound("Pesanan tidak ditemukan");

  const items = await queryRows<RowDataPacket>(
    conn,
    `SELECT * FROM order_items WHERE order_id = ? ORDER BY line_no ASC`,
    [orderId]
  );

  const tickets = await queryRows<RowDataPacket>(
    conn,
    `SELECT * FROM kitchen_tickets WHERE order_id = ? ORDER BY id ASC`,
    [orderId]
  );

  const ticketItems = await queryRows<RowDataPacket>(
    conn,
    `SELECT kti.*, oi.name_snapshot, oi.notes
     FROM kitchen_ticket_items kti
     JOIN kitchen_tickets kt ON kt.id = kti.ticket_id
     JOIN order_items oi ON oi.id = kti.order_item_id
     WHERE kt.order_id = ?
     ORDER BY kti.id ASC`,
    [orderId]
  );

  const fulfillments = await queryRows<RowDataPacket>(
    conn,
    `SELECT f.*, u.full_name AS served_by_name
     FROM fulfillments f
     JOIN users u ON u.id = f.served_by
     WHERE f.order_id = ?
     ORDER BY f.id ASC`,
    [orderId]
  );

  const fulfillmentItems = await queryRows<RowDataPacket>(
    conn,
    `SELECT fi.*, oi.name_snapshot
     FROM fulfillment_items fi
     JOIN fulfillments f ON f.id = fi.fulfillment_id
     JOIN order_items oi ON oi.id = fi.order_item_id
     WHERE f.order_id = ?
     ORDER BY fi.id ASC`,
    [orderId]
  );

  const payments = await queryRows<RowDataPacket>(
    conn,
    `SELECT * FROM payments WHERE order_id = ? ORDER BY id ASC`,
    [orderId]
  );

  const receipt = await queryOne<RowDataPacket>(conn, `SELECT * FROM receipts WHERE order_id = ?`, [orderId]);
  const refunds = await queryRows<RowDataPacket>(
    conn,
    `SELECT rf.*, u.full_name AS requested_by_name
     FROM refunds rf
     JOIN users u ON u.id = rf.requested_by
     WHERE rf.order_id = ?
     ORDER BY rf.id DESC`,
    [orderId]
  );
  const journals = await queryRows<RowDataPacket>(
    conn,
    `SELECT je.id, je.journal_no, je.entry_date, je.description, je.status, je.reversal_of_id,
            rev.id AS reversed_by_id, rev.journal_no AS reversed_by_no,
            COALESCE((SELECT SUM(jl2.debit) FROM journal_lines jl2 WHERE jl2.journal_entry_id = je.id), 0) AS total_debit
     FROM journal_entries je
     LEFT JOIN journal_entries rev ON rev.reversal_of_id = je.id
     WHERE EXISTS (SELECT 1 FROM journal_lines jl WHERE jl.journal_entry_id = je.id AND jl.order_id = ?)
     ORDER BY je.id ASC`,
    [orderId]
  );
  const summary = await computeOrderBillSummary(conn, orderId);

  return {
    id: String(order.id),
    order_no: String(order.order_no),
    shift_id: String(order.shift_id),
    shift_no: String(order.shift_no),
    table_id: order.table_id ? String(order.table_id) : null,
    table_no: order.table_no ? String(order.table_no) : null,
    service_type: String(order.service_type),
    opened_by: String(order.opened_by),
    opened_by_name: String(order.opened_by_name),
    opened_at: String(order.opened_at),
    closed_at: order.closed_at ? String(order.closed_at) : null,
    status: String(order.status),
    payment_status: String(order.payment_status),
    business_date: String(order.business_date),
    notes: order.notes ? String(order.notes) : null,
    row_version: Number(order.row_version),
    summary: {
      gross_total: summary.grossTotal,
      discount_total: summary.discountTotal,
      billed_total: summary.billedTotal,
      paid_total: summary.paidTotal,
      pending_hold_total: summary.pendingHoldTotal,
      remaining_bill: summary.remainingBill,
      available_to_pay: summary.availableToPay,
      ...(canViewCost ? { cogs_total: summary.cogsTotal } : {})
    },
    items: items.map((i) => ({
      id: String(i.id),
      line_no: Number(i.line_no),
      menu_item_id: String(i.menu_item_id),
      recipe_version_id: String(i.recipe_version_id),
      name_snapshot: String(i.name_snapshot),
      unit_price: String(i.unit_price),
      qty_ordered: Number(i.qty_ordered),
      qty_cancelled: Number(i.qty_cancelled),
      qty_served: Number(i.qty_served),
      discount_amount: String(i.discount_amount),
      notes: i.notes ? String(i.notes) : null,
      status: String(i.status)
    })),
    tickets: tickets.map((t) => ({
      id: String(t.id),
      ticket_no: String(t.ticket_no),
      is_addition: Boolean(t.is_addition),
      reprint_count: Number(t.reprint_count),
      sent_at: String(t.sent_at),
      started_at: t.started_at ? String(t.started_at) : null,
      ready_at: t.ready_at ? String(t.ready_at) : null,
      status: String(t.status),
      items: ticketItems
        .filter((ti) => String(ti.ticket_id) === String(t.id))
        .map((ti) => ({
          id: String(ti.id),
          order_item_id: String(ti.order_item_id),
          name_snapshot: String(ti.name_snapshot),
          notes: ti.notes ? String(ti.notes) : null,
          qty: Number(ti.qty),
          qty_ready: Number(ti.qty_ready),
          qty_served: Number(ti.qty_served),
          qty_cancelled: Number(ti.qty_cancelled),
          status: String(ti.status)
        }))
    })),
    fulfillments: fulfillments.map((f) => ({
      id: String(f.id),
      fulfillment_no: String(f.fulfillment_no),
      served_by_name: String(f.served_by_name),
      served_at: String(f.served_at),
      gross_amount: String(f.gross_amount),
      discount_amount: String(f.discount_amount),
      net_amount: String(f.net_amount),
      ...(canViewCost ? { total_cogs: String(f.total_cogs) } : {}),
      items: fulfillmentItems
        .filter((fi) => String(fi.fulfillment_id) === String(f.id))
        .map((fi) => ({
          id: String(fi.id),
          order_item_id: String(fi.order_item_id),
          name_snapshot: String(fi.name_snapshot),
          qty: Number(fi.qty),
          price_snapshot: String(fi.price_snapshot),
          discount_allocated: String(fi.discount_allocated),
          net_amount: String(fi.net_amount),
          ...(canViewCost ? { cogs_amount: String(fi.cogs_amount) } : {})
        }))
    })),
    payments: payments.map((p) => ({
      id: String(p.id),
      payment_no: String(p.payment_no),
      method: String(p.method),
      amount_applied: String(p.amount_applied),
      cash_received: p.cash_received !== null ? String(p.cash_received) : null,
      change_given: p.change_given !== null ? String(p.change_given) : null,
      provider: p.provider ? String(p.provider) : null,
      merchant_ref: p.merchant_ref ? String(p.merchant_ref) : null,
      provider_ref: p.provider_ref ? String(p.provider_ref) : null,
      qr_payload: p.qr_payload ? String(p.qr_payload) : null,
      status: String(p.status),
      confirmed_at: p.confirmed_at ? String(p.confirmed_at) : null
    })),
    refunds: refunds.map((rf) => ({
      id: String(rf.id),
      refund_no: String(rf.refund_no),
      payment_id: String(rf.payment_id),
      payout_method: String(rf.payout_method),
      amount: String(rf.amount),
      status: String(rf.status),
      reason: String(rf.reason),
      requested_by_name: String(rf.requested_by_name),
      completed_at: rf.completed_at ? String(rf.completed_at) : null,
      created_at: String(rf.created_at)
    })),
    journals: journals.map((j) => ({
      id: String(j.id),
      journal_no: String(j.journal_no),
      entry_date: String(j.entry_date),
      description: String(j.description),
      status: String(j.status),
      reversal_of_id: j.reversal_of_id ? String(j.reversal_of_id) : null,
      reversed_by_id: j.reversed_by_id ? String(j.reversed_by_id) : null,
      reversed_by_no: j.reversed_by_no ? String(j.reversed_by_no) : null,
      total_debit: String(j.total_debit)
    })),
    receipt: receipt
      ? {
          id: String(receipt.id),
          receipt_no: String(receipt.receipt_no),
          reprint_count: Number(receipt.reprint_count),
          snapshot:
            typeof receipt.snapshot_json === "string"
              ? JSON.parse(receipt.snapshot_json)
              : receipt.snapshot_json
        }
      : null
  };
}
