const JAKARTA_TZ = "Asia/Jakarta";

/**
 * Current UTC timestamp formatted for MySQL DATETIME(6): 'YYYY-MM-DD HH:MM:SS.ffffff'
 */
export function nowUtcSql(date: Date = new Date()): string {
  const iso = date.toISOString(); // 2026-12-15T08:30:12.123Z
  return iso.slice(0, 10) + " " + iso.slice(11, 23) + "000";
}

export function addHoursUtcSql(hours: number, base: Date = new Date()): string {
  return nowUtcSql(new Date(base.getTime() + hours * 3600_000));
}

export function addMinutesUtcSql(minutes: number, base: Date = new Date()): string {
  return nowUtcSql(new Date(base.getTime() + minutes * 60_000));
}

/**
 * Local business date in Asia/Jakarta ('YYYY-MM-DD')
 */
export function businessDateJakarta(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: JAKARTA_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")!.value;
  const month = parts.find((p) => p.type === "month")!.value;
  const day = parts.find((p) => p.type === "day")!.value;
  return `${year}-${month}-${day}`;
}

/**
 * Format YYYY-MM-DD as DD/MM/YYYY
 */
export function formatDateId(isoDate: string): string {
  const clean = isoDate.slice(0, 10);
  const [y, m, d] = clean.split("-");
  if (!y || !m || !d) return isoDate;
  return `${d}/${m}/${y}`;
}

/**
 * Format UTC SQL datetime or Date as 'DD/MM/YYYY HH:mm:ss WIB'
 */
export function formatDateTimeWib(input: Date | string): string {
  const dt =
    input instanceof Date
      ? input
      : new Date(input.includes("T") ? input : input.replace(" ", "T") + "Z");
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: JAKARTA_TZ,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  }).formatToParts(dt);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${get("day")}/${get("month")}/${get("year")} ${get("hour")}:${get("minute")}:${get("second")} WIB`;
}

export function isValidIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}
