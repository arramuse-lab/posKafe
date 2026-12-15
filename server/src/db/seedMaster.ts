import path from "node:path";
import mysql, { PoolConnection, RowDataPacket } from "mysql2/promise";
import { env } from "../config/env.js";
import { hashPassword } from "../utils/crypto.js";
import { OMON_MENU_CATEGORIES, OMON_REAL_MENU_ITEMS } from "./omonMenuCatalog.js";

export const MASTER_ACCOUNTS: Array<{
  code: string;
  name: string;
  class: "ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "COGS" | "EXPENSE" | "OTHER_INCOME";
  normalSide: "DEBIT" | "CREDIT";
  isCashEquivalent: boolean;
  isControl: boolean;
  mappingKey?: string;
}> = [
  { code: "1101", name: "Kas laci", class: "ASSET", normalSide: "DEBIT", isCashEquivalent: true, isControl: false, mappingKey: "CASH_DRAWER" },
  { code: "1102", name: "Bank", class: "ASSET", normalSide: "DEBIT", isCashEquivalent: true, isControl: false, mappingKey: "BANK" },
  { code: "1103", name: "Piutang pelanggan", class: "ASSET", normalSide: "DEBIT", isCashEquivalent: false, isControl: true, mappingKey: "AR_CUSTOMER" },
  { code: "1104", name: "Piutang QRIS", class: "ASSET", normalSide: "DEBIT", isCashEquivalent: false, isControl: true, mappingKey: "AR_QRIS" },
  { code: "1105", name: "Persediaan bahan", class: "ASSET", normalSide: "DEBIT", isCashEquivalent: false, isControl: true, mappingKey: "INVENTORY" },
  { code: "1106", name: "Beban dibayar di muka", class: "ASSET", normalSide: "DEBIT", isCashEquivalent: false, isControl: false, mappingKey: "PREPAID_EXPENSE" },
  { code: "1201", name: "Peralatan", class: "ASSET", normalSide: "DEBIT", isCashEquivalent: false, isControl: false, mappingKey: "EQUIPMENT" },
  { code: "1202", name: "Akumulasi penyusutan", class: "ASSET", normalSide: "CREDIT", isCashEquivalent: false, isControl: false, mappingKey: "ACCUM_DEPRECIATION" },

  { code: "2101", name: "Utang pemasok", class: "LIABILITY", normalSide: "CREDIT", isCashEquivalent: false, isControl: true, mappingKey: "AP_SUPPLIER" },
  { code: "2102", name: "Utang beban", class: "LIABILITY", normalSide: "CREDIT", isCashEquivalent: false, isControl: true, mappingKey: "AP_EXPENSE" },
  { code: "2103", name: "Utang pajak", class: "LIABILITY", normalSide: "CREDIT", isCashEquivalent: false, isControl: false, mappingKey: "TAX_PAYABLE" },
  { code: "2104", name: "Utang pengembalian dana", class: "LIABILITY", normalSide: "CREDIT", isCashEquivalent: false, isControl: true, mappingKey: "REFUND_PAYABLE" },

  { code: "3101", name: "Modal pemilik", class: "EQUITY", normalSide: "CREDIT", isCashEquivalent: false, isControl: false, mappingKey: "OWNER_EQUITY" },
  { code: "3102", name: "Saldo laba", class: "EQUITY", normalSide: "CREDIT", isCashEquivalent: false, isControl: false, mappingKey: "RETAINED_EARNINGS" },
  { code: "3103", name: "Penarikan pemilik", class: "EQUITY", normalSide: "DEBIT", isCashEquivalent: false, isControl: false, mappingKey: "OWNER_DRAW" },

  { code: "4101", name: "Penjualan makanan dan minuman", class: "REVENUE", normalSide: "CREDIT", isCashEquivalent: false, isControl: false, mappingKey: "SALES_REVENUE" },
  { code: "4102", name: "Diskon penjualan", class: "REVENUE", normalSide: "DEBIT", isCashEquivalent: false, isControl: false, mappingKey: "SALES_DISCOUNT" },
  { code: "4103", name: "Retur dan koreksi penjualan", class: "REVENUE", normalSide: "DEBIT", isCashEquivalent: false, isControl: false, mappingKey: "SALES_RETURN" },

  { code: "5101", name: "HPP bahan langsung", class: "COGS", normalSide: "DEBIT", isCashEquivalent: false, isControl: false, mappingKey: "COGS_DIRECT" },

  { code: "6101", name: "Gaji", class: "EXPENSE", normalSide: "DEBIT", isCashEquivalent: false, isControl: false, mappingKey: "EXP_SALARY" },
  { code: "6102", name: "Listrik", class: "EXPENSE", normalSide: "DEBIT", isCashEquivalent: false, isControl: false, mappingKey: "EXP_ELECTRICITY" },
  { code: "6103", name: "Air", class: "EXPENSE", normalSide: "DEBIT", isCashEquivalent: false, isControl: false, mappingKey: "EXP_WATER" },
  { code: "6104", name: "Sewa", class: "EXPENSE", normalSide: "DEBIT", isCashEquivalent: false, isControl: false, mappingKey: "EXP_RENT" },
  { code: "6105", name: "Internet", class: "EXPENSE", normalSide: "DEBIT", isCashEquivalent: false, isControl: false, mappingKey: "EXP_INTERNET" },
  { code: "6106", name: "Kebersihan", class: "EXPENSE", normalSide: "DEBIT", isCashEquivalent: false, isControl: false, mappingKey: "EXP_CLEANING" },
  { code: "6107", name: "Transportasi", class: "EXPENSE", normalSide: "DEBIT", isCashEquivalent: false, isControl: false, mappingKey: "EXP_TRANSPORT" },
  { code: "6108", name: "Biaya QRIS", class: "EXPENSE", normalSide: "DEBIT", isCashEquivalent: false, isControl: false, mappingKey: "EXP_QRIS_FEE" },
  { code: "6109", name: "Bahan rusak dan selisih kurang", class: "EXPENSE", normalSide: "DEBIT", isCashEquivalent: false, isControl: false, mappingKey: "EXP_WASTE_SHRINKAGE" },
  { code: "6110", name: "Penyusutan", class: "EXPENSE", normalSide: "DEBIT", isCashEquivalent: false, isControl: false, mappingKey: "EXP_DEPRECIATION" },
  { code: "6111", name: "Selisih kas kurang", class: "EXPENSE", normalSide: "DEBIT", isCashEquivalent: false, isControl: false, mappingKey: "EXP_CASH_SHORTAGE" },
  { code: "6199", name: "Beban lain", class: "EXPENSE", normalSide: "DEBIT", isCashEquivalent: false, isControl: false, mappingKey: "EXP_OTHER" },

  { code: "7101", name: "Selisih stok lebih yang disetujui", class: "OTHER_INCOME", normalSide: "CREDIT", isCashEquivalent: false, isControl: false, mappingKey: "OTHER_INC_STOCK_SURPLUS" },
  { code: "7102", name: "Selisih kas lebih yang disetujui", class: "OTHER_INCOME", normalSide: "CREDIT", isCashEquivalent: false, isControl: false, mappingKey: "OTHER_INC_CASH_SURPLUS" }
];

