import { Router } from "express";
import { RowDataPacket } from "mysql2/promise";
import { z } from "zod";
import { execSql, getPool, queryOne, queryRows } from "../../config/db.js";
import { authenticateSession, requirePermission } from "../../middleware/auth.js";
import { costStr, dec, qtyStr } from "../../utils/decimal.js";
import { conflict, notFound, unprocessable } from "../../utils/errors.js";
import { nextDocumentNo } from "../../utils/numberSequence.js";
import { businessDateJakarta, nowUtcSql } from "../../utils/time.js";
import { parseBody } from "../../utils/validation.js";
import { runIdempotentTransaction } from "../accounting/idempotency.service.js";
import { consumeVerifiedApproval, createApprovalRequest } from "../approvals/approvals.service.js";
import { writeAuditLog } from "../audit/audit.service.js";
import {
  listInventoryBalances,
  lockInventoryBalances,
  postStockAdjustment
} from "./inventory.service.js";

export const inventoryRouter = Router();

inventoryRouter.get(
  "/inventory/balances",
  authenticateSession,
  requirePermission("inventory.view"),
  async (req, res, next) => {
    try {
      const search = req.query.search ? String(req.query.search) : undefined;
      const rows = await listInventoryBalances(getPool(), search);
      const canViewCost = req.user!.permissions.has("inventory.cost_view");
      res.json({
        data: rows.map((r) => ({
          id: String(r.id),
          ingredient_id: String(r.ingredient_id),
          sku: String(r.sku),
          name: String(r.name),
          base_unit_code: String(r.base_unit_code),
          base_unit_name: String(r.base_unit_name),
          minimum_qty: String(r.minimum_qty),
          on_hand_qty: String(r.on_hand_qty),
          reserved_qty: String(r.reserved_qty),
          available_qty: String(r.available_qty),
          below_minimum: dec(r.available_qty).lt(dec(r.minimum_qty)),
          last_movement_at: r.last_movement_at ? String(r.last_movement_at) : null,
          row_version: Number(r.row_version),
          ...(canViewCost
            ? {
                stock_value: String(r.stock_value),
                avg_unit_cost: String(r.avg_unit_cost)
              }
            : {})
        }))
      });
    } catch (err) {
      next(err);
    }
  }
);

inventoryRouter.get(
  "/inventory/movements",
  authenticateSession,
  requirePermission("inventory.view"),
  async (req, res, next) => {
    try {
      const ingredientId = req.query.ingredient_id ? String(req.query.ingredient_id) : null;
      const from = req.query.from ? String(req.query.from) : null;
      const to = req.query.to ? String(req.query.to) : null;
      const conds: string[] = [];
      const params: unknown[] = [];

      if (ingredientId) {
        conds.push("sm.ingredient_id = ?");
        params.push(ingredientId);
      }
      if (from) {
        conds.push("sm.business_date >= ?");
        params.push(from);
      }
      if (to) {
        conds.push("sm.business_date <= ?");
        params.push(to);
      }
      const where = conds.length > 0 ? `WHERE ${conds.join(" AND ")}` : "";

      const rows = await queryRows<RowDataPacket>(
        getPool(),
        `SELECT sm.*, i.sku, i.name AS ingredient_name, u.code AS base_unit_code,
                be.event_type, be.source_type, be.source_id,
                je.id AS journal_entry_id, je.journal_no
         FROM stock_movements sm
         JOIN ingredients i ON i.id = sm.ingredient_id
         JOIN units u ON u.id = i.base_unit_id
         JOIN business_events be ON be.id = sm.event_id
         LEFT JOIN journal_entries je ON je.event_id = sm.event_id
         ${where}
         ORDER BY sm.occurred_at DESC, sm.id DESC
         LIMIT 500`,
        params
      );

      const canViewCost = req.user!.permissions.has("inventory.cost_view");
      res.json({
        data: rows.map((r) => ({
          id: String(r.id),
          event_id: String(r.event_id),
          ingredient_id: String(r.ingredient_id),
          sku: String(r.sku),
          ingredient_name: String(r.ingredient_name),
          base_unit_code: String(r.base_unit_code),
          movement_type: String(r.movement_type),
          qty_delta: String(r.qty_delta),
          qty_after: String(r.qty_after),
          business_date: String(r.business_date),
          occurred_at: String(r.occurred_at),
          event_type: String(r.event_type),
          source_type: String(r.source_type),
          source_id: String(r.source_id),
          journal_entry_id: r.journal_entry_id ? String(r.journal_entry_id) : null,
          journal_no: r.journal_no ? String(r.journal_no) : null,
          ...(canViewCost
            ? {
                value_delta: String(r.value_delta),
                unit_cost_snapshot: String(r.unit_cost_snapshot),
                value_after: String(r.value_after)
              }
            : {})
        }))
      });
    } catch (err) {
      next(err);
    }
  }
);

