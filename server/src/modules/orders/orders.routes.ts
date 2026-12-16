import { Router } from "express";
import { RowDataPacket } from "mysql2/promise";
import { z } from "zod";
import { getPool, queryRows } from "../../config/db.js";
import { authenticateSession, requirePermission } from "../../middleware/auth.js";
import { parseBody } from "../../utils/validation.js";
import { runIdempotentTransaction } from "../accounting/idempotency.service.js";
import { notifyAfterCommit } from "../audit/audit.service.js";
import {
  addOrderItems,
  cancelOrderItem,
  closeOrder,
  createOrder,
  fulfillOrderItems,
  getOrderDetail,
  sendOrderToKitchen
} from "./orders.service.js";

export const ordersRouter = Router();

ordersRouter.get("/orders", authenticateSession, requirePermission("orders.view"), async (req, res, next) => {
  try {
    const status = req.query.status ? String(req.query.status) : null;
    const shiftId = req.query.shift_id ? String(req.query.shift_id) : null;
    const from = req.query.from ? String(req.query.from).trim() : null;
    const to = req.query.to ? String(req.query.to).trim() : null;
    const search = req.query.search ? String(req.query.search).trim() : null;
    const hasPagination = req.query.page !== undefined || req.query.limit !== undefined;
    const page = Math.max(1, Number.parseInt(String(req.query.page ?? "1"), 10) || 1);
    const limit = Math.min(
      100,
      Math.max(1, Number.parseInt(String(req.query.limit ?? (hasPagination ? "10" : "100")), 10) || (hasPagination ? 10 : 100))
    );
    const offset = (page - 1) * limit;

    const conds: string[] = [];
    const params: unknown[] = [];

    if (status === "OPEN") {
      conds.push("o.status NOT IN ('CLOSED', 'CANCELLED')");
    } else if (status && status !== "ALL") {
      conds.push("o.status = ?");
      params.push(status);
    }
    if (shiftId) {
      conds.push("o.shift_id = ?");
      params.push(shiftId);
    }
    if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
      conds.push("o.business_date >= ?");
      params.push(from);
    }
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
      conds.push("o.business_date <= ?");
      params.push(to);
    }
    if (search) {
      const like = `%${search}%`;
      conds.push(
        "(o.order_no LIKE ? OR COALESCE(dt.table_no, '') LIKE ? OR u.full_name LIKE ? OR EXISTS (SELECT 1 FROM receipts r2 WHERE r2.order_id = o.id AND r2.receipt_no LIKE ?))"
      );
      params.push(like, like, like, like);
    }
    const where = conds.length > 0 ? `WHERE ${conds.join(" AND ")}` : "";

    const countRows = await queryRows<RowDataPacket>(
      getPool(),
      `SELECT COUNT(*) AS total
       FROM orders o
       LEFT JOIN dining_tables dt ON dt.id = o.table_id
       JOIN users u ON u.id = o.opened_by
       ${where}`,
      params
    );
    const total = Number(countRows[0]?.total ?? 0);

    const rows = await queryRows<RowDataPacket>(
      getPool(),
      `SELECT o.*, dt.table_no, u.full_name AS opened_by_name,
              COALESCE((SELECT SUM(oi.unit_price * (oi.qty_ordered - oi.qty_cancelled) - oi.discount_amount) FROM order_items oi WHERE oi.order_id = o.id), 0) AS estimated_total,
              COALESCE((SELECT SUM(oi.qty_ordered - oi.qty_cancelled) FROM order_items oi WHERE oi.order_id = o.id), 0) AS total_portions,
              COALESCE((SELECT SUM(f.net_amount) FROM fulfillments f WHERE f.order_id = o.id), 0) AS billed_total,
              COALESCE((SELECT SUM(p.amount_applied) FROM payments p WHERE p.order_id = o.id AND p.status = 'SUCCEEDED'), 0) AS paid_total,
              (SELECT GROUP_CONCAT(DISTINCT p.method ORDER BY p.method SEPARATOR ', ') FROM payments p WHERE p.order_id = o.id AND p.status = 'SUCCEEDED') AS payment_methods,
              COALESCE((SELECT SUM(rf.amount) FROM refunds rf WHERE rf.order_id = o.id AND rf.status IN ('AUTHORIZED', 'PENDING_PAYOUT', 'COMPLETED')), 0) AS refunded_total,
              (SELECT COUNT(DISTINCT je_rev.id)
               FROM journal_lines jl
               JOIN journal_entries je ON je.id = jl.journal_entry_id
               JOIN journal_entries je_rev ON je_rev.reversal_of_id = je.id
               WHERE jl.order_id = o.id) AS reversed_journal_count,
              (SELECT r.id FROM receipts r WHERE r.order_id = o.id LIMIT 1) AS receipt_id,
              (SELECT r.receipt_no FROM receipts r WHERE r.order_id = o.id LIMIT 1) AS receipt_no,
              COALESCE((SELECT r.reprint_count FROM receipts r WHERE r.order_id = o.id LIMIT 1), 0) AS reprint_count
       FROM orders o
       LEFT JOIN dining_tables dt ON dt.id = o.table_id
       JOIN users u ON u.id = o.opened_by
       ${where}
       ORDER BY o.opened_at DESC, o.id DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    res.json({
      data: rows.map((r) => {
        const billed = BigInt(String(r.billed_total ?? "0"));
        const paid = BigInt(String(r.paid_total ?? "0"));
        const refunded = BigInt(String(r.refunded_total ?? "0"));
        const reversedCount = Number(r.reversed_journal_count ?? 0);
        return {
          id: String(r.id),
          order_no: String(r.order_no),
          shift_id: String(r.shift_id),
          table_id: r.table_id ? String(r.table_id) : null,
          table_no: r.table_no ? String(r.table_no) : null,
          service_type: String(r.service_type),
          opened_by_name: String(r.opened_by_name),
          opened_at: String(r.opened_at),
          closed_at: r.closed_at ? String(r.closed_at) : null,
          status: String(r.status),
          payment_status: String(r.payment_status),
          business_date: String(r.business_date),
          total_portions: Number(r.total_portions ?? 0),
          estimated_total: String(r.estimated_total),
          billed_total: billed.toString(),
          paid_total: paid.toString(),
          remaining_bill: (billed > paid ? billed - paid : 0n).toString(),
          payment_methods: r.payment_methods ? String(r.payment_methods) : null,
          refunded_total: refunded.toString(),
          reversed_journal_count: reversedCount,
          has_reversal: refunded > 0n || reversedCount > 0,
          receipt_id: r.receipt_id ? String(r.receipt_id) : null,
          receipt_no: r.receipt_no ? String(r.receipt_no) : null,
          reprint_count: Number(r.reprint_count ?? 0)
        };
      }),
      meta: {
        page,
        limit,
        total,
        total_pages: Math.max(1, Math.ceil(total / limit))
      }
    });
  } catch (err) {
    next(err);
  }
});

ordersRouter.get("/orders/:id", authenticateSession, requirePermission("orders.view"), async (req, res, next) => {
  try {
    const canViewCost = req.user!.permissions.has("inventory.cost_view");
    const detail = await getOrderDetail(getPool(), req.params.id, canViewCost);
    res.json({ data: detail });
  } catch (err) {
    next(err);
  }
});

const createOrderSchema = z.object({
  shift_id: z.string().min(1),
  service_type: z.enum(["DINE_IN", "TAKEAWAY"]).default("DINE_IN"),
  table_id: z.string().nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
  business_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
});

ordersRouter.post("/orders", authenticateSession, requirePermission("orders.create"), async (req, res, next) => {
  try {
    const body = parseBody(createOrderSchema, req.body);
    const out = await runIdempotentTransaction({
      actorScope: `user:${req.user!.id}`,
      operation: "orders.create",
      requestKey: req.header("Idempotency-Key"),
      payload: body,
      work: async (conn) => {
        const order = await createOrder(conn, {
          shiftId: body.shift_id,
          serviceType: body.service_type,
          tableId: body.table_id ?? null,
          notes: body.notes ?? null,
          businessDate: body.business_date,
          actorId: req.user!.id,
          requestId: req.requestId,
          clientIp: req.clientIp
        });
        return {
          statusCode: 201,
          resourceType: "orders",
          resourceId: String(order.id),
          body: { data: { ...order, id: String(order.id), shift_id: String(order.shift_id), table_id: order.table_id ? String(order.table_id) : null } }
        };
      }
    });
    res.status(out.statusCode).json(out.body);
  } catch (err) {
    next(err);
  }
});

const addItemsSchema = z.object({
  items: z
    .array(
      z.object({
        menu_item_id: z.string().min(1),
        qty: z.number().int().positive(),
        discount_amount: z.union([z.string(), z.number()]).optional(),
        approval_id: z.string().nullable().optional(),
        notes: z.string().max(255).nullable().optional()
      })
    )
    .min(1)
});

ordersRouter.post("/orders/:id/items", authenticateSession, requirePermission("orders.create"), async (req, res, next) => {
  try {
    const body = parseBody(addItemsSchema, req.body);
    const out = await runIdempotentTransaction({
      actorScope: `user:${req.user!.id}`,
      operation: `orders.add_items:${req.params.id}`,
      requestKey: req.header("Idempotency-Key"),
      payload: body,
      work: async (conn) => {
        const items = await addOrderItems(conn, {
          orderId: req.params.id,
          items: body.items.map((i) => ({
            menuItemId: i.menu_item_id,
            qty: i.qty,
            discountAmount: i.discount_amount,
            approvalId: i.approval_id ?? null,
            notes: i.notes ?? null
          })),
          actorId: req.user!.id,
          requestId: req.requestId,
          clientIp: req.clientIp
        });
        return {
          statusCode: 201,
          resourceType: "orders",
          resourceId: req.params.id,
          body: { data: items.map((i) => ({ ...i, id: String(i.id), order_id: String(i.order_id), menu_item_id: String(i.menu_item_id) })) }
        };
      }
    });
    res.status(out.statusCode).json(out.body);
  } catch (err) {
    next(err);
  }
});

ordersRouter.post(
  "/orders/:id/send-to-kitchen",
  authenticateSession,
  requirePermission("orders.create"),
  async (req, res, next) => {
    try {
      const out = await runIdempotentTransaction({
        actorScope: `user:${req.user!.id}`,
        operation: `orders.send_to_kitchen:${req.params.id}`,
        requestKey: req.header("Idempotency-Key"),
        payload: { orderId: req.params.id },
        work: async (conn) => {
          const result = await sendOrderToKitchen(conn, {
            orderId: req.params.id,
            actorId: req.user!.id,
            requestId: req.requestId,
            clientIp: req.clientIp
          });
          return {
            statusCode: 201,
            resourceType: "kitchen_tickets",
            resourceId: String(result.ticket.id),
            body: {
              data: {
                ticket: {
                  ...result.ticket,
                  id: String(result.ticket.id),
                  order_id: String(result.ticket.order_id),
                  is_addition: Boolean(result.ticket.is_addition)
                },
                items: result.ticketItems.map((ti) => ({
                  ...ti,
                  id: String(ti.id),
                  ticket_id: String(ti.ticket_id),
                  order_item_id: String(ti.order_item_id)
                }))
              }
            },
            afterCommit: () => notifyAfterCommit("kitchen:update", result.outboxPayload)
          };
        }
      });
      res.status(out.statusCode).json(out.body);
    } catch (err) {
      next(err);
    }
  }
);

const fulfillSchema = z.object({
  items: z
    .array(
      z.object({
        ticket_item_id: z.string().min(1),
        qty: z.number().int().positive()
      })
    )
    .min(1),
  business_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
});

ordersRouter.post(
  "/orders/:id/fulfillments",
  authenticateSession,
  requirePermission("orders.fulfill"),
  async (req, res, next) => {
    try {
      const body = parseBody(fulfillSchema, req.body);
      const canViewJournal = req.user!.permissions.has("journals.view");
      const canViewCost = req.user!.permissions.has("inventory.cost_view");

      const out = await runIdempotentTransaction({
        actorScope: `user:${req.user!.id}`,
        operation: `orders.fulfill:${req.params.id}`,
        requestKey: req.header("Idempotency-Key"),
        payload: body,
        work: async (conn) => {
          const result = await fulfillOrderItems(conn, {
            orderId: req.params.id,
            items: body.items.map((i) => ({ ticketItemId: i.ticket_item_id, qty: i.qty })),
            businessDate: body.business_date,
            actorId: req.user!.id,
            requestId: req.requestId,
            clientIp: req.clientIp
          });
          return {
            statusCode: 201,
            resourceType: "fulfillments",
            resourceId: result.fulfillment_id,
            body: {
              data: {
                fulfillment_id: result.fulfillment_id,
                fulfillment_no: result.fulfillment_no,
                gross_amount: result.gross_amount,
                discount_amount: result.discount_amount,
                net_amount: result.net_amount,
                billed_total: result.billed_total,
                paid_total: result.paid_total,
                remaining_bill: result.remaining_bill,
                ...(canViewCost ? { total_cogs: result.total_cogs } : {}),
                ...(canViewJournal ? { journal_no: result.journal_no, journal_entry_id: result.journal_entry_id } : {})
              }
            },
            afterCommit: () => notifyAfterCommit("kitchen:update", result.outboxPayload)
          };
        }
      });
      res.status(out.statusCode).json(out.body);
    } catch (err) {
      next(err);
    }
  }
);

const cancelItemSchema = z.object({
  order_item_id: z.string().min(1),
  qty: z.number().int().positive(),
  already_cooked: z.boolean().default(false),
  reason: z.string().min(3).max(500),
  approval_id: z.string().min(1),
  evidence_file_id: z.string().nullable().optional(),
  business_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
});

ordersRouter.post(
  "/orders/:id/cancellations",
  authenticateSession,
  requirePermission("orders.cancel"),
  async (req, res, next) => {
    try {
      const body = parseBody(cancelItemSchema, req.body);
      const out = await runIdempotentTransaction({
        actorScope: `user:${req.user!.id}`,
        operation: `orders.cancel:${req.params.id}`,
        requestKey: req.header("Idempotency-Key"),
        payload: body,
        work: async (conn) => {
          const result = await cancelOrderItem(conn, {
            orderId: req.params.id,
            orderItemId: body.order_item_id,
            qty: body.qty,
            alreadyCooked: body.already_cooked,
            reason: body.reason,
            approvalId: body.approval_id,
            evidenceFileId: body.evidence_file_id ?? null,
            businessDate: body.business_date,
            actorId: req.user!.id,
            requestId: req.requestId,
            clientIp: req.clientIp
          });
          return {
            statusCode: 201,
            resourceType: "order_cancellations",
            resourceId: result.cancellation_id,
            body: { data: result },
            afterCommit: () => notifyAfterCommit("kitchen:update", { type: "ORDER_CANCELLED", order_id: req.params.id })
          };
        }
      });
      res.status(out.statusCode).json(out.body);
    } catch (err) {
      next(err);
    }
  }
);

ordersRouter.post(
  "/orders/:id/close",
  authenticateSession,
  requirePermission("orders.close"),
  async (req, res, next) => {
    try {
      const out = await runIdempotentTransaction({
        actorScope: `user:${req.user!.id}`,
        operation: `orders.close:${req.params.id}`,
        requestKey: req.header("Idempotency-Key"),
        payload: { orderId: req.params.id },
        work: async (conn) => {
          const result = await closeOrder(conn, {
            orderId: req.params.id,
            actorId: req.user!.id,
            requestId: req.requestId,
            clientIp: req.clientIp
          });
          return {
            statusCode: 200,
            resourceType: "orders",
            resourceId: req.params.id,
            body: { data: result }
          };
        }
      });
      res.status(out.statusCode).json(out.body);
    } catch (err) {
      next(err);
    }
  }
);