export const PERMISSIONS_CATALOG: Array<{ code: string; name: string; description: string }> = [
  { code: "dashboard.view", name: "Lihat dashboard pemilik", description: "Melihat KPI pendapatan, laba, kas, stok dan tren" },
  { code: "settings.view", name: "Lihat pengaturan restoran", description: "Melihat identitas restoran dan konfigurasi" },
  { code: "settings.manage", name: "Ubah pengaturan restoran", description: "Mengubah identitas restoran, struk, meja, perangkat" },
  { code: "users.view", name: "Lihat pengguna & peran", description: "Melihat daftar pengguna dan matriks izin" },
  { code: "users.manage", name: "Kelola pengguna & peran", description: "Menambah/ubah pengguna, pemberian dan pencabutan izin" },

  { code: "shifts.open", name: "Buka sif kasir", description: "Membuka sif pada laci kas" },
  { code: "shifts.view", name: "Lihat sif kasir", description: "Melihat status dan rekonsiliasi sif" },
  { code: "shifts.close", name: "Hitung & tutup sif", description: "Memasukkan kas fisik dan menutup sif" },
  { code: "shifts.approve_variance", name: "Setujui selisih sif", description: "Menyetujui selisih kas penutupan sif" },

  { code: "catalog.view", name: "Lihat katalog & bahan", description: "Melihat kategori, menu, bahan, satuan, pemasok" },
  { code: "catalog.manage", name: "Kelola katalog & harga", description: "Menambah/mengubah menu, harga, kategori, bahan, pemasok" },
  { code: "recipes.view", name: "Lihat resep", description: "Melihat versi resep dan takaran bahan" },
  { code: "recipes.manage", name: "Kelola & aktifkan resep", description: "Membuat dan mengaktifkan versi resep" },

  { code: "orders.view", name: "Lihat pesanan & meja", description: "Melihat pesanan aktif dan status meja" },
  { code: "orders.create", name: "Buat & ubah draf pesanan", description: "Membuat pesanan, menambah item, mengirim ke dapur" },
  { code: "orders.fulfill", name: "Konfirmasi penyerahan menu", description: "Mengonfirmasi porsi tersaji ke pelanggan" },
  { code: "orders.cancel", name: "Ajukan/proses pembatalan", description: "Mengajukan dan memproses pembatalan item pesanan" },
  { code: "orders.close", name: "Tutup pesanan & cetak struk", description: "Menutup pesanan lunas dan mencetak/cetak ulang struk" },
  { code: "discounts.approve", name: "Setujui diskon & batal", description: "Menyetujui diskon dan pembatalan pesanan" },

  { code: "kitchen.view", name: "Lihat antrean dapur", description: "Melihat tiket dapur dan catatan pesanan" },
  { code: "kitchen.update", name: "Ubah status tiket dapur", description: "Memulai dan menandai tiket siap saji" },

  { code: "payments.view", name: "Lihat pembayaran", description: "Melihat riwayat pembayaran dan status QRIS" },
  { code: "payments.create", name: "Terima pembayaran", description: "Mencatat pembayaran tunai dan QRIS" },
  { code: "payments.verify", name: "Verifikasi pembayaran QRIS", description: "Memverifikasi status QRIS tertunda/manual" },
  { code: "refunds.request", name: "Ajukan pengembalian dana", description: "Mengajukan refund atas transaksi lunas" },
  { code: "refunds.approve", name: "Setujui & proses refund", description: "Menyetujui dan menyelesaikan refund (pemeriksa berbeda)" },

  { code: "inventory.view", name: "Lihat persediaan & mutasi", description: "Melihat saldo fisik, reservasi, tersedia dan kartu stok" },
  { code: "inventory.cost_view", name: "Lihat biaya & HPP bahan", description: "Melihat harga rata-rata, nilai stok dan HPP" },
  { code: "inventory.adjust", name: "Ajukan penyesuaian/bahan rusak", description: "Mencatat penyesuaian stok atau bahan rusak" },
  { code: "inventory.approve_adjust", name: "Setujui selisih & bahan rusak", description: "Menyetujui posting opname atau kerugian bahan" },
  { code: "stock_counts.create", name: "Buat draf stok opname", description: "Melakukan penghitungan stok fisik" },
  { code: "stock_counts.post", name: "Posting stok opname", description: "Membukukan hasil opname yang telah disetujui" },

  { code: "purchases.view", name: "Lihat pembelian", description: "Melihat faktur pembelian dan penerimaan barang" },
  { code: "purchases.create", name: "Buat draf pembelian", description: "Mencatat penerimaan barang dan faktur pemasok" },
  { code: "purchases.post", name: "Posting pembelian", description: "Memposting faktur pembelian ke stok dan jurnal" },

  { code: "expenses.view", name: "Lihat beban & utang", description: "Melihat daftar beban dan utang" },
  { code: "expenses.create", name: "Catat & posting beban", description: "Mencatat dan memposting beban operasional" },
  { code: "payables.pay", name: "Bayar utang pemasok/beban", description: "Melakukan pembayaran atas utang berjalan" },
  { code: "qris.settle", name: "Rekonsiliasi & pencairan QRIS", description: "Mencatat dan memposting pencairan dana QRIS" },
  { code: "bank.reconcile", name: "Impor & cocokkan mutasi bank", description: "Mengimpor mutasi bank dan mencocokkan jurnal" },
  { code: "treasury.post", name: "Transaksi kas/bank & modal", description: "Setoran modal, penarikan pemilik, transfer kas ke bank" },

  { code: "journals.view", name: "Lihat jurnal & buku besar", description: "Melihat jurnal umum dan buku besar" },
  { code: "journals.manual", name: "Buat/posting jurnal penyesuaian", description: "Membuat atau memposting jurnal manual berizin" },
  { code: "journals.reverse", name: "Balik jurnal final", description: "Membuat jurnal pembalik berizin" },

  { code: "periods.close", name: "Tutup periode akuntansi", description: "Mengunci periode setelah validasi rekonsiliasi" },
  { code: "periods.reopen", name: "Buka kembali periode", description: "Membuka kembali periode terkunci dengan persetujuan" },

  { code: "reports.view", name: "Lihat laporan keuangan", description: "Melihat laba rugi, neraca, neraca saldo, arus kas" },
  { code: "reports.export", name: "Ekspor laporan PDF/XLSX", description: "Mengunduh laporan dalam format PDF A4 dan Excel" },
  { code: "approvals.view", name: "Lihat antrean persetujuan", description: "Melihat permintaan persetujuan" },
  { code: "approvals.decide", name: "Putuskan persetujuan", description: "Menyetujui/menolak permintaan (bukan pembuat sendiri)" },
  { code: "audit.view", name: "Lihat jejak audit", description: "Melihat log aktivitas sensitif sistem" }
];

