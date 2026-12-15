import path from "node:path";
import { RowDataPacket } from "mysql2/promise";
import { closePool, execSql, getPool, queryOne, withTransaction } from "../config/db.js";
import { env } from "../config/env.js";
import { resolveMappedAccountId } from "../modules/accounting/accounting.service.js";
import { createExpense } from "../modules/expenses/expenses.service.js";
import {
  addOrderItems,
  closeOrder,
  createOrder,
  fulfillOrderItems,
  sendOrderToKitchen,
  updateKitchenTicketStatus
} from "../modules/orders/orders.service.js";
import { createOrderPayment, processQrisWebhook } from "../modules/payments/payments.service.js";
import { getQrisAdapter } from "../modules/payments/qris.adapter.js";
import { createPurchase } from "../modules/purchases/purchases.service.js";
import { createQrisSettlement } from "../modules/qris/qris.service.js";
import { createRecipeVersion } from "../modules/recipes/recipes.service.js";
import { closeShift, countShiftCash, openShift } from "../modules/shifts/shifts.service.js";
import { createAndPostTreasuryTransaction } from "../modules/treasury/treasury.service.js";
import { OMON_REAL_MENU_ITEMS } from "./omonMenuCatalog.js";

export interface Section11SeedResult {
  alreadySeeded: boolean;
  businessDate: string;
  shiftId: string;
  purchaseId: string;
  menuItemId: string;
  orderIds: string[];
  qrisPaymentIds: string[];
  settlementId: string;
}

/**
 * Runs the EXACT Section 11 deterministic acceptance scenario exclusively through the
 * application's real domain services (zero hardcoded report figures!).
 * Safe to run repeatedly: skips if invoice INV-OMON-DEMO-001 already exists.
 */
