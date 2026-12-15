/**
 * Prevents spreadsheet formula injection (CSV/XLSX) on untrusted text fields
 * while preserving numeric fields untouched.
 */
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function sanitizeSpreadsheetText(value: unknown): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (FORMULA_PREFIX.test(str)) {
    return `'${str}`;
  }
  return str;
}