// --- STOCK COUNTS (STOK OPNAME WITH CUTOFF RECONCILIATION) ---
inventoryRouter.get(
  "/stock-counts",
  authenticateSession,
  requirePermission("inventory.view"),
  async (_req, res, next) => {
    try {
      const pool = getPool();
      const counts = await queryRows<RowDataPacket>(
        pool,
        `SELECT sc.*, u.full_name AS counted_by_name
         FROM stock_counts sc
         JOIN users u ON u.id = sc.counted_by
         ORDER BY sc.created_at DESC
         LIMIT 50`
      );
      const ids = counts.map((c) => c.id);
      const linesMap = new Map<string, any[]>();
      if (ids.length > 0) {
        const ph = ids.map(() => "?").join(",");
        const lines = await queryRows<RowDataPacket>(
          pool,
          `SELECT scl.*, i.sku, i.name AS ingredient_name, u.code AS unit_code
           FROM stock_count_lines scl
           JOIN ingredients i ON i.id = scl.ingredient_id
           JOIN units u ON u.id = i.base_unit_id
           WHERE scl.stock_count_id IN (${ph})`,
          ids
        );
        for (const l of lines) {
          const cid = String(l.stock_count_id);
          if (!linesMap.has(cid)) linesMap.set(cid, []);
          linesMap.get(cid)!.push({
            id: String(l.id),
            ingredient_id: String(l.ingredient_id),
            sku: String(l.sku),
            ingredient_name: String(l.ingredient_name),
            unit_code: String(l.unit_code),
            system_qty: String(l.system_qty),
            actual_qty: String(l.actual_qty),
            variance_qty: qtyStr(dec(l.actual_qty).minus(dec(l.system_qty))),
            unit_cost_snapshot: String(l.unit_cost_snapshot),
            balance_version: Number(l.balance_version),
            explanation: l.explanation ? String(l.explanation) : null
          });
        }
      }
      res.json({
        data: counts.map((c) => ({
          id: String(c.id),
          document_no: String(c.document_no),
          business_date: String(c.business_date),
          cutoff_at: String(c.cutoff_at),
          status: String(c.status),
          counted_by_name: String(c.counted_by_name),
          approval_id: c.approval_id ? String(c.approval_id) : null,
          adjustment_id: c.adjustment_id ? String(c.adjustment_id) : null,
          lines: linesMap.get(String(c.id)) ?? []
        }))
      });
    } catch (err) {
      next(err);
    }
  }
);

const createStockCountSchema = z.object({
  business_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  reason: z.string().min(3).max(500).default("Stok opname berkala"),
  lines: z
    .array(
      z.object({
        ingredient_id: z.string().min(1),
        actual_qty: z.union([z.string(), z.number()]),
        explanation: z.string().max(500).nullable().optional()
      })
    )
    .min(1)
});