export async function runSection11DemoScenario(businessDate = "2026-12-15"): Promise<Section11SeedResult> {
  const pool = getPool();
  const existingPurchase = await queryOne<RowDataPacket>(
    pool,
    `SELECT id FROM purchases WHERE supplier_invoice_no = 'INV-OMON-DEMO-001' LIMIT 1`
  );
  if (existingPurchase) {
    const shift = await queryOne<RowDataPacket>(pool, `SELECT id FROM shifts ORDER BY id ASC LIMIT 1`);
    const menu = await queryOne<RowDataPacket>(pool, `SELECT id FROM menu_items WHERE sku = 'MNU-NAO-01' LIMIT 1`);
    return {
      alreadySeeded: true,
      businessDate,
      shiftId: shift ? String(shift.id) : "",
      purchaseId: String(existingPurchase.id),
      menuItemId: menu ? String(menu.id) : "",
      orderIds: [],
      qrisPaymentIds: [],
      settlementId: ""
    };
  }

  return withTransaction(async (conn) => {
    const owner = (await queryOne<RowDataPacket>(conn, `SELECT id FROM users WHERE username = 'pemilik'`))!;
    const cashier = (await queryOne<RowDataPacket>(conn, `SELECT id FROM users WHERE username = 'kasir1'`))!;
    const kitchen = (await queryOne<RowDataPacket>(conn, `SELECT id FROM users WHERE username = 'dapur1'`))!;
    const finance = (await queryOne<RowDataPacket>(conn, `SELECT id FROM users WHERE username = 'keuangan1'`))!;
    const warehouse = (await queryOne<RowDataPacket>(conn, `SELECT id FROM users WHERE username = 'gudang1'`))!;

    const reg = (await queryOne<RowDataPacket>(conn, `SELECT id FROM registers WHERE code = 'KASIR-01'`))!;
    const supplier = (await queryOne<RowDataPacket>(conn, `SELECT id FROM suppliers WHERE code = 'SUP-001'`))!;
    const mainCat = (await queryOne<RowDataPacket>(conn, `SELECT id FROM menu_categories WHERE name = 'Makanan Utama'`))!;
    const table1 = (await queryOne<RowDataPacket>(conn, `SELECT id FROM dining_tables WHERE table_no = 'M01'`))!;

    const unitG = (await queryOne<RowDataPacket>(conn, `SELECT id FROM units WHERE code = 'g'`))!;
    const unitKg = (await queryOne<RowDataPacket>(conn, `SELECT id FROM units WHERE code = 'kg'`))!;
    const unitPaket = (await queryOne<RowDataPacket>(conn, `SELECT id FROM units WHERE code = 'paket'`))!;

    const cashAccId = await resolveMappedAccountId(conn, "CASH_DRAWER");
    const salaryAccId = await resolveMappedAccountId(conn, "EXP_SALARY");
    const elecAccId = await resolveMappedAccountId(conn, "EXP_ELECTRICITY");

    // 0. Ensure 3 ingredients exist (Ayam, Beras, Bumbu dan pelengkap) with zero starting balance
    const ensureIngredient = async (sku: string, name: string, baseUnitId: string, minQty: string, extraUnit?: { id: string; factor: string }) => {
      const row = await queryOne<RowDataPacket>(conn, `SELECT id FROM ingredients WHERE sku = ?`, [sku]);
      if (!row) {
        const ins = await execSql(
          conn,
          `INSERT INTO ingredients (sku, name, base_unit_id, minimum_qty, is_active) VALUES (?, ?, ?, ?, 1)`,
          [sku, name, baseUnitId, minQty]
        );
        const ingId = String(ins.insertId);
        await execSql(conn, `INSERT INTO inventory_balances (ingredient_id, on_hand_qty, reserved_qty, stock_value) VALUES (?, 0, 0, 0)`, [ingId]);
        await execSql(conn, `INSERT INTO ingredient_units (ingredient_id, unit_id, factor_to_base, is_active) VALUES (?, ?, 1.00000000, 1)`, [ingId, baseUnitId]);
        if (extraUnit) {
          await execSql(conn, `INSERT INTO ingredient_units (ingredient_id, unit_id, factor_to_base, is_active) VALUES (?, ?, ?, 1)`, [ingId, extraUnit.id, extraUnit.factor]);
        }
        return ingId;
      }
      return String(row.id);
    };

    const ayamId = await ensureIngredient("BHN-AYAM", "Ayam Segar [Demo]", String(unitG.id), "3000.000000", { id: String(unitKg.id), factor: "1000.00000000" });
    const berasId = await ensureIngredient("BHN-BERAS", "Beras Pandan [Demo]", String(unitG.id), "2000.000000", { id: String(unitKg.id), factor: "1000.00000000" });
    const bumbuId = await ensureIngredient("BHN-BUMBU", "Bumbu dan Pelengkap [Demo]", String(unitPaket.id), "20.000000");

    // Ensure Menu "Nasi Ayam Omon" @ Rp25.000 and Active Recipe (150g Ayam, 100g Beras, 1 paket Bumbu)
    const menuRow = await queryOne<RowDataPacket>(conn, `SELECT id FROM menu_items WHERE sku = 'MNU-NAO-01'`);
    let menuItemId: string;
    if (!menuRow) {
      const mIns = await execSql(
        conn,
        `INSERT INTO menu_items (sku, category_id, name, description, sale_price, image_url, is_active)
         VALUES ('MNU-NAO-01', ?, 'Nasi Ayam Omon', 'Menu simulasi standar Bagian 11 (Nasi, Ayam, Bumbu)', 25000, 'menu-images/paket-ayam.jpg', 1)`,
        [mainCat.id]
      );
      menuItemId = String(mIns.insertId);
      await createRecipeVersion(conn, {
        menuItemId,
        effectiveFrom: businessDate,
        activateImmediately: true,
        actorId: String(owner.id),
        lines: [
          { ingredientId: ayamId, qtyBasePerPortion: "150" },
          { ingredientId: berasId, qtyBasePerPortion: "100" },
          { ingredientId: bumbuId, qtyBasePerPortion: "1" }
        ]
      });
    } else {
      menuItemId = String(menuRow.id);
    }

    // Activate recipes for all 47 real OMON OMON Cafe & Resto menu items so they are ready to sell in POS
    const ingMap: Record<string, string> = {
      "BHN-AYAM": ayamId,
      "BHN-BERAS": berasId,
      "BHN-BUMBU": bumbuId
    };
    for (const item of OMON_REAL_MENU_ITEMS) {
      const row = await queryOne<RowDataPacket>(conn, `SELECT id FROM menu_items WHERE sku = ?`, [item.sku]);
      if (!row) continue;
      const existingActive = await queryOne<RowDataPacket>(
        conn,
        `SELECT id FROM recipe_versions WHERE menu_item_id = ? AND status = 'ACTIVE' LIMIT 1`,
        [row.id]
      );
      if (!existingActive) {
        await createRecipeVersion(conn, {
          menuItemId: String(row.id),
          effectiveFrom: businessDate,
          activateImmediately: true,
          actorId: String(owner.id),
          lines: item.demoRecipe.map((l) => ({
            ingredientId: ingMap[l.ingredientSku],
            qtyBasePerPortion: l.qtyBasePerPortion
          }))
        });
      }
    }

    // 1. Opening Capital Cash Rp5.000.000 (D 1101 / K 3101, cash_flow_class = OPENING)
    await createAndPostTreasuryTransaction(conn, {
      kind: "OPENING_CAPITAL",
      amount: "5000000",
      destinationAccountId: cashAccId,
      businessDate,
      reason: "Saldo kas pembukaan modal pemilik (Simulasi Bagian 11)",
      actorId: String(owner.id)
    });

    // 2. Open Cashier Shift with Rp5.000.000 (NO second capital journal!)
    const shift = await openShift(conn, {
      registerId: String(reg.id),
      cashierId: String(cashier.id),
      openingCash: "5000000",
      businessDate
    });
    const shiftId = String(shift.id);

    // 3. Purchase Invoice Rp1.800.000 (Pay Rp1.200.000 from cash drawer, Rp600.000 AP Supplier)
    const purchase = await createPurchase(conn, {
      supplierId: String(supplier.id),
      supplierInvoiceNo: "INV-OMON-DEMO-001",
      businessDate,
      dueDate: "2026-12-29",
      paidAtPosting: "1200000",
      paymentAccountId: cashAccId,
      shiftId,
      postImmediately: true,
      actorId: String(warehouse.id),
      items: [
        { ingredientId: ayamId, unitId: String(unitKg.id), qtyBought: "27", unitPrice: "40000" },
        { ingredientId: berasId, unitId: String(unitKg.id), qtyBought: "18", unitPrice: "15000" },
        { ingredientId: bumbuId, unitId: String(unitPaket.id), qtyBought: "180", unitPrice: "2500" }
      ]
    });

    // 4. Sell 100 portions via 10 orders x 10 portions (4 Cash = Rp1.000.000, 6 QRIS = Rp1.500.000)
    const orderIds: string[] = [];
    const qrisPaymentIds: string[] = [];
    const adapter = getQrisAdapter("simulated");

    for (let i = 1; i <= 10; i += 1) {
      const order = await createOrder(conn, {
        shiftId,
        serviceType: "DINE_IN",
        tableId: String(table1.id),
        businessDate,
        notes: `Pesanan simulasi #${i}`,
        actorId: String(cashier.id)
      });
      const orderId = String(order.id);
      orderIds.push(orderId);

      await addOrderItems(conn, {
        orderId,
        actorId: String(cashier.id),
        items: [{ menuItemId, qty: 10 }]
      });

      const sent = await sendOrderToKitchen(conn, {
        orderId,
        actorId: String(cashier.id)
      });

      await updateKitchenTicketStatus(conn, {
        ticketId: String(sent.ticket.id),
        targetStatus: "IN_PROGRESS",
        actorId: String(kitchen.id)
      });
      await updateKitchenTicketStatus(conn, {
        ticketId: String(sent.ticket.id),
        targetStatus: "READY",
        actorId: String(kitchen.id)
      });

      await fulfillOrderItems(conn, {
        orderId,
        businessDate,
        actorId: String(cashier.id),
        items: [{ ticketItemId: String(sent.ticketItems[0].id), qty: 10 }]
      });

      if (i <= 4) {
        // Cash Rp250.000
        await createOrderPayment(conn, {
          orderId,
          shiftId,
          method: "CASH",
          amountApplied: "250000",
          cashReceived: "250000",
          businessDate,
          actorId: String(cashier.id)
        });
      } else {
        // QRIS Rp250.000 + simulated signed webhook confirmation
        const qrPay = await createOrderPayment(conn, {
          orderId,
          shiftId,
          method: "QRIS",
          amountApplied: "250000",
          provider: "simulated",
          businessDate,
          actorId: String(cashier.id)
        });
        qrisPaymentIds.push(qrPay.payment_id);

        const webhookPayload = {
          event_id: `EVT-DEMO-S11-${i}`,
          merchant_id: env.qrisMerchantId,
          merchant_ref: qrPay.merchant_ref!,
          provider_ref: `SIM-QR-S11-${i}`,
          amount: "250000",
          currency: "IDR",
          status: "SUCCEEDED" as const
        };
        const sig = adapter.signSimulatedWebhook(webhookPayload);
        await processQrisWebhook(conn, {
          provider: "simulated",
          signatureHeader: sig,
          payload: webhookPayload,
          systemActorId: String(owner.id)
        });
      }

      await closeOrder(conn, {
        orderId,
        actorId: String(cashier.id)
      });
    }

    // 5. QRIS Settlement: 4 full payments (4 x 250.000) + Rp200.000 partial of 5th = Rp1.200.000 gross, fee Rp6.000, net Rp1.194.000
    const settlement = await createQrisSettlement(conn, {
      provider: "simulated",
      settlementRef: "SET-OMON-DEMO-001",
      bankReference: "BNK-MUT-20261215-01",
      businessDate,
      postImmediately: true,
      actorId: String(finance.id),
      items: [
        { paymentId: qrisPaymentIds[0], allocatedGross: "250000", allocatedFee: "1250" },
        { paymentId: qrisPaymentIds[1], allocatedGross: "250000", allocatedFee: "1250" },
        { paymentId: qrisPaymentIds[2], allocatedGross: "250000", allocatedFee: "1250" },
        { paymentId: qrisPaymentIds[3], allocatedGross: "250000", allocatedFee: "1250" },
        { paymentId: qrisPaymentIds[4], allocatedGross: "200000", allocatedFee: "1000" }
      ]
    });

    // 6. Salary Rp300.000 paid from cash drawer; Electricity Rp100.000 unpaid (AP Expense)
    await createExpense(conn, {
      expenseAccountId: salaryAccId,
      payee: "Sari Dewi (Kasir - Contoh)",
      description: "Gaji kasir harian/periode (Simulasi Bagian 11)",
      businessDate,
      dueDate: businessDate,
      totalAmount: "300000",
      paidAtPosting: "300000",
      paymentAccountId: cashAccId,
      shiftId,
      postImmediately: true,
      actorId: String(finance.id)
    });

    await createExpense(conn, {
      expenseAccountId: elecAccId,
      payee: "PLN (Tagihan Listrik - Contoh)",
      description: "Beban listrik akrual belum dibayar (Simulasi Bagian 11)",
      businessDate,
      dueDate: "2026-12-25",
      totalAmount: "100000",
      paidAtPosting: "0",
      postImmediately: true,
      actorId: String(finance.id)
    });

    // 7. Count & Close Shift with physical cash Rp4.500.000 (variance Rp0!)
    await countShiftCash(conn, {
      shiftId,
      countedCash: "4500000",
      note: "Penghitungan akhir sif Bagian 11 cocok Rp4.500.000",
      actorId: String(cashier.id)
    });
    await closeShift(conn, {
      shiftId,
      handoverNote: "Sif ditutup tanpa selisih (Simulasi Bagian 11)",
      actorId: String(cashier.id)
    });

    return {
      alreadySeeded: false,
      businessDate,
      shiftId,
      purchaseId: purchase.purchase_id,
      menuItemId,
      orderIds,
      qrisPaymentIds,
      settlementId: settlement.settlement_id
    };
  });
}

const isCli =
  process.argv[1] &&
  path.resolve(process.argv[1]).endsWith(path.join("db", "seedDemo.ts"));

if (isCli) {
  runSection11DemoScenario()
    .then(async (res) => {
      console.log(`[seed:demo] Selesai (${res.alreadySeeded ? "sudah ada sebelumnya" : "skenario Bagian 11 dijalankan penuh"}).`, res);
      await closePool();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error("[seed:demo] Gagal:", err);
      await closePool();
      process.exit(1);
    });
}
