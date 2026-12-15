import { RowDataPacket } from "mysql2/promise";
import { DbConn, queryOne, queryRows } from "../../config/db.js";
import { dec, Decimal, idrStr, qtyStr } from "../../utils/decimal.js";
import { businessDateJakarta } from "../../utils/time.js";
import { listOutstandingQrisPayments } from "../qris/qris.service.js";

function signedBalanceForAccount(
  accountClass: string,
  debit: Decimal,
  credit: Decimal
): Decimal {
  // Assets, COGS, Expenses are debit-normal; Liabilities, Equity, Revenue, Other Income are credit-normal.
  // Contra accounts naturally evaluate negative within their group (Section 8).
  if (accountClass === "ASSET" || accountClass === "COGS" || accountClass === "EXPENSE") {
    return debit.minus(credit);
  }
  return credit.minus(debit);
}

/**
 * 1. TRIAL BALANCE (Neraca Saldo)
 */
export async function getTrialBalanceReport(conn: DbConn, from: string, to: string) {
  const rows = await queryRows<RowDataPacket>(
    conn,
    `SELECT a.id, a.code, a.name, a.class, a.normal_side,
            COALESCE(SUM(CASE WHEN p.entry_date < ? THEN p.debit ELSE 0 END), 0) AS open_debit,
            COALESCE(SUM(CASE WHEN p.entry_date < ? THEN p.credit ELSE 0 END), 0) AS open_credit,
            COALESCE(SUM(CASE WHEN p.entry_date BETWEEN ? AND ? THEN p.debit ELSE 0 END), 0) AS mut_debit,
            COALESCE(SUM(CASE WHEN p.entry_date BETWEEN ? AND ? THEN p.credit ELSE 0 END), 0) AS mut_credit
     FROM accounts a
     LEFT JOIN (
       SELECT jl.account_id, jl.debit, jl.credit, je.entry_date
       FROM journal_lines jl
       JOIN journal_entries je ON je.id = jl.journal_entry_id
       WHERE je.status = 'POSTED' AND je.entry_date <= ?
     ) p ON p.account_id = a.id
     WHERE a.is_postable = 1
     GROUP BY a.id, a.code, a.name, a.class, a.normal_side
     ORDER BY a.code ASC`,
    [from, from, from, to, from, to, to]
  );

  let totOpenD = dec(0);
  let totOpenC = dec(0);
  let totMutD = dec(0);
  let totMutC = dec(0);
  let totEndD = dec(0);
  let totEndC = dec(0);

  const accounts = rows
    .map((r) => {
      const openNet = dec(r.open_debit).minus(dec(r.open_credit));
      const openD = openNet.gt(0) ? openNet : dec(0);
      const openC = openNet.lt(0) ? openNet.abs() : dec(0);
      const mutD = dec(r.mut_debit);
      const mutC = dec(r.mut_credit);
      const endNet = openNet.plus(mutD).minus(mutC);
      const endD = endNet.gt(0) ? endNet : dec(0);
      const endC = endNet.lt(0) ? endNet.abs() : dec(0);

      totOpenD = totOpenD.plus(openD);
      totOpenC = totOpenC.plus(openC);
      totMutD = totMutD.plus(mutD);
      totMutC = totMutC.plus(mutC);
      totEndD = totEndD.plus(endD);
      totEndC = totEndC.plus(endC);

      return {
        account_id: String(r.id),
        code: String(r.code),
        name: String(r.name),
        class: String(r.class),
        normal_side: String(r.normal_side),
        opening_debit: idrStr(openD),
        opening_credit: idrStr(openC),
        mutation_debit: idrStr(mutD),
        mutation_credit: idrStr(mutC),
        ending_debit: idrStr(endD),
        ending_credit: idrStr(endC)
      };
    })
    .filter(
      (a) =>
        a.opening_debit !== "0" ||
        a.opening_credit !== "0" ||
        a.mutation_debit !== "0" ||
        a.mutation_credit !== "0"
    );

  return {
    from,
    to,
    accounts,
    totals: {
      opening_debit: idrStr(totOpenD),
      opening_credit: idrStr(totOpenC),
      opening_diff: idrStr(totOpenD.minus(totOpenC)),
      mutation_debit: idrStr(totMutD),
      mutation_credit: idrStr(totMutC),
      mutation_diff: idrStr(totMutD.minus(totMutC)),
      ending_debit: idrStr(totEndD),
      ending_credit: idrStr(totEndC),
      ending_diff: idrStr(totEndD.minus(totEndC))
    },
    is_balanced:
      totOpenD.equals(totOpenC) && totMutD.equals(totMutC) && totEndD.equals(totEndC)
  };
}

/**
 * 2. PROFIT & LOSS (Laba Rugi) — strictly from POSTED journals in [from, to]
 */
