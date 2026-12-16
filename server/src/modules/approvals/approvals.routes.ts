import { Router } from "express";
import { RowDataPacket } from "mysql2/promise";
import { z } from "zod";
import { getPool, queryRows, withTransaction } from "../../config/db.js";
import { authenticateSession, requirePermission } from "../../middleware/auth.js";
import { parseBody } from "../../utils/validation.js";
import { createApprovalRequest, decideApproval } from "./approvals.service.js";

export const approvalsRouter = Router();

approvalsRouter.get(
  "/approvals",
  authenticateSession,
  requirePermission("approvals.view"),
  async (req, res, next) => {
    try {
      const status = req.query.status ? String(req.query.status) : null;
      const entityType = req.query.entity_type ? String(req.query.entity_type) : null;
      const entityId = req.query.entity_id ? String(req.query.entity_id) : null;
      const conds: string[] = [];
      const params: unknown[] = [];
      if (status) {
        conds.push("a.status = ?");
        params.push(status);
      }
      if (entityType) {
        conds.push("a.entity_type = ?");
        params.push(entityType);
      }
      if (entityId) {
        conds.push("a.entity_id = ?");
        params.push(entityId);
      }
      const cond = conds.length > 0 ? `WHERE ${conds.join(" AND ")}` : "";
      const rows = await queryRows<RowDataPacket>(
        getPool(),
        `SELECT a.*, req_u.full_name AS requested_by_name, dec_u.full_name AS decided_by_name
         FROM approvals a
         JOIN users req_u ON req_u.id = a.requested_by
         LEFT JOIN users dec_u ON dec_u.id = a.decided_by
         ${cond}
         ORDER BY a.created_at DESC
         LIMIT 150`,
        params
      );
      res.json({
        data: rows.map((r) => ({
          ...r,
          id: String(r.id),
          entity_id: String(r.entity_id),
          amount: String(r.amount),
          requested_by: String(r.requested_by),
          decided_by: r.decided_by ? String(r.decided_by) : null
        }))
      });
    } catch (err) {
      next(err);
    }
  }
);

const createApprovalSchema = z.object({
  action_type: z.string().min(2).max(64),
  entity_type: z.string().min(2).max(64),
  entity_id: z.string().min(1),
  entity_version: z.number().int().positive().default(1),
  payload: z.unknown(),
  amount: z.union([z.string(), z.number()]).default(0),
  reason: z.string().min(3).max(500)
});

approvalsRouter.post(
  "/approvals",
  authenticateSession,
  async (req, res, next) => {
    try {
      const body = parseBody(createApprovalSchema, req.body);
      const data = await withTransaction(async (conn) =>
        createApprovalRequest(conn, {
          actionType: body.action_type,
          entityType: body.entity_type,
          entityId: body.entity_id,
          entityVersion: body.entity_version,
          payload: body.payload,
          amount: body.amount,
          requestedBy: req.user!.id,
          reason: body.reason,
          requestId: req.requestId,
          clientIp: req.clientIp
        })
      );
      res.status(201).json({ data });
    } catch (err) {
      next(err);
    }
  }
);

const decideSchema = z.object({
  decision_note: z.string().max(500).nullable().optional()
});

approvalsRouter.post(
  "/approvals/:id/approve",
  authenticateSession,
  requirePermission("approvals.decide"),
  async (req, res, next) => {
    try {
      const body = parseBody(decideSchema, req.body ?? {});
      const data = await withTransaction(async (conn) =>
        decideApproval(conn, {
          approvalId: req.params.id,
          decidedBy: req.user!.id,
          decision: "APPROVED",
          decisionNote: body.decision_note ?? null,
          requestId: req.requestId,
          clientIp: req.clientIp
        })
      );
      res.json({ data: { ...data, id: String(data.id), entity_id: String(data.entity_id), amount: String(data.amount) } });
    } catch (err) {
      next(err);
    }
  }
);

approvalsRouter.post(
  "/approvals/:id/reject",
  authenticateSession,
  requirePermission("approvals.decide"),
  async (req, res, next) => {
    try {
      const body = parseBody(decideSchema, req.body ?? {});
      const data = await withTransaction(async (conn) =>
        decideApproval(conn, {
          approvalId: req.params.id,
          decidedBy: req.user!.id,
          decision: "REJECTED",
          decisionNote: body.decision_note ?? null,
          requestId: req.requestId,
          clientIp: req.clientIp
        })
      );
      res.json({ data: { ...data, id: String(data.id), entity_id: String(data.entity_id), amount: String(data.amount) } });
    } catch (err) {
      next(err);
    }
  }
);

approvalsRouter.get(
  "/audit-logs",
  authenticateSession,
  requirePermission("audit.view"),
  async (req, res, next) => {
    try {
      const entityType = req.query.entity_type ? String(req.query.entity_type) : null;
      const entityId = req.query.entity_id ? String(req.query.entity_id) : null;
      const conds: string[] = [];
      const params: unknown[] = [];
      if (entityType) {
        conds.push("al.entity_type = ?");
        params.push(entityType);
      }
      if (entityId) {
        conds.push("al.entity_id = ?");
        params.push(entityId);
      }
      const where = conds.length > 0 ? `WHERE ${conds.join(" AND ")}` : "";
      const rows = await queryRows<RowDataPacket>(
        getPool(),
        `SELECT al.*, u.username, u.full_name
         FROM audit_logs al
         LEFT JOIN users u ON u.id = al.actor_id
         ${where}
         ORDER BY al.occurred_at DESC, al.id DESC
         LIMIT 250`,
        params
      );
      res.json({
        data: rows.map((r) => ({
          ...r,
          id: String(r.id),
          actor_id: r.actor_id ? String(r.actor_id) : null,
          entity_id: r.entity_id ? String(r.entity_id) : null
        }))
      });
    } catch (err) {
      next(err);
    }
  }
);