const ALL_PERMS = PERMISSIONS_CATALOG.map((p) => p.code);

export const ROLE_PERMISSION_MAP: Record<string, { name: string; description: string; permissions: string[] }> = {
  OWNER: {
    name: "Pemilik",
    description: "Dashboard, seluruh laporan, konfigurasi bisnis, persetujuan material, kunci & buka periode",
    permissions: ALL_PERMS
  },
  ADMIN: {
    name: "Administrator",
    description: "Pengguna, peran, meja, perangkat, konfigurasi teknis (tanpa persetujuan refund/jurnal otomatis)",
    permissions: [
      "settings.view",
      "settings.manage",
      "users.view",
      "users.manage",
      "catalog.view",
      "orders.view",
      "shifts.view",
      "audit.view"
    ]
  },
  MANAGER: {
    name: "Manajer",
    description: "Menu, harga, resep, persetujuan diskon, pembatalan, selisih stok, selisih kas dan penutupan sif",
    permissions: [
      "dashboard.view",
      "settings.view",
      "shifts.view",
      "shifts.open",
      "shifts.close",
      "shifts.approve_variance",
      "catalog.view",
      "catalog.manage",
      "recipes.view",
      "recipes.manage",
      "orders.view",
      "orders.create",
      "orders.fulfill",
      "orders.cancel",
      "orders.close",
      "discounts.approve",
      "kitchen.view",
      "kitchen.update",
      "payments.view",
      "payments.verify",
      "refunds.request",
      "refunds.approve",
      "inventory.view",
      "inventory.cost_view",
      "inventory.adjust",
      "inventory.approve_adjust",
      "stock_counts.create",
      "stock_counts.post",
      "purchases.view",
      "reports.view",
      "reports.export",
      "approvals.view",
      "approvals.decide",
      "audit.view"
    ]
  },
  CASHIER: {
    name: "Kasir",
    description: "Buka sif, pesanan, penerimaan pembayaran, cetak ulang, pengajuan koreksi, tutup sif",
    permissions: [
      "settings.view",
      "shifts.open",
      "shifts.view",
      "shifts.close",
      "catalog.view",
      "orders.view",
      "orders.create",
      "orders.fulfill",
      "orders.cancel",
      "orders.close",
      "kitchen.view",
      "payments.view",
      "payments.create",
      "payments.verify",
      "refunds.request",
      "approvals.view"
    ]
  },
  KITCHEN: {
    name: "Dapur",
    description: "Antrean tiket dapur, catatan pesanan, status proses dan siap saji",
    permissions: [
      "kitchen.view",
      "kitchen.update",
      "orders.view",
      "orders.fulfill",
      "recipes.view"
    ]
  },
  WAREHOUSE: {
    name: "Gudang dan Pembelian",
    description: "Bahan, pemasok, penerimaan barang, faktur, stok opname dan pengajuan bahan rusak",
    permissions: [
      "catalog.view",
      "catalog.manage",
      "recipes.view",
      "inventory.view",
      "inventory.cost_view",
      "inventory.adjust",
      "stock_counts.create",
      "purchases.view",
      "purchases.create",
      "purchases.post",
      "approvals.view"
    ]
  },
  FINANCE: {
    name: "Keuangan",
    description: "Verifikasi beban, pembayaran utang, rekonsiliasi QRIS, buku besar, jurnal penyesuaian, laporan & tutup periode",
    permissions: [
      "dashboard.view",
      "settings.view",
      "shifts.view",
      "catalog.view",
      "orders.view",
      "payments.view",
      "payments.verify",
      "refunds.request",
      "refunds.approve",
      "inventory.view",
      "inventory.cost_view",
      "inventory.approve_adjust",
      "stock_counts.post",
      "purchases.view",
      "purchases.create",
      "purchases.post",
      "expenses.view",
      "expenses.create",
      "payables.pay",
      "qris.settle",
      "bank.reconcile",
      "treasury.post",
      "journals.view",
      "journals.manual",
      "journals.reverse",
      "periods.close",
      "reports.view",
      "reports.export",
      "approvals.view",
      "approvals.decide",
      "audit.view"
    ]
  }
};

