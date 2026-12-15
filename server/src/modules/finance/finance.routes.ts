import { Router } from "express";
import { RowDataPacket } from "mysql2/promise";
import { z } from "zod";
import { execSql, getPool, queryOne, queryRows, withTransaction } from "../../config/db.js";
import { authenticateSession, requirePermission } from "../../middleware/auth.js";
import { dec, idrStr } from "../../utils/decimal.js";
import { conflict, notFound } from "../../utils/errors.js";
import { businessDateJakarta, nowUtcSql } from "../../utils/time.js";
import { parseBody } from "../../utils/validation.js";
import { reverseJournalEntry } from "../accounting/accounting.service.js";
import { runIdempotentTransaction } from "../accounting/idempotency.service.js";
import { consumeVerifiedApproval } from "../approvals/approvals.service.js";
import { writeAuditLog } from "../audit/audit.service.js";
import { createExpense, createPayablePayment, postExpense } from "../expenses/expenses.service.js";
import { createPurchase, postPurchase } from "../purchases/purchases.service.js";
import {
  createAndPostTreasuryTransaction,
  createManualAdjustment,
  postManualAdjustment
} from "../treasury/treasury.service.js";

export const financeRouter = Router();

// --- PURCHASES ---
financeRouter.get("/purchases", authenticateSession, requirePermission("purchases.view"), async (_req, res, next) => {
  try {
    const pool = getPool();
    const rows = await queryRows<RowDataPacket>(
      pool,
      `SELECT p.*, s.code AS supplier_code, s.name AS supplier_name, u.full_name AS created_by_name,
              COALESCE((SELECT SUM(pp.amount) FROM payable_payments pp WHERE pp.purchase_id = p.id AND pp.status = 'POSTED'), 0) AS subsequent_paid
       FROM purchases p
       JOIN suppliers s ON s.id = p.supplier_id
       JOIN users u ON u.id = p.created_by
       ORDER BY p.business_date DESC, p.id DESC
       LIMIT 150`
    );
    res.json({
      data: rows.map((r) => {
        const total = dec(r.total_amount);
        const paidInit = dec(r.paid_at_posting);
        const paidSub = dec(r.subsequent_paid);
        const rem = total.minus(paidInit).minus(paidSub);
        return {
          ...r,
          id: String(r.id),
          supplier_id: String(r.supplier_id),
          subtotal: String(r.subtotal),
          discount_amount: String(r.discount_amount),
          additional_cost: String(r.additional_cost),
          total_amount: String(r.total_amount),
          paid_at_posting: String(r.paid_at_posting),
          subsequent_paid: idrStr(paidSub),
          total_paid: idrStr(paidInit.plus(paidSub)),
          remaining_payable: idrStr(rem)
        };
      })
    });
  } catch (err) {
    next(err);
  }
});

financeRouter.get("/purchases/:id", authenticateSession, requirePermission("purchases.view"), async (req, res, next) => {
  try {
    const pool = getPool();
    const header = await queryOne<RowDataPacket>(
      pool,
      `SELECT p.*, s.name AS supplier_name, s.code AS supplier_code
       FROM purchases p JOIN suppliers s ON s.id = p.supplier_id WHERE p.id = ?`,
      [req.params.id]
    );
    if (!header) throw notFound("Pembelian tidak ditemukan");
    const items = await queryRows<RowDataPacket>(
      pool,
      `SELECT pi.*, i.sku, i.name AS ingredient_name, u.code AS unit_code
       FROM purchase_items pi
       JOIN ingredients i ON i.id = pi.ingredient_id
       JOIN units u ON u.id = pi.unit_id
       WHERE pi.purchase_id = ? ORDER BY pi.line_no ASC`,
      [header.id]
    );
    const payments = await queryRows<RowDataPacket>(
      pool,
      `SELECT * FROM payable_payments WHERE purchase_id = ? ORDER BY paid_at ASC`,
      [header.id]
    );
    res.json({
      data: {
        ...header,
        id: String(header.id),
        items: items.map((it) => ({ ...it, id: String(it.id), ingredient_id: String(it.ingredient_id) })),
        payable_payments: payments.map((pp) => ({ ...pp, id: String(pp.id), amount: String(pp.amount) }))
      }
    });
  } catch (err) {
    next(err);
  }
});

