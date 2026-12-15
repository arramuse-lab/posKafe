process.env.NODE_ENV = "test";
process.env.TARGET_DB = "test";

import { execSync } from "node:child_process";
import request from "supertest";
import { RowDataPacket } from "mysql2/promise";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { closePool, execSql, getPool, queryOne, queryRows, withTransaction } from "../../src/config/db.js";
import { env } from "../../src/config/env.js";
import { resetTestDatabase } from "../../src/db/migrate.js";
import { DEFAULT_DEMO_PASSWORD, seedMasterData } from "../../src/db/seedMaster.js";
import { postEvent, resolveMappedAccountId } from "../../src/modules/accounting/accounting.service.js";
import { runIdempotentTransaction } from "../../src/modules/accounting/idempotency.service.js";
import { createApprovalRequest, decideApproval } from "../../src/modules/approvals/approvals.service.js";
import { createExpense, createPayablePayment } from "../../src/modules/expenses/expenses.service.js";
import {
  addOrderItems,
  cancelOrderItem,
  closeOrder,
  createOrder,
  fulfillOrderItems,
  sendOrderToKitchen
} from "../../src/modules/orders/orders.service.js";
import { createOrderPayment, createRefund, processQrisWebhook } from "../../src/modules/payments/payments.service.js";
import { getQrisAdapter } from "../../src/modules/payments/qris.adapter.js";
import { createPurchase } from "../../src/modules/purchases/purchases.service.js";
import { createQrisSettlement } from "../../src/modules/qris/qris.service.js";
import { checkCombinedCartAvailability, createRecipeVersion } from "../../src/modules/recipes/recipes.service.js";
import {
  getBalanceSheetReport,
  getDirectCashFlowReport,
  getProfitLossReport,
  getSubledgerReconciliation
} from "../../src/modules/reports/reports.service.js";
import { openShift } from "../../src/modules/shifts/shifts.service.js";
import { createAndPostTreasuryTransaction } from "../../src/modules/treasury/treasury.service.js";

async function setupBaseCatalog(businessDate = "2026-12-15") {
  return withTransaction(async (conn) => {
    const owner = (await queryOne<RowDataPacket>(conn, `SELECT id FROM users WHERE username = 'pemilik'`))!;
    const manager = (await queryOne<RowDataPacket>(conn, `SELECT id FROM users WHERE username = 'manajer'`))!;
    const cashier1 = (await queryOne<RowDataPacket>(conn, `SELECT id FROM users WHERE username = 'kasir1'`))!;
    const cashier2 = (await queryOne<RowDataPacket>(conn, `SELECT id FROM users WHERE username = 'kasir2'`))!;
    const finance = (await queryOne<RowDataPacket>(conn, `SELECT id FROM users WHERE username = 'keuangan1'`))!;
    const reg1 = (await queryOne<RowDataPacket>(conn, `SELECT id FROM registers WHERE code = 'KASIR-01'`))!;
    const reg2 = (await queryOne<RowDataPacket>(conn, `SELECT id FROM registers WHERE code = 'KASIR-02'`))!;
    const sup = (await queryOne<RowDataPacket>(conn, `SELECT id FROM suppliers WHERE code = 'SUP-001'`))!;
    const cat = (await queryOne<RowDataPacket>(conn, `SELECT id FROM menu_categories WHERE name = 'Makanan Utama'`))!;
    const t1 = (await queryOne<RowDataPacket>(conn, `SELECT id FROM dining_tables WHERE table_no = 'M01'`))!;
    const t2 = (await queryOne<RowDataPacket>(conn, `SELECT id FROM dining_tables WHERE table_no = 'M02'`))!;
    const unitG = (await queryOne<RowDataPacket>(conn, `SELECT id FROM units WHERE code = 'g'`))!;
    const unitKg = (await queryOne<RowDataPacket>(conn, `SELECT id FROM units WHERE code = 'kg'`))!;
    const unitPcs = (await queryOne<RowDataPacket>(conn, `SELECT id FROM units WHERE code = 'pcs'`))!;
    const cashAccId = await resolveMappedAccountId(conn, "CASH_DRAWER");
    const bankAccId = await resolveMappedAccountId(conn, "BANK");

    const addIng = async (sku: string, name: string, baseUnitId: string, extra?: { unitId: string; factor: string }) => {
      const ins = await execSql(conn, `INSERT INTO ingredients (sku, name, base_unit_id, minimum_qty, is_active) VALUES (?, ?, ?, 0, 1)`, [sku, name, baseUnitId]);
      const id = String(ins.insertId);
      await execSql(conn, `INSERT INTO inventory_balances (ingredient_id, on_hand_qty, reserved_qty, stock_value) VALUES (?, 0, 0, 0)`, [id]);
      await execSql(conn, `INSERT INTO ingredient_units (ingredient_id, unit_id, factor_to_base, is_active) VALUES (?, ?, 1, 1)`, [id, baseUnitId]);
      if (extra) {
        await execSql(conn, `INSERT INTO ingredient_units (ingredient_id, unit_id, factor_to_base, is_active) VALUES (?, ?, ?, 1)`, [id, extra.unitId, extra.factor]);
      }
      return id;
    };

    const ayamId = await addIng("TST-AYAM", "Ayam Uji", String(unitG.id), { unitId: String(unitKg.id), factor: "1000" });
    const telurId = await addIng("TST-TELUR", "Telur Uji", String(unitPcs.id));

    const m1Ins = await execSql(conn, `INSERT INTO menu_items (sku, category_id, name, sale_price, is_active) VALUES ('TST-M1', ?, 'Ayam Goreng', 25000, 1)`, [cat.id]);
    const menu1Id = String(m1Ins.insertId);
    await createRecipeVersion(conn, {
      menuItemId: menu1Id,
      effectiveFrom: businessDate,
      activateImmediately: true,
      actorId: String(owner.id),
      lines: [{ ingredientId: ayamId, qtyBasePerPortion: "150" }]
    });

    const m2Ins = await execSql(conn, `INSERT INTO menu_items (sku, category_id, name, sale_price, is_active) VALUES ('TST-M2', ?, 'Ayam Bakar', 30000, 1)`, [cat.id]);
    const menu2Id = String(m2Ins.insertId);
    await createRecipeVersion(conn, {
      menuItemId: menu2Id,
      effectiveFrom: businessDate,
      activateImmediately: true,
      actorId: String(owner.id),
      lines: [{ ingredientId: ayamId, qtyBasePerPortion: "150" }]
    });

    // Opening cash Rp2.000.000
    await createAndPostTreasuryTransaction(conn, {
      kind: "OPENING_CAPITAL",
      amount: "2000000",
      destinationAccountId: cashAccId,
      businessDate,
      reason: "Modal awal pengujian",
      actorId: String(owner.id)
    });

    const s1 = await openShift(conn, { registerId: String(reg1.id), cashierId: String(cashier1.id), openingCash: "1000000", businessDate });
    const s2 = await openShift(conn, { registerId: String(reg2.id), cashierId: String(cashier2.id), openingCash: "1000000", businessDate });

    return {
      ownerId: String(owner.id),
      managerId: String(manager.id),
      cashier1Id: String(cashier1.id),
      cashier2Id: String(cashier2.id),
      financeId: String(finance.id),
      shift1Id: String(s1.id),
      shift2Id: String(s2.id),
      supplierId: String(sup.id),
      table1Id: String(t1.id),
      table2Id: String(t2.id),
      unitGId: String(unitG.id),
      unitKgId: String(unitKg.id),
      unitPcsId: String(unitPcs.id),
      cashAccId,
      bankAccId,
      ayamId,
      telurId,
      menu1Id,
      menu2Id
    };
  });
}

