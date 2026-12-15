import { Router } from "express";
import { RowDataPacket } from "mysql2/promise";
import { z } from "zod";
import { getPool, queryOne, queryRows } from "../../config/db.js";
import { authenticateSession, requirePermission } from "../../middleware/auth.js";
import { parseBody } from "../../utils/validation.js";
import { runIdempotentTransaction } from "../accounting/idempotency.service.js";
import {
  closeShift,
  computeShiftReconciliation,
  countShiftCash,
  openShift
} from "./shifts.service.js";

export const shiftsRouter = Router();

shiftsRouter.get("/shifts", authenticateSession, requirePermission("shifts.view"), async (_req, res, next) => {
  try {
    const rows = await queryRows<RowDataPacket>(
      getPool(),
      `SELECT s.*, r.code AS register_code, r.name AS register_name, u.full_name AS cashier_name
       FROM shifts s
       JOIN registers r ON r.id = s.register_id
       JOIN users u ON u.id = s.cashier_id
       ORDER BY s.opened_at DESC
       LIMIT 100`
    );
    res.json({
      data: rows.map((s) => ({
        ...s,
        id: String(s.id),
        register_id: String(s.register_id),
        cashier_id: String(s.cashier_id),
        opening_cash: String(s.opening_cash),
        expected_cash: s.expected_cash !== null ? String(s.expected_cash) : null,
        counted_cash: s.counted_cash !== null ? String(s.counted_cash) : null,
        variance: s.variance !== null ? String(s.variance) : null,
        variance_approval_id: s.variance_approval_id ? String(s.variance_approval_id) : null
      }))
    });
  } catch (err) {
    next(err);
  }
});

shiftsRouter.get("/shifts/current", authenticateSession, requirePermission("shifts.view"), async (req, res, next) => {
  try {
    const registerId = req.query.register_id ? String(req.query.register_id) : null;
    const pool = getPool();
    const row = registerId
      ? await queryOne<RowDataPacket>(
          pool,
          `SELECT id FROM shifts WHERE register_id = ? AND status IN ('OPEN', 'COUNTED') ORDER BY opened_at DESC LIMIT 1`,
          [registerId]
        )
      : await queryOne<RowDataPacket>(
          pool,
          `SELECT id FROM shifts WHERE status IN ('OPEN', 'COUNTED') ORDER BY (cashier_id = ?) DESC, opened_at DESC LIMIT 1`,
          [req.user!.id]
        );

    if (!row) {
      res.json({ data: null });
      return;
    }

    const recon = await computeShiftReconciliation(pool, String(row.id));
    res.json({ data: recon });
  } catch (err) {
    next(err);
  }
});

const openShiftSchema = z.object({
  register_id: z.string().min(1),
  opening_cash: z.union([z.string(), z.number()]),
  business_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
});

shiftsRouter.post("/shifts/open", authenticateSession, requirePermission("shifts.open"), async (req, res, next) => {
  try {
    const body = parseBody(openShiftSchema, req.body);
    const out = await runIdempotentTransaction({
      actorScope: `user:${req.user!.id}`,
      operation: "shifts.open",
      requestKey: req.header("Idempotency-Key"),
      payload: body,
      work: async (conn) => {
        const shift = await openShift(conn, {
          registerId: body.register_id,
          cashierId: req.user!.id,
          openingCash: body.opening_cash,
          businessDate: body.business_date,
          requestId: req.requestId,
          clientIp: req.clientIp
        });
        return {
          statusCode: 201,
          resourceType: "shifts",
          resourceId: String(shift.id),
          body: {
            data: {
              ...shift,
              id: String(shift.id),
              register_id: String(shift.register_id),
              cashier_id: String(shift.cashier_id),
              opening_cash: String(shift.opening_cash)
            }
          }
        };
      }
    });
    res.status(out.statusCode).json(out.body);
  } catch (err) {
    next(err);
  }
});

const countShiftSchema = z.object({
  counted_cash: z.union([z.string(), z.number()]),
  note: z.string().max(500).optional().nullable()
});

shiftsRouter.post("/shifts/:id/count", authenticateSession, requirePermission("shifts.close"), async (req, res, next) => {
  try {
    const body = parseBody(countShiftSchema, req.body);
    const out = await runIdempotentTransaction({
      actorScope: `user:${req.user!.id}`,
      operation: `shifts.count:${req.params.id}`,
      requestKey: req.header("Idempotency-Key"),
      payload: body,
      work: async (conn) => {
        const recon = await countShiftCash(conn, {
          shiftId: req.params.id,
          countedCash: body.counted_cash,
          note: body.note ?? null,
          actorId: req.user!.id,
          requestId: req.requestId,
          clientIp: req.clientIp
        });
        return {
          statusCode: 200,
          resourceType: "shifts",
          resourceId: req.params.id,
          body: { data: recon }
        };
      }
    });
    res.status(out.statusCode).json(out.body);
  } catch (err) {
    next(err);
  }
});

const closeShiftSchema = z.object({
  handover_note: z.string().max(1000).optional().nullable(),
  allow_open_orders_handover: z.boolean().optional()
});

shiftsRouter.post("/shifts/:id/close", authenticateSession, requirePermission("shifts.close"), async (req, res, next) => {
  try {
    const body = parseBody(closeShiftSchema, req.body);
    const out = await runIdempotentTransaction({
      actorScope: `user:${req.user!.id}`,
      operation: `shifts.close:${req.params.id}`,
      requestKey: req.header("Idempotency-Key"),
      payload: body,
      work: async (conn) => {
        const data = await closeShift(conn, {
          shiftId: req.params.id,
          handoverNote: body.handover_note ?? null,
          allowOpenOrdersHandover: body.allow_open_orders_handover ?? false,
          actorId: req.user!.id,
          requestId: req.requestId,
          clientIp: req.clientIp
        });
        return {
          statusCode: 200,
          resourceType: "shifts",
          resourceId: req.params.id,
          body: { data }
        };
      }
    });
    res.status(out.statusCode).json(out.body);
  } catch (err) {
    next(err);
  }
});

shiftsRouter.get("/shifts/:id/reconciliation", authenticateSession, requirePermission("shifts.view"), async (req, res, next) => {
  try {
    const data = await computeShiftReconciliation(getPool(), req.params.id);
    res.json({ data });
  } catch (err) {
    next(err);
  }
});