const createPurchaseSchema = z.object({
  supplier_id: z.string().min(1),
  supplier_invoice_no: z.string().min(2).max(64),
  business_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  discount_amount: z.union([z.string(), z.number()]).default(0),
  additional_cost: z.union([z.string(), z.number()]).default(0),
  paid_at_posting: z.union([z.string(), z.number()]).default(0),
  payment_account_id: z.string().nullable().optional(),
  shift_id: z.string().nullable().optional(),
  invoice_file_id: z.string().nullable().optional(),
  discrepancy_note: z.string().max(500).nullable().optional(),
  post_immediately: z.boolean().default(true),
  items: z
    .array(
      z.object({
        ingredient_id: z.string().min(1),
        unit_id: z.string().min(1),
        qty_bought: z.union([z.string(), z.number()]),
        unit_price: z.union([z.string(), z.number()]),
        line_discount: z.union([z.string(), z.number()]).default(0)
      })
    )
    .min(1)
});

financeRouter.post(
  "/purchases",
  authenticateSession,
  requirePermission("purchases.create"),
  async (req, res, next) => {
    try {
      const body = parseBody(createPurchaseSchema, req.body);
      if (body.post_immediately && !req.user!.permissions.has("purchases.post")) {
        body.post_immediately = false;
      }
      const out = await runIdempotentTransaction({
        actorScope: `user:${req.user!.id}`,
        operation: "purchases.create",
        requestKey: req.header("Idempotency-Key"),
        payload: body,
        work: async (conn) => {
          const data = await createPurchase(conn, {
            supplierId: body.supplier_id,
            supplierInvoiceNo: body.supplier_invoice_no,
            businessDate: body.business_date,
            dueDate: body.due_date,
            discountAmount: body.discount_amount,
            additionalCost: body.additional_cost,
            paidAtPosting: body.paid_at_posting,
            paymentAccountId: body.payment_account_id ?? null,
            shiftId: body.shift_id ?? null,
            invoiceFileId: body.invoice_file_id ?? null,
            discrepancyNote: body.discrepancy_note ?? null,
            postImmediately: body.post_immediately,
            items: body.items.map((i) => ({
              ingredientId: i.ingredient_id,
              unitId: i.unit_id,
              qtyBought: i.qty_bought,
              unitPrice: i.unit_price,
              lineDiscount: i.line_discount
            })),
            actorId: req.user!.id,
            requestId: req.requestId,
            clientIp: req.clientIp
          });
          return {
            statusCode: 201,
            resourceType: "purchases",
            resourceId: data.purchase_id,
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

financeRouter.post(
  "/purchases/:id/post",
  authenticateSession,
  requirePermission("purchases.post"),
  async (req, res, next) => {
    try {
      const out = await runIdempotentTransaction({
        actorScope: `user:${req.user!.id}`,
        operation: `purchases.post:${req.params.id}`,
        requestKey: req.header("Idempotency-Key"),
        payload: { id: req.params.id },
        work: async (conn) => {
          const data = await postPurchase(conn, {
            purchaseId: req.params.id,
            actorId: req.user!.id,
            requestId: req.requestId,
            clientIp: req.clientIp
          });
          return {
            statusCode: 200,
            resourceType: "purchases",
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

// --- EXPENSES ---
financeRouter.get("/expenses", authenticateSession, requirePermission("expenses.view"), async (_req, res, next) => {
  try {
    const rows = await queryRows<RowDataPacket>(
      getPool(),
      `SELECT e.*, a.code AS account_code, a.name AS account_name, u.full_name AS created_by_name,
              COALESCE((SELECT SUM(pp.amount) FROM payable_payments pp WHERE pp.expense_id = e.id AND pp.status = 'POSTED'), 0) AS subsequent_paid
       FROM expenses e
       JOIN accounts a ON a.id = e.expense_account_id
       JOIN users u ON u.id = e.created_by
       ORDER BY e.business_date DESC, e.id DESC
       LIMIT 150`
    );
    res.json({
      data: rows.map((r) => {
        const total = dec(r.total_amount);
        const paidInit = dec(r.paid_at_posting);
        const paidSub = dec(r.subsequent_paid);
        return {
          ...r,
          id: String(r.id),
          expense_account_id: String(r.expense_account_id),
          total_amount: String(r.total_amount),
          paid_at_posting: String(r.paid_at_posting),
          subsequent_paid: idrStr(paidSub),
          total_paid: idrStr(paidInit.plus(paidSub)),
          remaining_payable: idrStr(total.minus(paidInit).minus(paidSub))
        };
      })
    });
  } catch (err) {
    next(err);
  }
});

const createExpenseSchema = z.object({
  expense_account_id: z.string().min(1),
  payee: z.string().min(2).max(150),
  description: z.string().min(2).max(500),
  business_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  benefit_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  benefit_until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  total_amount: z.union([z.string(), z.number()]),
  paid_at_posting: z.union([z.string(), z.number()]).default(0),
  payment_account_id: z.string().nullable().optional(),
  shift_id: z.string().nullable().optional(),
  evidence_file_id: z.string().nullable().optional(),
  approval_id: z.string().nullable().optional(),
  post_immediately: z.boolean().default(true)
});

financeRouter.post(
  "/expenses",
  authenticateSession,
  requirePermission("expenses.create"),
  async (req, res, next) => {
    try {
      const body = parseBody(createExpenseSchema, req.body);
      const out = await runIdempotentTransaction({
        actorScope: `user:${req.user!.id}`,
        operation: "expenses.create",
        requestKey: req.header("Idempotency-Key"),
        payload: body,
        work: async (conn) => {
          const data = await createExpense(conn, {
            expenseAccountId: body.expense_account_id,
            payee: body.payee,
            description: body.description,
            businessDate: body.business_date,
            benefitFrom: body.benefit_from,
            benefitUntil: body.benefit_until,
            dueDate: body.due_date,
            totalAmount: body.total_amount,
            paidAtPosting: body.paid_at_posting,
            paymentAccountId: body.payment_account_id ?? null,
            shiftId: body.shift_id ?? null,
            evidenceFileId: body.evidence_file_id ?? null,
            approvalId: body.approval_id ?? null,
            postImmediately: body.post_immediately,
            actorId: req.user!.id,
            requestId: req.requestId,
            clientIp: req.clientIp
          });
          return {
            statusCode: 201,
            resourceType: "expenses",
            resourceId: data.expense_id,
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

financeRouter.post(
  "/expenses/:id/post",
  authenticateSession,
  requirePermission("expenses.create"),
  async (req, res, next) => {
    try {
      const out = await runIdempotentTransaction({
        actorScope: `user:${req.user!.id}`,
        operation: `expenses.post:${req.params.id}`,
        requestKey: req.header("Idempotency-Key"),
        payload: { id: req.params.id },
        work: async (conn) => {
          const data = await postExpense(conn, {
            expenseId: req.params.id,
            actorId: req.user!.id,
            requestId: req.requestId,
            clientIp: req.clientIp
          });
          return {
            statusCode: 200,
            resourceType: "expenses",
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

// --- PAYABLE PAYMENTS ---
const payablePaymentSchema = z.object({
  purchase_id: z.string().nullable().optional(),
  expense_id: z.string().nullable().optional(),
  amount: z.union([z.string(), z.number()]),
  payment_account_id: z.string().min(1),
  shift_id: z.string().nullable().optional(),
  business_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  evidence_file_id: z.string().nullable().optional(),
  approval_id: z.string().nullable().optional()
});

financeRouter.post(
  "/payable-payments",
  authenticateSession,
  requirePermission("payables.pay"),
  async (req, res, next) => {
    try {
      const body = parseBody(payablePaymentSchema, req.body);
      const out = await runIdempotentTransaction({
        actorScope: `user:${req.user!.id}`,
        operation: "payable_payments.create",
        requestKey: req.header("Idempotency-Key"),
        payload: body,
        work: async (conn) => {
          const data = await createPayablePayment(conn, {
            purchaseId: body.purchase_id ?? null,
            expenseId: body.expense_id ?? null,
            amount: body.amount,
            paymentAccountId: body.payment_account_id,
            shiftId: body.shift_id ?? null,
            businessDate: body.business_date,
            evidenceFileId: body.evidence_file_id ?? null,
            approvalId: body.approval_id ?? null,
            actorId: req.user!.id,
            requestId: req.requestId,
            clientIp: req.clientIp
          });
          return {
            statusCode: 201,
            resourceType: "payable_payments",
            resourceId: data.payable_payment_id,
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

// --- TREASURY TRANSACTIONS ---
financeRouter.get(
  "/treasury-transactions",
  authenticateSession,
  requirePermission("journals.view"),
  async (_req, res, next) => {
    try {
      const rows = await queryRows<RowDataPacket>(
        getPool(),
        `SELECT tt.*, sa.code AS source_code, sa.name AS source_name,
                da.code AS dest_code, da.name AS dest_name, u.full_name AS created_by_name
         FROM treasury_transactions tt
         LEFT JOIN accounts sa ON sa.id = tt.source_account_id
         LEFT JOIN accounts da ON da.id = tt.destination_account_id
         JOIN users u ON u.id = tt.created_by
         ORDER BY tt.business_date DESC, tt.id DESC
         LIMIT 150`
      );
      res.json({ data: rows.map((r) => ({ ...r, id: String(r.id), amount: String(r.amount) })) });
    } catch (err) {
      next(err);
    }
  }
);

const treasurySchema = z.object({
  kind: z.enum([
    "OPENING_CAPITAL",
    "CAPITAL_INJECTION",
    "OWNER_DRAW",
    "CASH_TO_BANK",
    "BANK_TO_CASH",
    "CASH_SHORTAGE",
    "CASH_SURPLUS"
  ]),
  amount: z.union([z.string(), z.number()]),
  source_account_id: z.string().nullable().optional(),
  destination_account_id: z.string().nullable().optional(),
  source_shift_id: z.string().nullable().optional(),
  destination_shift_id: z.string().nullable().optional(),
  business_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  reason: z.string().min(3).max(500),
  evidence_file_id: z.string().nullable().optional(),
  approval_id: z.string().nullable().optional()
});

financeRouter.post(
  "/treasury-transactions",
  authenticateSession,
  requirePermission("treasury.post"),
  async (req, res, next) => {
    try {
      const body = parseBody(treasurySchema, req.body);
      const out = await runIdempotentTransaction({
        actorScope: `user:${req.user!.id}`,
        operation: "treasury.create",
        requestKey: req.header("Idempotency-Key"),
        payload: body,
        work: async (conn) => {
          const data = await createAndPostTreasuryTransaction(conn, {
            kind: body.kind,
            amount: body.amount,
            sourceAccountId: body.source_account_id ?? null,
            destinationAccountId: body.destination_account_id ?? null,
            sourceShiftId: body.source_shift_id ?? null,
            destinationShiftId: body.destination_shift_id ?? null,
            businessDate: body.business_date,
            reason: body.reason,
            evidenceFileId: body.evidence_file_id ?? null,
            approvalId: body.approval_id ?? null,
            actorId: req.user!.id,
            requestId: req.requestId,
            clientIp: req.clientIp
          });
          return {
            statusCode: 201,
            resourceType: "treasury_transactions",
            resourceId: data.treasury_id,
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

// --- MANUAL ADJUSTMENTS ---
const manualAdjSchema = z.object({
  business_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z.string().min(3).max(500),
  evidence_file_id: z.string().nullable().optional(),
  lines: z
    .array(
      z.object({
        account_id: z.string().min(1),
        debit: z.union([z.string(), z.number()]).default(0),
        credit: z.union([z.string(), z.number()]).default(0),
        memo: z.string().max(255).nullable().optional(),
        cash_flow_class: z
          .enum(["OPENING", "OPERATING", "INVESTING", "FINANCING", "INTERNAL_TRANSFER"])
          .nullable()
          .optional()
      })
    )
    .min(2)
});

financeRouter.post(
  "/manual-adjustments",
  authenticateSession,
  requirePermission("journals.manual"),
  async (req, res, next) => {
    try {
      const body = parseBody(manualAdjSchema, req.body);
      const out = await runIdempotentTransaction({
        actorScope: `user:${req.user!.id}`,
        operation: "manual_adjustments.create",
        requestKey: req.header("Idempotency-Key"),
        payload: body,
        work: async (conn) => {
          const data = await createManualAdjustment(conn, {
            businessDate: body.business_date,
            reason: body.reason,
            evidenceFileId: body.evidence_file_id ?? null,
            lines: body.lines.map((l) => ({
              accountId: l.account_id,
              debit: l.debit,
              credit: l.credit,
              memo: l.memo ?? null,
              cashFlowClass: l.cash_flow_class ?? null
            })),
            actorId: req.user!.id,
            requestId: req.requestId,
            clientIp: req.clientIp
          });
          return {
            statusCode: 201,
            resourceType: "manual_adjustments",
            resourceId: data.adjustment_id,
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

financeRouter.post(
  "/manual-adjustments/:id/post",
  authenticateSession,
  requirePermission("journals.manual"),
  async (req, res, next) => {
    try {
      const out = await runIdempotentTransaction({
        actorScope: `user:${req.user!.id}`,
        operation: `manual_adjustments.post:${req.params.id}`,
        requestKey: req.header("Idempotency-Key"),
        payload: { id: req.params.id },
        work: async (conn) => {
          const data = await postManualAdjustment(conn, {
            adjustmentId: req.params.id,
            actorId: req.user!.id,
            requestId: req.requestId,
            clientIp: req.clientIp
          });
          return {
            statusCode: 200,
            resourceType: "manual_adjustments",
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

// --- JOURNALS & REVERSAL ---
financeRouter.get("/journals", authenticateSession, requirePermission("journals.view"), async (req, res, next) => {
  try {
    const from = req.query.from ? String(req.query.from) : null;
    const to = req.query.to ? String(req.query.to) : null;
    const conds = ["je.status = 'POSTED'"];
    const params: unknown[] = [];
    if (from) {
      conds.push("je.entry_date >= ?");
      params.push(from);
    }
    if (to) {
      conds.push("je.entry_date <= ?");
      params.push(to);
    }
    const pool = getPool();
    const entries = await queryRows<RowDataPacket>(
      pool,
      `SELECT je.*, be.event_type, be.source_type, be.source_id, u.full_name AS posted_by_name,
              rev.id AS reversed_by_id, rev.journal_no AS reversed_by_no
       FROM journal_entries je
       JOIN business_events be ON be.id = je.event_id
       JOIN users u ON u.id = je.posted_by
       LEFT JOIN journal_entries rev ON rev.reversal_of_id = je.id
       WHERE ${conds.join(" AND ")}
       ORDER BY je.entry_date DESC, je.posted_at DESC, je.id DESC
       LIMIT 300`,
      params
    );

    const ids = entries.map((e) => e.id);
    const linesByEntry = new Map<string, any[]>();
    if (ids.length > 0) {
      const ph = ids.map(() => "?").join(",");
      const lines = await queryRows<RowDataPacket>(
        pool,
        `SELECT jl.*, a.code AS account_code, a.name AS account_name
         FROM journal_lines jl
         JOIN accounts a ON a.id = jl.account_id
         WHERE jl.journal_entry_id IN (${ph})
         ORDER BY jl.line_no ASC`,
        ids
      );
      for (const l of lines) {
        const eid = String(l.journal_entry_id);
        if (!linesByEntry.has(eid)) linesByEntry.set(eid, []);
        linesByEntry.get(eid)!.push({
          id: String(l.id),
          line_no: Number(l.line_no),
          account_id: String(l.account_id),
          account_code: String(l.account_code),
          account_name: String(l.account_name),
          debit: String(l.debit),
          credit: String(l.credit),
          memo: l.memo ? String(l.memo) : null,
          cash_flow_class: l.cash_flow_class ? String(l.cash_flow_class) : null,
          shift_id: l.shift_id ? String(l.shift_id) : null,
          order_id: l.order_id ? String(l.order_id) : null,
          supplier_id: l.supplier_id ? String(l.supplier_id) : null
        });
      }
    }

    res.json({
      data: entries.map((e) => ({
        id: String(e.id),
        journal_no: String(e.journal_no),
        entry_date: String(e.entry_date),
        posted_at: String(e.posted_at),
        description: String(e.description),
        status: String(e.status),
        event_type: String(e.event_type),
        source_type: String(e.source_type),
        source_id: String(e.source_id),
        posted_by_name: String(e.posted_by_name),
        reversal_of_id: e.reversal_of_id ? String(e.reversal_of_id) : null,
        reversed_by_id: e.reversed_by_id ? String(e.reversed_by_id) : null,
        reversed_by_no: e.reversed_by_no ? String(e.reversed_by_no) : null,
        lines: linesByEntry.get(String(e.id)) ?? []
      }))
    });
  } catch (err) {
    next(err);
  }
});

financeRouter.get("/journals/:id", authenticateSession, requirePermission("journals.view"), async (req, res, next) => {
  try {
    const pool = getPool();
    const entry = await queryOne<RowDataPacket>(
      pool,
      `SELECT je.*, be.event_type, be.source_type, be.source_id, u.full_name AS posted_by_name
       FROM journal_entries je
       JOIN business_events be ON be.id = je.event_id
       JOIN users u ON u.id = je.posted_by
       WHERE je.id = ?`,
      [req.params.id]
    );
    if (!entry) throw notFound("Jurnal tidak ditemukan");
    const lines = await queryRows<RowDataPacket>(
      pool,
      `SELECT jl.*, a.code AS account_code, a.name AS account_name
       FROM journal_lines jl JOIN accounts a ON a.id = jl.account_id
       WHERE jl.journal_entry_id = ? ORDER BY jl.line_no ASC`,
      [entry.id]
    );
    res.json({
      data: {
        ...entry,
        id: String(entry.id),
        source_id: String(entry.source_id),
        lines: lines.map((l) => ({
          ...l,
          id: String(l.id),
          account_id: String(l.account_id),
          debit: String(l.debit),
          credit: String(l.credit)
        }))
      }
    });
  } catch (err) {
    next(err);
  }
});

const reverseJournalSchema = z.object({
  business_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  reason: z.string().min(3).max(500),
  approval_id: z.string().min(1)
});

financeRouter.post(
  "/journals/:id/reverse",
  authenticateSession,
  requirePermission("journals.reverse"),
  async (req, res, next) => {
    try {
      const body = parseBody(reverseJournalSchema, req.body);
      const out = await runIdempotentTransaction({
        actorScope: `user:${req.user!.id}`,
        operation: `journals.reverse:${req.params.id}`,
        requestKey: req.header("Idempotency-Key"),
        payload: body,
        work: async (conn) => {
          await consumeVerifiedApproval(conn, {
            approvalId: body.approval_id,
            expectedActionType: "JOURNAL_REVERSAL",
            expectedEntityType: "journal_entries",
            expectedEntityId: req.params.id
          });
          const data = await reverseJournalEntry(conn, {
            originalJournalId: req.params.id,
            businessDate: body.business_date ?? businessDateJakarta(),
            reason: body.reason,
            actorId: req.user!.id,
            approvalId: body.approval_id,
            requestId: req.requestId,
            clientIp: req.clientIp
          });
          return {
            statusCode: 201,
            resourceType: "journal_entries",
            resourceId: data.journalEntryId,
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

// --- ACCOUNTING PERIODS CLOSE / REOPEN ---
financeRouter.get("/periods", authenticateSession, requirePermission("journals.view"), async (_req, res, next) => {
  try {
    const rows = await queryRows<RowDataPacket>(
      getPool(),
      `SELECT ap.*, u.full_name AS closed_by_name
       FROM accounting_periods ap
       LEFT JOIN users u ON u.id = ap.closed_by
       ORDER BY ap.period_code DESC`
    );
    res.json({ data: rows.map((r) => ({ ...r, id: String(r.id) })) });
  } catch (err) {
    next(err);
  }
});

financeRouter.post(
  "/periods/:id/close",
  authenticateSession,
  requirePermission("periods.close"),
  async (req, res, next) => {
    try {
      const result = await withTransaction(async (conn) => {
        const period = await queryOne<RowDataPacket>(
          conn,
          `SELECT * FROM accounting_periods WHERE id = ? FOR UPDATE`,
          [req.params.id]
        );
        if (!period) throw notFound("Periode akuntansi tidak ditemukan");
        if (period.status === "CLOSED") throw conflict("Periode sudah ditutup", "PERIOD_ALREADY_CLOSED");

        // Verify trial balance is strictly balanced inside this period before locking (Section 8)
        const tbCheck = await queryOne<RowDataPacket>(
          conn,
          `SELECT COALESCE(SUM(jl.debit), 0) AS total_debit, COALESCE(SUM(jl.credit), 0) AS total_credit
           FROM journal_lines jl
           JOIN journal_entries je ON je.id = jl.journal_entry_id
           WHERE je.status = 'POSTED' AND je.entry_date BETWEEN ? AND ?`,
          [period.starts_on, period.ends_on]
        );
        if (!dec(tbCheck!.total_debit).equals(dec(tbCheck!.total_credit))) {
          throw conflict("Neraca saldo tidak seimbang! Periode tidak dapat dikunci.", "TRIAL_BALANCE_UNBALANCED");
        }

        const closedAt = nowUtcSql();
        await execSql(
          conn,
          `UPDATE accounting_periods SET status = 'CLOSED', closed_by = ?, closed_at = ?, row_version = row_version + 1 WHERE id = ?`,
          [req.user!.id, closedAt, period.id]
        );

        await writeAuditLog(conn, {
          actorId: req.user!.id,
          action: "PERIOD_CLOSED",
          entityType: "accounting_periods",
          entityId: String(period.id),
          requestId: req.requestId,
          before: { status: "OPEN" },
          after: { status: "CLOSED", periodCode: period.period_code },
          clientIp: req.clientIp
        });

        return { id: String(period.id), period_code: String(period.period_code), status: "CLOSED" };
      });
      res.json({ data: result });
    } catch (err) {
      next(err);
    }
  }
);

const reopenPeriodSchema = z.object({
  approval_id: z.string().min(1),
  reason: z.string().min(3).max(500)
});

financeRouter.post(
  "/periods/:id/reopen",
  authenticateSession,
  requirePermission("periods.reopen"),
  async (req, res, next) => {
    try {
      const body = parseBody(reopenPeriodSchema, req.body);
      const result = await withTransaction(async (conn) => {
        const period = await queryOne<RowDataPacket>(
          conn,
          `SELECT * FROM accounting_periods WHERE id = ? FOR UPDATE`,
          [req.params.id]
        );
        if (!period) throw notFound("Periode akuntansi tidak ditemukan");
        if (period.status === "OPEN") throw conflict("Periode sudah berstatus terbuka", "PERIOD_ALREADY_OPEN");

        await consumeVerifiedApproval(conn, {
          approvalId: body.approval_id,
          expectedActionType: "PERIOD_REOPEN",
          expectedEntityType: "accounting_periods",
          expectedEntityId: String(period.id)
        });

        await execSql(
          conn,
          `UPDATE accounting_periods
           SET status = 'OPEN', reopening_approval_id = ?, row_version = row_version + 1
           WHERE id = ?`,
          [body.approval_id, period.id]
        );

        await writeAuditLog(conn, {
          actorId: req.user!.id,
          action: "PERIOD_REOPENED",
          entityType: "accounting_periods",
          entityId: String(period.id),
          requestId: req.requestId,
          before: { status: "CLOSED" },
          after: { status: "OPEN", reason: body.reason, approval_id: body.approval_id },
          clientIp: req.clientIp
        });

        return { id: String(period.id), period_code: String(period.period_code), status: "OPEN" };
      });
      res.json({ data: result });
    } catch (err) {
      next(err);
    }
  }
);
