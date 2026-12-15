import { PoolConnection, RowDataPacket } from "mysql2/promise";
import { execSql, queryOne } from "../../config/db.js";
import { dec, idrStr, NumericInput, roundIdr } from "../../utils/decimal.js";
import { conflict, notFound, unprocessable } from "../../utils/errors.js";
import { nextDocumentNo } from "../../utils/numberSequence.js";
import { businessDateJakarta, nowUtcSql } from "../../utils/time.js";
import { postEvent, resolveMappedAccountId } from "../accounting/accounting.service.js";
import { writeAuditLog } from "../audit/audit.service.js";

export interface CreateExpenseInput {
  expenseAccountId: string;
  payee: string;
  description: string;
  businessDate?: string;
  benefitFrom?: string;
  benefitUntil?: string;
  dueDate?: string;
  totalAmount: NumericInput;
  paidAtPosting?: NumericInput;
  paymentAccountId?: string | null;
  shiftId?: string | null;
  evidenceFileId?: string | null;
  approvalId?: string | null;
  postImmediately?: boolean;
  actorId: string;
  requestId?: string | null;
  clientIp?: string | null;
}

export async function createExpense(conn: PoolConnection, input: CreateExpenseInput) {
  const expAcc = await queryOne<RowDataPacket>(
    conn,
    `SELECT id, code, name, class, is_postable, is_active FROM accounts WHERE id = ?`,
    [input.expenseAccountId]
  );
  if (!expAcc || !expAcc.is_active || !expAcc.is_postable) {
    throw unprocessable("Akun beban/aset tujuan tidak valid atau tidak aktif", "INVALID_EXPENSE_ACCOUNT");
  }
  // Allow EXPENSE accounts, PREPAID_EXPENSE (1106), and EQUIPMENT (1201) per Section 5.4
  const allowedClasses = new Set(["EXPENSE", "ASSET"]);
  if (!allowedClasses.has(String(expAcc.class))) {
    throw unprocessable(
      `Akun ${expAcc.code} (${expAcc.name}) tidak dapat dipakai sebagai akun beban/aset`,
      "INVALID_EXPENSE_ACCOUNT_CLASS"
    );
  }

  const totalAmount = roundIdr(input.totalAmount);
  const paidAtPosting = roundIdr(input.paidAtPosting ?? 0);
  if (totalAmount.lte(0) || paidAtPosting.lt(0) || paidAtPosting.gt(totalAmount)) {
    throw unprocessable("Nominal beban atau pembayaran awal tidak valid", "INVALID_EXPENSE_AMOUNT");
  }
  if (paidAtPosting.gt(0) && !input.paymentAccountId) {
    throw unprocessable("Akun kas/bank wajib dipilih untuk pembayaran langsung", "PAYMENT_ACCOUNT_REQUIRED");
  }

  const bDate = input.businessDate ?? businessDateJakarta();
  const benefitFrom = input.benefitFrom ?? bDate;
  const benefitUntil = input.benefitUntil ?? bDate;
  const dueDate = input.dueDate ?? bDate;
  const expenseNo = await nextDocumentNo(conn, "EXPENSE", bDate);

  const ins = await execSql(
    conn,
    `INSERT INTO expenses
      (expense_no, expense_account_id, payee, description, business_date, benefit_from, benefit_until,
       due_date, total_amount, paid_at_posting, payment_account_id, shift_id, evidence_file_id, approval_id, status, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?)`,
    [
      expenseNo,
      input.expenseAccountId,
      input.payee.trim(),
      input.description.trim().slice(0, 500),
      bDate,
      benefitFrom,
      benefitUntil,
      dueDate,
      idrStr(totalAmount),
      idrStr(paidAtPosting),
      paidAtPosting.gt(0) ? input.paymentAccountId! : null,
      paidAtPosting.gt(0) ? (input.shiftId ?? null) : null,
      input.evidenceFileId ?? null,
      input.approvalId ?? null,
      input.actorId
    ]
  );
  const expenseId = String(ins.insertId);

  if (input.postImmediately) {
    return postExpense(conn, {
      expenseId,
      actorId: input.actorId,
      requestId: input.requestId,
      clientIp: input.clientIp
    });
  }

  return {
    expense_id: expenseId,
    expense_no: expenseNo,
    status: "DRAFT",
    total_amount: idrStr(totalAmount),
    paid_at_posting: idrStr(paidAtPosting),
    payable_remaining: idrStr(totalAmount.minus(paidAtPosting))
  };
}

