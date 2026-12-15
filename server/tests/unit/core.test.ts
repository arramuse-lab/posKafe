import { describe, expect, it } from "vitest";
import { computeIssueCost } from "../../src/modules/inventory/inventory.service.js";
import { hashPassword, signHmacSha256, verifyHmacSha256, verifyPassword } from "../../src/utils/crypto.js";
import { allocateLargestRemainder, dec, formatRupiah, idrStr } from "../../src/utils/decimal.js";
import { sanitizeSpreadsheetText } from "../../src/utils/spreadsheet.js";
import { formatDateId, formatDateTimeWib } from "../../src/utils/time.js";

describe("Unit Tests — Precision, Allocation, Sanitization, Time, Crypto", () => {
  it("rounds IDR half-up and formats Indonesian Rupiah accurately", () => {
    expect(idrStr("25000.5")).toBe("25001");
    expect(idrStr("25000.49")).toBe("25000");
    expect(formatRupiah("25000")).toBe("Rp25.000");
    expect(formatRupiah("-1094000")).toBe("-Rp1.094.000");
    expect(formatRupiah("0")).toBe("Rp0");
  });

  it("allocates integer rupiah using largest-remainder with deterministic ID tie-breaker and zero drift", () => {
    const map = allocateLargestRemainder("100", [
      { id: "10", weight: "1" },
      { id: "20", weight: "1" },
      { id: "30", weight: "1" }
    ]);
    // 100 / 3 = 33.333 each -> remainder equal -> lowest ID (10) gets +1
    expect(map.get("10")!.toFixed(0)).toBe("34");
    expect(map.get("20")!.toFixed(0)).toBe("33");
    expect(map.get("30")!.toFixed(0)).toBe("33");
    const sum = [...map.values()].reduce((a, b) => a.plus(b), dec(0));
    expect(sum.toFixed(0)).toBe("100");
  });

  it("drains exact remaining stock_value when fractional-cost inventory reaches zero", () => {
    // Stock: 3 pcs worth Rp10.000 -> 3333.3333/pcs
    let qty = dec(3);
    let val = dec(10000);

    const out1 = computeIssueCost(qty, val, dec(1));
    expect(out1.valueOut.toFixed(0)).toBe("3333");
    qty = qty.minus(1);
    val = val.minus(out1.valueOut);

    const out2 = computeIssueCost(qty, val, dec(1));
    expect(out2.valueOut.toFixed(0)).toBe("3334"); // 6667 / 2 = 3333.5 -> half-up 3334
    qty = qty.minus(1);
    val = val.minus(out2.valueOut);

    const out3 = computeIssueCost(qty, val, dec(1));
    expect(out3.valueOut.toFixed(0)).toBe("3333");
    qty = qty.minus(1);
    val = val.minus(out3.valueOut);

    expect(qty.toFixed(0)).toBe("0");
    expect(val.toFixed(0)).toBe("0");
    expect(out1.valueOut.plus(out2.valueOut).plus(out3.valueOut).toFixed(0)).toBe("10000");
  });

  it("neutralizes spreadsheet formula injection without corrupting normal text", () => {
    expect(sanitizeSpreadsheetText("=SUM(A1:A5)")).toBe("'=SUM(A1:A5)");
    expect(sanitizeSpreadsheetText("+1+2")).toBe("'+1+2");
    expect(sanitizeSpreadsheetText("-cmd|'/C calc'!A0")).toBe("'-cmd|'/C calc'!A0");
    expect(sanitizeSpreadsheetText("@SUM(1,2)")).toBe("'@SUM(1,2)");
    expect(sanitizeSpreadsheetText("Nasi Ayam Omon")).toBe("Nasi Ayam Omon");
  });

  it("formats DD/MM/YYYY and WIB timestamps from UTC strings", () => {
    expect(formatDateId("2026-12-15")).toBe("15/12/2026");
    expect(formatDateTimeWib("2026-12-15 17:30:00.000000")).toBe("16/12/2026 00:30:00 WIB");
  });

  it("hashes passwords with Argon2id and validates HMAC-SHA256 webhook signatures", async () => {
    const hash = await hashPassword("RahasiaOmon123!");
    expect(hash.startsWith("$argon2id$")).toBe(true);
    expect(await verifyPassword(hash, "RahasiaOmon123!")).toBe(true);
    expect(await verifyPassword(hash, "Salah123!")).toBe(false);

    const sig = signHmacSha256("secret-key", '{"amount":"250000"}');
    expect(verifyHmacSha256("secret-key", '{"amount":"250000"}', sig)).toBe(true);
    expect(verifyHmacSha256("secret-key", '{"amount":"250001"}', sig)).toBe(false);
  });
});
