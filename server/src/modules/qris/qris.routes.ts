import { Router } from "express";
import { RowDataPacket } from "mysql2/promise";
import { z } from "zod";
import { execSql, getPool, queryOne, queryRows, withTransaction } from "../../config/db.js";
import { authenticateSession, requirePermission } from "../../middleware/auth.js";
import { dec, idrStr } from "../../utils/decimal.js";
import { conflict, notFound } from "../../utils/errors.js";
import { parseBody } from "../../utils/validation.js";
import { resolveMappedAccountId } from "../accounting/accounting.service.js";
import { runIdempotentTransaction } from "../accounting/idempotency.service.js";
import { writeAuditLog } from "../audit/audit.service.js";
import {
  createQrisSettlement,
  listOutstandingQrisPayments,
  postQrisSettlement
} from "./qris.service.js";

export const qrisRouter = Router();

qrisRouter.get(
  "/qris/outstanding",
  authenticateSession,
  requirePermission("payments.view"),
  async (req, res, next) => {
    try {
      const asOf = req.query.as_of ? String(req.query.as_of) : undefined;
      const all = await listOutstandingQrisPayments(getPool(), asOf);
      const onlyOpen = req.query.include_settled !== "true";
      res.json({
        data: onlyOpen ? all.filter((x) => BigInt(x.outstanding_amount) > 0n) : all
      });
    } catch (err) {
      next(err);
    }
  }
);

qrisRouter.get(
  "/qris/settlements",
  authenticateSession,
  requirePermission("payments.view"),
  async (_req, res, next) => {
    try {
      const rows = await queryRows<RowDataPacket>(
        getPool(),
        `SELECT qs.*, a.code AS bank_account_code, a.name AS bank_account_name, u.full_name AS verified_by_name
         FROM qris_settlements qs
         JOIN accounts a ON a.id = qs.bank_account_id
         LEFT JOIN users u ON u.id = qs.verified_by
         ORDER BY qs.business_date DESC, qs.id DESC
         LIMIT 100`
      );
      res.json({
        data: rows.map((r) => ({
          ...r,
          id: String(r.id),
          bank_account_id: String(r.bank_account_id),
          gross_amount: String(r.gross_amount),
          fee_amount: String(r.fee_amount),
          net_amount: String(r.net_amount)
        }))
      });
    } catch (err) {
      next(err);
    }
  }
);

const createSettlementSchema = z.object({
  provider: z.string().min(2).max(40).default("simulated"),
  settlement_ref: z.string().min(2).max(191),
  bank_account_id: z.string().optional(),
  bank_reference: z.string().min(2).max(191),
  business_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  post_immediately: z.boolean().default(false),
  items: z
    .array(
      z.object({
        payment_id: z.string().min(1),
        allocated_gross: z.union([z.string(), z.number()]),
        allocated_fee: z.union([z.string(), z.number()]).default(0)
      })
    )
    .min(1)
});