export async function postExpense(
  conn: PoolConnection,
  params: {
    expenseId: string;
    actorId: string;
    requestId?: string | null;
    clientIp?: string | null;
  }
) {
  const expense = await queryOne<RowDataPacket>(
    conn,
    `SELECT e.*, a.code AS exp_code, a.name AS exp_name, a.class AS exp_class
     FROM expenses e
     JOIN accounts a ON a.id = e.expense_account_id
     WHERE e.id = ? FOR UPDATE`,
    [params.expenseId]
  );
  if (!expense) throw notFound("Dokumen beban tidak ditemukan");
  if (expense.status !== "DRAFT") {
    throw conflict(`Dokumen beban sudah berstatus ${expense.status}`, "EXPENSE_ALREADY_POSTED");
  }

  const totalAmount = dec(expense.total_amount);
  const paidAtPosting = dec(expense.paid_at_posting);
  const unpaidAmount = totalAmount.minus(paidAtPosting);
  const cashDrawerAccId = await resolveMappedAccountId(conn, "CASH_DRAWER");
  const equipmentAccId = await resolveMappedAccountId(conn, "EQUIPMENT");

  if (paidAtPosting.gt(0)) {
    const payAcc = await queryOne<RowDataPacket>(
      conn,
      `SELECT id, is_cash_equivalent, is_active FROM accounts WHERE id = ?`,
      [expense.payment_account_id]
    );
    if (!payAcc || !payAcc.is_active || !payAcc.is_cash_equivalent) {
      throw unprocessable("Sumber pembayaran beban harus berupa akun kas/bank aktif", "INVALID_PAYMENT_ACCOUNT");
    }
    if (String(payAcc.id) === cashDrawerAccId) {
      if (!expense.shift_id) {
        throw unprocessable("Pembayaran beban dari kas laci wajib menyertakan ID sif aktif", "SHIFT_REQUIRED_FOR_CASH_DRAWER");
      }
      const shift = await queryOne<RowDataPacket>(conn, `SELECT status FROM shifts WHERE id = ? FOR UPDATE`, [
        expense.shift_id
      ]);
      if (!shift || shift.status !== "OPEN") {
        throw conflict("Sif kasir tidak aktif untuk pengeluaran dari laci", "SHIFT_NOT_OPEN");
      }
    }
  }

  const apExpenseAccId = await resolveMappedAccountId(conn, "AP_EXPENSE");
  const cfClass = String(expense.expense_account_id) === equipmentAccId ? "INVESTING" : "OPERATING";

  const posted = await postEvent(conn, {
    eventKey: `EXPENSE:${expense.id}`,
    eventType: "EXPENSE_POSTED",
    sourceType: "EXPENSE",
    sourceId: String(expense.id),
    businessDate: String(expense.business_date),
    description: `${expense.exp_name} (${expense.expense_no}) — ${expense.payee}: ${expense.description}`,
    actorId: params.actorId,
    approvalId: expense.approval_id ? String(expense.approval_id) : null,
    requestId: params.requestId,
    clientIp: params.clientIp,
    lines: [
      {
        accountId: String(expense.expense_account_id),
        debit: totalAmount,
        memo: `${expense.description} (${expense.payee})`
      },
      ...(paidAtPosting.gt(0)
        ? [
            {
              accountId: String(expense.payment_account_id),
              credit: paidAtPosting,
              memo: `Pembayaran langsung ${expense.expense_no}`,
              cashFlowClass: cfClass as "OPERATING" | "INVESTING",
              shiftId: expense.shift_id ? String(expense.shift_id) : null
            }
          ]
        : []),
      ...(unpaidAmount.gt(0)
        ? [
            {
              accountId: apExpenseAccId,
              credit: unpaidAmount,
              memo: `Utang beban ${expense.expense_no} (${expense.payee})`
            }
          ]
        : [])
    ]
  });

  await execSql(
    conn,
    `UPDATE expenses SET status = 'POSTED', posted_at = ?, row_version = row_version + 1 WHERE id = ?`,
    [nowUtcSql(), expense.id]
  );

  await writeAuditLog(conn, {
    actorId: params.actorId,
    action: "EXPENSE_POSTED",
    entityType: "expenses",
    entityId: String(expense.id),
    requestId: params.requestId,
    after: {
      expenseNo: expense.expense_no,
      totalAmount: idrStr(totalAmount),
      paidAtPosting: idrStr(paidAtPosting),
      unpaidAmount: idrStr(unpaidAmount),
      journalNo: posted.journalNo
    },
    clientIp: params.clientIp
  });

  return {
    expense_id: String(expense.id),
    expense_no: String(expense.expense_no),
    status: "POSTED",
    total_amount: idrStr(totalAmount),
    paid_at_posting: idrStr(paidAtPosting),
    payable_remaining: idrStr(unpaidAmount),
    journal_no: posted.journalNo,
    journal_entry_id: posted.journalEntryId
  };
}

