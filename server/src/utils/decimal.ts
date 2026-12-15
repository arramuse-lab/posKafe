import { Decimal } from "decimal.js";

Decimal.set({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP
});

export { Decimal };

export type NumericInput = string | number | Decimal;

export function dec(v: NumericInput): Decimal {
  return new Decimal(v);
}

/**
 * Round half-up to full Indonesian Rupiah (integer string).
 */
export function roundIdr(v: NumericInput): Decimal {
  return dec(v).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
}

export function idrStr(v: NumericInput): string {
  return roundIdr(v).toFixed(0);
}

export function qtyStr(v: NumericInput): string {
  return dec(v).toDecimalPlaces(6, Decimal.ROUND_HALF_UP).toFixed(6);
}

export function costStr(v: NumericInput): string {
  return dec(v).toDecimalPlaces(10, Decimal.ROUND_HALF_UP).toFixed(10);
}

export function factorStr(v: NumericInput): string {
  return dec(v).toDecimalPlaces(8, Decimal.ROUND_HALF_UP).toFixed(8);
}

/**
 * Largest-remainder integer allocation (Hamilton method) with deterministic ID tie-breaker.
 * Guarantees sum(allocations) === totalInt with zero rupiah drift.
 */
export function allocateLargestRemainder(
  totalInt: NumericInput,
  items: Array<{ id: string | number; weight: NumericInput }>
): Map<string, Decimal> {
  const result = new Map<string, Decimal>();
  const target = roundIdr(totalInt);

  if (items.length === 0) return result;
  if (target.isZero()) {
    for (const item of items) result.set(String(item.id), dec(0));
    return result;
  }

  const totalWeight = items.reduce((acc, item) => acc.plus(dec(item.weight)), dec(0));
  if (totalWeight.lte(0)) {
    throw new Error("Total bobot alokasi harus lebih besar dari nol");
  }

  const sign = target.isNegative() ? -1 : 1;
  const absTarget = target.abs();

  const preliminary = items.map((item) => {
    const exact = absTarget.mul(dec(item.weight)).div(totalWeight);
    const floored = exact.floor();
    const remainder = exact.minus(floored);
    return {
      key: String(item.id),
      numericId: BigInt(String(item.id)),
      floored,
      remainder
    };
  });

  const sumFloored = preliminary.reduce((acc, p) => acc.plus(p.floored), dec(0));
  let leftover = absTarget.minus(sumFloored).toNumber();

  preliminary.sort((a, b) => {
    const cmp = b.remainder.comparedTo(a.remainder);
    if (cmp !== 0) return cmp;
    return a.numericId < b.numericId ? -1 : a.numericId > b.numericId ? 1 : 0;
  });

  for (const p of preliminary) {
    let val = p.floored;
    if (leftover > 0) {
      val = val.plus(1);
      leftover -= 1;
    }
    result.set(p.key, val.mul(sign));
  }

  return result;
}

/**
 * Format integer IDR as Indonesian currency string: Rp25.000 or -Rp25.000
 */
export function formatRupiah(value: NumericInput): string {
  const n = roundIdr(value);
  const negative = n.isNegative();
  const digits = n.abs().toFixed(0);
  const formatted = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return negative ? `-Rp${formatted}` : `Rp${formatted}`;
}