export async function getProfitLossReport(conn: DbConn, from: string, to: string) {
  const rows = await queryRows<RowDataPacket>(
    conn,
    `SELECT a.id, a.code, a.name, a.class, a.normal_side,
            COALESCE(SUM(jl.debit), 0) AS total_debit,
            COALESCE(SUM(jl.credit), 0) AS total_credit
     FROM accounts a
     JOIN journal_lines jl ON jl.account_id = a.id
     JOIN journal_entries je ON je.id = jl.journal_entry_id
     WHERE je.status = 'POSTED'
       AND je.entry_date BETWEEN ? AND ?
       AND a.class IN ('REVENUE', 'COGS', 'EXPENSE', 'OTHER_INCOME')
     GROUP BY a.id, a.code, a.name, a.class, a.normal_side
     ORDER BY a.code ASC`,
    [from, to]
  );

  let grossSales = dec(0);
  let discounts = dec(0);
  let returns = dec(0);
  let cogs = dec(0);
  let operatingExpenses = dec(0);
  let otherIncome = dec(0);

  const revenueLines: any[] = [];
  const cogsLines: any[] = [];
  const expenseLines: any[] = [];
  const otherIncomeLines: any[] = [];

  for (const r of rows) {
    const d = dec(r.total_debit);
    const c = dec(r.total_credit);
    const code = String(r.code);
    const cls = String(r.class);

    if (cls === "REVENUE") {
      const amount = c.minus(d); // 4101 positive, 4102/4103 contra negative
      if (r.normal_side === "CREDIT") {
        grossSales = grossSales.plus(amount);
      } else if (code === "4102") {
        discounts = discounts.plus(d.minus(c));
      } else {
        returns = returns.plus(d.minus(c));
      }
      revenueLines.push({
        account_id: String(r.id),
        code,
        name: String(r.name),
        amount: idrStr(amount)
      });
    } else if (cls === "COGS") {
      const amt = d.minus(c);
      cogs = cogs.plus(amt);
      cogsLines.push({ account_id: String(r.id), code, name: String(r.name), amount: idrStr(amt) });
    } else if (cls === "EXPENSE") {
      const amt = d.minus(c);
      operatingExpenses = operatingExpenses.plus(amt);
      expenseLines.push({ account_id: String(r.id), code, name: String(r.name), amount: idrStr(amt) });
    } else if (cls === "OTHER_INCOME") {
      const amt = c.minus(d);
      otherIncome = otherIncome.plus(amt);
      otherIncomeLines.push({ account_id: String(r.id), code, name: String(r.name), amount: idrStr(amt) });
    }
  }

  const netSales = grossSales.minus(discounts).minus(returns);
  const grossProfit = netSales.minus(cogs);
  const grossMarginPct = netSales.gt(0)
    ? grossProfit.div(netSales).mul(100).toDecimalPlaces(2).toFixed(2)
    : null;
  const netProfit = grossProfit.minus(operatingExpenses).plus(otherIncome);

  return {
    from,
    to,
    summary: {
      gross_sales: idrStr(grossSales),
      sales_discounts: idrStr(discounts),
      sales_returns: idrStr(returns),
      net_sales: idrStr(netSales),
      cogs: idrStr(cogs),
      gross_profit: idrStr(grossProfit),
      gross_margin_pct: grossMarginPct,
      operating_expenses: idrStr(operatingExpenses),
      other_income: idrStr(otherIncome),
      net_profit: idrStr(netProfit)
    },
    sections: {
      revenue: revenueLines,
      cogs: cogsLines,
      expenses: expenseLines,
      other_income: otherIncomeLines
    }
  };
}

/**
 * 3. BALANCE SHEET (Neraca) as of `asOf` date — strictly from POSTED journals <= asOf.
 * Computes prior-year unclosed earnings into Retained Earnings and current-fiscal-year YTD profit
 * into Current Period Profit without double-counting booked equity (Section 8).
 */
export async function getBalanceSheetReport(conn: DbConn, asOf: string) {
  const fiscalYearStart = `${asOf.slice(0, 4)}-01-01`;

  // Permanent accounts (ASSET, LIABILITY, EQUITY) cumulative strictly up to asOf
  const permRows = await queryRows<RowDataPacket>(
    conn,
    `SELECT a.id, a.code, a.name, a.class, a.normal_side, a.is_control,
            COALESCE(SUM(p.debit), 0) AS total_debit,
            COALESCE(SUM(p.credit), 0) AS total_credit
     FROM accounts a
     LEFT JOIN (
       SELECT jl.account_id, jl.debit, jl.credit
       FROM journal_lines jl
       JOIN journal_entries je ON je.id = jl.journal_entry_id
       WHERE je.status = 'POSTED' AND je.entry_date <= ?
     ) p ON p.account_id = a.id
     WHERE a.is_postable = 1 AND a.class IN ('ASSET', 'LIABILITY', 'EQUITY')
     GROUP BY a.id, a.code, a.name, a.class, a.normal_side, a.is_control
     ORDER BY a.code ASC`,
    [asOf]
  );

  // Prior years' nominal net profit (< fiscalYearStart)
  const priorNominal = await queryRows<RowDataPacket>(
    conn,
    `SELECT a.class,
            COALESCE(SUM(jl.debit), 0) AS d,
            COALESCE(SUM(jl.credit), 0) AS c
     FROM journal_lines jl
     JOIN journal_entries je ON je.id = jl.journal_entry_id
     JOIN accounts a ON a.id = jl.account_id
     WHERE je.status = 'POSTED'
       AND je.entry_date < ?
       AND a.class IN ('REVENUE', 'COGS', 'EXPENSE', 'OTHER_INCOME')
     GROUP BY a.class`,
    [fiscalYearStart]
  );

  // Current fiscal year nominal net profit (fiscalYearStart .. asOf)
  const ytdNominal = await queryRows<RowDataPacket>(
    conn,
    `SELECT a.class,
            COALESCE(SUM(jl.debit), 0) AS d,
            COALESCE(SUM(jl.credit), 0) AS c
     FROM journal_lines jl
     JOIN journal_entries je ON je.id = jl.journal_entry_id
     JOIN accounts a ON a.id = jl.account_id
     WHERE je.status = 'POSTED'
       AND je.entry_date BETWEEN ? AND ?
       AND a.class IN ('REVENUE', 'COGS', 'EXPENSE', 'OTHER_INCOME')
     GROUP BY a.class`,
    [fiscalYearStart, asOf]
  );

  const calcNominalNet = (rows: RowDataPacket[]): Decimal => {
    let net = dec(0);
    for (const r of rows) {
      const cls = String(r.class);
      const d = dec(r.d);
      const c = dec(r.c);
      if (cls === "REVENUE" || cls === "OTHER_INCOME") {
        net = net.plus(c.minus(d));
      } else {
        net = net.minus(d.minus(c));
      }
    }
    return net;
  };

  const priorUnclosedEarnings = calcNominalNet(priorNominal);
  const currentYearEarnings = calcNominalNet(ytdNominal);

  const assets: any[] = [];
  const liabilities: any[] = [];
  const equity: any[] = [];

  let totalAssets = dec(0);
  let totalLiabilities = dec(0);
  let totalEquity = dec(0);

  for (const r of permRows) {
    const cls = String(r.class);
    const bal = signedBalanceForAccount(cls, dec(r.total_debit), dec(r.total_credit));
    if (bal.isZero() && !["1101", "1102", "1103", "1104", "1105", "2101", "2102", "3101"].includes(String(r.code))) {
      continue;
    }

    const entry = {
      account_id: String(r.id),
      code: String(r.code),
      name: String(r.name),
      is_control: Boolean(r.is_control),
      balance: idrStr(bal)
    };

    if (cls === "ASSET") {
      assets.push(entry);
      totalAssets = totalAssets.plus(bal);
    } else if (cls === "LIABILITY") {
      liabilities.push(entry);
      totalLiabilities = totalLiabilities.plus(bal);
    } else if (cls === "EQUITY") {
      equity.push(entry);
      totalEquity = totalEquity.plus(bal);
    }
  }

  if (!priorUnclosedEarnings.isZero()) {
    equity.push({
      account_id: null,
      code: "3102-HIST",
      name: "Saldo laba tahun-tahun sebelumnya (belum ditutup)",
      is_control: false,
      balance: idrStr(priorUnclosedEarnings)
    });
    totalEquity = totalEquity.plus(priorUnclosedEarnings);
  }

  equity.push({
    account_id: null,
    code: "3199-YTD",
    name: `Laba/(Rugi) tahun berjalan (${fiscalYearStart} s.d. ${asOf})`,
    is_control: false,
    balance: idrStr(currentYearEarnings)
  });
  totalEquity = totalEquity.plus(currentYearEarnings);

  const totalLiabilitiesAndEquity = totalLiabilities.plus(totalEquity);
  const balanceDifference = totalAssets.minus(totalLiabilitiesAndEquity);

  return {
    as_of: asOf,
    assets,
    liabilities,
    equity,
    totals: {
      total_assets: idrStr(totalAssets),
      total_liabilities: idrStr(totalLiabilities),
      total_equity: idrStr(totalEquity),
      total_liabilities_and_equity: idrStr(totalLiabilitiesAndEquity),
      balance_difference: idrStr(balanceDifference),
      is_balanced: balanceDifference.isZero()
    }
  };
}