inventoryRouter.post(
  "/stock-counts",
  authenticateSession,
  requirePermission("stock_counts.create"),
  async (req, res, next) => {
    try {
      const body = parseBody(createStockCountSchema, req.body);
      const out = await runIdempotentTransaction({
        actorScope: `user:${req.user!.id}`,
        operation: "stock_counts.create",
        requestKey: req.header("Idempotency-Key"),
        payload: body,
        work: async (conn) => {
          const bDate = body.business_date ?? businessDateJakarta();
          const cutoffAt = nowUtcSql();
          const docNo = await nextDocumentNo(conn, "STOCK_COUNT", bDate);

          const balances = await lockInventoryBalances(
            conn,
            body.lines.map((l) => l.ingredient_id)
          );

          const ins = await execSql(
            conn,
            `INSERT INTO stock_counts (document_no, business_date, cutoff_at, status, counted_by)
             VALUES (?, ?, ?, 'PENDING_APPROVAL', ?)`,
            [docNo, bDate, cutoffAt, req.user!.id]
          );
          const countId = String(ins.insertId);

          let totalAbsVarianceVal = dec(0);
          const payloadLines: any[] = [];

          for (const l of body.lines) {
            const bal = balances.get(String(l.ingredient_id))!;
            const actual = dec(l.actual_qty);
            if (actual.isNegative()) {
              throw unprocessable("Jumlah fisik opname tidak boleh negatif", "INVALID_ACTUAL_QTY");
            }
            const unitCost = bal.onHandQty.gt(0) ? bal.stockValue.div(bal.onHandQty) : dec(0);
            const varianceQty = actual.minus(bal.onHandQty);
            totalAbsVarianceVal = totalAbsVarianceVal.plus(varianceQty.abs().mul(unitCost));

            await execSql(
              conn,
              `INSERT INTO stock_count_lines
                (stock_count_id, ingredient_id, system_qty, actual_qty, unit_cost_snapshot, balance_version, explanation)
               VALUES (?, ?, ?, ?, ?, ?, ?)`,
              [
                countId,
                bal.ingredientId,
                qtyStr(bal.onHandQty),
                qtyStr(actual),
                costStr(unitCost),
                bal.rowVersion,
                l.explanation ?? null
              ]
            );
            payloadLines.push({
              ingredientId: bal.ingredientId,
              systemQty: qtyStr(bal.onHandQty),
              actualQty: qtyStr(actual)
            });
          }

          const approval = await createApprovalRequest(conn, {
            actionType: "STOCK_COUNT_POST",
            entityType: "stock_counts",
            entityId: countId,
            entityVersion: 1,
            payload: { stockCountId: countId, lines: payloadLines },
            amount: totalAbsVarianceVal,
            requestedBy: req.user!.id,
            reason: body.reason,
            requestId: req.requestId,
            clientIp: req.clientIp
          });

          await execSql(conn, `UPDATE stock_counts SET approval_id = ? WHERE id = ?`, [approval.id, countId]);

          return {
            statusCode: 201,
            resourceType: "stock_counts",
            resourceId: countId,
            body: {
              data: {
                stock_count_id: countId,
                document_no: docNo,
                cutoff_at: cutoffAt,
                approval_id: approval.id,
                status: "PENDING_APPROVAL"
              }
            }
          };
        }
      });
      res.status(out.statusCode).json(out.body);
    } catch (err) {
      next(err);
    }
  }
);

const postStockCountSchema = z.object({
  reconciled_after_cutoff: z.boolean().optional()
});

