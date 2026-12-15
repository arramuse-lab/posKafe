import { PoolConnection, RowDataPacket } from "mysql2/promise";
import { execSql, queryOne } from "../config/db.js";

const PREFIX_MAP: Record<string, string> = {
  SHIFT: "SIF",
  ORDER: "ORD",
  TICKET: "TKT",
  FULFILLMENT: "FUL",
  PAYMENT: "PAY",
  RECEIPT: "STR",
  REFUND: "RFD",
  QRIS_SETTLEMENT: "QRS",
  PURCHASE: "PO",
  EXPENSE: "BBN",
  PAYABLE_PAYMENT: "BYR",
  TREASURY: "KAS",
  STOCK_ADJUSTMENT: "ADJ",
  STOCK_COUNT: "OPN",
  MANUAL_ADJUSTMENT: "MNL",
  JOURNAL: "JRN"
};

/**
 * Generates sequential gap-safe document numbers inside the active MySQL transaction
 * using row-level lock on number_sequences(document_type, business_date).
 */
export async function nextDocumentNo(
  conn: PoolConnection,
  documentType: string,
  businessDate: string
): Promise<string> {
  await execSql(
    conn,
    `INSERT INTO number_sequences (document_type, business_date, last_number)
     VALUES (?, ?, 0)
     ON DUPLICATE KEY UPDATE last_number = last_number`,
    [documentType, businessDate]
  );

  const row = await queryOne<RowDataPacket>(
    conn,
    `SELECT id, last_number FROM number_sequences
     WHERE document_type = ? AND business_date = ?
     FOR UPDATE`,
    [documentType, businessDate]
  );

  const nextNum = Number(row!.last_number) + 1;
  await execSql(
    conn,
    `UPDATE number_sequences SET last_number = ? WHERE id = ?`,
    [nextNum, row!.id]
  );

  const prefix = PREFIX_MAP[documentType] || documentType.slice(0, 3).toUpperCase();
  const compactDate = businessDate.replace(/-/g, "");
  return `${prefix}-${compactDate}-${String(nextNum).padStart(4, "0")}`;
}