/**
 * 4. DIRECT CASH FLOW STATEMENT (Arus Kas Langsung)
 * Strictly inspects ONLY is_cash_equivalent = 1 lines (1101 Kas & 1102 Bank).
 * Excludes OPENING from period flows, eliminates INTERNAL_TRANSFER, and reconciles
 * opening_balance + net_change === ending_balance (Section 8).
 */
export async function getDirectCashFlowReport(conn: DbConn, from: string, to: string) {
  // Opening cash & bank: all movements strictly BEFORE `from`, PLUS any OPENING-classified entries within [from, to]
  const openPriorRow = await queryOne<RowDataPacket>(
    conn,
    `SELECT COALESCE(SUM(jl.debit - jl.credit), 0) AS net_amt
     FROM journal_lines jl
     JOIN journal_entries je ON je.id = jl.journal_entry_id
     JOIN accounts a ON a.id = jl.account_id
     WHERE je.status = 'POSTED'
       AND a.is_cash_equivalent = 1
       AND (je.entry_date < ? OR (je.entry_date BETWEEN ? AND ? AND jl.cash_flow_class = 'OPENING'))`,
    [from, from, to]
  );

  // Period movements excluding OPENING and eliminating INTERNAL_TRANSFER
  const periodLines = await queryRows<RowDataPacket>(
    conn,
    `SELECT jl.cash_flow_class, be.event_type,
            COALESCE(SUM(jl.debit), 0) AS inflow,
            COALESCE(SUM(jl.credit), 0) AS outflow
     FROM journal_lines jl
     JOIN journal_entries je ON je.id = jl.journal_entry_id
     JOIN business_events be ON be.id = je.event_id
     JOIN accounts a ON a.id = jl.account_id
     WHERE je.status = 'POSTED'
       AND a.is_cash_equivalent = 1
       AND je.entry_date BETWEEN ? AND ?
       AND jl.cash_flow_class IN ('OPERATING', 'INVESTING', 'FINANCING')
     GROUP BY jl.cash_flow_class, be.event_type
     ORDER BY jl.cash_flow_class, be.event_type`,
    [from, to]
  );

  const internalCheckRow = await queryOne<RowDataPacket>(
    conn,
    `SELECT COALESCE(SUM(jl.debit - jl.credit), 0) AS net_internal
     FROM journal_lines jl
     JOIN journal_entries je ON je.id = jl.journal_entry_id
     JOIN accounts a ON a.id = jl.account_id
     WHERE je.status = 'POSTED'
       AND a.is_cash_equivalent = 1
       AND je.entry_date BETWEEN ? AND ?
       AND jl.cash_flow_class = 'INTERNAL_TRANSFER'`,
    [from, to]
  );

  const endingRow = await queryOne<RowDataPacket>(
    conn,
    `SELECT COALESCE(SUM(jl.debit - jl.credit), 0) AS net_amt
     FROM journal_lines jl
     JOIN journal_entries je ON je.id = jl.journal_entry_id
     JOIN accounts a ON a.id = jl.account_id
     WHERE je.status = 'POSTED'
       AND a.is_cash_equivalent = 1
       AND je.entry_date <= ?`,
    [to]
  );

  const sections: Record<"OPERATING" | "INVESTING" | "FINANCING", { items: any[]; net: Decimal }> = {
    OPERATING: { items: [], net: dec(0) },
    INVESTING: { items: [], net: dec(0) },
    FINANCING: { items: [], net: dec(0) }
  };

  for (const r of periodLines) {
    const cls = String(r.cash_flow_class) as "OPERATING" | "INVESTING" | "FINANCING";
    const inflow = dec(r.inflow);
    const outflow = dec(r.outflow);
    const net = inflow.minus(outflow);
    sections[cls].items.push({
      event_type: String(r.event_type),
      inflow: idrStr(inflow),
      outflow: idrStr(outflow),
      net: idrStr(net)
    });
    sections[cls].net = sections[cls].net.plus(net);
  }

  const openingBalance = dec(openPriorRow!.net_amt);
  const netCashChange = sections.OPERATING.net
    .plus(sections.INVESTING.net)
    .plus(sections.FINANCING.net);
  const computedEnding = openingBalance.plus(netCashChange);
  const ledgerEnding = dec(endingRow!.net_amt);
  const internalEliminationDiff = dec(internalCheckRow!.net_internal);

  return {
    from,
    to,
    opening_balance: idrStr(openingBalance),
    operating: {
      items: sections.OPERATING.items,
      net: idrStr(sections.OPERATING.net)
    },
    investing: {
      items: sections.INVESTING.items,
      net: idrStr(sections.INVESTING.net)
    },
    financing: {
      items: sections.FINANCING.items,
      net: idrStr(sections.FINANCING.net)
    },
    net_cash_change: idrStr(netCashChange),
    ending_balance: idrStr(computedEnding),
    ledger_ending_balance: idrStr(ledgerEnding),
    internal_transfer_net: idrStr(internalEliminationDiff),
    reconciliation_diff: idrStr(computedEnding.minus(ledgerEnding))
  };
}