inventoryRouter.post(
  "/stock-counts/:id/post",
  authenticateSession,
  requirePermission("stock_counts.post"),
  async (req, res, next) => {
    try {
      const body = parseBody(postStockCountSchema, req.body ?? {});
      const out = await runIdempotentTransaction({
        actorScope: `user:${req.user!.id}`,
        operation: `stock_counts.post:${req.params.id}`,
        requestKey: req.header("Idempotency-Key"),
        payload: { id: req.params.id, ...body },
        work: async (conn) => {
          const count = await queryOne<RowDataPacket>(
            conn,
            `SELECT * FROM stock_counts WHERE id = ? FOR UPDATE`,
            [req.params.id]
          );
          if (!count) throw notFound("Dokumen stok opname tidak ditemukan");
          if (count.status === "POSTED") throw conflict("Stok opname sudah dibukukan", "ALREADY_POSTED");
          if (!count.approval_id) throw conflict("Stok opname memerlukan persetujuan terlebih dahulu", "APPROVAL_REQUIRED");

          const lines = await queryRows<RowDataPacket>(
            conn,
            `SELECT * FROM stock_count_lines WHERE stock_count_id = ? ORDER BY ingredient_id ASC`,
            [count.id]
          );

          const balances = await lockInventoryBalances(
            conn,
            lines.map((l) => String(l.ingredient_id))
          );

          // Check whether ANY movement occurred after cutoff_at or row_version changed (Section 5.5 & Section 12!)
          const movedIngredients: Array<{ ingredient_id: string; name: string; current_version: number; expected_version: number }> = [];
          for (const l of lines) {
            const bal = balances.get(String(l.ingredient_id))!;
            const postCutoffMove = await queryOne<RowDataPacket>(
              conn,
              `SELECT COUNT(*) AS cnt FROM stock_movements WHERE ingredient_id = ? AND occurred_at > ?`,
              [bal.ingredientId, count.cutoff_at]
            );
            if (bal.rowVersion !== Number(l.balance_version) || Number(postCutoffMove!.cnt) > 0) {
              movedIngredients.push({
                ingredient_id: bal.ingredientId,
                name: bal.ingredientName,
                current_version: bal.rowVersion,
                expected_version: Number(l.balance_version)
              });
            }
          }

          if (movedIngredients.length > 0 && !body.reconciled_after_cutoff) {
            throw conflict(
              `Terdapat mutasi stok setelah waktu potong opname (${count.cutoff_at}) pada ${movedIngredients.map((m) => m.name).join(", ")}. Periksa ulang selisih dan rekonsiliasi terlebih dahulu sebelum posting.`,
              "STOCK_MOVED_AFTER_CUTOFF",
              { moved_ingredients: movedIngredients }
            );
          }

          await consumeVerifiedApproval(conn, {
            approvalId: String(count.approval_id),
            expectedActionType: "STOCK_COUNT_POST",
            expectedEntityType: "stock_counts",
            expectedEntityId: String(count.id),
            expectedPayload: {
              stockCountId: String(count.id),
              lines: lines.map((l) => ({
                ingredientId: String(l.ingredient_id),
                systemQty: String(l.system_qty),
                actualQty: String(l.actual_qty)
              }))
            }
          });

          const lossLines: Array<{ ingredientId: string; qtyDelta: string }> = [];
          const gainLines: Array<{ ingredientId: string; qtyDelta: string; explicitUnitCost?: string }> = [];

          for (const l of lines) {
            const bal = balances.get(String(l.ingredient_id))!;
            const diff = dec(l.actual_qty).minus(dec(l.system_qty));
            if (diff.isZero()) continue;
            if (diff.isNegative()) {
              // Ensure resulting physical qty >= reserved_qty
              const newOnHand = bal.onHandQty.plus(diff);
              if (newOnHand.lt(0) || newOnHand.lt(bal.reservedQty)) {
                throw conflict(
                  `Penyesuaian opname ditolak: saldo ${bal.ingredientName} akan menjadi negatif atau lebih kecil dari reservasi aktif`,
                  "STOCK_BELOW_RESERVED"
                );
              }
              lossLines.push({ ingredientId: bal.ingredientId, qtyDelta: qtyStr(diff) });
            } else {
              gainLines.push({
                ingredientId: bal.ingredientId,
                qtyDelta: qtyStr(diff),
                explicitUnitCost: String(l.unit_cost_snapshot)
              });
            }
          }

          let primaryAdjId: string | null = null;
          const journalNos: string[] = [];

          if (lossLines.length > 0) {
            const resLoss = await postStockAdjustment(conn, {
              businessDate: String(count.business_date),
              kind: "SHRINKAGE",
              reason: `Selisih kurang stok opname ${count.document_no}`,
              approvalId: String(count.approval_id),
              skipApprovalConsumption: true,
              lines: lossLines,
              actorId: req.user!.id,
              requestId: req.requestId,
              clientIp: req.clientIp
            });
            primaryAdjId = resLoss.adjustmentId;
            if (resLoss.journalNo) journalNos.push(resLoss.journalNo);
          }

          if (gainLines.length > 0) {
            const resGain = await postStockAdjustment(conn, {
              businessDate: String(count.business_date),
              kind: "SURPLUS",
              reason: `Selisih lebih stok opname ${count.document_no}`,
              approvalId: String(count.approval_id),
              skipApprovalConsumption: true,
              lines: gainLines,
              actorId: req.user!.id,
              requestId: req.requestId,
              clientIp: req.clientIp
            });
            if (!primaryAdjId) primaryAdjId = resGain.adjustmentId;
            if (resGain.journalNo) journalNos.push(resGain.journalNo);
          }

          await execSql(
            conn,
            `UPDATE stock_counts SET status = 'POSTED', adjustment_id = ?, row_version = row_version + 1 WHERE id = ?`,
            [primaryAdjId, count.id]
          );

          await writeAuditLog(conn, {
            actorId: req.user!.id,
            action: "STOCK_COUNT_POSTED",
            entityType: "stock_counts",
            entityId: String(count.id),
            requestId: req.requestId,
            after: { documentNo: count.document_no, adjustmentId: primaryAdjId, journalNos },
            clientIp: req.clientIp
          });

          return {
            statusCode: 200,
            resourceType: "stock_counts",
            resourceId: String(count.id),
            body: {
              data: {
                stock_count_id: String(count.id),
                status: "POSTED",
                adjustment_id: primaryAdjId,
                journal_nos: journalNos
              }
            }
          };
        }
      });
      res.status(out.statusCode).json(out.body);
    } catch (err) {
      next(err);
    }
  }
);

