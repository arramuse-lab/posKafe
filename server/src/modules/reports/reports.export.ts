import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { formatRupiah } from "../../utils/decimal.js";
import { sanitizeSpreadsheetText } from "../../utils/spreadsheet.js";
import { formatDateId, formatDateTimeWib } from "../../utils/time.js";

export interface ExportMeta {
  title: string;
  restaurantName: string;
  restaurantAddress: string;
  periodLabel: string;
  generatedBy: string;
  generatedAtWib: string;
}

export interface TabularExport {
  sheetName: string;
  headers: Array<{ key: string; label: string; type: "text" | "money" | "number" }>;
  rows: Array<Record<string, string | number | null>>;
  summaryRows?: Array<{ label: string; value: string | number; isMoney?: boolean }>;
}

/**
 * Generates an A4 PDF buffer with restaurant identity, WIB timestamp, formatted tables, and totals.
 */
export async function generatePdfBuffer(meta: ExportMeta, table: TabularExport): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 40 });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    // Header
    doc.fontSize(14).font("Helvetica-Bold").fillColor("#14533D").text(meta.restaurantName);
    doc.fontSize(8).font("Helvetica").fillColor("#415249").text(meta.restaurantAddress);
    doc.moveDown(0.5);
    doc.fontSize(12).font("Helvetica-Bold").fillColor("#16231C").text(meta.title);
    doc
      .fontSize(8.5)
      .font("Helvetica")
      .fillColor("#415249")
      .text(`Periode: ${meta.periodLabel}  |  Dicetak: ${meta.generatedAtWib}  |  Oleh: ${meta.generatedBy}`);
    doc.moveDown(0.7);

    // Horizontal divider
    doc.moveTo(40, doc.y).lineTo(555, doc.y).strokeColor("#DED5C5").stroke();
    doc.moveDown(0.5);

    const usableWidth = 515;
    const colCount = table.headers.length;
    const colWidth = usableWidth / Math.max(1, colCount);

    // Table header row
    const headerY = doc.y;
    doc.fontSize(8).font("Helvetica-Bold").fillColor("#16231C");
    table.headers.forEach((h, idx) => {
      doc.text(h.label, 40 + idx * colWidth, headerY, {
        width: colWidth - 4,
        align: h.type === "text" ? "left" : "right"
      });
    });
    doc.moveDown(0.8);
    doc.moveTo(40, doc.y).lineTo(555, doc.y).strokeColor("#14533D").stroke();
    doc.moveDown(0.35);

    // Rows
    doc.font("Helvetica").fontSize(8).fillColor("#16231C");
    for (const row of table.rows) {
      if (doc.y > 760) {
        doc.addPage();
      }
      const rowY = doc.y;
      table.headers.forEach((h, idx) => {
        const raw = row[h.key];
        let text = "";
        if (raw !== null && raw !== undefined) {
          if (h.type === "money") {
            text = formatRupiah(raw);
          } else {
            text = String(raw);
          }
        }
        doc.text(text, 40 + idx * colWidth, rowY, {
          width: colWidth - 4,
          align: h.type === "text" ? "left" : "right"
        });
      });
      doc.moveDown(0.55);
    }

    // Summary footer
    if (table.summaryRows && table.summaryRows.length > 0) {
      doc.moveDown(0.5);
      doc.moveTo(40, doc.y).lineTo(555, doc.y).strokeColor("#14533D").stroke();
      doc.moveDown(0.4);
      doc.font("Helvetica-Bold").fontSize(9);
      for (const s of table.summaryRows) {
        const y = doc.y;
        doc.text(s.label, 40, y, { width: 320, align: "left" });
        doc.text(s.isMoney ? formatRupiah(s.value) : String(s.value), 360, y, {
          width: 195,
          align: "right"
        });
        doc.moveDown(0.45);
      }
    }

    doc.end();
  });
}

/**
 * Generates an XLSX buffer storing monetary & numeric values as genuine Excel numbers
 * and neutralizing formula injection on all user-supplied text fields (Section 2 & Section 10).
 */
export async function generateXlsxBuffer(meta: ExportMeta, table: TabularExport): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = meta.generatedBy;
  wb.created = new Date();

  const ws = wb.addWorksheet(table.sheetName.slice(0, 31));

  ws.addRow([sanitizeSpreadsheetText(meta.restaurantName)]);
  ws.getRow(1).font = { bold: true, size: 13 };
  ws.addRow([sanitizeSpreadsheetText(meta.title)]);
  ws.getRow(2).font = { bold: true, size: 11 };
  ws.addRow([
    sanitizeSpreadsheetText(`Periode: ${meta.periodLabel} | Dicetak: ${meta.generatedAtWib} | Oleh: ${meta.generatedBy}`)
  ]);
  ws.addRow([]);

  const headerRow = ws.addRow(table.headers.map((h) => sanitizeSpreadsheetText(h.label)));
  headerRow.font = { bold: true };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFF2ECE0" }
  };

  for (const row of table.rows) {
    const values = table.headers.map((h) => {
      const raw = row[h.key];
      if (raw === null || raw === undefined || raw === "") return "";
      if (h.type === "money" || h.type === "number") {
        const num = Number(raw);
        return Number.isFinite(num) ? num : 0;
      }
      return sanitizeSpreadsheetText(raw);
    });
    const added = ws.addRow(values);
    table.headers.forEach((h, idx) => {
      if (h.type === "money") {
        added.getCell(idx + 1).numFmt = "#,##0";
      } else if (h.type === "number") {
        added.getCell(idx + 1).numFmt = "#,##0.##";
      }
    });
  }

  if (table.summaryRows && table.summaryRows.length > 0) {
    ws.addRow([]);
    for (const s of table.summaryRows) {
      const val = s.isMoney ? Number(s.value) : typeof s.value === "number" ? s.value : sanitizeSpreadsheetText(s.value);
      const r = ws.addRow([sanitizeSpreadsheetText(s.label), val]);
      r.font = { bold: true };
      if (s.isMoney) {
        r.getCell(2).numFmt = "#,##0";
      }
    }
  }

  ws.columns.forEach((col) => {
    col.width = 20;
  });

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export function buildExportMeta(
  title: string,
  settings: { name?: string; address?: string } | null,
  from: string | undefined,
  to: string | undefined,
  asOf: string | undefined,
  generatedBy: string
): ExportMeta {
  const periodLabel = asOf
    ? `Per tanggal ${formatDateId(asOf)}`
    : `${formatDateId(from || "")} s.d. ${formatDateId(to || "")}`;
  return {
    title,
    restaurantName: settings?.name || "Restoran Omon Omon",
    restaurantAddress: settings?.address || "",
    periodLabel,
    generatedBy,
    generatedAtWib: formatDateTimeWib(new Date())
  };
}