/**
 * 5. GENERAL LEDGER (Buku Besar) with running balance and source document links
 */
export async function getGeneralLedgerReport(
  conn: DbConn,
  params: { accountId?: string; accountCode?: string; from: string; to: string }
) {
  let accountRow: RowDataPacket | null = null;
  if (params.accountId) {
    accountRow = await queryOne<RowDataPacket>(conn, `SELECT * FROM accounts WHERE id = ?`, [params.accountId]);
  } else if (params.accountCode) {
    accountRow = await queryOne<RowDataPacket>(conn, `SELECT * FROM accounts WHERE code = ?`, [params.accountCode]);
  } else {
    accountRow = await queryOne<RowDataPacket>(conn, `SELECT * FROM accounts WHERE code = '1101' LIMIT 1`);
  }
  if (!accountRow) {
    return { account: null, from: params.from, to: params.to, opening_balance: "0", entries: [], ending_balance: "0" };
  }

  const openRow = await queryOne<RowDataPacket>(
    conn,
    `SELECT COALESCE(SUM(jl.debit), 0) AS d, COALESCE(SUM(jl.credit), 0) AS c
     FROM journal_lines jl
     JOIN journal_entries je ON je.id = jl.journal_entry_id
     WHERE je.status = 'POSTED' AND jl.account_id = ? AND je.entry_date < ?`,
    [accountRow.id, params.from]
  );

  const opening = signedBalanceForAccount(String(accountRow.class), dec(openRow!.d), dec(openRow!.c));

  const lines = await queryRows<RowDataPacket>(
    conn,
    `SELECT je.id AS journal_entry_id, je.journal_no, je.entry_date, je.posted_at, je.description,
            be.event_type, be.source_type, be.source_id,
            jl.id AS journal_line_id, jl.line_no, jl.debit, jl.credit, jl.memo, jl.shift_id, jl.order_id, jl.supplier_id
     FROM journal_lines jl
     JOIN journal_entries je ON je.id = jl.journal_entry_id
     JOIN business_events be ON be.id = je.event_id
     WHERE je.status = 'POSTED' AND jl.account_id = ? AND je.entry_date BETWEEN ? AND ?
     ORDER BY je.entry_date ASC, je.posted_at ASC, je.id ASC, jl.line_no ASC`,
    [accountRow.id, params.from, params.to]
  );

  let running = opening;
  const entries = lines.map((l) => {
    const delta = signedBalanceForAccount(String(accountRow!.class), dec(l.debit), dec(l.credit));
    running = running.plus(delta);
    return {
      journal_entry_id: String(l.journal_entry_id),
      journal_no: String(l.journal_no),
      journal_line_id: String(l.journal_line_id),
      entry_date: String(l.entry_date),
      posted_at: String(l.posted_at),
      description: String(l.description),
      memo: l.memo ? String(l.memo) : null,
      event_type: String(l.event_type),
      source_type: String(l.source_type),
      source_id: String(l.source_id),
      debit: String(l.debit),
      credit: String(l.credit),
      running_balance: idrStr(running)
    };
  });

  return {
    account: {
      id: String(accountRow.id),
      code: String(accountRow.code),
      name: String(accountRow.name),
      class: String(accountRow.class),
      normal_side: String(accountRow.normal_side)
    },
    from: params.from,
    to: params.to,
    opening_balance: idrStr(opening),
    entries,
    ending_balance: idrStr(running)
  };
}

/**
 * 6. JOURNAL TURNOVER & CONDENSED DIAGRAM RECONCILIATION (Section 11)
 */