// --- DIRECT STOCK ADJUSTMENTS (WASTE / SHRINKAGE / SURPLUS) ---
const stockAdjSchema = z.object({
  business_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  kind: z.enum(["WASTE", "SHRINKAGE", "SURPLUS", "RESTOCK_CORRECTION"]),
  reason: z.string().min(3).max(500),
  approval_id: z.string().min(1),
  evidence_file_id: z.string().nullable().optional(),
  lines: z
    .array(
      z.object({
        ingredient_id: z.string().min(1),
        qty_delta: z.union([z.string(), z.number()]),
        explicit_unit_cost: z.union([z.string(), z.number()]).optional()
      })
    )
    .min(1)
});

inventoryRouter.post(
  "/stock-adjustments",
  authenticateSession,
  requirePermission("inventory.approve_adjust"),
  async (req, res, next) => {
    try {
      const body = parseBody(stockAdjSchema, req.body);
      const out = await runIdempotentTransaction({
        actorScope: `user:${req.user!.id}`,
        operation: "stock_adjustments.create",
        requestKey: req.header("Idempotency-Key"),
        payload: body,
        work: async (conn) => {
          const data = await postStockAdjustment(conn, {
            businessDate: body.business_date ?? businessDateJakarta(),
            kind: body.kind,
            reason: body.reason,
            approvalId: body.approval_id,
            evidenceFileId: body.evidence_file_id ?? null,
            lines: body.lines.map((l) => ({
              ingredientId: l.ingredient_id,
              qtyDelta: l.qty_delta,
              explicitUnitCost: l.explicit_unit_cost
            })),
            actorId: req.user!.id,
            requestId: req.requestId,
            clientIp: req.clientIp
          });
          return {
            statusCode: 201,
            resourceType: "stock_adjustments",
            resourceId: data.adjustmentId,
            body: { data }
          };
        }
      });
      res.status(out.statusCode).json(out.body);
    } catch (err) {
      next(err);
    }
  }
);
