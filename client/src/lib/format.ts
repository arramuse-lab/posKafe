export function formatRupiah(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "Rp0";
  const str = String(value).trim();
  const isNeg = str.startsWith("-");
  const clean = str.replace(/^-/, "").split(".")[0].replace(/[^0-9]/g, "") || "0";
  const formatted = clean.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return isNeg && clean !== "0" ? `-Rp${formatted}` : `Rp${formatted}`;
}

export function formatQty(value: string | number | null | undefined, unit?: string): string {
  if (value === null || value === undefined || value === "") return "0";
  const num = Number(value);
  if (!Number.isFinite(num)) return String(value);
  const s = Number.isInteger(num) ? String(num) : num.toFixed(2).replace(/\.?0+$/, "");
  return unit ? `${s} ${unit}` : s;
}

export function formatDateId(isoDate: string | null | undefined): string {
  if (!isoDate) return "-";
  const clean = isoDate.slice(0, 10);
  const [y, m, d] = clean.split("-");
  if (!y || !m || !d) return isoDate;
  return `${d}/${m}/${y}`;
}

export function formatDateTimeWib(utcStr: string | null | undefined): string {
  if (!utcStr) return "-";
  const normalized = utcStr.includes("T") ? utcStr : utcStr.replace(" ", "T") + "Z";
  const dt = new Date(normalized);
  if (Number.isNaN(dt.getTime())) return utcStr;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).formatToParts(dt);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${get("day")}/${get("month")}/${get("year")} ${get("hour")}:${get("minute")} WIB`;
}

export function todayJakartaIso(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function elapsedMinutes(utcStr: string): number {
  const normalized = utcStr.includes("T") ? utcStr : utcStr.replace(" ", "T") + "Z";
  const ms = Date.now() - new Date(normalized).getTime();
  return Math.max(0, Math.floor(ms / 60000));
}