export async function getJournalTurnoverReport(conn: DbConn, from: string, to: string) {
  const totRow = await queryOne<RowDataPacket>(
    conn,
    `SELECT COALESCE(SUM(jl.debit), 0) AS total_debit,
            COALESCE(SUM(jl.credit), 0) AS total_credit,
            COUNT(DISTINCT je.id) AS entry_count
     FROM journal_lines jl
     JOIN journal_entries je ON je.id = jl.journal_entry_id
     WHERE je.status = 'POSTED' AND je.entry_date BETWEEN ? AND ?`,
    [from, to]
  );

  const ar1103Row = await queryOne<RowDataPacket>(
    conn,
    `SELECT COALESCE(SUM(jl.debit), 0) AS ar_debit,
            COALESCE(SUM(jl.credit), 0) AS ar_credit
     FROM journal_lines jl
     JOIN journal_entries je ON je.id = jl.journal_entry_id
     JOIN account_mappings am ON am.account_id = jl.account_id AND am.business_key = 'AR_CUSTOMER'
     WHERE je.status = 'POSTED' AND je.entry_date BETWEEN ? AND ?`,
    [from, to]
  );

  const detailedD = dec(totRow!.total_debit);
  const detailedC = dec(totRow!.total_credit);
  const arClearing = Decimal.min(dec(ar1103Row!.ar_debit), dec(ar1103Row!.ar_credit));

  return {
    from,
    to,
    entry_count: Number(totRow!.entry_count),
    detailed_total_debit: idrStr(detailedD),
    detailed_total_credit: idrStr(detailedC),
    ar_customer_offset_turnover: idrStr(arClearing),
    condensed_diagram_debit: idrStr(detailedD.minus(arClearing)),
    condensed_diagram_credit: idrStr(detailedC.minus(arClearing)),
    is_balanced: detailedD.equals(detailedC)
  };
}

/**
 * 7. SALES & COGS/MARGIN REPORT
 */
export async function getSalesAndMarginReport(conn: DbConn, from: string, to: string) {
  const pl = await getProfitLossReport(conn, from, to);

  const byMenu = await queryRows<RowDataPacket>(
    conn,
    `SELECT mi.id AS menu_item_id, mi.sku, oi.name_snapshot AS menu_name, mc.name AS category_name,
            SUM(fi.qty) AS qty_served,
            SUM(fi.qty * fi.price_snapshot) AS gross_sales,
            SUM(fi.discount_allocated) AS discounts,
            SUM(fi.net_amount) AS net_sales,
            SUM(fi.cogs_amount) AS cogs_total
     FROM fulfillment_items fi
     JOIN fulfillments f ON f.id = fi.fulfillment_id
     JOIN order_items oi ON oi.id = fi.order_item_id
     JOIN menu_items mi ON mi.id = oi.menu_item_id
     JOIN menu_categories mc ON mc.id = mi.category_id
     WHERE f.business_date BETWEEN ? AND ?
     GROUP BY mi.id, mi.sku, oi.name_snapshot, mc.name
     ORDER BY net_sales DESC`,
    [from, to]
  );

  const byDay = await queryRows<RowDataPacket>(
    conn,
    `SELECT f.business_date,
            COUNT(DISTINCT f.order_id) AS order_count,
            COALESCE(SUM(f.gross_amount), 0) AS gross_sales,
            COALESCE(SUM(f.discount_amount), 0) AS discounts,
            COALESCE(SUM(f.net_amount), 0) AS net_sales,
            COALESCE(SUM(f.total_cogs), 0) AS cogs_total
     FROM fulfillments f
     WHERE f.business_date BETWEEN ? AND ?
     GROUP BY f.business_date
     ORDER BY f.business_date ASC`,
    [from, to]
  );

  const byHour = await queryRows<RowDataPacket>(
    conn,
    `SELECT HOUR(CONVERT_TZ(f.served_at, '+00:00', '+07:00')) AS hour_wib,
            COUNT(DISTINCT f.order_id) AS order_count,
            COALESCE(SUM(f.net_amount), 0) AS net_sales
     FROM fulfillments f
     WHERE f.business_date BETWEEN ? AND ?
     GROUP BY hour_wib
     ORDER BY hour_wib ASC`,
    [from, to]
  );

  const orderCountRow = await queryOne<RowDataPacket>(
    conn,
    `SELECT COUNT(DISTINCT f.order_id) AS order_count,
            COALESCE(SUM(fi.qty), 0) AS total_portions
     FROM fulfillments f
     JOIN fulfillment_items fi ON fi.fulfillment_id = f.id
     WHERE f.business_date BETWEEN ? AND ?`,
    [from, to]
  );

  const orderCount = Number(orderCountRow!.order_count);
  const netSales = dec(pl.summary.net_sales);
  const avgTx = orderCount > 0 ? idrStr(netSales.div(orderCount)) : "0";

  return {
    from,
    to,
    summary: {
      ...pl.summary,
      transaction_count: orderCount,
      total_portions: Number(orderCountRow!.total_portions),
      avg_transaction_value: avgTx
    },
    by_menu: byMenu.map((m) => {
      const net = dec(m.net_sales);
      const cogs = dec(m.cogs_total);
      const gp = net.minus(cogs);
      return {
        menu_item_id: String(m.menu_item_id),
        sku: String(m.sku),
        menu_name: String(m.menu_name),
        category_name: String(m.category_name),
        qty_served: Number(m.qty_served),
        gross_sales: String(m.gross_sales),
        discounts: String(m.discounts),
        net_sales: idrStr(net),
        cogs: idrStr(cogs),
        gross_profit: idrStr(gp),
        margin_pct: net.gt(0) ? gp.div(net).mul(100).toDecimalPlaces(2).toFixed(2) : null
      };
    }),
    by_day: byDay.map((d) => ({
      business_date: String(d.business_date),
      order_count: Number(d.order_count),
      gross_sales: String(d.gross_sales),
      discounts: String(d.discounts),
      net_sales: String(d.net_sales),
      cogs: String(d.cogs_total)
    })),
    by_hour: byHour.map((h) => ({
      hour_wib: Number(h.hour_wib),
      order_count: Number(h.order_count),
      net_sales: String(h.net_sales)
    }))
  };
}

