import { Router } from "express";
import { RowDataPacket } from "mysql2/promise";
import { execSql, getPool, queryOne, queryRows, withTransaction } from "../../config/db.js";
import { authenticateSession, requirePermission } from "../../middleware/auth.js";
import { notFound } from "../../utils/errors.js";
import { runIdempotentTransaction } from "../accounting/idempotency.service.js";
import { domainEvents, notifyAfterCommit, writeAuditLog } from "../audit/audit.service.js";
import { updateKitchenTicketStatus } from "../orders/orders.service.js";

export const kitchenRouter = Router();

kitchenRouter.get(
  "/kitchen/tickets",
  authenticateSession,
  requirePermission("kitchen.view"),
  async (req, res, next) => {
    try {
      const includeServed = req.query.include_served === "true";
      const pool = getPool();
      const tickets = await queryRows<RowDataPacket>(
        pool,
        `SELECT kt.*, o.order_no, o.service_type, o.notes AS order_notes, dt.table_no, u.full_name AS kitchen_user_name
         FROM kitchen_tickets kt
         JOIN orders o ON o.id = kt.order_id
         LEFT JOIN dining_tables dt ON dt.id = o.table_id
         LEFT JOIN users u ON u.id = kt.kitchen_user_id
         ${includeServed ? "" : "WHERE kt.status IN ('QUEUED', 'IN_PROGRESS', 'READY')"}
         ORDER BY kt.sent_at ASC, kt.id ASC
         LIMIT 100`
      );

      const tIds = tickets.map((t) => t.id);
      const itemsByTicket = new Map<string, any[]>();
      if (tIds.length > 0) {
        const ph = tIds.map(() => "?").join(",");
        const items = await queryRows<RowDataPacket>(
          pool,
          `SELECT kti.*, oi.name_snapshot, oi.notes
           FROM kitchen_ticket_items kti
           JOIN order_items oi ON oi.id = kti.order_item_id
           WHERE kti.ticket_id IN (${ph})
           ORDER BY kti.id ASC`,
          tIds
        );
        for (const it of items) {
          const tid = String(it.ticket_id);
          if (!itemsByTicket.has(tid)) itemsByTicket.set(tid, []);
          itemsByTicket.get(tid)!.push({
            id: String(it.id),
            order_item_id: String(it.order_item_id),
            name_snapshot: String(it.name_snapshot),
            notes: it.notes ? String(it.notes) : null,
            qty: Number(it.qty),
            qty_ready: Number(it.qty_ready),
            qty_served: Number(it.qty_served),
            qty_cancelled: Number(it.qty_cancelled),
            status: String(it.status)
          });
        }
      }

      res.json({
        data: tickets.map((t) => ({
          id: String(t.id),
          ticket_no: String(t.ticket_no),
          order_id: String(t.order_id),
          order_no: String(t.order_no),
          service_type: String(t.service_type),
          table_no: t.table_no ? String(t.table_no) : null,
          order_notes: t.order_notes ? String(t.order_notes) : null,
          is_addition: Boolean(t.is_addition),
          reprint_count: Number(t.reprint_count),
          sent_at: String(t.sent_at),
          started_at: t.started_at ? String(t.started_at) : null,
          ready_at: t.ready_at ? String(t.ready_at) : null,
          status: String(t.status),
          kitchen_user_name: t.kitchen_user_name ? String(t.kitchen_user_name) : null,
          items: itemsByTicket.get(String(t.id)) ?? []
        }))
      });
    } catch (err) {
      next(err);
    }
  }
);

// Real-time Server-Sent Events stream with heartbeat for Kitchen Display (Section 2)
kitchenRouter.get(
  "/kitchen/stream",
  authenticateSession,
  requirePermission("kitchen.view"),
  (req, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, ts: new Date().toISOString() })}\n\n`);

    const onUpdate = (payload: Record<string, unknown>) => {
      res.write(`event: kitchen\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    domainEvents.on("kitchen:update", onUpdate);
    const heartbeat = setInterval(() => {
      res.write(`: heartbeat\n\n`);
    }, 15_000);

    req.on("close", () => {
      clearInterval(heartbeat);
      domainEvents.off("kitchen:update", onUpdate);
    });
  }
);

kitchenRouter.post(
  "/kitchen/tickets/:id/start",
  authenticateSession,
  requirePermission("kitchen.update"),
  async (req, res, next) => {
    try {
      const out = await runIdempotentTransaction({
        actorScope: `user:${req.user!.id}`,
        operation: `kitchen.start:${req.params.id}`,
        requestKey: req.header("Idempotency-Key"),
        payload: { ticketId: req.params.id, status: "IN_PROGRESS" },
        work: async (conn) => {
          const result = await updateKitchenTicketStatus(conn, {
            ticketId: req.params.id,
            targetStatus: "IN_PROGRESS",
            actorId: req.user!.id,
            requestId: req.requestId,
            clientIp: req.clientIp
          });
          return {
            statusCode: 200,
            resourceType: "kitchen_tickets",
            resourceId: req.params.id,
            body: { data: { ...result.ticket, id: String(result.ticket.id), order_id: String(result.ticket.order_id) } },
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

kitchenRouter.post(
  "/kitchen/tickets/:id/ready",
  authenticateSession,
  requirePermission("kitchen.update"),
  async (req, res, next) => {
    try {
      const out = await runIdempotentTransaction({
        actorScope: `user:${req.user!.id}`,
        operation: `kitchen.ready:${req.params.id}`,
        requestKey: req.header("Idempotency-Key"),
        payload: { ticketId: req.params.id, status: "READY" },
        work: async (conn) => {
          const result = await updateKitchenTicketStatus(conn, {
            ticketId: req.params.id,
            targetStatus: "READY",
            actorId: req.user!.id,
            requestId: req.requestId,
            clientIp: req.clientIp
          });
          return {
            statusCode: 200,
            resourceType: "kitchen_tickets",
            resourceId: req.params.id,
            body: { data: { ...result.ticket, id: String(result.ticket.id), order_id: String(result.ticket.order_id) } },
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

kitchenRouter.post(
  "/kitchen/tickets/:id/reprint",
  authenticateSession,
  requirePermission("kitchen.view"),
  async (req, res, next) => {
    try {
      const updated = await withTransaction(async (conn) => {
        const ticket = await queryOne<RowDataPacket>(conn, `SELECT * FROM kitchen_tickets WHERE id = ? FOR UPDATE`, [
          req.params.id
        ]);
        if (!ticket) throw notFound("Tiket dapur tidak ditemukan");
        await execSql(
          conn,
          `UPDATE kitchen_tickets SET reprint_count = reprint_count + 1, row_version = row_version + 1 WHERE id = ?`,
          [ticket.id]
        );
        await writeAuditLog(conn, {
          actorId: req.user!.id,
          action: "KITCHEN_TICKET_REPRINTED",
          entityType: "kitchen_tickets",
          entityId: String(ticket.id),
          requestId: req.requestId,
          after: { reprintCount: Number(ticket.reprint_count) + 1 },
          clientIp: req.clientIp
        });
        return queryOne<RowDataPacket>(conn, `SELECT * FROM kitchen_tickets WHERE id = ?`, [ticket.id]);
      });
      res.json({
        data: {
          ...updated,
          id: String(updated!.id),
          order_id: String(updated!.order_id),
          is_copy: true,
          reprint_count: Number(updated!.reprint_count)
        }
      });
    } catch (err) {
      next(err);
    }
  }
);