export interface SeedDemoUser {
  employeeCode: string;
  username: string;
  fullName: string;
  email: string;
  phone: string;
  jobTitle: string;
  department: string;
  workSchedule: string;
  employmentStatus: "TETAP" | "KONTRAK" | "PARUH_WAKTU" | "MAGANG";
  hireDate: string;
  address: string;
  dutySummary: string;
  notes: string;
  role: string;
}

export const DEMO_USERS: SeedDemoUser[] = [
  {
    employeeCode: "EMP-001",
    username: "pemilik",
    fullName: "Budi Santoso",
    email: "pemilik@omon-omon.local",
    phone: "0811-1000-0001",
    jobTitle: "Pemilik Restoran",
    department: "Manajemen",
    workSchedule: "Fleksibel",
    employmentStatus: "TETAP",
    hireDate: "2024-01-10",
    address: "Kebayoran Baru, Jakarta Selatan",
    dutySummary: "Semua akses operasional, tinjauan dashboard, persetujuan strategis, kunci periode, dan seluruh laporan keuangan.",
    notes: "Pemilik usaha dan penanggung jawab utama kebijakan restoran.",
    role: "OWNER"
  },
  {
    employeeCode: "EMP-002",
    username: "admin",
    fullName: "Rina Wijaya",
    email: "admin@omon-omon.local",
    phone: "0811-1000-0002",
    jobTitle: "Administrator Sistem",
    department: "TI & Sistem",
    workSchedule: "Reguler (09:00-17:00)",
    employmentStatus: "TETAP",
    hireDate: "2024-02-01",
    address: "Tebet, Jakarta Selatan",
    dutySummary: "Pengelolaan akun karyawan, status aktif/nonaktif pengguna, peran dan izin akses, pengaturan meja, serta perangkat kasir.",
    notes: "Penanggung jawab konfigurasi teknis dan pemeliharaan akun.",
    role: "ADMIN"
  },
  {
    employeeCode: "EMP-003",
    username: "manajer",
    fullName: "Dedi Kurniawan",
    email: "manajer@omon-omon.local",
    phone: "0811-1000-0003",
    jobTitle: "Manajer Operasional",
    department: "Operasional",
    workSchedule: "Sif Penuh (09:00-18:00)",
    employmentStatus: "TETAP",
    hireDate: "2024-02-15",
    address: "Mampang Prapatan, Jakarta Selatan",
    dutySummary: "Pengelolaan katalog menu, harga jual, versi resep aktif, serta persetujuan diskon, pembatalan, dan selisih kas/stok.",
    notes: "Pengawas layanan harian dan pemeriksa (checker) persetujuan operasional.",
    role: "MANAGER"
  },
  {
    employeeCode: "EMP-004",
    username: "kasir1",
    fullName: "Sari Dewi",
    email: "kasir1@omon-omon.local",
    phone: "0811-1000-0004",
    jobTitle: "Kasir Utama",
    department: "Kasir & Layanan",
    workSchedule: "Sif Pagi (08:00-16:00)",
    employmentStatus: "TETAP",
    hireDate: "2024-03-01",
    address: "Pancoran, Jakarta Selatan",
    dutySummary: "Buka dan tutup sif kasir, catat pesanan makan di tempat atau bungkus, terima pembayaran tunai dan QRIS, serta cetak struk.",
    notes: "Penanggung jawab laci kasir utama sif pagi.",
    role: "CASHIER"
  },
  {
    employeeCode: "EMP-005",
    username: "kasir2",
    fullName: "Andi Pratama",
    email: "kasir2@omon-omon.local",
    phone: "0811-1000-0005",
    jobTitle: "Kasir Sif Sore",
    department: "Kasir & Layanan",
    workSchedule: "Sif Sore (15:00-23:00)",
    employmentStatus: "KONTRAK",
    hireDate: "2024-06-01",
    address: "Pasar Minggu, Jakarta Selatan",
    dutySummary: "Operasional kasir sif sore, pencatatan pesanan pelanggan, penerimaan tunai dan QRIS, serta hitung fisik kas akhir sif.",
    notes: "Kasir cadangan dan operasional sif malam.",
    role: "CASHIER"
  },
  {
    employeeCode: "EMP-006",
    username: "dapur1",
    fullName: "Joko Susilo",
    email: "dapur1@omon-omon.local",
    phone: "0811-1000-0006",
    jobTitle: "Kepala Dapur",
    department: "Dapur",
    workSchedule: "Sif Pagi (07:30-16:00)",
    employmentStatus: "TETAP",
    hireDate: "2024-03-10",
    address: "Cilandak, Jakarta Selatan",
    dutySummary: "Pantau antrean tiket dapur secara langsung, ubah status masak dari antre ke diproses hingga siap saji, dan cek takaran resep.",
    notes: "Koordinator produksi dapur dan kontrol kualitas hidangan.",
    role: "KITCHEN"
  },
  {
    employeeCode: "EMP-007",
    username: "gudang1",
    fullName: "Hendra Gunawan",
    email: "gudang1@omon-omon.local",
    phone: "0811-1000-0007",
    jobTitle: "Staf Gudang & Pembelian",
    department: "Gudang & Pembelian",
    workSchedule: "Reguler (07:00-15:00)",
    employmentStatus: "TETAP",
    hireDate: "2024-04-01",
    address: "Jagakarsa, Jakarta Selatan",
    dutySummary: "Pengelolaan stok bahan baku dan pemasok, pencatatan faktur pembelian (PO), pelaksanaan stok opname, dan pengajuan bahan rusak.",
    notes: "Penanggung jawab penerimaan barang pagi dari pemasok.",
    role: "WAREHOUSE"
  },
  {
    employeeCode: "EMP-008",
    username: "keuangan1",
    fullName: "Lestari Putri",
    email: "keuangan1@omon-omon.local",
    phone: "0811-1000-0008",
    jobTitle: "Staf Keuangan & Akuntansi",
    department: "Keuangan",
    workSchedule: "Reguler (09:00-17:00)",
    employmentStatus: "TETAP",
    hireDate: "2024-04-15",
    address: "Setiabudi, Jakarta Selatan",
    dutySummary: "Pencatatan beban operasional, pelunasan utang pemasok, rekonsiliasi pencairan QRIS dan mutasi bank, jurnal, serta laporan keuangan.",
    notes: "Verifikator harian pembukuan dan rekonsiliasi kas/bank.",
    role: "FINANCE"
  }
];