/**
 * 8. HISTORICAL INVENTORY REPORT (Persediaan from stock_movements up to cutoff date)
 */
export async function getInventoryReport(conn: DbConn, from: string, to: string) {
  const rows = await queryRows<RowDataPacket>(
    conn,
    `SELECT i.id AS ingredient_id, i.sku, i.name, u.code AS unit_code, i.minimum_qty,
            ib.reserved_qty AS live_reserved_qty,
            COALESCE(SUM(CASE WHEN sm.business_date < ? THEN sm.qty_delta ELSE 0 END), 0) AS open_qty,
            COALESCE(SUM(CASE WHEN sm.business_date < ? THEN sm.value_delta ELSE 0 END), 0) AS open_val,
            COALESCE(SUM(CASE WHEN sm.business_date BETWEEN ? AND ? AND sm.movement_type = 'PURCHASE_RECEIPT' THEN sm.qty_delta ELSE 0 END), 0) AS purchase_qty,
            COALESCE(SUM(CASE WHEN sm.business_date BETWEEN ? AND ? AND sm.movement_type = 'PURCHASE_RECEIPT' THEN sm.value_delta ELSE 0 END), 0) AS purchase_val,
            COALESCE(SUM(CASE WHEN sm.business_date BETWEEN ? AND ? AND sm.movement_type = 'RECIPE_USAGE' THEN -sm.qty_delta ELSE 0 END), 0) AS usage_qty,
            COALESCE(SUM(CASE WHEN sm.business_date BETWEEN ? AND ? AND sm.movement_type = 'RECIPE_USAGE' THEN -sm.value_delta ELSE 0 END), 0) AS usage_val,
            COALESCE(SUM(CASE WHEN sm.business_date BETWEEN ? AND ? AND sm.movement_type IN ('WASTE', 'STOCK_COUNT_LOSS') THEN -sm.qty_delta ELSE 0 END), 0) AS waste_qty,
            COALESCE(SUM(CASE WHEN sm.business_date BETWEEN ? AND ? AND sm.movement_type IN ('WASTE', 'STOCK_COUNT_LOSS') THEN -sm.value_delta ELSE 0 END), 0) AS waste_val,
            COALESCE(SUM(CASE WHEN sm.business_date BETWEEN ? AND ? AND sm.movement_type IN ('STOCK_COUNT_GAIN', 'RESTOCK_CORRECTION', 'OPENING_BALANCE') THEN sm.qty_delta ELSE 0 END), 0) AS adj_in_qty,
            COALESCE(SUM(CASE WHEN sm.business_date BETWEEN ? AND ? AND sm.movement_type IN ('STOCK_COUNT_GAIN', 'RESTOCK_CORRECTION', 'OPENING_BALANCE') THEN sm.value_delta ELSE 0 END), 0) AS adj_in_val,
            COALESCE(SUM(CASE WHEN sm.business_date <= ? THEN sm.qty_delta ELSE 0 END), 0) AS end_qty,
            COALESCE(SUM(CASE WHEN sm.business_date <= ? THEN sm.value_delta ELSE 0 END), 0) AS end_val
     FROM ingredients i
     JOIN units u ON u.id = i.base_unit_id
     LEFT JOIN inventory_balances ib ON ib.ingredient_id = i.id
     LEFT JOIN stock_movements sm ON sm.ingredient_id = i.id AND sm.business_date <= ?
     WHERE i.is_active = 1
     GROUP BY i.id, i.sku, i.name, u.code, i.minimum_qty, ib.reserved_qty
     ORDER BY i.name ASC`,
    [from, from, from, to, from, to, from, to, from, to, from, to, from, to, from, to, from, to, to, to, to]
  );

  let totalEndValue = dec(0);
  const items = rows.map((r) => {
    const endQty = dec(r.end_qty);
    const endVal = dec(r.end_val);
    const avgCost = endQty.gt(0) ? endVal.div(endQty).toDecimalPlaces(4).toFixed(4) : "0";
    totalEndValue = totalEndValue.plus(endVal);
    return {
      ingredient_id: String(r.ingredient_id),
      sku: String(r.sku),
      name: String(r.name),
      unit_code: String(r.unit_code),
      minimum_qty: String(r.minimum_qty),
      opening_qty: qtyStr(r.open_qty),
      opening_value: idrStr(r.open_val),
      purchase_qty: qtyStr(r.purchase_qty),
      purchase_value: idrStr(r.purchase_val),
      usage_qty: qtyStr(r.usage_qty),
      usage_value: idrStr(r.usage_val),
      waste_qty: qtyStr(r.waste_qty),
      waste_value: idrStr(r.waste_val),
      adjustment_in_qty: qtyStr(r.adj_in_qty),
      adjustment_in_value: idrStr(r.adj_in_val),
      ending_qty: qtyStr(endQty),
      ending_value: idrStr(endVal),
      avg_unit_cost: avgCost,
      live_reserved_qty: qtyStr(r.live_reserved_qty ?? 0),
      below_minimum: endQty.lt(dec(r.minimum_qty))
    };
  });

  return {
    from,
    to,
    items,
    total_ending_value: idrStr(totalEndValue)
  };
}

/**
 * 9. PURCHASES & PAYABLES AGING AS OF `asOf` DATE (Section 8)
 */