async function loginAs(app: ReturnType<typeof createApp>, username: string) {
  const agent = request.agent(app);
  const res = await agent.post("/api/v1/auth/login").send({ username, password: DEFAULT_DEMO_PASSWORD });
  expect(res.status).toBe(200);
  return { agent, csrf: res.body.csrf_token as string };
}

describe("Section 12 — Uji Kasus Batas, Concurrency, Kegagalan, Keamanan & Pemulihan (Real MySQL 8.4)", () => {
  const app = createApp();

  beforeAll(() => {
    expect(env.dbName).toBe("omon_omon_test");
  });

  beforeEach(async () => {
    await resetTestDatabase("omon_omon_test");
    await seedMasterData("omon_omon_test");
  });

  afterAll(async () => {
    await closePool();
  });

  it("Case 1 & 2: Concurrent last-portion race -> only 1 succeeds; shared-ingredient combined cart validation catches shortage", async () => {
    const ctx = await setupBaseCatalog();
    // Buy exactly 150g Ayam (1 single portion!)
    await withTransaction(async (conn) => {
      await createPurchase(conn, {
        supplierId: ctx.supplierId,
        supplierInvoiceNo: "INV-RACE-01",
        businessDate: "2026-12-15",
        postImmediately: true,
        actorId: ctx.ownerId,
        items: [{ ingredientId: ctx.ayamId, unitId: ctx.unitGId, qtyBought: "150", unitPrice: "40" }]
      });
    });

    // Case 2: Combined cart check with Menu 1 (150g) + Menu 2 (150g) = 300g > 150g available
    const cartCheck = await checkCombinedCartAvailability(getPool(), [
      { menuItemId: ctx.menu1Id, qty: 1 },
      { menuItemId: ctx.menu2Id, qty: 1 }
    ]);
    expect(cartCheck.available).toBe(false);
    expect(cartCheck.shortages[0].required_qty).toBe("300.000000");

    // Case 1: Two cashiers concurrently dispatch 1 portion each -> ONLY ONE may succeed!
    const o1 = await withTransaction(async (conn) => {
      const o = await createOrder(conn, { shiftId: ctx.shift1Id, serviceType: "DINE_IN", tableId: ctx.table1Id, businessDate: "2026-12-15", actorId: ctx.cashier1Id });
      await addOrderItems(conn, { orderId: String(o.id), actorId: ctx.cashier1Id, items: [{ menuItemId: ctx.menu1Id, qty: 1 }] });
      return String(o.id);
    });
    const o2 = await withTransaction(async (conn) => {
      const o = await createOrder(conn, { shiftId: ctx.shift2Id, serviceType: "DINE_IN", tableId: ctx.table2Id, businessDate: "2026-12-15", actorId: ctx.cashier2Id });
      await addOrderItems(conn, { orderId: String(o.id), actorId: ctx.cashier2Id, items: [{ menuItemId: ctx.menu2Id, qty: 1 }] });
      return String(o.id);
    });

    const [r1, r2] = await Promise.allSettled([
      withTransaction((conn) => sendOrderToKitchen(conn, { orderId: o1, actorId: ctx.cashier1Id })),
      withTransaction((conn) => sendOrderToKitchen(conn, { orderId: o2, actorId: ctx.cashier2Id }))
    ]);

    const fulfilledCount = [r1, r2].filter((r) => r.status === "fulfilled").length;
    const rejectedCount = [r1, r2].filter((r) => r.status === "rejected").length;
    expect(fulfilledCount).toBe(1);
    expect(rejectedCount).toBe(1);

    const bal = await queryOne<RowDataPacket>(getPool(), `SELECT on_hand_qty, reserved_qty FROM inventory_balances WHERE ingredient_id = ?`, [ctx.ayamId]);
    expect(Number(bal!.on_hand_qty)).toBe(150);
    expect(Number(bal!.reserved_qty)).toBe(150); // Never exceeds on_hand!
  });

  it("Case 3 & 4: Partial fulfill + pre-cook cancellation releases reservation; post-cook cancellation books single WASTE without sales", async () => {
    const ctx = await setupBaseCatalog();
    await withTransaction(async (conn) => {
      await createPurchase(conn, {
        supplierId: ctx.supplierId,
        supplierInvoiceNo: "INV-CANC-01",
        businessDate: "2026-12-15",
        postImmediately: true,
        actorId: ctx.ownerId,
        items: [{ ingredientId: ctx.ayamId, unitId: ctx.unitKgId, qtyBought: "1", unitPrice: "40000" }]
      });
    });

    // Order 3 portions -> Serve 2, Cancel 1 BEFORE cook
    await withTransaction(async (conn) => {
      const o = await createOrder(conn, { shiftId: ctx.shift1Id, serviceType: "DINE_IN", tableId: ctx.table1Id, businessDate: "2026-12-15", actorId: ctx.cashier1Id });
      const items = await addOrderItems(conn, { orderId: String(o.id), actorId: ctx.cashier1Id, items: [{ menuItemId: ctx.menu1Id, qty: 3 }] });
      const sent = await sendOrderToKitchen(conn, { orderId: String(o.id), actorId: ctx.cashier1Id });

      // Serve 2 portions -> Sales Rp50.000, COGS Rp12.000 (300g @ 40/g)
      await fulfillOrderItems(conn, {
        orderId: String(o.id),
        businessDate: "2026-12-15",
        actorId: ctx.cashier1Id,
        items: [{ ticketItemId: String(sent.ticketItems[0].id), qty: 2 }]
      });

      // Cancel 1 portion BEFORE cooking (approval by manager != cashier1)
      const appReq = await createApprovalRequest(conn, {
        actionType: "ORDER_CANCEL",
        entityType: "order_items",
        entityId: String(items[0].id),
        payload: { orderId: String(o.id), orderItemId: String(items[0].id), qty: 1, alreadyCooked: false },
        requestedBy: ctx.cashier1Id,
        reason: "Pelanggan mengurangi 1 porsi sebelum dimasak"
      });
      await decideApproval(conn, { approvalId: appReq.id, decidedBy: ctx.managerId, decision: "APPROVED" });
      await cancelOrderItem(conn, {
        orderId: String(o.id),
        orderItemId: String(items[0].id),
        qty: 1,
        alreadyCooked: false,
        reason: "Batal sebelum masak",
        approvalId: appReq.id,
        actorId: ctx.cashier1Id
      });
    });

    let bal = await queryOne<RowDataPacket>(getPool(), `SELECT on_hand_qty, reserved_qty, stock_value FROM inventory_balances WHERE ingredient_id = ?`, [ctx.ayamId]);
    expect(Number(bal!.on_hand_qty)).toBe(700); // 1000 - 300
    expect(Number(bal!.reserved_qty)).toBe(0); // 150g released!
    expect(String(bal!.stock_value)).toBe("28000");

    // Case 4: Order 1 portion -> cooked then cancelled -> WASTE Rp6.000 (150g), ZERO sales added, NO double deduction!
    await withTransaction(async (conn) => {
      const o = await createOrder(conn, { shiftId: ctx.shift1Id, serviceType: "TAKEAWAY", businessDate: "2026-12-15", actorId: ctx.cashier1Id });
      const items = await addOrderItems(conn, { orderId: String(o.id), actorId: ctx.cashier1Id, items: [{ menuItemId: ctx.menu1Id, qty: 1 }] });
      await sendOrderToKitchen(conn, { orderId: String(o.id), actorId: ctx.cashier1Id });

      const appReq = await createApprovalRequest(conn, {
        actionType: "ORDER_CANCEL_WASTE",
        entityType: "order_items",
        entityId: String(items[0].id),
        payload: { orderId: String(o.id), orderItemId: String(items[0].id), qty: 1, alreadyCooked: true },
        requestedBy: ctx.cashier1Id,
        reason: "Makanan jatuh / batal setelah dimasak"
      });
      await decideApproval(conn, { approvalId: appReq.id, decidedBy: ctx.managerId, decision: "APPROVED" });
      await cancelOrderItem(conn, {
        orderId: String(o.id),
        orderItemId: String(items[0].id),
        qty: 1,
        alreadyCooked: true,
        reason: "Sudah dimasak lalu batal",
        approvalId: appReq.id,
        businessDate: "2026-12-15",
        actorId: ctx.cashier1Id
      });
    });

    bal = await queryOne<RowDataPacket>(getPool(), `SELECT on_hand_qty, reserved_qty, stock_value FROM inventory_balances WHERE ingredient_id = ?`, [ctx.ayamId]);
    expect(Number(bal!.on_hand_qty)).toBe(550); // 700 - 150 (deducted ONCE!)
    expect(Number(bal!.reserved_qty)).toBe(0);
    expect(String(bal!.stock_value)).toBe("22000");

    const pl = await getProfitLossReport(getPool(), "2026-12-15", "2026-12-15");
    expect(pl.summary.net_sales).toBe("50000"); // Only the 2 served portions!
    expect(pl.summary.cogs).toBe("12000");
    expect(pl.summary.operating_expenses).toBe("6000"); // 6109 Waste once!
  });

  it("Case 5 & 6: Moving Weighted Average (Rp40k + Rp50k -> Rp45/g -> 150g = Rp6.750) and immutability of old transactions after price/recipe change", async () => {
    const ctx = await setupBaseCatalog();
    await withTransaction(async (conn) => {
      await createPurchase(conn, {
        supplierId: ctx.supplierId,
        supplierInvoiceNo: "INV-WAC-1",
        businessDate: "2026-12-15",
        postImmediately: true,
        actorId: ctx.ownerId,
        items: [{ ingredientId: ctx.ayamId, unitId: ctx.unitKgId, qtyBought: "1", unitPrice: "40000" }]
      });
      await createPurchase(conn, {
        supplierId: ctx.supplierId,
        supplierInvoiceNo: "INV-WAC-2",
        businessDate: "2026-12-15",
        postImmediately: true,
        actorId: ctx.ownerId,
        items: [{ ingredientId: ctx.ayamId, unitId: ctx.unitKgId, qtyBought: "1", unitPrice: "50000" }]
      });
    });

    // Fulfill 1 portion (150g @ Rp45/g = Rp6.750), pay cash, close & issue receipt
    let firstReceiptId = "";
    await withTransaction(async (conn) => {
      const o = await createOrder(conn, { shiftId: ctx.shift1Id, serviceType: "TAKEAWAY", businessDate: "2026-12-15", actorId: ctx.cashier1Id });
      await addOrderItems(conn, { orderId: String(o.id), actorId: ctx.cashier1Id, items: [{ menuItemId: ctx.menu1Id, qty: 1 }] });
      const sent = await sendOrderToKitchen(conn, { orderId: String(o.id), actorId: ctx.cashier1Id });
      const ful = await fulfillOrderItems(conn, {
        orderId: String(o.id),
        businessDate: "2026-12-15",
        actorId: ctx.cashier1Id,
        items: [{ ticketItemId: String(sent.ticketItems[0].id), qty: 1 }]
      });
      expect(ful.total_cogs).toBe("6750");

      await createOrderPayment(conn, { orderId: String(o.id), shiftId: ctx.shift1Id, method: "CASH", amountApplied: "25000", cashReceived: "25000", businessDate: "2026-12-15", actorId: ctx.cashier1Id });
      const closed = await closeOrder(conn, { orderId: String(o.id), actorId: ctx.cashier1Id });
      firstReceiptId = closed.receipt!.id;
    });

    // Case 6: Change menu sale price to Rp99.000 and activate new recipe (300g/portion)
    await withTransaction(async (conn) => {
      await execSql(conn, `UPDATE menu_items SET sale_price = 99000 WHERE id = ?`, [ctx.menu1Id]);
      await createRecipeVersion(conn, {
        menuItemId: ctx.menu1Id,
        effectiveFrom: "2026-12-16",
        activateImmediately: true,
        actorId: ctx.ownerId,
        lines: [{ ingredientId: ctx.ayamId, qtyBasePerPortion: "300" }]
      });
    });

    // Historical receipt & Day 1 P&L remain completely unchanged!
    const recRow = await queryOne<RowDataPacket>(getPool(), `SELECT snapshot_json FROM receipts WHERE id = ?`, [firstReceiptId]);
    const snap = typeof recRow!.snapshot_json === "string" ? JSON.parse(recRow!.snapshot_json) : recRow!.snapshot_json;
    expect(snap.net_total).toBe("25000");
    const pl = await getProfitLossReport(getPool(), "2026-12-15", "2026-12-15");
    expect(pl.summary.net_sales).toBe("25000");
    expect(pl.summary.cogs).toBe("6750");
  });

  it("Case 7, 8, 9 & 15: Idempotent retry, Rp75k paid with Rp100k (Rp25k change), Split Cash+QRIS, and Receipt Reprint", async () => {
    const ctx = await setupBaseCatalog();
    await withTransaction(async (conn) => {
      await createPurchase(conn, {
        supplierId: ctx.supplierId,
        supplierInvoiceNo: "INV-PAY-1",
        businessDate: "2026-12-15",
        postImmediately: true,
        actorId: ctx.ownerId,
        items: [{ ingredientId: ctx.ayamId, unitId: ctx.unitKgId, qtyBought: "2", unitPrice: "40000" }]
      });
    });

    // Create order of 3 portions = Rp75.000
    const orderId = await withTransaction(async (conn) => {
      const o = await createOrder(conn, { shiftId: ctx.shift1Id, serviceType: "TAKEAWAY", businessDate: "2026-12-15", actorId: ctx.cashier1Id });
      await addOrderItems(conn, { orderId: String(o.id), actorId: ctx.cashier1Id, items: [{ menuItemId: ctx.menu1Id, qty: 3 }] });
      const sent = await sendOrderToKitchen(conn, { orderId: String(o.id), actorId: ctx.cashier1Id });
      await fulfillOrderItems(conn, {
        orderId: String(o.id),
        businessDate: "2026-12-15",
        actorId: ctx.cashier1Id,
        items: [{ ticketItemId: String(sent.ticketItems[0].id), qty: 3 }]
      });
      return String(o.id);
    });

    // Case 7 & 8: Pay Rp75.000 with Rp100.000 cash using Idempotency-Key; retry with SAME key returns SAME payment_id without duplicating!
    const payPayload = { orderId, shiftId: ctx.shift1Id, amount: "75000", received: "100000" };
    const firstPay = await runIdempotentTransaction({
      actorScope: `user:${ctx.cashier1Id}`,
      operation: `payments.create:${orderId}`,
      requestKey: "idem-cash-75k",
      payload: payPayload,
      work: async (conn) => {
        const res = await createOrderPayment(conn, {
          orderId,
          shiftId: ctx.shift1Id,
          method: "CASH",
          amountApplied: "75000",
          cashReceived: "100000",
          businessDate: "2026-12-15",
          actorId: ctx.cashier1Id
        });
        return { statusCode: 201, resourceType: "payments", resourceId: res.payment_id, body: res };
      }
    });
    expect(firstPay.body.change_given).toBe("25000");

    const retryPay = await runIdempotentTransaction({
      actorScope: `user:${ctx.cashier1Id}`,
      operation: `payments.create:${orderId}`,
      requestKey: "idem-cash-75k",
      payload: payPayload,
      work: async () => {
        throw new Error("Should not execute on replay!");
      }
    });
    expect(retryPay.replayed).toBe(true);
    expect(retryPay.body.payment_id).toBe(firstPay.body.payment_id);

    // Same key with DIFFERENT payload -> 409 IDEMPOTENCY_CONFLICT
    await expect(
      runIdempotentTransaction({
        actorScope: `user:${ctx.cashier1Id}`,
        operation: `payments.create:${orderId}`,
        requestKey: "idem-cash-75k",
        payload: { ...payPayload, amount: "50000" },
        work: async () => ({ body: {} })
      })
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });

    // Cash increased by exactly Rp75.000 (2,000,000 + 75,000 = 2,075,000)
    const bs = await getBalanceSheetReport(getPool(), "2026-12-15");
    expect(bs.assets.find((a) => a.code === "1101")!.balance).toBe("2075000");
    expect(bs.assets.find((a) => a.code === "1103")!.balance).toBe("0");

    // Close & test Case 15: Receipt reprint via API preserves receipt_no & increments reprint_count
    const closed = await withTransaction((conn) => closeOrder(conn, { orderId, actorId: ctx.cashier1Id }));
    const { agent, csrf } = await loginAs(app, "kasir1");
    const rep1 = await agent.post(`/api/v1/receipts/${closed.receipt!.id}/reprint`).set("X-CSRF-Token", csrf);
    expect(rep1.status).toBe(200);
    expect(rep1.body.data.receipt_no).toBe(closed.receipt!.receipt_no);
    expect(rep1.body.data.reprint_count).toBe(1);
    expect(rep1.body.data.watermark).toBe("SALINAN");

    // Case 9: Split payment (Cash Rp20.000 + QRIS Rp30.000 on Rp50.000 bill); cannot close before paid!
    const splitOrderId = await withTransaction(async (conn) => {
      const o = await createOrder(conn, { shiftId: ctx.shift1Id, serviceType: "TAKEAWAY", businessDate: "2026-12-15", actorId: ctx.cashier1Id });
      await addOrderItems(conn, { orderId: String(o.id), actorId: ctx.cashier1Id, items: [{ menuItemId: ctx.menu1Id, qty: 2 }] });
      const sent = await sendOrderToKitchen(conn, { orderId: String(o.id), actorId: ctx.cashier1Id });
      await fulfillOrderItems(conn, { orderId: String(o.id), businessDate: "2026-12-15", actorId: ctx.cashier1Id, items: [{ ticketItemId: String(sent.ticketItems[0].id), qty: 2 }] });
      await createOrderPayment(conn, { orderId: String(o.id), shiftId: ctx.shift1Id, method: "CASH", amountApplied: "20000", cashReceived: "20000", businessDate: "2026-12-15", actorId: ctx.cashier1Id });
      return String(o.id);
    });
    // Closing partially paid order MUST fail
    await expect(
      withTransaction((conn) => closeOrder(conn, { orderId: splitOrderId, actorId: ctx.cashier1Id }))
    ).rejects.toMatchObject({ code: "ORDER_UNPAID" });
  });

  it("Case 10, 11 & 12: Duplicate/late QRIS webhooks, cross-day 2-stage settlement, and over-allocation rejection", async () => {
    const ctx = await setupBaseCatalog("2026-12-15");
    await withTransaction(async (conn) => {
      await createPurchase(conn, {
        supplierId: ctx.supplierId,
        supplierInvoiceNo: "INV-QR-1",
        businessDate: "2026-12-15",
        postImmediately: true,
        actorId: ctx.ownerId,
        items: [{ ingredientId: ctx.ayamId, unitId: ctx.unitKgId, qtyBought: "2", unitPrice: "40000" }]
      });
    });

    const adapter = getQrisAdapter("simulated");
    let qrisPay1Id = "";
    let qrisRef1 = "";
    let order1Id = "";

    await withTransaction(async (conn) => {
      const o = await createOrder(conn, { shiftId: ctx.shift1Id, serviceType: "TAKEAWAY", businessDate: "2026-12-15", actorId: ctx.cashier1Id });
      order1Id = String(o.id);
      await addOrderItems(conn, { orderId: order1Id, actorId: ctx.cashier1Id, items: [{ menuItemId: ctx.menu1Id, qty: 4 }] });
      const sent = await sendOrderToKitchen(conn, { orderId: order1Id, actorId: ctx.cashier1Id });
      await fulfillOrderItems(conn, { orderId: order1Id, businessDate: "2026-12-15", actorId: ctx.cashier1Id, items: [{ ticketItemId: String(sent.ticketItems[0].id), qty: 4 }] });
      const p = await createOrderPayment(conn, { orderId: order1Id, shiftId: ctx.shift1Id, method: "QRIS", amountApplied: "100000", businessDate: "2026-12-15", actorId: ctx.cashier1Id });
      qrisPay1Id = p.payment_id;
      qrisRef1 = p.merchant_ref!;
    });

    // Case 10: Send webhook twice + different event_id for already succeeded payment -> ONLY ONE journal!
    const wh1 = {
      event_id: "EVT-QR-DUP-1",
      merchant_id: env.qrisMerchantId,
      merchant_ref: qrisRef1,
      provider_ref: "PROV-QR-100",
      amount: "100000",
      currency: "IDR",
      status: "SUCCEEDED" as const
    };
    const rA = await withTransaction((conn) =>
      processQrisWebhook(conn, { provider: "simulated", signatureHeader: adapter.signSimulatedWebhook(wh1), payload: wh1, systemActorId: ctx.ownerId })
    );
    expect(rA.processing_status).toBe("PROCESSED");

    const rB = await withTransaction((conn) =>
      processQrisWebhook(conn, { provider: "simulated", signatureHeader: adapter.signSimulatedWebhook(wh1), payload: wh1, systemActorId: ctx.ownerId })
    );
    expect(rB.processing_status).toBe("DUPLICATE_IGNORED");

    const jeCountRow = await queryOne<RowDataPacket>(getPool(), `SELECT COUNT(*) AS cnt FROM business_events WHERE event_type = 'PAYMENT_QRIS_CONFIRMED'`);
    expect(Number(jeCountRow!.cnt)).toBe(1);

    // Late webhook for an EXPIRED QRIS attempt on already-closed order -> QUEUED_RECONCILIATION
    let lateMerchantRef = "";
    await withTransaction(async (conn) => {
      const o2 = await createOrder(conn, { shiftId: ctx.shift1Id, serviceType: "TAKEAWAY", businessDate: "2026-12-15", actorId: ctx.cashier1Id });
      await addOrderItems(conn, { orderId: String(o2.id), actorId: ctx.cashier1Id, items: [{ menuItemId: ctx.menu1Id, qty: 1 }] });
      const sent = await sendOrderToKitchen(conn, { orderId: String(o2.id), actorId: ctx.cashier1Id });
      await fulfillOrderItems(conn, { orderId: String(o2.id), businessDate: "2026-12-15", actorId: ctx.cashier1Id, items: [{ ticketItemId: String(sent.ticketItems[0].id), qty: 1 }] });
      const qp = await createOrderPayment(conn, { orderId: String(o2.id), shiftId: ctx.shift1Id, method: "QRIS", amountApplied: "25000", businessDate: "2026-12-15", actorId: ctx.cashier1Id });
      lateMerchantRef = qp.merchant_ref!;
      // Expire the QRIS attempt and pay by cash + close order
      await execSql(conn, `UPDATE payments SET status = 'EXPIRED' WHERE id = ?`, [qp.payment_id]);
      await createOrderPayment(conn, { orderId: String(o2.id), shiftId: ctx.shift1Id, method: "CASH", amountApplied: "25000", cashReceived: "25000", businessDate: "2026-12-15", actorId: ctx.cashier1Id });
      await closeOrder(conn, { orderId: String(o2.id), actorId: ctx.cashier1Id });
    });

    const lateWh = {
      event_id: "EVT-LATE-99",
      merchant_id: env.qrisMerchantId,
      merchant_ref: lateMerchantRef,
      provider_ref: "PROV-LATE-99",
      amount: "25000",
      currency: "IDR",
      status: "SUCCEEDED" as const
    };
    const rLate = await withTransaction((conn) =>
      processQrisWebhook(conn, { provider: "simulated", signatureHeader: adapter.signSimulatedWebhook(lateWh), payload: lateWh, systemActorId: ctx.ownerId })
    );
    expect(rLate.processing_status).toBe("QUEUED_RECONCILIATION");

    // Case 11: 2-stage settlement across Day 1 (2026-12-15) and Day 2 (2026-12-16)
    // Day 1 settles Rp60.000, Day 2 settles Rp40.000
    await withTransaction((conn) =>
      createQrisSettlement(conn, {
        provider: "simulated",
        settlementRef: "SET-D1",
        bankReference: "BNK-D1",
        businessDate: "2026-12-15",
        postImmediately: true,
        actorId: ctx.financeId,
        items: [{ paymentId: qrisPay1Id, allocatedGross: "60000", allocatedFee: "300" }]
      })
    );
    await withTransaction((conn) =>
      createQrisSettlement(conn, {
        provider: "simulated",
        settlementRef: "SET-D2",
        bankReference: "BNK-D2",
        businessDate: "2026-12-16",
        postImmediately: true,
        actorId: ctx.financeId,
        items: [{ paymentId: qrisPay1Id, allocatedGross: "40000", allocatedFee: "200" }]
      })
    );

    const bsDay1 = await getBalanceSheetReport(getPool(), "2026-12-15");
    expect(bsDay1.assets.find((a) => a.code === "1104")!.balance).toBe("40000"); // Still visible on Day 1!
    const plDay2 = await getProfitLossReport(getPool(), "2026-12-16", "2026-12-16");
    expect(plDay2.summary.net_sales).toBe("0"); // Settlement does NOT add sales revenue!

    // Case 12: Over-allocation rejected completely without touching Bank or AR QRIS
    await expect(
      withTransaction((conn) =>
        createQrisSettlement(conn, {
          provider: "simulated",
          settlementRef: "SET-OVER",
          bankReference: "BNK-OVER",
          businessDate: "2026-12-16",
          postImmediately: true,
          actorId: ctx.financeId,
          items: [{ paymentId: qrisPay1Id, allocatedGross: "1000", allocatedFee: "0" }]
        })
      )
    ).rejects.toMatchObject({ code: "QRIS_OVER_ALLOCATION" });
    const bsDay2 = await getBalanceSheetReport(getPool(), "2026-12-16");
    expect(bsDay2.assets.find((a) => a.code === "1104")!.balance).toBe("0");
  });

  it("Case 13 & 14: Next-day electricity payable settlement (no duplicate expense) and partial refund without auto-restock", async () => {
    const ctx = await setupBaseCatalog();
    const elecAccId = await resolveMappedAccountId(getPool(), "EXP_ELECTRICITY");

    // Day 1: accrue electricity Rp100.000
    const exp = await withTransaction((conn) =>
      createExpense(conn, {
        expenseAccountId: elecAccId,
        payee: "PLN",
        description: "Listrik hari 1",
        businessDate: "2026-12-15",
        totalAmount: "100000",
        paidAtPosting: "0",
        postImmediately: true,
        actorId: ctx.financeId
      })
    );
    // Day 2: pay electricity payable from cash drawer
    await withTransaction((conn) =>
      createPayablePayment(conn, {
        expenseId: exp.expense_id,
        amount: "100000",
        paymentAccountId: ctx.cashAccId,
        shiftId: ctx.shift1Id,
        businessDate: "2026-12-16",
        actorId: ctx.financeId
      })
    );
    const plDay2 = await getProfitLossReport(getPool(), "2026-12-16", "2026-12-16");
    expect(plDay2.summary.operating_expenses).toBe("0"); // Electricity expense NOT repeated!
    const bsDay2 = await getBalanceSheetReport(getPool(), "2026-12-16");
    expect(bsDay2.liabilities.find((l) => l.code === "2102")!.balance).toBe("0");
    expect(bsDay2.assets.find((a) => a.code === "1101")!.balance).toBe("1900000");

    // Case 14: Partial refund of consumed food -> net sales reduced, stock NOT restored, over-refund rejected
    await withTransaction(async (conn) => {
      await createPurchase(conn, {
        supplierId: ctx.supplierId,
        supplierInvoiceNo: "INV-REF-1",
        businessDate: "2026-12-15",
        postImmediately: true,
        actorId: ctx.ownerId,
        items: [{ ingredientId: ctx.ayamId, unitId: ctx.unitKgId, qtyBought: "1", unitPrice: "40000" }]
      });
    });

    let ordId = "";
    let payId = "";
    let fiId = "";
    await withTransaction(async (conn) => {
      const o = await createOrder(conn, { shiftId: ctx.shift1Id, serviceType: "TAKEAWAY", businessDate: "2026-12-15", actorId: ctx.cashier1Id });
      ordId = String(o.id);
      await addOrderItems(conn, { orderId: ordId, actorId: ctx.cashier1Id, items: [{ menuItemId: ctx.menu1Id, qty: 2 }] });
      const sent = await sendOrderToKitchen(conn, { orderId: ordId, actorId: ctx.cashier1Id });
      const ful = await fulfillOrderItems(conn, { orderId: ordId, businessDate: "2026-12-15", actorId: ctx.cashier1Id, items: [{ ticketItemId: String(sent.ticketItems[0].id), qty: 2 }] });
      const fi = await queryOne<RowDataPacket>(conn, `SELECT id FROM fulfillment_items WHERE fulfillment_id = ?`, [ful.fulfillment_id]);
      fiId = String(fi!.id);
      const p = await createOrderPayment(conn, { orderId: ordId, shiftId: ctx.shift1Id, method: "CASH", amountApplied: "50000", cashReceived: "50000", businessDate: "2026-12-15", actorId: ctx.cashier1Id });
      payId = p.payment_id;
    });

    const balBeforeRefund = await queryOne<RowDataPacket>(getPool(), `SELECT on_hand_qty FROM inventory_balances WHERE ingredient_id = ?`, [ctx.ayamId]);

    // Refund 1 of 2 portions (Rp25.000)
    await withTransaction(async (conn) => {
      const appReq = await createApprovalRequest(conn, {
        actionType: "REFUND",
        entityType: "orders",
        entityId: ordId,
        payload: { orderId: ordId, paymentId: payId, payoutMethod: "CASH", amount: "25000" },
        amount: "25000",
        requestedBy: ctx.cashier1Id,
        reason: "Keluhan porsi dingin"
      });
      await decideApproval(conn, { approvalId: appReq.id, decidedBy: ctx.managerId, decision: "APPROVED" });
      await createRefund(conn, {
        orderId: ordId,
        paymentId: payId,
        approvalId: appReq.id,
        shiftId: ctx.shift1Id,
        payoutMethod: "CASH",
        reason: "Keluhan porsi dingin",
        payoutConfirmed: true,
        businessDate: "2026-12-15",
        items: [{ fulfillmentItemId: fiId, qty: 1, amount: "25000", restockAuthorized: false }],
        actorId: ctx.managerId
      });
    });

    const balAfterRefund = await queryOne<RowDataPacket>(getPool(), `SELECT on_hand_qty FROM inventory_balances WHERE ingredient_id = ?`, [ctx.ayamId]);
    expect(balAfterRefund!.on_hand_qty).toBe(balBeforeRefund!.on_hand_qty); // Food NOT returned to stock!

    const plRef = await getProfitLossReport(getPool(), "2026-12-15", "2026-12-15");
    expect(plRef.summary.gross_sales).toBe("50000");
    expect(plRef.summary.sales_returns).toBe("25000");
    expect(plRef.summary.net_sales).toBe("25000");

    // Over-refund attempt (trying to refund another Rp30.000 when only Rp25.000 remains) MUST fail!
    await expect(
      withTransaction(async (conn) => {
        const appReq = await createApprovalRequest(conn, {
          actionType: "REFUND",
          entityType: "orders",
          entityId: ordId,
          payload: { orderId: ordId, paymentId: payId, payoutMethod: "CASH", amount: "30000" },
          amount: "30000",
          requestedBy: ctx.cashier1Id,
          reason: "Over refund test"
        });
        await decideApproval(conn, { approvalId: appReq.id, decidedBy: ctx.managerId, decision: "APPROVED" });
        await createRefund(conn, {
          orderId: ordId,
          paymentId: payId,
          approvalId: appReq.id,
          shiftId: ctx.shift1Id,
          payoutMethod: "CASH",
          reason: "Over refund test",
          payoutConfirmed: true,
          businessDate: "2026-12-15",
          items: [{ fulfillmentItemId: fiId, qty: 1, amount: "30000" }],
          actorId: ctx.managerId
        });
      })
    ).rejects.toMatchObject({ code: "REFUND_EXCEEDS_PAYMENT" });
  });

  it("Case 16, 17, 18, 19, 20 & 21: Rollback on unbalanced journal, closed period & self-approval audited, post-cutoff stock count, cash-to-bank internal transfer, fractional zero-drain, and cross-year retention", async () => {
    const ctx = await setupBaseCatalog("2026-12-31");

    // Case 16: Intentionally unbalanced journal rolls back entire transaction
    await expect(
      withTransaction(async (conn) => {
        await execSql(conn, `UPDATE inventory_balances SET on_hand_qty = 999 WHERE ingredient_id = ?`, [ctx.ayamId]);
        await postEvent(conn, {
          eventKey: "UNBALANCED-TEST",
          eventType: "MANUAL_TEST",
          sourceType: "MANUAL_ADJUSTMENT",
          sourceId: "999",
          businessDate: "2026-12-31",
          description: "Jurnal sengaja tidak seimbang",
          actorId: ctx.ownerId,
          lines: [
            { accountId: ctx.cashAccId, debit: "10000", cashFlowClass: "OPERATING" },
            { accountId: ctx.bankAccId, credit: "9000", cashFlowClass: "OPERATING" }
          ]
        });
      })
    ).rejects.toMatchObject({ code: "JOURNAL_UNBALANCED" });
    const rolledBackBal = await queryOne<RowDataPacket>(getPool(), `SELECT on_hand_qty FROM inventory_balances WHERE ingredient_id = ?`, [ctx.ayamId]);
    expect(Number(rolledBackBal!.on_hand_qty)).toBe(0);

    // Case 17: Self-approval rejected AND logged in audit_logs; Closed period rejected AND logged in audit_logs
    const selfAppId = await withTransaction(async (conn) => {
      const a = await createApprovalRequest(conn, {
        actionType: "ORDER_CANCEL",
        entityType: "order_items",
        entityId: "1",
        payload: { x: 1 },
        requestedBy: ctx.managerId,
        reason: "Uji persetujuan sendiri"
      });
      return a.id;
    });
    await expect(
      withTransaction((conn) => decideApproval(conn, { approvalId: selfAppId, decidedBy: ctx.managerId, decision: "APPROVED" }))
    ).rejects.toMatchObject({ code: "SELF_APPROVAL_FORBIDDEN" });
    const selfAudit = await queryOne<RowDataPacket>(getPool(), `SELECT id FROM audit_logs WHERE action = 'SELF_APPROVAL_REJECTED' AND entity_id = ?`, [selfAppId]);
    expect(selfAudit).not.toBeNull();

    // Lock period 2026-11 and attempt posting into it
    await execSql(getPool(), `UPDATE accounting_periods SET status = 'CLOSED' WHERE period_code = '2026-11'`);
    await expect(
      withTransaction((conn) =>
        createAndPostTreasuryTransaction(conn, {
          kind: "CASH_TO_BANK",
          amount: "50000",
          businessDate: "2026-11-15",
          reason: "Percobaan masuk periode terkunci",
          actorId: ctx.ownerId
        })
      )
    ).rejects.toMatchObject({ code: "PERIOD_CLOSED" });
    const closedAudit = await queryOne<RowDataPacket>(getPool(), `SELECT id FROM audit_logs WHERE action = 'PERIOD_CLOSED_REJECTED'`);
    expect(closedAudit).not.toBeNull();

    // Case 19: Cash transferred to Bank -> total Cash+Bank unchanged, Revenue unchanged, external cash flow unchanged!
    await withTransaction((conn) =>
      createAndPostTreasuryTransaction(conn, {
        kind: "CASH_TO_BANK",
        amount: "500000",
        sourceShiftId: ctx.shift1Id,
        businessDate: "2026-12-31",
        reason: "Setor kas ke rekening bank",
        actorId: ctx.financeId
      })
    );
    const cfTransfer = await getDirectCashFlowReport(getPool(), "2026-12-31", "2026-12-31");
    expect(cfTransfer.opening_balance).toBe("2000000");
    expect(cfTransfer.net_cash_change).toBe("0"); // Internal transfer eliminated!
    expect(cfTransfer.ending_balance).toBe("2000000");

    // Case 20: Stock completely exhausted with fractional unit cost (3 pcs Telur for Rp10.000) -> qty=0 & val=0
    const mTelurIns = await execSql(
      getPool(),
      `INSERT INTO menu_items (sku, category_id, name, sale_price, is_active) VALUES ('TST-TLR', (SELECT id FROM menu_categories LIMIT 1), 'Telur Dadar', 5000, 1)`
    );
    const mTelurId = String(mTelurIns.insertId);
    await withTransaction(async (conn) => {
      await createRecipeVersion(conn, {
        menuItemId: mTelurId,
        effectiveFrom: "2026-12-31",
        activateImmediately: true,
        actorId: ctx.ownerId,
        lines: [{ ingredientId: ctx.telurId, qtyBasePerPortion: "1" }]
      });
      await createPurchase(conn, {
        supplierId: ctx.supplierId,
        supplierInvoiceNo: "INV-FRAC-1",
        businessDate: "2026-12-31",
        additionalCost: "1000", // 3 * 3000 + 1000 = Rp10.000 for 3 pcs -> Rp3.333,3333/pcs!
        postImmediately: true,
        actorId: ctx.ownerId,
        items: [{ ingredientId: ctx.telurId, unitId: ctx.unitPcsId, qtyBought: "3", unitPrice: "3000" }]
      });
    });

    // Sell 1 pcs, 1 pcs, 1 pcs -> ends at exact 0 qty & Rp0 value!
    for (let k = 1; k <= 3; k += 1) {
      await withTransaction(async (conn) => {
        const o = await createOrder(conn, { shiftId: ctx.shift1Id, serviceType: "TAKEAWAY", businessDate: "2026-12-31", actorId: ctx.cashier1Id });
        await addOrderItems(conn, { orderId: String(o.id), actorId: ctx.cashier1Id, items: [{ menuItemId: mTelurId, qty: 1 }] });
        const sent = await sendOrderToKitchen(conn, { orderId: String(o.id), actorId: ctx.cashier1Id });
        await fulfillOrderItems(conn, { orderId: String(o.id), businessDate: "2026-12-31", actorId: ctx.cashier1Id, items: [{ ticketItemId: String(sent.ticketItems[0].id), qty: 1 }] });
        await createOrderPayment(conn, { orderId: String(o.id), shiftId: ctx.shift1Id, method: "CASH", amountApplied: "5000", cashReceived: "5000", businessDate: "2026-12-31", actorId: ctx.cashier1Id });
        await closeOrder(conn, { orderId: String(o.id), actorId: ctx.cashier1Id });
      });
    }
    const zeroTelur = await queryOne<RowDataPacket>(getPool(), `SELECT on_hand_qty, stock_value FROM inventory_balances WHERE ingredient_id = ?`, [ctx.telurId]);
    expect(Number(zeroTelur!.on_hand_qty)).toBe(0);
    expect(String(zeroTelur!.stock_value)).toBe("0");

    // Case 21: Cross-year balance sheet (2026-12-31 profit = 15,000 - 10,000 = 5,000; 2027-01-01 stays balanced without double counting!)
    const bs2026 = await getBalanceSheetReport(getPool(), "2026-12-31");
    const bs2027 = await getBalanceSheetReport(getPool(), "2027-01-01");
    expect(bs2026.totals.is_balanced).toBe(true);
    expect(bs2027.totals.is_balanced).toBe(true);
    expect(bs2026.totals.total_equity).toBe("2005000");
    expect(bs2027.totals.total_equity).toBe("2005000"); // Prior year profit NOT double-counted!
    expect(bs2027.equity.find((e) => e.code === "3102-HIST")!.balance).toBe("5000");
    expect(bs2027.equity.find((e) => e.code === "3199-YTD")!.balance).toBe("0");

    // Case 18: Stock movement after stock-count cutoff -> posting count rejected with STOCK_MOVED_AFTER_CUTOFF
    const { agent: whAgent, csrf: whCsrf } = await loginAs(app, "gudang1");
    const { agent: mgrAgent, csrf: mgrCsrf } = await loginAs(app, "manajer");
    const scRes = await whAgent
      .post("/api/v1/stock-counts")
      .set("X-CSRF-Token", whCsrf)
      .send({ business_date: "2026-12-31", reason: "Opname akhir tahun", lines: [{ ingredient_id: ctx.ayamId, actual_qty: "0" }] });
    expect(scRes.status).toBe(201);
    const approveRes = await mgrAgent
      .post(`/api/v1/approvals/${scRes.body.data.approval_id}/approve`)
      .set("X-CSRF-Token", mgrCsrf)
      .send({});
    expect(approveRes.status).toBe(200);

    // Inject a stock receipt AFTER cutoff
    await withTransaction((conn) =>
      createPurchase(conn, {
        supplierId: ctx.supplierId,
        supplierInvoiceNo: "INV-POST-CUTOFF",
        businessDate: "2026-12-31",
        postImmediately: true,
        actorId: ctx.ownerId,
        items: [{ ingredientId: ctx.ayamId, unitId: ctx.unitKgId, qtyBought: "1", unitPrice: "40000" }]
      })
    );
    const postRes = await mgrAgent
      .post(`/api/v1/stock-counts/${scRes.body.data.stock_count_id}/post`)
      .set("X-CSRF-Token", mgrCsrf)
      .send({});
    expect(postRes.status).toBe(409);
    expect(postRes.body.error.code).toBe("STOCK_MOVED_AFTER_CUTOFF");
  });

  it("Case 22: RBAC enforcement (Cashier gets 403 on journals/manual adjustments) + real mysqldump backup & restore yields identical balances", async () => {
    const ctx = await setupBaseCatalog();
    await withTransaction((conn) =>
      createPurchase(conn, {
        supplierId: ctx.supplierId,
        supplierInvoiceNo: "INV-RBAC-1",
        businessDate: "2026-12-15",
        postImmediately: true,
        actorId: ctx.ownerId,
        items: [{ ingredientId: ctx.ayamId, unitId: ctx.unitKgId, qtyBought: "2", unitPrice: "40000" }]
      })
    );

    // Cashier cannot view journals or create manual adjustments (HTTP 403)
    const { agent: cashierAgent, csrf: cashierCsrf } = await loginAs(app, "kasir1");
    const jGet = await cashierAgent.get("/api/v1/journals");
    expect(jGet.status).toBe(403);
    const mPost = await cashierAgent
      .post("/api/v1/manual-adjustments")
      .set("X-CSRF-Token", cashierCsrf)
      .send({
        business_date: "2026-12-15",
        reason: "Coba ubah jurnal",
        lines: [
          { account_id: ctx.cashAccId, debit: "1000", cash_flow_class: "OPERATING" },
          { account_id: ctx.bankAccId, credit: "1000", cash_flow_class: "OPERATING" }
        ]
      });
    expect(mPost.status).toBe(403);

    // Kitchen user cannot access financial reports (HTTP 403)
    const { agent: kitchenAgent } = await loginAs(app, "dapur1");
    const repGet = await kitchenAgent.get("/api/v1/reports/profit-loss");
    expect(repGet.status).toBe(403);

    // Owner CAN export PDF & XLSX cleanly
    const { agent: ownerAgent } = await loginAs(app, "pemilik");
    const pdfRes = await ownerAgent.get("/api/v1/reports/balance-sheet/export?as_of=2026-12-15&format=pdf");
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers["content-type"]).toContain("application/pdf");
    const xlsxRes = await ownerAgent.get("/api/v1/reports/balance-sheet/export?as_of=2026-12-15&format=xlsx");
    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers["content-type"]).toContain("spreadsheetml");

    // Backup & Restore verification via real mysqldump into temporary verification DB
    const beforeRecon = await getSubledgerReconciliation(getPool(), "2026-12-15");
    const beforeRows = await queryRows<RowDataPacket>(
      getPool(),
      `SELECT account_id, SUM(debit) AS d, SUM(credit) AS c FROM journal_lines GROUP BY account_id ORDER BY account_id`
    );

    execSync(
      `docker exec omon_omon_mysql sh -c "mysqldump --single-transaction --routines --triggers -uroot -pomon_root_dev_change_me omon_omon_test > /tmp/omon_verify.sql && mysql -uroot -pomon_root_dev_change_me -e 'DROP DATABASE IF EXISTS omon_omon_restore_check; CREATE DATABASE omon_omon_restore_check CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;' && mysql -uroot -pomon_root_dev_change_me omon_omon_restore_check < /tmp/omon_verify.sql && rm -f /tmp/omon_verify.sql"`
    );

    const restoredOut = execSync(
      `docker exec omon_omon_mysql mysql -N -B -uroot -pomon_root_dev_change_me omon_omon_restore_check -e "SELECT account_id, SUM(debit), SUM(credit) FROM journal_lines GROUP BY account_id ORDER BY account_id;"`
    )
      .toString()
      .trim()
      .split("\n")
      .filter(Boolean);

    expect(restoredOut.length).toBe(beforeRows.length);
    for (let i = 0; i < beforeRows.length; i += 1) {
      const [accId, d, c] = restoredOut[i].split("\t");
      expect(accId).toBe(String(beforeRows[i].account_id));
      expect(d).toBe(String(beforeRows[i].d));
      expect(c).toBe(String(beforeRows[i].c));
    }
    expect(beforeRecon.all_subledgers_matched).toBe(true);

    // Clean up temporary restore DB
    execSync(
      `docker exec omon_omon_mysql mysql -uroot -pomon_root_dev_change_me -e "DROP DATABASE IF EXISTS omon_omon_restore_check;"`
    );
  });

  it("23. Aktivasi/nonaktif user mencabut sesi, menolak login 403 USER_INACTIVE, mencegah lockout admin terakhir, serta Profile User Editor menyimpan detail karyawan & tugas", async () => {
    const { agent: ownerAgent, csrf: ownerCsrf } = await loginAs(app, "pemilik");
    const { agent: kasirAgent } = await loginAs(app, "kasir1");

    const usersRes = await ownerAgent.get("/api/v1/users");
    expect(usersRes.status).toBe(200);
    const kasir = usersRes.body.data.find((u: any) => u.username === "kasir1");
    const pemilik = usersRes.body.data.find((u: any) => u.username === "pemilik");
    const admin = usersRes.body.data.find((u: any) => u.username === "admin");
    const dapur = usersRes.body.data.find((u: any) => u.username === "dapur1");
    expect(kasir.employee_code).toBe("EMP-004");

    // Self-deactivation must be rejected
    const selfDeact = await ownerAgent
      .patch(`/api/v1/users/${pemilik.id}/status`)
      .set("X-CSRF-Token", ownerCsrf)
      .send({ is_active: false, reason: "Uji blokir nonaktif diri sendiri" });
    expect(selfDeact.status).toBe(422);
    expect(selfDeact.body.error.code).toBe("SELF_DEACTIVATE_FORBIDDEN");

    // Deactivating kasir1 succeeds & revokes existing session
    const deactKasir = await ownerAgent
      .patch(`/api/v1/users/${kasir.id}/status`)
      .set("X-CSRF-Token", ownerCsrf)
      .send({ is_active: false, reason: "Karyawan sedang cuti" });
    expect(deactKasir.status).toBe(200);
    expect(deactKasir.body.data.is_active).toBe(false);

    // Existing kasir1 session is immediately invalidated
    const revokedMe = await kasirAgent.get("/api/v1/auth/me");
    expect(revokedMe.status).toBe(401);

    // New login attempt by deactivated kasir1 returns 403 USER_INACTIVE
    const blockedLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ username: "kasir1", password: DEFAULT_DEMO_PASSWORD });
    expect(blockedLogin.status).toBe(403);
    expect(blockedLogin.body.error.code).toBe("USER_INACTIVE");

    // Reactivate kasir1 -> login succeeds again
    const reactKasir = await ownerAgent
      .patch(`/api/v1/users/${kasir.id}/status`)
      .set("X-CSRF-Token", ownerCsrf)
      .send({ is_active: true, reason: "Karyawan masuk kembali" });
    expect(reactKasir.status).toBe(200);
    expect(reactKasir.body.data.is_active).toBe(true);
    const { agent: kasirAgent2, csrf: kasirCsrf2 } = await loginAs(app, "kasir1");

    // Self-profile update works for kasir1
    const selfProf = await kasirAgent2
      .put("/api/v1/auth/profile")
      .set("X-CSRF-Token", kasirCsrf2)
      .send({
        full_name: "Sari Dewi Putri",
        phone: "0812-9999-8888",
        work_schedule: "Sif Pagi (08:00-16:00)"
      });
    expect(selfProf.status).toBe(200);
    expect(selfProf.body.data.full_name).toBe("Sari Dewi Putri");
    expect(selfProf.body.data.phone).toBe("0812-9999-8888");

    // Deactivating admin is allowed while pemilik is active, then stripping pemilik's manage role is blocked
    const deactAdmin = await ownerAgent
      .patch(`/api/v1/users/${admin.id}/status`)
      .set("X-CSRF-Token", ownerCsrf)
      .send({ is_active: false, reason: "Uji nonaktif admin sementara" });
    expect(deactAdmin.status).toBe(200);

    const rolesRes = await ownerAgent.get("/api/v1/roles");
    const cashierRole = rolesRes.body.data.find((r: any) => r.code === "CASHIER");
    const kitchenRole = rolesRes.body.data.find((r: any) => r.code === "KITCHEN");

    const stripLastAdmin = await ownerAgent
      .put(`/api/v1/users/${pemilik.id}`)
      .set("X-CSRF-Token", ownerCsrf)
      .send({
        full_name: pemilik.full_name,
        username: pemilik.username,
        is_active: true,
        role_ids: [cashierRole.id],
        reason: "Uji cegah lockout pengelola terakhir"
      });
    expect(stripLastAdmin.status).toBe(422);
    expect(stripLastAdmin.body.error.code).toBe("LAST_ADMIN_PROTECTED");

    // Profile User Editor updates dapur1 employee profile, duty summary, and multi-role assignment
    const editDapur = await ownerAgent
      .put(`/api/v1/users/${dapur.id}`)
      .set("X-CSRF-Token", ownerCsrf)
      .send({
        employee_code: dapur.employee_code,
        full_name: "Joko Susilo Chef",
        username: "dapur1",
        phone: "0813-7777-6666",
        job_title: "Executive Kitchen Lead",
        department: "Dapur",
        work_schedule: "Sif Pagi (07:00-15:00)",
        employment_status: "TETAP",
        duty_summary: "Memimpin antrean KDS, menjaga standar resep, dan membantu kasir saat jam sibuk.",
        is_active: true,
        role_ids: [kitchenRole.id, cashierRole.id],
        row_version: dapur.row_version,
        reason: "Pembaruan detail karyawan dan tambahan tugas kasir cadangan"
      });
    expect(editDapur.status).toBe(200);
    expect(editDapur.body.data.full_name).toBe("Joko Susilo Chef");
    expect(editDapur.body.data.job_title).toBe("Executive Kitchen Lead");
    expect(editDapur.body.data.roles.map((r: any) => r.code).sort()).toEqual(["CASHIER", "KITCHEN"]);
    expect(editDapur.body.data.duty_summary).toContain("membantu kasir");
  });
});