export const DEFAULT_DEMO_PASSWORD = "OmonPassword123!";

export async function seedMasterData(targetDbName?: string): Promise<void> {
  const database = targetDbName ?? env.dbName;
  const conn = await mysql.createConnection({
    host: env.dbHost,
    port: env.dbPort,
    database,
    user: env.dbMigrateUser,
    password: env.dbMigratePassword,
    charset: "utf8mb4",
    timezone: "Z",
    supportBigNumbers: true,
    bigNumberStrings: true,
    ssl: { rejectUnauthorized: false }
  });

  try {
    await conn.beginTransaction();
    await seedMasterWithinConnection(conn);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    await conn.end();
  }
}

export async function seedMasterWithinConnection(conn: PoolConnection | mysql.Connection): Promise<void> {
  // 1. Accounts & Account Mappings
  const accountIds = new Map<string, string>();
  for (const acc of MASTER_ACCOUNTS) {
    await conn.query(
      `INSERT INTO accounts (code, name, class, normal_side, is_postable, is_cash_equivalent, is_control, is_active)
       VALUES (?, ?, ?, ?, 1, ?, ?, 1)
       ON DUPLICATE KEY UPDATE name = VALUES(name), is_cash_equivalent = VALUES(is_cash_equivalent), is_control = VALUES(is_control)`,
      [acc.code, acc.name, acc.class, acc.normalSide, acc.isCashEquivalent ? 1 : 0, acc.isControl ? 1 : 0]
    );
    const [rows] = await conn.query<RowDataPacket[]>("SELECT id FROM accounts WHERE code = ?", [acc.code]);
    const id = String(rows[0].id);
    accountIds.set(acc.code, id);

    if (acc.mappingKey) {
      await conn.query(
        `INSERT INTO account_mappings (business_key, account_id, description)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE account_id = VALUES(account_id), description = VALUES(description)`,
        [acc.mappingKey, id, `Pemetaan standar ${acc.code} ${acc.name}`]
      );
    }
  }

  // 2. Accounting Periods (2025-01 through 2027-12)
  for (const year of [2025, 2026, 2027]) {
    for (let m = 1; m <= 12; m++) {
      const mm = String(m).padStart(2, "0");
      const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate();
      const periodCode = `${year}-${mm}`;
      const startsOn = `${year}-${mm}-01`;
      const endsOn = `${year}-${mm}-${String(lastDay).padStart(2, "0")}`;
      await conn.query(
        `INSERT INTO accounting_periods (period_code, starts_on, ends_on, status)
         VALUES (?, ?, ?, 'OPEN')
         ON DUPLICATE KEY UPDATE starts_on = starts_on`,
        [periodCode, startsOn, endsOn]
      );
    }
  }

  // 3. Units
  const units = [
    { code: "g", name: "Gram", dimension: "WEIGHT" },
    { code: "kg", name: "Kilogram", dimension: "WEIGHT" },
    { code: "ml", name: "Mililiter", dimension: "VOLUME" },
    { code: "l", name: "Liter", dimension: "VOLUME" },
    { code: "pcs", name: "Buah / Pcs", dimension: "COUNT" },
    { code: "paket", name: "Paket", dimension: "COUNT" }
  ];
  for (const u of units) {
    await conn.query(
      `INSERT INTO units (code, name, dimension) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE name = VALUES(name)`,
      [u.code, u.name, u.dimension]
    );
  }

  // 4. Permissions & Roles
  const permIds = new Map<string, string>();
  for (const p of PERMISSIONS_CATALOG) {
    await conn.query(
      `INSERT INTO permissions (code, name, description) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description)`,
      [p.code, p.name, p.description]
    );
    const [rows] = await conn.query<RowDataPacket[]>("SELECT id FROM permissions WHERE code = ?", [p.code]);
    permIds.set(p.code, String(rows[0].id));
  }

  const roleIds = new Map<string, string>();
  for (const [roleCode, roleDef] of Object.entries(ROLE_PERMISSION_MAP)) {
    await conn.query(
      `INSERT INTO roles (code, name, description) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description)`,
      [roleCode, roleDef.name, roleDef.description]
    );
    const [rows] = await conn.query<RowDataPacket[]>("SELECT id FROM roles WHERE code = ?", [roleCode]);
    const roleId = String(rows[0].id);
    roleIds.set(roleCode, roleId);

    for (const pCode of roleDef.permissions) {
      const pId = permIds.get(pCode);
      if (pId) {
        await conn.query(
          `INSERT IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)`,
          [roleId, pId]
        );
      }
    }
  }

  // 5. Default Fictional Users (Argon2id)
  const passwordHash = await hashPassword(DEFAULT_DEMO_PASSWORD);
  for (const u of DEMO_USERS) {
    await conn.query(
      `INSERT INTO users
         (employee_code, full_name, username, email, phone, job_title, department, work_schedule, employment_status, hire_date, address, duty_summary, notes, password_hash, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE
         employee_code = COALESCE(employee_code, VALUES(employee_code)),
         phone = COALESCE(phone, VALUES(phone)),
         job_title = COALESCE(job_title, VALUES(job_title)),
         department = COALESCE(department, VALUES(department)),
         work_schedule = COALESCE(work_schedule, VALUES(work_schedule)),
         hire_date = COALESCE(hire_date, VALUES(hire_date)),
         address = COALESCE(address, VALUES(address)),
         duty_summary = COALESCE(duty_summary, VALUES(duty_summary)),
         notes = COALESCE(notes, VALUES(notes))`,
      [
        u.employeeCode,
        u.fullName,
        u.username,
        u.email,
        u.phone,
        u.jobTitle,
        u.department,
        u.workSchedule,
        u.employmentStatus,
        u.hireDate,
        u.address,
        u.dutySummary,
        u.notes,
        passwordHash
      ]
    );
    const [rows] = await conn.query<RowDataPacket[]>("SELECT id FROM users WHERE username = ?", [u.username]);
    const userId = String(rows[0].id);
    const roleId = roleIds.get(u.role)!;
    await conn.query(`INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)`, [userId, roleId]);
  }

  // 6. Restaurant Settings (single row)
  const [settingsRows] = await conn.query<RowDataPacket[]>("SELECT id FROM restaurant_settings LIMIT 1");
  if (settingsRows.length === 0) {
    await conn.query(
      `INSERT INTO restaurant_settings
        (name, address, phone, timezone, currency, receipt_footer, receipt_width_mm, tax_enabled, service_enabled, document_format_json)
       VALUES (?, ?, ?, 'Asia/Jakarta', 'IDR', ?, 80, 0, 0, ?)`,
      [
        "Restoran Omon Omon [Data Contoh]",
        "Jl. Melati Rasa No. 18, Kebayoran Baru, Jakarta Selatan (Alamat Contoh)",
        "021-5550199",
        "Terima kasih telah bersantap di Omon Omon. Harga sudah bersih (contoh simulasi).",
        JSON.stringify({
          order: "ORD-YYYYMMDD-NNNN",
          receipt: "STR-YYYYMMDD-NNNN",
          journal: "JRN-YYYYMMDD-NNNN",
          purchase: "PO-YYYYMMDD-NNNN"
        })
      ]
    );
  }

  // 7. Cash Registers
  const cashAccountId = accountIds.get("1101")!;
  for (const reg of [
    { code: "KASIR-01", name: "Laci Kasir Utama 01" },
    { code: "KASIR-02", name: "Laci Kasir Cadangan 02" }
  ]) {
    await conn.query(
      `INSERT INTO registers (code, name, cash_account_id, is_active)
       VALUES (?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE name = VALUES(name)`,
      [reg.code, reg.name, cashAccountId]
    );
  }

  // 8. Dining Tables
  const tables = [
    { no: "M01", area: "Ruang Utama", cap: 4 },
    { no: "M02", area: "Ruang Utama", cap: 4 },
    { no: "M03", area: "Ruang Utama", cap: 2 },
    { no: "M04", area: "Ruang Utama", cap: 4 },
    { no: "M05", area: "Ruang Utama", cap: 6 },
    { no: "M06", area: "Teras", cap: 4 },
    { no: "M07", area: "Teras", cap: 4 },
    { no: "M08", area: "Teras", cap: 2 },
    { no: "M09", area: "VIP", cap: 8 },
    { no: "M10", area: "VIP", cap: 8 }
  ];
  for (const t of tables) {
    await conn.query(
      `INSERT INTO dining_tables (table_no, area, capacity, is_active)
       VALUES (?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE area = VALUES(area), capacity = VALUES(capacity)`,
      [t.no, t.area, t.cap]
    );
  }

  // 9. Menu Categories & Real OMON OMON Cafe & Resto Menu Items (47 menu)
  const categoryIds = new Map<string, string>();
  for (const c of OMON_MENU_CATEGORIES) {
    await conn.query(
      `INSERT INTO menu_categories (name, display_order, is_active)
       VALUES (?, ?, 1)
       ON DUPLICATE KEY UPDATE display_order = VALUES(display_order)`,
      [c.name, c.displayOrder]
    );
    const [catRows] = await conn.query<RowDataPacket[]>("SELECT id FROM menu_categories WHERE name = ?", [c.name]);
    categoryIds.set(c.name, String(catRows[0].id));
  }

  for (const item of OMON_REAL_MENU_ITEMS) {
    const catId = categoryIds.get(item.categoryName)!;
    await conn.query(
      `INSERT INTO menu_items (sku, category_id, name, description, sale_price, image_url, is_active)
       VALUES (?, ?, ?, ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE
         category_id = VALUES(category_id),
         name = COALESCE(name, VALUES(name)),
         description = COALESCE(description, VALUES(description)),
         image_url = COALESCE(image_url, VALUES(image_url))`,
      [item.sku, catId, item.name, item.description, item.salePrice, item.imageUrl]
    );
  }

  // 10. Example Supplier
  await conn.query(
    `INSERT INTO suppliers (code, name, contact_name, phone, address, payment_terms_days, is_active)
     VALUES ('SUP-001', 'PT Sumber Bahan Nusantara [Contoh]', 'Pak Slamet', '0812-0000-0101', 'Pasar Induk Jakarta (Alamat Contoh)', 14, 1)
     ON DUPLICATE KEY UPDATE name = VALUES(name)`
  );
}

const isCli =
  process.argv[1] &&
  path.resolve(process.argv[1]).endsWith(path.join("db", "seedMaster.ts"));

if (isCli) {
  seedMasterData()
    .then(() => {
      console.log(`[seed:master] Seed master selesai pada database ${env.dbName}.`);
      process.exit(0);
    })
    .catch((err) => {
      console.error("[seed:master] Gagal:", err);
      process.exit(1);
    });
}