export async function getPayablesAgingReport(conn: DbConn, asOf: string) {
  const purchaseRows = await queryRows<RowDataPacket>(
    conn,
    `SELECT p.id, p.purchase_no AS doc_no, p.supplier_invoice_no, s.name AS counterparty,
            p.business_date, p.due_date, p.total_amount, p.paid_at_posting,
            COALESCE((SELECT SUM(pp.amount) FROM payable_payments pp WHERE pp.purchase_id = p.id AND pp.status = 'POSTED' AND pp.business_date <= ?), 0) AS sub_paid,
            DATEDIFF(?, p.due_date) AS days_past_due
     FROM purchases p
     JOIN suppliers s ON s.id = p.supplier_id
     WHERE p.status = 'POSTED' AND p.business_date <= ?
     ORDER BY p.due_date ASC, p.id ASC`,
    [asOf, asOf, asOf]
  );

  const expenseRows = await queryRows<RowDataPacket>(
    conn,
    `SELECT e.id, e.expense_no AS doc_no, a.name AS account_name, e.payee AS counterparty,
            e.business_date, e.due_date, e.total_amount, e.paid_at_posting,
            COALESCE((SELECT SUM(pp.amount) FROM payable_payments pp WHERE pp.expense_id = e.id AND pp.status = 'POSTED' AND pp.business_date <= ?), 0) AS sub_paid,
            DATEDIFF(?, e.due_date) AS days_past_due
     FROM expenses e
     JOIN accounts a ON a.id = e.expense_account_id
     WHERE e.status = 'POSTED' AND e.business_date <= ?
     ORDER BY e.due_date ASC, e.id ASC`,
    [asOf, asOf, asOf]
  );

  const buckets = {
    not_due: dec(0),
    d1_30: dec(0),
    d31_60: dec(0),
    d61_90: dec(0),
    gt_90: dec(0)
  };

  let supplierTotal = dec(0);
  let expenseTotal = dec(0);

  const mapRow = (type: "PURCHASE" | "EXPENSE", r: RowDataPacket) => {
    const total = dec(r.total_amount);
    const paid = dec(r.paid_at_posting).plus(dec(r.sub_paid));
    const remaining = total.minus(paid);
    const dpd = Number(r.days_past_due);
    let bucket = "BELUM_JATUH_TEMPO";
    if (remaining.gt(0)) {
      if (dpd <= 0) {
        bucket = "BELUM_JATUH_TEMPO";
        buckets.not_due = buckets.not_due.plus(remaining);
      } else if (dpd <= 30) {
        bucket = "1_30_HARI";
        buckets.d1_30 = buckets.d1_30.plus(remaining);
      } else if (dpd <= 60) {
        bucket = "31_60_HARI";
        buckets.d31_60 = buckets.d31_60.plus(remaining);
      } else if (dpd <= 90) {
        bucket = "61_90_HARI";
        buckets.d61_90 = buckets.d61_90.plus(remaining);
      } else {
        bucket = "LEBIH_90_HARI";
        buckets.gt_90 = buckets.gt_90.plus(remaining);
      }
      if (type === "PURCHASE") supplierTotal = supplierTotal.plus(remaining);
      else expenseTotal = expenseTotal.plus(remaining);
    }

    return {
      type,
      id: String(r.id),
      doc_no: String(r.doc_no),
      ref: r.supplier_invoice_no ? String(r.supplier_invoice_no) : String(r.account_name ?? ""),
      counterparty: String(r.counterparty),
      business_date: String(r.business_date),
      due_date: String(r.due_date),
      total_amount: idrStr(total),
      paid_as_of: idrStr(paid),
      remaining_as_of: idrStr(remaining),
      days_past_due: dpd,
      aging_bucket: bucket
    };
  };

  const supplierPayables = purchaseRows.map((r) => mapRow("PURCHASE", r));
  const expensePayables = expenseRows.map((r) => mapRow("EXPENSE", r));

  return {
    as_of: asOf,
    supplier_payables: supplierPayables,
    expense_payables: expensePayables,
    totals: {
      supplier_payable_total: idrStr(supplierTotal),
      expense_payable_total: idrStr(expenseTotal),
      grand_payable_total: idrStr(supplierTotal.plus(expenseTotal)),
      aging: {
        not_due: idrStr(buckets.not_due),
        d1_30: idrStr(buckets.d1_30),
        d31_60: idrStr(buckets.d31_60),
        d61_90: idrStr(buckets.d61_90),
        gt_90: idrStr(buckets.gt_90)
      }
    }
  };
}

/**
 * 10. AUTOMATIC SUBLEDGER-TO-GL RECONCILIATION (Section 8 & Section 11)
 * Compares 1103, 1104, 1105, 2101, 2102, 2104 against exact transaction subledgers as of `asOf`.
 */
