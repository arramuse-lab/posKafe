import { expect, test } from "@playwright/test";

const PASSWORD = "OmonPassword123!";

test.describe("Omon Omon POS — Full Browser E2E Lifecycle & RBAC", () => {
  test("Pemilik dapat meninjau Dashboard Bagian 11, Neraca, dan menelusuri Persediaan ke Kartu Stok", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Masuk ke Sistem" })).toBeVisible();

    await page.fill("#login-username", "pemilik");
    await page.fill("#login-password", PASSWORD);
    await page.click("#btn-login-submit");

    // Owner dashboard should render exact Section 11 figures from live MySQL DB
    await expect(page.getByRole("heading", { name: "Dashboard Pemilik" })).toBeVisible();
    await expect(page.locator("body")).toContainText("Rp2.500.000");
    await expect(page.locator("body")).toContainText("Rp1.094.000");
    await expect(page.locator("body")).toContainText("Rp4.500.000");
    await expect(page.locator("body")).toContainText("Rp1.194.000");
    await expect(page.locator("body")).toContainText("Rp800.000");
    await expect(page.locator("body")).toContainText("selisih Rp0");

    // Navigate to Keuangan -> Neraca -> Drilldown Persediaan (1105) -> Kartu Stok
    await page.click("#nav-finance");
    await expect(page.getByRole("heading", { name: "Keuangan & Laporan Akuntansi" })).toBeVisible();
    await expect(page.locator("body")).toContainText("Rp6.794.000");
    await expect(page.locator("body")).toContainText("Neraca Seimbang");

    // Click Persediaan bahan drilldown to Kartu Stok
    await page.getByRole("button", { name: /Persediaan bahan/i }).click();
    await expect(page.getByRole("heading", { name: "Gudang & Persediaan Bahan" })).toBeVisible();
    await expect(page.locator("body")).toContainText("PURCHASE_RECEIPT");

    // Check responsive mobile viewport (375px) has zero horizontal viewport overflow
    await page.setViewportSize({ width: 375, height: 812 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    expect(overflow).toBe(false);
  });

  test("Siklus nyata end-to-end: Pembelian -> Buka Sif -> Pesanan -> Dapur -> Tersaji -> Bayar Tunai -> Struk & Salinan -> Tutup Sif", async ({ page }) => {
    // 1. Login as Pemilik to record a fresh purchase so stock increases cleanly
    await page.goto("/");
    await page.fill("#login-username", "pemilik");
    await page.fill("#login-password", PASSWORD);
    await page.click("#btn-login-submit");
    await expect(page.getByRole("heading", { name: "Dashboard Pemilik" })).toBeVisible();

    await page.click("#nav-finance");
    await page.click("#fin-tab-purchases");
    await page.click("#btn-new-purchase");
    await page.fill("#po-inv", `INV-E2E-${Date.now()}`);
    await page.fill("#po-qty", "2");
    await page.fill("#po-price", "40000");
    await page.fill("#po-paid", "0");
    await page.click("#btn-submit-purchase");
    await expect(page.locator("body")).toContainText("Faktur pembelian berhasil diposting");

    // Logout Pemilik
    await page.click("#btn-account-menu");
    await page.click("#btn-logout");
    await expect(page.getByRole("heading", { name: "Masuk ke Sistem" })).toBeVisible();

    // 2. Login as Kasir (kasir1) -> verify RBAC hides Finance nav
    await page.fill("#login-username", "kasir1");
    await page.fill("#login-password", PASSWORD);
    await page.click("#btn-login-submit");
    await expect(page.locator("#nav-pos")).toBeVisible();
    await expect(page.locator("#nav-finance")).toHaveCount(0);

    // 3. Open Shift on KASIR-01 with Rp500.000
    await page.click("#btn-open-shift-modal");
    await page.fill("#open-shift-cash", "500000");
    await page.click("#btn-submit-open-shift");
    await expect(page.locator("body")).toContainText("Sif kasir berhasil dibuka");

    // 4. Select Table M03, add Nasi Ayam Omon (Rp25.000), and Send to Kitchen
    const tableSelect = page.locator("#pos-table-select");
    const optionValue = await tableSelect.locator("option", { hasText: "Meja M03" }).getAttribute("value");
    await tableSelect.selectOption(optionValue!);
    await page.click("#menu-card-MNU-NAO-01");
    await page.click("#btn-send-kitchen");
    await expect(page.locator("body")).toContainText("Pesanan berhasil dikirim ke dapur");

    // 5. Switch to Kitchen view (as dapur1 in same browser context or via logout/login)
    await page.click("#btn-account-menu");
    await page.click("#btn-logout");
    await page.fill("#login-username", "dapur1");
    await page.fill("#login-password", PASSWORD);
    await page.click("#btn-login-submit");
    await expect(page.getByRole("heading", { name: "Layar Dapur (KDS)" })).toBeVisible();
    await expect(page.locator("body")).toContainText("Meja M03");

    // Start & Ready on the newest ticket
    await page.locator("button:has-text('Mulai Masak')").first().click();
    await expect(page.locator("body")).toContainText("DIPROSES");
    await page.locator("button:has-text('Siap Saji')").first().click();
    await expect(page.locator("body")).toContainText("SIAP SAJI");

    // 6. Back to Kasir: Confirm Served -> Pay Rp50.000 cash (change Rp25.000) -> Close & Print/Reprint Receipt
    await page.click("#btn-account-menu");
    await page.click("#btn-logout");
    await page.fill("#login-username", "kasir1");
    await page.fill("#login-password", PASSWORD);
    await page.click("#btn-login-submit");

    // Select open order for Meja M03
    await page.locator("button:has-text('Meja M03')").first().click();
    await page.click("#btn-confirm-fulfill");
    await expect(page.locator("body")).toContainText("berhasil dicatat");

    await page.click("#btn-open-payment");
    await page.fill("#pay-cash-received", "50000");
    await expect(page.locator("body")).toContainText("Rp25.000");
    await page.click("#btn-submit-payment");
    await expect(page.locator("body")).toContainText("Kembalian: Rp25.000");

    // Close order & verify thermal receipt + SALINAN reprint
    await page.click("#btn-close-order");
    await expect(page.locator("body")).toContainText("STR-");
    await page.getByRole("button", { name: /Cetak Ulang/i }).click();
    await expect(page.locator("body")).toContainText("SALINAN");
    await page.getByRole("button", { name: "Tutup dialog" }).click();

    // 7. Count cash (500.000 + 25.000 = 525.000) and close shift with 0 variance
    await page.click("#btn-close-shift-modal");
    await page.fill("#close-counted-cash", "525000");
    await page.click("#btn-submit-count-shift");
    await expect(page.locator("body")).toContainText("Selisih Fisik");
    await page.click("#btn-confirm-close-shift");
    await expect(page.locator("body")).toContainText("Sif kasir berhasil ditutup dan dikunci");
  });
});
