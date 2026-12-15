import { Router } from "express";
import { RowDataPacket } from "mysql2/promise";
import { z } from "zod";
import { execSql, getPool, queryOne, queryRows, withTransaction } from "../../config/db.js";
import { authenticateSession, requirePermission } from "../../middleware/auth.js";
import { notFound } from "../../utils/errors.js";
import { parseBody } from "../../utils/validation.js";
import { runIdempotentTransaction } from "../accounting/idempotency.service.js";
import { writeAuditLog } from "../audit/audit.service.js";
import {
  createOrderPayment,
  createRefund,
  processQrisWebhook,
  verifyQrisPaymentManual
} from "./payments.service.js";
import { getQrisAdapter } from "./qris.adapter.js";

export const paymentsRouter = Router();

const createPaymentSchema = z.object({
  shift_id: z.string().min(1),
  method: z.enum(["CASH", "QRIS"]),
  amount_applied: z.union([z.string(), z.number()]),
  cash_received: z.union([z.string(), z.number()]).nullable().optional(),
  provider: z.string().max(40).nullable().optional(),
  business_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
});

paymentsRouter.post(
  "/orders/:id/payments",
  authenticateSession,
  requirePermission("payments.create"),
  async (req, res, next) => {
    try {
      const body = parseBody(createPaymentSchema, req.body);
      const out = await runIdempotentTransaction({
        actorScope: `user:${req.user!.id}`,
        operation: `payments.create:${req.params.id}`,
        requestKey: req.header("Idempotency-Key"),
        payload: body,
        work: async (conn) => {
          const data = await createOrderPayment(conn, {
            orderId: req.params.id,
            shiftId: body.shift_id,
            method: body.method,
            amountApplied: body.amount_applied,
            cashReceived: body.cash_received ?? null,
            provider: body.provider ?? null,
            businessDate: body.business_date,
            actorId: req.user!.id,
            requestId: req.requestId,
            clientIp: req.clientIp
          });
          return {
            statusCode: 201,
            resourceType: "payments",
            resourceId: data.payment_id,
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

paymentsRouter.get(
  "/payments/:id",
  authenticateSession,
  requirePermission("payments.view"),
  async (req, res, next) => {
    try {
      const row = await queryOne<RowDataPacket>(getPool(), `SELECT * FROM payments WHERE id = ?`, [req.params.id]);
      if (!row) throw notFound("Pembayaran tidak ditemukan");
      res.json({
        data: {
          ...row,
          id: String(row.id),
          order_id: String(row.order_id),
          shift_id: String(row.shift_id),
          amount_applied: String(row.amount_applied),
          cash_received: row.cash_received !== null ? String(row.cash_received) : null,
          change_given: row.change_given !== null ? String(row.change_given) : null
        }
      });
    } catch (err) {
      next(err);
    }
  }
);

const verifyPaymentSchema = z.object({
  outcome: z.enum(["SUCCEEDED", "FAILED", "EXPIRED"]),
  provider_ref: z.string().max(191).nullable().optional(),
  evidence_file_id: z.string().nullable().optional()
});

paymentsRouter.post(
  "/payments/:id/verify",
  authenticateSession,
  requirePermission("payments.verify"),
  async (req, res, next) => {
    try {
      const body = parseBody(verifyPaymentSchema, req.body);
      const out = await runIdempotentTransaction({
        actorScope: `user:${req.user!.id}`,
        operation: `payments.verify:${req.params.id}`,
        requestKey: req.header("Idempotency-Key"),
        payload: body,
        work: async (conn) => {
          const data = await verifyQrisPaymentManual(conn, {
            paymentId: req.params.id,
            outcome: body.outcome,
            providerRef: body.provider_ref ?? null,
            evidenceFileId: body.evidence_file_id ?? null,
            actorId: req.user!.id,
            requestId: req.requestId,
            clientIp: req.clientIp
          });
          return {
            statusCode: 200,
            resourceType: "payments",
            resourceId: req.params.id,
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

// Public webhook endpoint (authenticated by provider HMAC signature, NOT session cookie/CSRF)
const qrisWebhookSchema = z.object({
  event_id: z.string().min(3).max(191),
  merchant_id: z.string().min(2).max(120),
  merchant_ref: z.string().min(3).max(191),
  provider_ref: z.string().min(3).max(191),
  amount: z.union([z.string(), z.number()]).transform(String),
  currency: z.string().min(3).max(8),
  status: z.enum(["SUCCEEDED", "FAILED", "EXPIRED"]),
  paid_at: z.string().optional()
});

paymentsRouter.post("/webhooks/qris/:provider", async (req, res, next) => {
  try {
    const payload = parseBody(qrisWebhookSchema, req.body);
    const sig = req.header("X-QRIS-Signature") || "";
    const provider = req.params.provider;

    const result = await withTransaction(async (conn) => {
      // Attribute webhook posting to owner/system actor (id=1 fallback to first active user)
      const sysUser = await queryOne<RowDataPacket>(conn, `SELECT id FROM users WHERE is_active = 1 ORDER BY id ASC LIMIT 1`);
      return processQrisWebhook(conn, {
        provider,
        signatureHeader: sig,
        payload,
        systemActorId: String(sysUser!.id),
        requestId: req.requestId,
        clientIp: req.clientIp
      });
    });

    const httpStatus = result.verification_status === "INVALID_SIGNATURE" ? 401 : 200;
    res.status(httpStatus).json({ data: result });
  } catch (err) {
    next(err);
  }
});

// Helper endpoint for simulated environment testing in UI (triggers a properly signed simulated webhook!)
const simWebhookTriggerSchema = z.object({
  payment_id: z.string().min(1),
  status: z.enum(["SUCCEEDED", "FAILED", "EXPIRED"]).default("SUCCEEDED"),
  event_id: z.string().optional(),
  provider_ref: z.string().optional()
});

paymentsRouter.post(
  "/payments/simulate-qris-webhook",
  authenticateSession,
  requirePermission("payments.verify"),
  async (req, res, next) => {
    try {
      const body = parseBody(simWebhookTriggerSchema, req.body);
      const result = await withTransaction(async (conn) => {
        const pay = await queryOne<RowDataPacket>(conn, `SELECT * FROM payments WHERE id = ?`, [body.payment_id]);
        if (!pay) throw notFound("Pembayaran QRIS tidak ditemukan");
        const adapter = getQrisAdapter("simulated");
        const payload = {
          event_id: body.event_id || `SIM-EVT-${pay.payment_no}-${Date.now()}`,
          merchant_id: process.env.QRIS_MERCHANT_ID || "OMON-OMON-SIM-001",
          merchant_ref: String(pay.merchant_ref),
          provider_ref: body.provider_ref || `SIM-REF-${pay.payment_no}`,
          amount: String(pay.amount_applied),
          currency: "IDR",
          status: body.status
        };
        const sig = adapter.signSimulatedWebhook(payload);
        return processQrisWebhook(conn, {
          provider: "simulated",
          signatureHeader: sig,
          payload,
          systemActorId: req.user!.id,
          requestId: req.requestId,
          clientIp: req.clientIp
        });
      });
      res.json({ data: result });
    } catch (err) {
      next(err);
    }
  }
);

paymentsRouter.get(
  "/payment-notifications",
  authenticateSession,
  requirePermission("payments.view"),
  async (_req, res, next) => {
    try {
      const rows = await queryRows<RowDataPacket>(
        getPool(),
        `SELECT pn.*, p.payment_no, p.merchant_ref
         FROM payment_notifications pn
         LEFT JOIN payments p ON p.id = pn.payment_id
         ORDER BY pn.received_at DESC
         LIMIT 100`
      );
      res.json({
        data: rows.map((r) => ({
          ...r,
          id: String(r.id),
          payment_id: r.payment_id ? String(r.payment_id) : null
        }))
      });
    } catch (err) {
      next(err);
    }
  }
);

// --- RECEIPTS & REPRINT ---
paymentsRouter.get("/receipts/:id", authenticateSession, requirePermission("orders.view"), async (req, res, next) => {
  try {
    const row = await queryOne<RowDataPacket>(getPool(), `SELECT * FROM receipts WHERE id = ?`, [req.params.id]);
    if (!row) throw notFound("Struk tidak ditemukan");
    res.json({
      data: {
        id: String(row.id),
        receipt_no: String(row.receipt_no),
        order_id: String(row.order_id),
        issued_at: String(row.issued_at),
        reprint_count: Number(row.reprint_count),
        is_copy: Number(row.reprint_count) > 0,
        snapshot: typeof row.snapshot_json === "string" ? JSON.parse(row.snapshot_json) : row.snapshot_json
      }
    });
  } catch (err) {
    next(err);
  }
});

paymentsRouter.post(
  "/receipts/:id/reprint",
  authenticateSession,
  requirePermission("orders.close"),
  async (req, res, next) => {
    try {
      const updated = await withTransaction(async (conn) => {
        const row = await queryOne<RowDataPacket>(conn, `SELECT * FROM receipts WHERE id = ? FOR UPDATE`, [
          req.params.id
        ]);
        if (!row) throw notFound("Struk tidak ditemukan");
        const nextCount = Number(row.reprint_count) + 1;
        await execSql(conn, `UPDATE receipts SET reprint_count = ? WHERE id = ?`, [nextCount, row.id]);
        await writeAuditLog(conn, {
          actorId: req.user!.id,
          action: "RECEIPT_REPRINTED",
          entityType: "receipts",
          entityId: String(row.id),
          requestId: req.requestId,
          after: { receipt_no: String(row.receipt_no), reprint_count: nextCount },
          clientIp: req.clientIp
        });
        return {
          id: String(row.id),
          receipt_no: String(row.receipt_no),
          order_id: String(row.order_id),
          issued_at: String(row.issued_at),
          reprint_count: nextCount,
          is_copy: true,
          watermark: "SALINAN",
          snapshot: typeof row.snapshot_json === "string" ? JSON.parse(row.snapshot_json) : row.snapshot_json
        };
      });
      res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  }
);

// --- REFUNDS ---
const createRefundSchema = z.object({
  order_id: z.string().min(1),
  payment_id: z.string().min(1),
  approval_id: z.string().min(1),
  shift_id: z.string().nullable().optional(),
  payout_method: z.enum(["CASH", "BANK", "QRIS_RECEIVABLE_REDUCTION"]),
  reason: z.string().min(3).max(500),
  payout_confirmed: z.boolean().default(true),
  provider_ref: z.string().max(191).nullable().optional(),
  evidence_file_id: z.string().nullable().optional(),
  business_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  items: z
    .array(
      z.object({
        fulfillment_item_id: z.string().min(1),
        qty: z.number().int().positive(),
        amount: z.union([z.string(), z.number()]),
        restock_authorized: z.boolean().optional()
      })
    )
    .min(1)
});

paymentsRouter.post(
  "/refunds",
  authenticateSession,
  requirePermission("refunds.approve"),
  async (req, res, next) => {
    try {
      const body = parseBody(createRefundSchema, req.body);
      const out = await runIdempotentTransaction({
        actorScope: `user:${req.user!.id}`,
        operation: `refunds.create:${body.order_id}`,
        requestKey: req.header("Idempotency-Key"),
        payload: body,
        work: async (conn) => {
          const data = await createRefund(conn, {
            orderId: body.order_id,
            paymentId: body.payment_id,
            approvalId: body.approval_id,
            shiftId: body.shift_id ?? null,
            payoutMethod: body.payout_method,
            reason: body.reason,
            payoutConfirmed: body.payout_confirmed,
            providerRef: body.provider_ref ?? null,
            evidenceFileId: body.evidence_file_id ?? null,
            businessDate: body.business_date,
            items: body.items.map((i) => ({
              fulfillmentItemId: i.fulfillment_item_id,
              qty: i.qty,
              amount: i.amount,
              restockAuthorized: i.restock_authorized
            })),
            actorId: req.user!.id,
            requestId: req.requestId,
            clientIp: req.clientIp
          });
          return {
            statusCode: 201,
            resourceType: "refunds",
            resourceId: data.refund_id,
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

paymentsRouter.get("/refunds", authenticateSession, requirePermission("payments.view"), async (_req, res, next) => {
  try {
    const rows = await queryRows<RowDataPacket>(
      getPool(),
      `SELECT r.*, o.order_no, p.payment_no, u.full_name AS requested_by_name
       FROM refunds r
       JOIN orders o ON o.id = r.order_id
       JOIN payments p ON p.id = r.payment_id
       JOIN users u ON u.id = r.requested_by
       ORDER BY r.created_at DESC
       LIMIT 100`
    );
    res.json({
      data: rows.map((r) => ({
        ...r,
        id: String(r.id),
        order_id: String(r.order_id),
        payment_id: String(r.payment_id),
        amount: String(r.amount)
      }))
    });
  } catch (err) {
    next(err);
  }
});