export async function getSubledgerReconciliation(conn: DbConn, asOf: string) {
  const bs = await getBalanceSheetReport(conn, asOf);
  const tb = await getTrialBalanceReport(conn, "2000-01-01", asOf);

  const glByCode = new Map<string, Decimal>();
  for (const row of [...bs.assets, ...bs.liabilities, ...bs.equity]) {
    glByCode.set(String(row.code), dec(row.balance));
  }
  const glVal = (code: string) => glByCode.get(code) ?? dec(0);

  // 1103 Customer AR subledger as of `asOf` = fulfillments(<=asOf) - succeeded payments(<=asOf)
  const arSubRow = await queryOne<RowDataPacket>(
    conn,
    `SELECT
       COALESCE((SELECT SUM(net_amount) FROM fulfillments WHERE business_date <= ?), 0) AS billed,
       COALESCE((SELECT SUM(amount_applied) FROM payments WHERE status = 'SUCCEEDED' AND business_date <= ?), 0) AS paid`,
    [asOf, asOf]
  );
  const sub1103 = dec(arSubRow!.billed).minus(dec(arSubRow!.paid));

  // 1104 QRIS AR subledger as of `asOf`
  const qrisList = await listOutstandingQrisPayments(conn, asOf);
  const sub1104 = qrisList.reduce((acc, q) => acc.plus(dec(q.outstanding_amount)), dec(0));

  // 1105 Historical Inventory Stock Card Value as of `asOf`
  const invReport = await getInventoryReport(conn, "2000-01-01", asOf);
  const sub1105 = dec(invReport.total_ending_value);

  // 2101 & 2102 Payables subledger as of `asOf`
  const apReport = await getPayablesAgingReport(conn, asOf);
  const sub2101 = dec(apReport.totals.supplier_payable_total);
  const sub2102 = dec(apReport.totals.expense_payable_total);

  // 2104 Authorized unpaid refund liability as of `asOf`
  const refRow = await queryOne<RowDataPacket>(
    conn,
    `SELECT COALESCE(SUM(amount), 0) AS open_refund
     FROM refunds
     WHERE business_date <= ? AND status IN ('AUTHORIZED', 'PENDING_PAYOUT')`,
    [asOf]
  );
  const sub2104 = dec(refRow!.open_refund);

  const checks = [
    { key: "AR_CUSTOMER", account_code: "1103", label: "Piutang Pelanggan", gl_balance: idrStr(glVal("1103")), subledger_balance: idrStr(sub1103), diff: idrStr(glVal("1103").minus(sub1103)) },
    { key: "AR_QRIS", account_code: "1104", label: "Piutang QRIS", gl_balance: idrStr(glVal("1104")), subledger_balance: idrStr(sub1104), diff: idrStr(glVal("1104").minus(sub1104)) },
    { key: "INVENTORY", account_code: "1105", label: "Persediaan Bahan (Kartu Stok)", gl_balance: idrStr(glVal("1105")), subledger_balance: idrStr(sub1105), diff: idrStr(glVal("1105").minus(sub1105)) },
    { key: "AP_SUPPLIER", account_code: "2101", label: "Utang Pemasok", gl_balance: idrStr(glVal("2101")), subledger_balance: idrStr(sub2101), diff: idrStr(glVal("2101").minus(sub2101)) },
    { key: "AP_EXPENSE", account_code: "2102", label: "Utang Beban", gl_balance: idrStr(glVal("2102")), subledger_balance: idrStr(sub2102), diff: idrStr(glVal("2102").minus(sub2102)) },
    { key: "REFUND_PAYABLE", account_code: "2104", label: "Utang Pengembalian Dana", gl_balance: idrStr(glVal("2104")), subledger_balance: idrStr(sub2104), diff: idrStr(glVal("2104").minus(sub2104)) }
  ];

  const allSubledgersMatch = checks.every((c) => c.diff === "0");

  return {
    as_of: asOf,
    trial_balance_balanced: tb.is_balanced,
    balance_sheet_diff: bs.totals.balance_difference,
    all_subledgers_matched: allSubledgersMatch && tb.is_balanced && bs.totals.is_balanced,
    checks
  };
}

/**
 * 11. OWNER DASHBOARD KPI SUMMARY (Section 4)
 */
export async function getOwnerDashboard(conn: DbConn, from?: string, to?: string) {
  const today = businessDateJakarta();
  const startDate = from ?? today;
  const endDate = to ?? today;

  const sales = await getSalesAndMarginReport(conn, startDate, endDate);
  const bs = await getBalanceSheetReport(conn, endDate);
  const cf = await getDirectCashFlowReport(conn, startDate, endDate);
  const inv = await getInventoryReport(conn, startDate, endDate);
  const ap = await getPayablesAgingReport(conn, endDate);
  const recon = await getSubledgerReconciliation(conn, endDate);

  const balMap = new Map<string, string>();
  for (const row of [...bs.assets, ...bs.liabilities]) {
    balMap.set(row.code, row.balance);
  }

  // Compute cash received during period (Cash sales + QRIS net settled) distinct from accrual revenue
  const cashReceivedPeriod = cf.operating.items
    .filter((i) => i.event_type === "PAYMENT_CASH_RECEIVED" || i.event_type === "QRIS_SETTLEMENT_POSTED")
    .reduce((acc, i) => acc.plus(dec(i.inflow)), dec(0));

  const lowStockItems = inv.items.filter((i) => i.below_minimum);

  return {
    from: startDate,
    to: endDate,
    kpis: {
      net_sales: sales.summary.net_sales,
      cash_received_period: idrStr(cashReceivedPeriod),
      transaction_count: sales.summary.transaction_count,
      avg_transaction_value: sales.summary.avg_transaction_value,
      cogs: sales.summary.cogs,
      gross_profit: sales.summary.gross_profit,
      gross_margin_pct: sales.summary.gross_margin_pct,
      operating_expenses: sales.summary.operating_expenses,
      net_profit: sales.summary.net_profit,
      cash_drawer: balMap.get("1101") ?? "0",
      bank_balance: balMap.get("1102") ?? "0",
      cash_and_bank_total: idrStr(dec(balMap.get("1101") ?? "0").plus(dec(balMap.get("1102") ?? "0"))),
      ar_customer: balMap.get("1103") ?? "0",
      ar_qris: balMap.get("1104") ?? "0",
      inventory_value: balMap.get("1105") ?? "0",
      payables_total: ap.totals.grand_payable_total,
      low_stock_count: lowStockItems.length
    },
    trends: sales.by_day,
    top_menus: sales.by_menu.slice(0, 10),
    low_stock_items: lowStockItems,
    reconciliation_ok: recon.all_subledgers_matched
  };
}