/**
 * Pays an outstanding Supplier Purchase payable (2101) OR Expense payable (2102).
 * Locks the target document, prevents overpayment, and reduces ONLY liability + cash/bank
 * (NEVER re-recognizing the original expense — Section 5.4 & Section 12).
 */
export async function createPayablePayment(
  conn: PoolConnection,
  params: {
    purchaseId?: string | null;
    expenseId?: string | null;
    amount: NumericInput;
    paymentAccountId: string;
    shiftId?: string | null;
    businessDate?: string;
    evidenceFileId?: string | null;
    approvalId?: string | null;
    actorId: string;
    requestId?: string | null;
    clientIp?: string | null;
  }
) {
  const hasPurchase = Boolean(params.purchaseId);
  const hasExpense = Boolean(params.expenseId);
  if (hasPurchase === hasExpense) {
    throw unprocessable(
      "Pelunasan utang harus merujuk tepat satu dokumen (purchase_id ATAU expense_id)",
      "PAYABLE_TARGET_AMBIGUOUS"
    );
  }

  const amount = roundIdr(params.amount);
  if (amount.lte(0)) {
    throw unprocessable("Nominal pelunasan utang harus positif", "INVALID_PAYMENT_AMOUNT");
  }

  const payAcc = await queryOne<RowDataPacket>(
    conn,
    `SELECT id, is_cash_equivalent, is_active FROM accounts WHERE id = ?`,
    [params.paymentAccountId]
  );
  if (!payAcc || !payAcc.is_active || !payAcc.is_cash_equivalent) {
    throw unprocessable("Sumber pembayaran utang harus berupa akun kas/bank aktif", "INVALID_PAYMENT_ACCOUNT");
  }

  const cashDrawerAccId = await resolveMappedAccountId(conn, "CASH_DRAWER");
  if (String(payAcc.id) === cashDrawerAccId) {
    if (!params.shiftId) {
      throw unprocessable("Pelunasan utang dari kas laci wajib menyertakan ID sif aktif", "SHIFT_REQUIRED_FOR_CASH_DRAWER");
    }
    const shift = await queryOne<RowDataPacket>(conn, `SELECT status FROM shifts WHERE id = ? FOR UPDATE`, [
      params.shiftId
    ]);
    if (!shift || shift.status !== "OPEN") {
      throw conflict("Sif kasir tidak aktif untuk pengeluaran pelunasan utang", "SHIFT_NOT_OPEN");
    }
  }

  const bDate = params.businessDate ?? businessDateJakarta();
  const paymentNo = await nextDocumentNo(conn, "PAYABLE_PAYMENT", bDate);
  const paidAt = nowUtcSql();

  let debitAccId: string;
  let description: string;
  let supplierId: string | null = null;
  let remainingAfter: string;

  if (hasPurchase) {
    const purchase = await queryOne<RowDataPacket>(
      conn,
      `SELECT * FROM purchases WHERE id = ? FOR UPDATE`,
      [params.purchaseId]
    );
    if (!purchase || purchase.status !== "POSTED") {
      throw notFound("Faktur pembelian berstatus POSTED tidak ditemukan");
    }
    const priorRow = await queryOne<RowDataPacket>(
      conn,
      `SELECT COALESCE(SUM(amount), 0) AS paid FROM payable_payments WHERE purchase_id = ? AND status = 'POSTED'`,
      [purchase.id]
    );
    const remaining = dec(purchase.total_amount)
      .minus(dec(purchase.paid_at_posting))
      .minus(dec(priorRow!.paid));
    if (amount.gt(remaining)) {
      throw conflict(
        `Pelunasan Rp${idrStr(amount)} melebihi sisa utang faktur ${purchase.purchase_no} (sisa Rp${idrStr(remaining)})`,
        "PAYABLE_OVERPAYMENT"
      );
    }
    debitAccId = await resolveMappedAccountId(conn, "AP_SUPPLIER");
    description = `Pelunasan utang pemasok ${purchase.purchase_no} (${paymentNo})`;
    supplierId = String(purchase.supplier_id);
    remainingAfter = idrStr(remaining.minus(amount));
  } else {
    const expense = await queryOne<RowDataPacket>(
      conn,
      `SELECT * FROM expenses WHERE id = ? FOR UPDATE`,
      [params.expenseId]
    );
    if (!expense || expense.status !== "POSTED") {
      throw notFound("Dokumen beban berstatus POSTED tidak ditemukan");
    }
    const priorRow = await queryOne<RowDataPacket>(
      conn,
      `SELECT COALESCE(SUM(amount), 0) AS paid FROM payable_payments WHERE expense_id = ? AND status = 'POSTED'`,
      [expense.id]
    );
    const remaining = dec(expense.total_amount)
      .minus(dec(expense.paid_at_posting))
      .minus(dec(priorRow!.paid));
    if (amount.gt(remaining)) {
      throw conflict(
        `Pelunasan Rp${idrStr(amount)} melebihi sisa utang beban ${expense.expense_no} (sisa Rp${idrStr(remaining)})`,
        "PAYABLE_OVERPAYMENT"
      );
    }
    debitAccId = await resolveMappedAccountId(conn, "AP_EXPENSE");
    description = `Pelunasan utang beban ${expense.expense_no} — ${expense.payee} (${paymentNo})`;
    remainingAfter = idrStr(remaining.minus(amount));
  }

  const ins = await execSql(
    conn,
    `INSERT INTO payable_payments
      (payment_no, purchase_id, expense_id, amount, payment_account_id, shift_id, business_date, paid_at, evidence_file_id, approval_id, status, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'POSTED', ?)`,
    [
      paymentNo,
      params.purchaseId ?? null,
      params.expenseId ?? null,
      idrStr(amount),
      params.paymentAccountId,
      params.shiftId ?? null,
      bDate,
      paidAt,
      params.evidenceFileId ?? null,
      params.approvalId ?? null,
      params.actorId
    ]
  );
  const ppId = String(ins.insertId);

  const posted = await postEvent(conn, {
    eventKey: `PAYABLE_PAYMENT:${ppId}`,
    eventType: hasPurchase ? "AP_SUPPLIER_PAID" : "AP_EXPENSE_PAID",
    sourceType: "PAYABLE_PAYMENT",
    sourceId: ppId,
    businessDate: bDate,
    description,
    actorId: params.actorId,
    approvalId: params.approvalId ?? null,
    requestId: params.requestId,
    clientIp: params.clientIp,
    lines: [
      {
        accountId: debitAccId,
        debit: amount,
        memo: description,
        supplierId
      },
      {
        accountId: params.paymentAccountId,
        credit: amount,
        memo: `Kas/bank keluar pelunasan utang ${paymentNo}`,
        cashFlowClass: "OPERATING",
        shiftId: params.shiftId ?? null,
        supplierId
      }
    ]
  });

  return {
    payable_payment_id: ppId,
    payment_no: paymentNo,
    amount: idrStr(amount),
    remaining_payable: remainingAfter,
    journal_no: posted.journalNo,
    journal_entry_id: posted.journalEntryId
  };
}