qrisRouter.post(
  "/qris/settlements",
  authenticateSession,
  requirePermission("qris.settle"),
  async (req, res, next) => {
    try {
      const body = parseBody(createSettlementSchema, req.body);
      const out = await runIdempotentTransaction({
        actorScope: `user:${req.user!.id}`,
        operation: "qris.settlements.create",
        requestKey: req.header("Idempotency-Key"),
        payload: body,
        work: async (conn) => {
          const data = await createQrisSettlement(conn, {
            provider: body.provider,
            settlementRef: body.settlement_ref,
            bankAccountId: body.bank_account_id,
            bankReference: body.bank_reference,
            businessDate: body.business_date,
            postImmediately: body.post_immediately,
            items: body.items.map((i) => ({
              paymentId: i.payment_id,
              allocatedGross: i.allocated_gross,
              allocatedFee: i.allocated_fee
            })),
            actorId: req.user!.id,
            requestId: req.requestId,
            clientIp: req.clientIp
          });
          return {
            statusCode: 201,
            resourceType: "qris_settlements",
            resourceId: data.settlement_id,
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

qrisRouter.post(
  "/qris/settlements/:id/post",
  authenticateSession,
  requirePermission("qris.settle"),
  async (req, res, next) => {
    try {
      const out = await runIdempotentTransaction({
        actorScope: `user:${req.user!.id}`,
        operation: `qris.settlements.post:${req.params.id}`,
        requestKey: req.header("Idempotency-Key"),
        payload: { id: req.params.id },
        work: async (conn) => {
          const data = await postQrisSettlement(conn, {
            settlementId: req.params.id,
            actorId: req.user!.id,
            requestId: req.requestId,
            clientIp: req.clientIp
          });
          return {
            statusCode: 200,
            resourceType: "qris_settlements",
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

// --- BANK STATEMENTS & MATCHING ---
const importBankSchema = z.object({
  bank_account_id: z.string().optional(),
  import_batch: z.string().min(2).max(64),
  lines: z
    .array(
      z.object({
        external_ref: z.string().min(2).max(191),
        value_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        amount_signed: z.union([z.string(), z.number()]),
        description: z.string().min(2).max(500)
      })
    )
    .min(1)
});

qrisRouter.post(
  "/bank-statements/import",
  authenticateSession,
  requirePermission("bank.reconcile"),
  async (req, res, next) => {
    try {
      const body = parseBody(importBankSchema, req.body);
      const inserted = await withTransaction(async (conn) => {
        const bankAccId = body.bank_account_id ?? (await resolveMappedAccountId(conn, "BANK"));
        const ids: string[] = [];
        for (const l of body.lines) {
          const resIns = await execSql(
            conn,
            `INSERT INTO bank_statement_lines
              (bank_account_id, external_ref, value_date, amount_signed, description, import_batch, matched_status)
             VALUES (?, ?, ?, ?, ?, ?, 'UNMATCHED')`,
            [bankAccId, l.external_ref.trim(), l.value_date, idrStr(l.amount_signed), l.description.trim(), body.import_batch.trim()]
          );
          ids.push(String(resIns.insertId));
        }
        await writeAuditLog(conn, {
          actorId: req.user!.id,
          action: "BANK_STATEMENTS_IMPORTED",
          entityType: "bank_statement_lines",
          requestId: req.requestId,
          after: { batch: body.import_batch, count: ids.length },
          clientIp: req.clientIp
        });
        return ids;
      });
      res.status(201).json({ data: { imported_ids: inserted, count: inserted.length } });
    } catch (err) {
      next(err);
    }
  }
);

qrisRouter.get(
  "/bank-statements",
  authenticateSession,
  requirePermission("bank.reconcile"),
  async (_req, res, next) => {
    try {
      const rows = await queryRows<RowDataPacket>(
        getPool(),
        `SELECT bsl.*, COALESCE((SELECT SUM(bm.matched_amount) FROM bank_matches bm WHERE bm.statement_line_id = bsl.id), 0) AS matched_total
         FROM bank_statement_lines bsl
         ORDER BY bsl.value_date DESC, bsl.id DESC
         LIMIT 200`
      );
      res.json({
        data: rows.map((r) => ({
          ...r,
          id: String(r.id),
          bank_account_id: String(r.bank_account_id),
          amount_signed: String(r.amount_signed),
          matched_total: String(r.matched_total)
        }))
      });
    } catch (err) {
      next(err);
    }
  }
);

const bankMatchSchema = z.object({
  statement_line_id: z.string().min(1),
  journal_line_id: z.string().min(1),
  matched_amount: z.union([z.string(), z.number()])
});

qrisRouter.post(
  "/bank-matches",
  authenticateSession,
  requirePermission("bank.reconcile"),
  async (req, res, next) => {
    try {
      const body = parseBody(bankMatchSchema, req.body);
      const matchId = await withTransaction(async (conn) => {
        const stmt = await queryOne<RowDataPacket>(
          conn,
          `SELECT * FROM bank_statement_lines WHERE id = ? FOR UPDATE`,
          [body.statement_line_id]
        );
        if (!stmt) throw notFound("Baris mutasi bank tidak ditemukan");
        const jl = await queryOne<RowDataPacket>(
          conn,
          `SELECT jl.* FROM journal_lines jl JOIN journal_entries je ON je.id = jl.journal_entry_id WHERE jl.id = ? AND je.status = 'POSTED'`,
          [body.journal_line_id]
        );
        if (!jl || String(jl.account_id) !== String(stmt.bank_account_id)) {
          throw conflict("Baris jurnal tidak cocok dengan rekening bank mutasi ini", "BANK_MATCH_ACCOUNT_MISMATCH");
        }

        const matchedAmt = dec(body.matched_amount);
        const alreadyRow = await queryOne<RowDataPacket>(
          conn,
          `SELECT COALESCE(SUM(matched_amount), 0) AS tot FROM bank_matches WHERE statement_line_id = ?`,
          [stmt.id]
        );
        const absStmt = dec(stmt.amount_signed).abs();
        const newMatched = dec(alreadyRow!.tot).plus(matchedAmt);
        if (newMatched.gt(absStmt)) {
          throw conflict("Jumlah pencocokan melebihi nominal mutasi bank", "BANK_MATCH_OVERALLOCATED");
        }

        const ins = await execSql(
          conn,
          `INSERT INTO bank_matches (statement_line_id, journal_line_id, matched_amount, matched_by)
           VALUES (?, ?, ?, ?)`,
          [stmt.id, jl.id, idrStr(matchedAmt), req.user!.id]
        );
        const newStatus = newMatched.equals(absStmt) ? "MATCHED" : "PARTIALLY_MATCHED";
        await execSql(
          conn,
          `UPDATE bank_statement_lines SET matched_status = ?, row_version = row_version + 1 WHERE id = ?`,
          [newStatus, stmt.id]
        );
        return String(ins.insertId);
      });
      res.status(201).json({ data: { id: matchId } });
    } catch (err) {
      next(err);
    }
  }
);
