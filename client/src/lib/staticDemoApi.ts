import { ApiError } from "./api";
import { OMON_DEMO_CATEGORIES, OMON_DEMO_MENU_ITEMS } from "./omonMenuCatalog";

const STORAGE_KEY = "omon_omon_static_demo_v1";

interface DemoAccount {
  id: string;
  code: string;
  name: string;
  class: "ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "COGS" | "EXPENSE" | "OTHER_INCOME";
  normal_side: "DEBIT" | "CREDIT";
  is_postable: boolean;
  is_cash_equivalent: boolean;
  is_control: boolean;
  is_active: boolean;
  business_key: string | null;
}

interface DemoJournalLine {
  id: string;
  line_no: number;
  account_id: string;
  account_code: string;
  account_name: string;
  debit: number;
  credit: number;
  memo: string;
  cash_flow_class: "OPENING" | "OPERATING" | "INVESTING" | "FINANCING" | "INTERNAL_TRANSFER" | null;
  shift_id: string | null;
  order_id: string | null;
  supplier_id: string | null;
}

interface DemoJournalEntry {
  id: string;
  journal_no: string;
  entry_date: string;
  posted_at: string;
  description: string;
  status: "POSTED";
  event_type: string;
  source_type: string;
  source_id: string;
  posted_by_name: string;
  reversal_of_id?: string | null;
  lines: DemoJournalLine[];
}

interface DemoState {
  seq: number;
  docSeq: Record<string, number>;
  sessionUserId: string | null;
  settings: any;
  accounts: DemoAccount[];
  units: any[];
  roles: any[];
  users: any[];
  registers: any[];
  tables: any[];
  categories: any[];
  suppliers: any[];
  ingredients: any[];
  menus: any[];
  recipes: any[];
  shifts: any[];
  orders: any[];
  tickets: any[];
  fulfillments: any[];
  payments: any[];
  refunds: any[];
  receipts: any[];
  qrisSettlements: any[];
  paymentNotifications: any[];
  purchases: any[];
  expenses: any[];
  payablePayments: any[];
  treasuryTransactions: any[];
  movements: any[];
  stockCounts: any[];
  approvals: any[];
  auditLogs: any[];
  periods: any[];
  journals: DemoJournalEntry[];
}

const PERMISSION_CATALOG: Array<{ id: string; code: string; name: string; description: string }> = [
  { id: "1", code: "dashboard.view", name: "Lihat dashboard pemilik", description: "Melihat KPI pendapatan, laba, kas, stok dan tren" },
  { id: "2", code: "settings.view", name: "Lihat pengaturan restoran", description: "Melihat identitas restoran dan konfigurasi" },
  { id: "3", code: "settings.manage", name: "Ubah pengaturan restoran", description: "Mengubah identitas restoran, struk, meja, perangkat" },
  { id: "4", code: "users.view", name: "Lihat pengguna & peran", description: "Melihat daftar pengguna dan matriks izin" },
  { id: "5", code: "users.manage", name: "Kelola pengguna & peran", description: "Menambah/ubah pengguna, status aktif, dan izin akses" },
  { id: "6", code: "shifts.open", name: "Buka sif kasir", description: "Membuka sif pada laci kas" },
  { id: "7", code: "shifts.view", name: "Lihat sif kasir", description: "Melihat status dan rekonsiliasi sif" },
  { id: "8", code: "shifts.close", name: "Hitung & tutup sif", description: "Memasukkan kas fisik dan menutup sif" },
  { id: "9", code: "shifts.approve_variance", name: "Setujui selisih sif", description: "Menyetujui selisih kas penutupan sif" },
  { id: "10", code: "catalog.view", name: "Lihat katalog & bahan", description: "Melihat kategori, menu, bahan, satuan, pemasok" },
  { id: "11", code: "catalog.manage", name: "Kelola katalog & harga", description: "Menambah/mengubah menu, harga, kategori, bahan, pemasok" },
  { id: "12", code: "recipes.view", name: "Lihat resep", description: "Melihat versi resep dan takaran bahan" },
  { id: "13", code: "recipes.manage", name: "Kelola & aktifkan resep", description: "Membuat dan mengaktifkan versi resep" },
  { id: "14", code: "orders.view", name: "Lihat pesanan & meja", description: "Melihat pesanan aktif dan status meja" },
  { id: "15", code: "orders.create", name: "Buat & ubah draf pesanan", description: "Membuat pesanan, menambah item, mengirim ke dapur" },
  { id: "16", code: "orders.fulfill", name: "Konfirmasi penyerahan menu", description: "Mengonfirmasi porsi tersaji ke pelanggan" },
  { id: "17", code: "orders.cancel", name: "Ajukan/proses pembatalan", description: "Mengajukan dan memproses pembatalan item pesanan" },
  { id: "18", code: "orders.close", name: "Tutup pesanan & cetak struk", description: "Menutup pesanan lunas dan mencetak/cetak ulang struk" },
  { id: "19", code: "discounts.approve", name: "Setujui diskon & batal", description: "Menyetujui diskon dan pembatalan pesanan" },
  { id: "20", code: "kitchen.view", name: "Lihat antrean dapur", description: "Melihat tiket dapur dan catatan pesanan" },
  { id: "21", code: "kitchen.update", name: "Ubah status tiket dapur", description: "Memulai dan menandai tiket siap saji" },
  { id: "22", code: "payments.view", name: "Lihat pembayaran", description: "Melihat riwayat pembayaran dan status QRIS" },
  { id: "23", code: "payments.create", name: "Terima pembayaran", description: "Mencatat pembayaran tunai dan QRIS" },
  { id: "24", code: "payments.verify", name: "Verifikasi pembayaran QRIS", description: "Memverifikasi status QRIS tertunda/manual" },
  { id: "25", code: "refunds.request", name: "Ajukan pengembalian dana", description: "Mengajukan refund atas transaksi lunas" },
  { id: "26", code: "refunds.approve", name: "Setujui & proses refund", description: "Menyetujui dan menyelesaikan refund (pemeriksa berbeda)" },
  { id: "27", code: "inventory.view", name: "Lihat persediaan & mutasi", description: "Melihat saldo fisik, reservasi, tersedia dan kartu stok" },
  { id: "28", code: "inventory.cost_view", name: "Lihat biaya & HPP bahan", description: "Melihat harga rata-rata, nilai stok dan HPP" },
  { id: "29", code: "inventory.adjust", name: "Ajukan penyesuaian/bahan rusak", description: "Mencatat penyesuaian stok atau bahan rusak" },
  { id: "30", code: "inventory.approve_adjust", name: "Setujui selisih & bahan rusak", description: "Menyetujui posting opname atau kerugian bahan" },
  { id: "31", code: "stock_counts.create", name: "Buat draf stok opname", description: "Melakukan penghitungan stok fisik" },
  { id: "32", code: "stock_counts.post", name: "Posting stok opname", description: "Membukukan hasil opname yang telah disetujui" },
  { id: "33", code: "purchases.view", name: "Lihat pembelian", description: "Melihat faktur pembelian dan penerimaan barang" },
  { id: "34", code: "purchases.create", name: "Buat draf pembelian", description: "Mencatat penerimaan barang dan faktur pemasok" },
  { id: "35", code: "purchases.post", name: "Posting pembelian", description: "Memposting faktur pembelian ke stok dan jurnal" },
  { id: "36", code: "expenses.view", name: "Lihat beban & utang", description: "Melihat daftar beban dan utang" },
  { id: "37", code: "expenses.create", name: "Catat & posting beban", description: "Mencatat dan memposting beban operasional" },
  { id: "38", code: "payables.pay", name: "Bayar utang pemasok/beban", description: "Melakukan pembayaran atas utang berjalan" },
  { id: "39", code: "qris.settle", name: "Rekonsiliasi & pencairan QRIS", description: "Mencatat dan memposting pencairan dana QRIS" },
  { id: "40", code: "bank.reconcile", name: "Impor & cocokkan mutasi bank", description: "Mengimpor mutasi bank dan mencocokkan jurnal" },
  { id: "41", code: "treasury.post", name: "Transaksi kas/bank & modal", description: "Setoran modal, penarikan pemilik, transfer kas ke bank" },
  { id: "42", code: "journals.view", name: "Lihat jurnal & buku besar", description: "Melihat jurnal umum dan buku besar" },
  { id: "43", code: "journals.manual", name: "Buat/posting jurnal penyesuaian", description: "Membuat atau memposting jurnal manual berizin" },
  { id: "44", code: "journals.reverse", name: "Balik jurnal final", description: "Membuat jurnal pembalik berizin" },
  { id: "45", code: "periods.close", name: "Tutup periode akuntansi", description: "Mengunci periode setelah validasi rekonsiliasi" },
  { id: "46", code: "periods.reopen", name: "Buka kembali periode", description: "Membuka kembali periode terkunci dengan persetujuan" },
  { id: "47", code: "reports.view", name: "Lihat laporan keuangan", description: "Melihat laba rugi, neraca, neraca saldo, arus kas" },
  { id: "48", code: "reports.export", name: "Ekspor laporan PDF/XLSX", description: "Mengunduh laporan dalam format PDF A4 dan Excel" },
  { id: "49", code: "approvals.view", name: "Lihat antrean persetujuan", description: "Melihat permintaan persetujuan" },
  { id: "50", code: "approvals.decide", name: "Putuskan persetujuan", description: "Menyetujui/menolak permintaan (bukan pembuat sendiri)" },
  { id: "51", code: "audit.view", name: "Lihat jejak audit", description: "Melihat log aktivitas sensitif sistem" }
];

const ALL_PERMS = PERMISSION_CATALOG.map((p) => p.code);

const ROLE_DEFS: Array<{ id: string; code: string; name: string; description: string; permissions: string[] }> = [
  { id: "1", code: "OWNER", name: "Pemilik", description: "Dashboard, seluruh laporan, konfigurasi bisnis, persetujuan, kunci periode", permissions: ALL_PERMS },
  { id: "2", code: "ADMIN", name: "Administrator", description: "Pengguna, peran, meja, perangkat, konfigurasi teknis", permissions: ["settings.view", "settings.manage", "users.view", "users.manage", "catalog.view", "orders.view", "shifts.view", "audit.view"] },
  { id: "3", code: "MANAGER", name: "Manajer", description: "Menu, harga, resep, persetujuan diskon, pembatalan, selisih stok & kas", permissions: ["dashboard.view", "settings.view", "shifts.view", "shifts.open", "shifts.close", "shifts.approve_variance", "catalog.view", "catalog.manage", "recipes.view", "recipes.manage", "orders.view", "orders.create", "orders.fulfill", "orders.cancel", "orders.close", "discounts.approve", "kitchen.view", "kitchen.update", "payments.view", "payments.verify", "refunds.request", "refunds.approve", "inventory.view", "inventory.cost_view", "inventory.adjust", "inventory.approve_adjust", "stock_counts.create", "stock_counts.post", "purchases.view", "reports.view", "reports.export", "approvals.view", "approvals.decide", "audit.view"] },
  { id: "4", code: "CASHIER", name: "Kasir", description: "Buka sif, pesanan, pembayaran, cetak ulang, tutup sif", permissions: ["settings.view", "shifts.open", "shifts.view", "shifts.close", "catalog.view", "orders.view", "orders.create", "orders.fulfill", "orders.cancel", "orders.close", "kitchen.view", "payments.view", "payments.create", "payments.verify", "refunds.request", "approvals.view"] },
  { id: "5", code: "KITCHEN", name: "Dapur", description: "Antrean tiket dapur, status proses dan siap saji", permissions: ["kitchen.view", "kitchen.update", "orders.view", "orders.fulfill", "recipes.view"] },
  { id: "6", code: "WAREHOUSE", name: "Gudang dan Pembelian", description: "Bahan, pemasok, penerimaan barang, faktur, stok opname", permissions: ["catalog.view", "catalog.manage", "recipes.view", "inventory.view", "inventory.cost_view", "inventory.adjust", "stock_counts.create", "purchases.view", "purchases.create", "purchases.post", "approvals.view"] },
  { id: "7", code: "FINANCE", name: "Keuangan", description: "Beban, pembayaran utang, QRIS, buku besar, laporan & tutup periode", permissions: ["dashboard.view", "settings.view", "shifts.view", "catalog.view", "orders.view", "payments.view", "payments.verify", "refunds.request", "refunds.approve", "inventory.view", "inventory.cost_view", "inventory.approve_adjust", "stock_counts.post", "purchases.view", "purchases.create", "purchases.post", "expenses.view", "expenses.create", "payables.pay", "qris.settle", "bank.reconcile", "treasury.post", "journals.view", "journals.manual", "journals.reverse", "periods.close", "reports.view", "reports.export", "approvals.view", "approvals.decide", "audit.view"] }
];

const DEFAULT_DEMO_USERS = [
  {
    id: "1",
    employee_code: "EMP-001",
    username: "pemilik",
    full_name: "Budi Santoso",
    email: "pemilik@omon-omon.local",
    phone: "0811-1000-0001",
    job_title: "Pemilik Restoran",
    department: "Manajemen",
    work_schedule: "Fleksibel",
    employment_status: "TETAP",
    hire_date: "2024-01-10",
    address: "Kebayoran Baru, Jakarta Selatan",
    duty_summary: "Semua akses operasional, tinjauan dashboard, persetujuan strategis, kunci periode, dan seluruh laporan keuangan.",
    notes: "Pemilik usaha dan penanggung jawab utama kebijakan restoran.",
    roleCode: "OWNER",
    role_ids: ["1"],
    is_active: true,
    password: "OmonPassword123!",
    row_version: 1,
    last_login_at: null
  },
  {
    id: "2",
    employee_code: "EMP-002",
    username: "admin",
    full_name: "Rina Wijaya",
    email: "admin@omon-omon.local",
    phone: "0811-1000-0002",
    job_title: "Administrator Sistem",
    department: "TI & Sistem",
    work_schedule: "Reguler (09:00-17:00)",
    employment_status: "TETAP",
    hire_date: "2024-02-01",
    address: "Tebet, Jakarta Selatan",
    duty_summary: "Pengelolaan akun karyawan, status aktif/nonaktif pengguna, peran dan izin akses, pengaturan meja, serta perangkat kasir.",
    notes: "Penanggung jawab konfigurasi teknis dan pemeliharaan akun.",
    roleCode: "ADMIN",
    role_ids: ["2"],
    is_active: true,
    password: "OmonPassword123!",
    row_version: 1,
    last_login_at: null
  },
  {
    id: "3",
    employee_code: "EMP-003",
    username: "manajer",
    full_name: "Dedi Kurniawan",
    email: "manajer@omon-omon.local",
    phone: "0811-1000-0003",
    job_title: "Manajer Operasional",
    department: "Operasional",
    work_schedule: "Sif Penuh (09:00-18:00)",
    employment_status: "TETAP",
    hire_date: "2024-02-15",
    address: "Mampang Prapatan, Jakarta Selatan",
    duty_summary: "Pengelolaan katalog menu, harga jual, versi resep aktif, serta persetujuan diskon, pembatalan, dan selisih kas/stok.",
    notes: "Pengawas layanan harian dan pemeriksa (checker) persetujuan operasional.",
    roleCode: "MANAGER",
    role_ids: ["3"],
    is_active: true,
    password: "OmonPassword123!",
    row_version: 1,
    last_login_at: null
  },
  {
    id: "4",
    employee_code: "EMP-004",
    username: "kasir1",
    full_name: "Sari Dewi",
    email: "kasir1@omon-omon.local",
    phone: "0811-1000-0004",
    job_title: "Kasir Utama",
    department: "Kasir & Layanan",
    work_schedule: "Sif Pagi (08:00-16:00)",
    employment_status: "TETAP",
    hire_date: "2024-03-01",
    address: "Pancoran, Jakarta Selatan",
    duty_summary: "Buka dan tutup sif kasir, catat pesanan makan di tempat atau bungkus, terima pembayaran tunai dan QRIS, serta cetak struk.",
    notes: "Penanggung jawab laci kasir utama sif pagi.",
    roleCode: "CASHIER",
    role_ids: ["4"],
    is_active: true,
    password: "OmonPassword123!",
    row_version: 1,
    last_login_at: null
  },
  {
    id: "5",
    employee_code: "EMP-005",
    username: "kasir2",
    full_name: "Andi Pratama",
    email: "kasir2@omon-omon.local",
    phone: "0811-1000-0005",
    job_title: "Kasir Sif Sore",
    department: "Kasir & Layanan",
    work_schedule: "Sif Sore (15:00-23:00)",
    employment_status: "KONTRAK",
    hire_date: "2024-06-01",
    address: "Pasar Minggu, Jakarta Selatan",
    duty_summary: "Operasional kasir sif sore, pencatatan pesanan pelanggan, penerimaan tunai dan QRIS, serta hitung fisik kas akhir sif.",
    notes: "Kasir cadangan dan operasional sif malam.",
    roleCode: "CASHIER",
    role_ids: ["4"],
    is_active: true,
    password: "OmonPassword123!",
    row_version: 1,
    last_login_at: null
  },
  {
    id: "6",
    employee_code: "EMP-006",
    username: "dapur1",
    full_name: "Joko Susilo",
    email: "dapur1@omon-omon.local",
    phone: "0811-1000-0006",
    job_title: "Kepala Dapur",
    department: "Dapur",
    work_schedule: "Sif Pagi (07:30-16:00)",
    employment_status: "TETAP",
    hire_date: "2024-03-10",
    address: "Cilandak, Jakarta Selatan",
    duty_summary: "Pantau antrean tiket dapur secara langsung, ubah status masak dari antre ke diproses hingga siap saji, dan cek takaran resep.",
    notes: "Koordinator produksi dapur dan kontrol kualitas hidangan.",
    roleCode: "KITCHEN",
    role_ids: ["5"],
    is_active: true,
    password: "OmonPassword123!",
    row_version: 1,
    last_login_at: null
  },
  {
    id: "7",
    employee_code: "EMP-007",
    username: "gudang1",
    full_name: "Hendra Gunawan",
    email: "gudang1@omon-omon.local",
    phone: "0811-1000-0007",
    job_title: "Staf Gudang & Pembelian",
    department: "Gudang & Pembelian",
    work_schedule: "Reguler (07:00-15:00)",
    employment_status: "TETAP",
    hire_date: "2024-04-01",
    address: "Jagakarsa, Jakarta Selatan",
    duty_summary: "Pengelolaan stok bahan baku dan pemasok, pencatatan faktur pembelian (PO), pelaksanaan stok opname, dan pengajuan bahan rusak.",
    notes: "Penanggung jawab penerimaan barang pagi dari pemasok.",
    roleCode: "WAREHOUSE",
    role_ids: ["6"],
    is_active: true,
    password: "OmonPassword123!",
    row_version: 1,
    last_login_at: null
  },
  {
    id: "8",
    employee_code: "EMP-008",
    username: "keuangan1",
    full_name: "Lestari Putri",
    email: "keuangan1@omon-omon.local",
    phone: "0811-1000-0008",
    job_title: "Staf Keuangan & Akuntansi",
    department: "Keuangan",
    work_schedule: "Reguler (09:00-17:00)",
    employment_status: "TETAP",
    hire_date: "2024-04-15",
    address: "Setiabudi, Jakarta Selatan",
    duty_summary: "Pencatatan beban operasional, pelunasan utang pemasok, rekonsiliasi pencairan QRIS dan mutasi bank, jurnal, serta laporan keuangan.",
    notes: "Verifikator harian pembukuan dan rekonsiliasi kas/bank.",
    roleCode: "FINANCE",
    role_ids: ["7"],
    is_active: true,
    password: "OmonPassword123!",
    row_version: 1,
    last_login_at: null
  }
];

function nowUtcStr(): string {
  return new Date().toISOString().replace("T", " ").slice(0, 19);
}

function todayJkt(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${g("year")}-${g("month")}-${g("day")}`;
}

function nextId(state: DemoState): string {
  state.seq += 1;
  return String(state.seq);
}

function nextDoc(state: DemoState, prefix: string, date: string): string {
  const key = `${prefix}:${date}`;
  state.docSeq[key] = (state.docSeq[key] || 0) + 1;
  return `${prefix}-${date.replace(/-/g, "")}-${String(state.docSeq[key]).padStart(4, "0")}`;
}

function addAudit(state: DemoState, actorId: string | null, action: string, entityType: string, entityId?: string) {
  const u = state.users.find((x) => x.id === actorId);
  state.auditLogs.unshift({
    id: nextId(state),
    actor_id: actorId,
    username: u?.username || "sistem",
    full_name: u?.full_name || "Sistem",
    action,
    entity_type: entityType,
    entity_id: entityId || null,
    occurred_at: nowUtcStr(),
    client_ip: "github.io-browser"
  });
}

function findAcc(state: DemoState, codeOrId: string): DemoAccount {
  const acc = state.accounts.find((a) => a.code === codeOrId || a.id === codeOrId);
  if (!acc) throw new ApiError(422, "INVALID_ACCOUNT", `Akun ${codeOrId} tidak ditemukan`);
  return acc;
}

function postJournal(
  state: DemoState,
  params: {
    entryDate: string;
    description: string;
    eventType: string;
    sourceType: string;
    sourceId: string;
    actorId: string;
    lines: Array<{
      account: string;
      debit?: number;
      credit?: number;
      memo?: string;
      cashFlowClass?: DemoJournalLine["cash_flow_class"];
      shiftId?: string | null;
      orderId?: string | null;
      supplierId?: string | null;
    }>;
  }
): DemoJournalEntry {
  const period = state.periods.find((p) => params.entryDate >= p.starts_on && params.entryDate <= p.ends_on);
  if (period && period.status === "CLOSED") {
    addAudit(state, params.actorId, "PERIOD_CLOSED_REJECTED", "accounting_periods", period.id);
    throw new ApiError(409, "PERIOD_CLOSED", `Periode ${period.period_code} sudah dikunci (CLOSED).`);
  }

  const active = params.lines.filter((l) => (l.debit || 0) > 0 || (l.credit || 0) > 0);
  const sumD = active.reduce((a, b) => a + Math.round(b.debit || 0), 0);
  const sumC = active.reduce((a, b) => a + Math.round(b.credit || 0), 0);
  if (sumD !== sumC || active.length < 2) {
    throw new ApiError(422, "JOURNAL_UNBALANCED", `Jurnal tidak seimbang (${sumD} != ${sumC})`);
  }

  const actor = state.users.find((u) => u.id === params.actorId);
  const entry: DemoJournalEntry = {
    id: nextId(state),
    journal_no: nextDoc(state, "JRN", params.entryDate),
    entry_date: params.entryDate,
    posted_at: nowUtcStr(),
    description: params.description,
    status: "POSTED",
    event_type: params.eventType,
    source_type: params.sourceType,
    source_id: params.sourceId,
    posted_by_name: actor?.full_name || "Sistem",
    lines: active.map((l, idx) => {
      const acc = findAcc(state, l.account);
      return {
        id: nextId(state),
        line_no: idx + 1,
        account_id: acc.id,
        account_code: acc.code,
        account_name: acc.name,
        debit: Math.round(l.debit || 0),
        credit: Math.round(l.credit || 0),
        memo: l.memo || params.description,
        cash_flow_class: acc.is_cash_equivalent ? l.cashFlowClass || "OPERATING" : null,
        shift_id: l.shiftId || null,
        order_id: l.orderId || null,
        supplier_id: l.supplierId || null
      };
    })
  };
  state.journals.push(entry);
  return entry;
}

function receiveIngredient(
  state: DemoState,
  params: {
    ingredientId: string;
    qtyIn: number;
    valueIn: number;
    businessDate: string;
    sourceType: string;
    sourceId: string;
    movementType: string;
    journalEntry?: DemoJournalEntry;
  }
) {
  const ing = state.ingredients.find((i) => i.id === params.ingredientId)!;
  ing.on_hand_qty += params.qtyIn;
  ing.stock_value += Math.round(params.valueIn);
  const unitCost = ing.on_hand_qty > 0 ? ing.stock_value / ing.on_hand_qty : 0;
  ing.last_movement_at = nowUtcStr();
  ing.row_version += 1;

  state.movements.push({
    id: nextId(state),
    ingredient_id: ing.id,
    sku: ing.sku,
    ingredient_name: ing.name,
    base_unit_code: ing.base_unit_code,
    movement_type: params.movementType,
    qty_delta: String(params.qtyIn),
    value_delta: String(Math.round(params.valueIn)),
    unit_cost_snapshot: unitCost.toFixed(4),
    qty_after: String(ing.on_hand_qty),
    value_after: String(ing.stock_value),
    business_date: params.businessDate,
    occurred_at: ing.last_movement_at,
    source_type: params.sourceType,
    source_id: params.sourceId,
    journal_entry_id: params.journalEntry?.id || null,
    journal_no: params.journalEntry?.journal_no || null
  });
}

function consumeIngredient(
  state: DemoState,
  params: {
    ingredientId: string;
    qtyOut: number;
    consumeReservation: boolean;
    businessDate: string;
    sourceType: string;
    sourceId: string;
    movementType: string;
  }
): { costOut: number; movementRef: any } {
  const ing = state.ingredients.find((i) => i.id === params.ingredientId)!;
  if (ing.on_hand_qty < params.qtyOut) {
    throw new ApiError(422, "STOCK_INSUFFICIENT", `Saldo fisik ${ing.name} tidak mencukupi`);
  }
  const unitCost = ing.on_hand_qty > 0 ? ing.stock_value / ing.on_hand_qty : 0;
  const remQty = ing.on_hand_qty - params.qtyOut;
  const costOut = remQty === 0 ? ing.stock_value : Math.min(ing.stock_value, Math.round(params.qtyOut * unitCost));
  ing.on_hand_qty = remQty;
  ing.stock_value -= costOut;
  if (params.consumeReservation) {
    ing.reserved_qty = Math.max(0, ing.reserved_qty - params.qtyOut);
  }
  ing.last_movement_at = nowUtcStr();
  ing.row_version += 1;

  const mv = {
    id: nextId(state),
    ingredient_id: ing.id,
    sku: ing.sku,
    ingredient_name: ing.name,
    base_unit_code: ing.base_unit_code,
    movement_type: params.movementType,
    qty_delta: String(-params.qtyOut),
    value_delta: String(-costOut),
    unit_cost_snapshot: unitCost.toFixed(4),
    qty_after: String(ing.on_hand_qty),
    value_after: String(ing.stock_value),
    business_date: params.businessDate,
    occurred_at: ing.last_movement_at,
    source_type: params.sourceType,
    source_id: params.sourceId,
    journal_entry_id: null as string | null,
    journal_no: null as string | null
  };
  state.movements.push(mv);
  return { costOut, movementRef: mv };
}

function buildInitialState(): DemoState {
  const accountsData: Array<[string, string, DemoAccount["class"], "DEBIT" | "CREDIT", boolean, boolean, string]> = [
    ["1101", "Kas laci", "ASSET", "DEBIT", true, false, "CASH_DRAWER"],
    ["1102", "Bank", "ASSET", "DEBIT", true, false, "BANK"],
    ["1103", "Piutang pelanggan", "ASSET", "DEBIT", false, true, "AR_CUSTOMER"],
    ["1104", "Piutang QRIS", "ASSET", "DEBIT", false, true, "AR_QRIS"],
    ["1105", "Persediaan bahan", "ASSET", "DEBIT", false, true, "INVENTORY"],
    ["1106", "Beban dibayar di muka", "ASSET", "DEBIT", false, false, "PREPAID_EXPENSE"],
    ["1201", "Peralatan", "ASSET", "DEBIT", false, false, "EQUIPMENT"],
    ["1202", "Akumulasi penyusutan", "ASSET", "CREDIT", false, false, "ACCUM_DEPRECIATION"],
    ["2101", "Utang pemasok", "LIABILITY", "CREDIT", false, true, "AP_SUPPLIER"],
    ["2102", "Utang beban", "LIABILITY", "CREDIT", false, true, "AP_EXPENSE"],
    ["2103", "Utang pajak", "LIABILITY", "CREDIT", false, false, "TAX_PAYABLE"],
    ["2104", "Utang pengembalian dana", "LIABILITY", "CREDIT", false, true, "REFUND_PAYABLE"],
    ["3101", "Modal pemilik", "EQUITY", "CREDIT", false, false, "OWNER_EQUITY"],
    ["3102", "Saldo laba", "EQUITY", "CREDIT", false, false, "RETAINED_EARNINGS"],
    ["3103", "Penarikan pemilik", "EQUITY", "DEBIT", false, false, "OWNER_DRAW"],
    ["4101", "Penjualan makanan dan minuman", "REVENUE", "CREDIT", false, false, "SALES_REVENUE"],
    ["4102", "Diskon penjualan", "REVENUE", "DEBIT", false, false, "SALES_DISCOUNT"],
    ["4103", "Retur dan koreksi penjualan", "REVENUE", "DEBIT", false, false, "SALES_RETURN"],
    ["5101", "HPP bahan langsung", "COGS", "DEBIT", false, false, "COGS_DIRECT"],
    ["6101", "Gaji", "EXPENSE", "DEBIT", false, false, "EXP_SALARY"],
    ["6102", "Listrik", "EXPENSE", "DEBIT", false, false, "EXP_ELECTRICITY"],
    ["6103", "Air", "EXPENSE", "DEBIT", false, false, "EXP_WATER"],
    ["6104", "Sewa", "EXPENSE", "DEBIT", false, false, "EXP_RENT"],
    ["6105", "Internet", "EXPENSE", "DEBIT", false, false, "EXP_INTERNET"],
    ["6106", "Kebersihan", "EXPENSE", "DEBIT", false, false, "EXP_CLEANING"],
    ["6107", "Transportasi", "EXPENSE", "DEBIT", false, false, "EXP_TRANSPORT"],
    ["6108", "Biaya QRIS", "EXPENSE", "DEBIT", false, false, "EXP_QRIS_FEE"],
    ["6109", "Bahan rusak dan selisih kurang", "EXPENSE", "DEBIT", false, false, "EXP_WASTE_SHRINKAGE"],
    ["6110", "Penyusutan", "EXPENSE", "DEBIT", false, false, "EXP_DEPRECIATION"],
    ["6111", "Selisih kas kurang", "EXPENSE", "DEBIT", false, false, "EXP_CASH_SHORTAGE"],
    ["6199", "Beban lain", "EXPENSE", "DEBIT", false, false, "EXP_OTHER"],
    ["7101", "Selisih stok lebih yang disetujui", "OTHER_INCOME", "CREDIT", false, false, "OTHER_INC_STOCK_SURPLUS"],
    ["7102", "Selisih kas lebih yang disetujui", "OTHER_INCOME", "CREDIT", false, false, "OTHER_INC_CASH_SURPLUS"]
  ];

  const accounts: DemoAccount[] = accountsData.map((a, idx) => ({
    id: String(idx + 1),
    code: a[0],
    name: a[1],
    class: a[2],
    normal_side: a[3],
    is_postable: true,
    is_cash_equivalent: a[4],
    is_control: a[5],
    is_active: true,
    business_key: a[6]
  }));

  const periods: any[] = [];
  for (const yr of [2026, 2027]) {
    for (let m = 1; m <= 12; m += 1) {
      const mm = String(m).padStart(2, "0");
      const lastDay = new Date(Date.UTC(yr, m, 0)).getUTCDate();
      periods.push({
        id: `${yr}${mm}`,
        period_code: `${yr}-${mm}`,
        starts_on: `${yr}-${mm}-01`,
        ends_on: `${yr}-${mm}-${String(lastDay).padStart(2, "0")}`,
        status: "OPEN",
        closed_by_name: null
      });
    }
  }

  const users = DEFAULT_DEMO_USERS.map((u) => ({ ...u, role_ids: [...u.role_ids] }));

  const state: DemoState = {
    seq: 500,
    docSeq: {},
    sessionUserId: null,
    settings: {
      id: "1",
      name: "Restoran Omon Omon [Data Contoh]",
      address: "Jl. Melati Rasa No. 18, Kebayoran Baru, Jakarta Selatan (Alamat Contoh)",
      phone: "021-5550199",
      timezone: "Asia/Jakarta",
      currency: "IDR",
      receipt_footer: "Terima kasih telah bersantap di Omon Omon. Harga bersih (simulasi).",
      receipt_width_mm: 80,
      tax_enabled: false,
      service_enabled: false,
      row_version: 1
    },
    accounts,
    units: [
      { id: "1", code: "g", name: "Gram", dimension: "WEIGHT" },
      { id: "2", code: "kg", name: "Kilogram", dimension: "WEIGHT" },
      { id: "3", code: "ml", name: "Mililiter", dimension: "VOLUME" },
      { id: "4", code: "l", name: "Liter", dimension: "VOLUME" },
      { id: "5", code: "pcs", name: "Buah / Pcs", dimension: "COUNT" },
      { id: "6", code: "paket", name: "Paket", dimension: "COUNT" }
    ],
    roles: ROLE_DEFS.map((r) => ({ ...r, permissions: [...r.permissions] })),
    users,
    registers: [
      { id: "1", code: "KASIR-01", name: "Laci Kasir Utama 01", cash_account_id: "1", cash_account_code: "1101", cash_account_name: "Kas laci", is_active: true },
      { id: "2", code: "KASIR-02", name: "Laci Kasir Cadangan 02", cash_account_id: "1", cash_account_code: "1101", cash_account_name: "Kas laci", is_active: true }
    ],
    tables: [
      { id: "1", table_no: "M01", area: "Ruang Utama", capacity: 4, is_active: true, row_version: 1 },
      { id: "2", table_no: "M02", area: "Ruang Utama", capacity: 4, is_active: true, row_version: 1 },
      { id: "3", table_no: "M03", area: "Ruang Utama", capacity: 2, is_active: true, row_version: 1 },
      { id: "4", table_no: "M04", area: "Ruang Utama", capacity: 4, is_active: true, row_version: 1 },
      { id: "5", table_no: "M05", area: "Ruang Utama", capacity: 6, is_active: true, row_version: 1 },
      { id: "6", table_no: "M06", area: "Teras", capacity: 4, is_active: true, row_version: 1 },
      { id: "7", table_no: "M07", area: "Teras", capacity: 4, is_active: true, row_version: 1 },
      { id: "8", table_no: "M08", area: "VIP", capacity: 8, is_active: true, row_version: 1 }
    ],
    categories: OMON_DEMO_CATEGORIES.map((c) => ({ ...c })),
    suppliers: [
      { id: "1", code: "SUP-001", name: "PT Sumber Bahan Nusantara [Contoh]", contact_name: "Pak Slamet", phone: "0812-0000-0101", payment_terms_days: 14, is_active: true }
    ],
    ingredients: [
      {
        id: "1",
        sku: "BHN-AYAM",
        name: "Ayam Segar [Demo]",
        base_unit_id: "1",
        base_unit_code: "g",
        base_unit_name: "Gram",
        dimension: "WEIGHT",
        minimum_qty: 3000,
        is_active: true,
        on_hand_qty: 0,
        reserved_qty: 0,
        stock_value: 0,
        last_movement_at: null,
        row_version: 1,
        units: [
          { id: "1", unit_id: "1", code: "g", name: "Gram", factor_to_base: "1" },
          { id: "2", unit_id: "2", code: "kg", name: "Kilogram", factor_to_base: "1000" }
        ]
      },
      {
        id: "2",
        sku: "BHN-BERAS",
        name: "Beras Pandan [Demo]",
        base_unit_id: "1",
        base_unit_code: "g",
        base_unit_name: "Gram",
        dimension: "WEIGHT",
        minimum_qty: 2000,
        is_active: true,
        on_hand_qty: 0,
        reserved_qty: 0,
        stock_value: 0,
        last_movement_at: null,
        row_version: 1,
        units: [
          { id: "3", unit_id: "1", code: "g", name: "Gram", factor_to_base: "1" },
          { id: "4", unit_id: "2", code: "kg", name: "Kilogram", factor_to_base: "1000" }
        ]
      },
      {
        id: "3",
        sku: "BHN-BUMBU",
        name: "Bumbu dan Pelengkap [Demo]",
        base_unit_id: "6",
        base_unit_code: "paket",
        base_unit_name: "Paket",
        dimension: "COUNT",
        minimum_qty: 20,
        is_active: true,
        on_hand_qty: 0,
        reserved_qty: 0,
        stock_value: 0,
        last_movement_at: null,
        row_version: 1,
        units: [{ id: "5", unit_id: "6", code: "paket", name: "Paket", factor_to_base: "1" }]
      }
    ],
    menus: [
      ...OMON_DEMO_MENU_ITEMS.map((item) => ({
        id: item.id,
        sku: item.sku,
        category_id: item.category_id,
        name: item.name,
        description: item.description,
        sale_price: item.sale_price,
        image_url: item.image_url,
        is_active: true,
        row_version: 1
      })),
      {
        id: "1",
        sku: "MNU-NAO-01",
        category_id: "1",
        name: "Nasi Ayam Omon",
        description: "Menu simulasi standar Bagian 11 (Nasi, Ayam, Bumbu)",
        sale_price: 25000,
        image_url: "menu-images/paket-ayam.jpg",
        is_active: true,
        row_version: 1
      }
    ],
    recipes: [
      {
        id: "1",
        menu_item_id: "1",
        version_no: 1,
        effective_from: "2026-12-15",
        status: "ACTIVE",
        lines: [
          { ingredient_id: "1", qty_base_per_portion: 150 },
          { ingredient_id: "2", qty_base_per_portion: 100 },
          { ingredient_id: "3", qty_base_per_portion: 1 }
        ]
      },
      ...OMON_DEMO_MENU_ITEMS.map((item) => ({
        id: `rv-${item.id}`,
        menu_item_id: item.id,
        version_no: 1,
        effective_from: "2026-12-15",
        status: "ACTIVE",
        lines: item.demo_recipe.map((l) => ({ ...l }))
      }))
    ],
    shifts: [],
    orders: [],
    tickets: [],
    fulfillments: [],
    payments: [],
    refunds: [],
    receipts: [],
    qrisSettlements: [],
    paymentNotifications: [],
    purchases: [],
    expenses: [],
    payablePayments: [],
    treasuryTransactions: [],
    movements: [],
    stockCounts: [],
    approvals: [],
    auditLogs: [],
    periods,
    journals: []
  };

  // Run EXACT Section 11 scenario strictly through transactional posting helpers!
  const bDate = "2026-12-15";

  // 1. Opening capital Rp5.000.000
  const openTrId = nextId(state);
  const openDoc = nextDoc(state, "KAS", bDate);
  state.treasuryTransactions.push({
    id: openTrId,
    document_no: openDoc,
    kind: "OPENING_CAPITAL",
    amount: 5000000,
    business_date: bDate,
    reason: "Saldo kas pembukaan modal pemilik (Simulasi Bagian 11)"
  });
  postJournal(state, {
    entryDate: bDate,
    description: `OPENING_CAPITAL ${openDoc}: Saldo kas pembukaan modal pemilik`,
    eventType: "TREASURY_OPENING_CAPITAL",
    sourceType: "OPENING_CAPITAL",
    sourceId: openTrId,
    actorId: "1",
    lines: [
      { account: "1101", debit: 5000000, cashFlowClass: "OPENING", memo: "Saldo kas pembukaan" },
      { account: "3101", credit: 5000000, memo: "Modal pemilik awal" }
    ]
  });

  // 2. Open shift (no capital journal!)
  const shift1 = {
    id: nextId(state),
    shift_no: nextDoc(state, "SIF", bDate),
    register_id: "1",
    register_code: "KASIR-01",
    register_name: "Laci Kasir Utama 01",
    cash_account_id: "1",
    cashier_id: "4",
    cashier_name: "Sari Dewi (Kasir 1 - Contoh)",
    business_date: bDate,
    opened_at: "2026-12-15 01:00:00",
    closed_at: "2026-12-15 14:00:00",
    opening_cash: 5000000,
    expected_cash: 4500000,
    counted_cash: 4500000,
    variance: 0,
    status: "CLOSED",
    handover_note: "Sif ditutup tanpa selisih (Simulasi Bagian 11)"
  };
  state.shifts.push(shift1);

  // 3. Purchase Rp1.800.000 (paid Rp1.200.000 cash, Rp600.000 AP)
  const purId = nextId(state);
  const purNo = nextDoc(state, "PO", bDate);
  state.purchases.push({
    id: purId,
    purchase_no: purNo,
    supplier_id: "1",
    supplier_name: "PT Sumber Bahan Nusantara [Contoh]",
    supplier_invoice_no: "INV-OMON-DEMO-001",
    business_date: bDate,
    due_date: "2026-12-29",
    total_amount: 1800000,
    paid_at_posting: 1200000,
    status: "POSTED"
  });
  const purJe = postJournal(state, {
    entryDate: bDate,
    description: `Pembelian bahan ${purNo} (Faktur: INV-OMON-DEMO-001)`,
    eventType: "PURCHASE_POSTED",
    sourceType: "PURCHASE",
    sourceId: purId,
    actorId: "7",
    lines: [
      { account: "1105", debit: 1800000, supplierId: "1", memo: "Penerimaan bahan 27kg Ayam, 18kg Beras, 180 paket Bumbu" },
      { account: "1101", credit: 1200000, cashFlowClass: "OPERATING", shiftId: shift1.id, supplierId: "1", memo: "Pembayaran tunai pembelian" },
      { account: "2101", credit: 600000, supplierId: "1", memo: "Utang pemasok faktur INV-OMON-DEMO-001" }
    ]
  });
  receiveIngredient(state, { ingredientId: "1", qtyIn: 27000, valueIn: 1080000, businessDate: bDate, sourceType: "PURCHASE", sourceId: purId, movementType: "PURCHASE_RECEIPT", journalEntry: purJe });
  receiveIngredient(state, { ingredientId: "2", qtyIn: 18000, valueIn: 270000, businessDate: bDate, sourceType: "PURCHASE", sourceId: purId, movementType: "PURCHASE_RECEIPT", journalEntry: purJe });
  receiveIngredient(state, { ingredientId: "3", qtyIn: 180, valueIn: 450000, businessDate: bDate, sourceType: "PURCHASE", sourceId: purId, movementType: "PURCHASE_RECEIPT", journalEntry: purJe });

  // 4. 10 Orders x 10 portions Nasi Ayam Omon (4 Cash, 6 QRIS)
  const qrisPaymentIds: string[] = [];
  for (let i = 1; i <= 10; i += 1) {
    const ordId = nextId(state);
    const ordNo = nextDoc(state, "ORD", bDate);
    const oiId = nextId(state);
    const fulId = nextId(state);
    const fulNo = nextDoc(state, "FUL", bDate);

    const c1 = consumeIngredient(state, { ingredientId: "1", qtyOut: 1500, consumeReservation: false, businessDate: bDate, sourceType: "FULFILLMENT", sourceId: fulId, movementType: "RECIPE_USAGE" });
    const c2 = consumeIngredient(state, { ingredientId: "2", qtyOut: 1000, consumeReservation: false, businessDate: bDate, sourceType: "FULFILLMENT", sourceId: fulId, movementType: "RECIPE_USAGE" });
    const c3 = consumeIngredient(state, { ingredientId: "3", qtyOut: 10, consumeReservation: false, businessDate: bDate, sourceType: "FULFILLMENT", sourceId: fulId, movementType: "RECIPE_USAGE" });
    const cogs = c1.costOut + c2.costOut + c3.costOut;

    const fulJe = postJournal(state, {
      entryDate: bDate,
      description: `Penyerahan menu ${ordNo} (${fulNo})`,
      eventType: "ORDER_FULFILLMENT",
      sourceType: "FULFILLMENT",
      sourceId: fulId,
      actorId: "4",
      lines: [
        { account: "1103", debit: 250000, orderId: ordId, memo: `Tagihan ${ordNo}` },
        { account: "5101", debit: cogs, orderId: ordId, memo: `HPP ${fulNo}` },
        { account: "4101", credit: 250000, orderId: ordId, memo: `Penjualan 10 porsi Nasi Ayam Omon` },
        { account: "1105", credit: cogs, orderId: ordId, memo: `Pemakaian bahan resep ${fulNo}` }
      ]
    });
    c1.movementRef.journal_entry_id = fulJe.id;
    c1.movementRef.journal_no = fulJe.journal_no;
    c2.movementRef.journal_entry_id = fulJe.id;
    c2.movementRef.journal_no = fulJe.journal_no;
    c3.movementRef.journal_entry_id = fulJe.id;
    c3.movementRef.journal_no = fulJe.journal_no;

    const payId = nextId(state);
    const payNo = nextDoc(state, "PAY", bDate);
    const isCash = i <= 4;
    if (isCash) {
      state.payments.push({
        id: payId,
        payment_no: payNo,
        order_id: ordId,
        order_no: ordNo,
        shift_id: shift1.id,
        method: "CASH",
        amount_applied: 250000,
        cash_received: 250000,
        change_given: 0,
        status: "SUCCEEDED",
        business_date: bDate,
        confirmed_at: "2026-12-15 05:00:00"
      });
      postJournal(state, {
        entryDate: bDate,
        description: `Pelunasan tunai ${ordNo} (${payNo})`,
        eventType: "PAYMENT_CASH_RECEIVED",
        sourceType: "PAYMENT",
        sourceId: payId,
        actorId: "4",
        lines: [
          { account: "1101", debit: 250000, cashFlowClass: "OPERATING", shiftId: shift1.id, orderId: ordId },
          { account: "1103", credit: 250000, orderId: ordId }
        ]
      });
    } else {
      qrisPaymentIds.push(payId);
      state.payments.push({
        id: payId,
        payment_no: payNo,
        order_id: ordId,
        order_no: ordNo,
        shift_id: shift1.id,
        method: "QRIS",
        amount_applied: 250000,
        provider: "simulated",
        merchant_ref: `QR-${payNo}`,
        provider_ref: `SIM-QR-S11-${i}`,
        status: "SUCCEEDED",
        business_date: bDate,
        confirmed_at: "2026-12-15 06:00:00"
      });
      postJournal(state, {
        entryDate: bDate,
        description: `Konfirmasi pembayaran QRIS ${payNo} (Ref: SIM-QR-S11-${i})`,
        eventType: "PAYMENT_QRIS_CONFIRMED",
        sourceType: "PAYMENT",
        sourceId: payId,
        actorId: "1",
        lines: [
          { account: "1104", debit: 250000, orderId: ordId },
          { account: "1103", credit: 250000, orderId: ordId }
        ]
      });
    }

    state.fulfillments.push({
      id: fulId,
      fulfillment_no: fulNo,
      order_id: ordId,
      business_date: bDate,
      served_at: "2026-12-15 05:00:00",
      served_by_name: "Sari Dewi (Kasir 1 - Contoh)",
      gross_amount: 250000,
      discount_amount: 0,
      net_amount: 250000,
      total_cogs: cogs,
      items: [{ id: nextId(state), order_item_id: oiId, menu_item_id: "1", name_snapshot: "Nasi Ayam Omon", qty: 10, price_snapshot: 25000, discount_allocated: 0, net_amount: 250000, cogs_amount: cogs }]
    });

    state.orders.push({
      id: ordId,
      order_no: ordNo,
      shift_id: shift1.id,
      shift_no: shift1.shift_no,
      table_id: "1",
      table_no: "M01",
      service_type: "DINE_IN",
      opened_by: "4",
      opened_by_name: "Sari Dewi (Kasir 1 - Contoh)",
      opened_at: "2026-12-15 04:45:00",
      closed_at: "2026-12-15 05:30:00",
      status: "CLOSED",
      payment_status: "PAID",
      business_date: bDate,
      notes: `Pesanan simulasi #${i}`,
      items: [{ id: oiId, line_no: 1, menu_item_id: "1", recipe_version_id: "1", name_snapshot: "Nasi Ayam Omon", unit_price: 25000, qty_ordered: 10, qty_cancelled: 0, qty_served: 10, discount_amount: 0, status: "SERVED", notes: null }]
    });
  }

  // 5. QRIS Settlement Rp1.200.000 gross, Rp6.000 fee, Rp1.194.000 net to bank
  const setId = nextId(state);
  const setNo = nextDoc(state, "QRS", bDate);
  state.qrisSettlements.push({
    id: setId,
    settlement_no: setNo,
    provider: "simulated",
    settlement_ref: "SET-OMON-DEMO-001",
    bank_reference: "BNK-MUT-20261215-01",
    business_date: bDate,
    gross_amount: 1200000,
    fee_amount: 6000,
    net_amount: 1194000,
    status: "POSTED",
    items: [
      { payment_id: qrisPaymentIds[0], allocated_gross: 250000, allocated_fee: 1250, allocated_net: 248750 },
      { payment_id: qrisPaymentIds[1], allocated_gross: 250000, allocated_fee: 1250, allocated_net: 248750 },
      { payment_id: qrisPaymentIds[2], allocated_gross: 250000, allocated_fee: 1250, allocated_net: 248750 },
      { payment_id: qrisPaymentIds[3], allocated_gross: 250000, allocated_fee: 1250, allocated_net: 248750 },
      { payment_id: qrisPaymentIds[4], allocated_gross: 200000, allocated_fee: 1000, allocated_net: 199000 }
    ]
  });
  postJournal(state, {
    entryDate: bDate,
    description: `Pencairan dana QRIS ${setNo} (Ref: SET-OMON-DEMO-001)`,
    eventType: "QRIS_SETTLEMENT_POSTED",
    sourceType: "QRIS_SETTLEMENT",
    sourceId: setId,
    actorId: "8",
    lines: [
      { account: "1102", debit: 1194000, cashFlowClass: "OPERATING", memo: "Dana neto QRIS masuk bank" },
      { account: "6108", debit: 6000, memo: "Biaya QRIS (simulasi)" },
      { account: "1104", credit: 1200000, memo: "Pelunasan piutang QRIS bruto" }
    ]
  });

  // 6. Salary Rp300.000 paid cash, Electricity Rp100.000 unpaid AP Expense
  const salId = nextId(state);
  const salNo = nextDoc(state, "BBN", bDate);
  state.expenses.push({
    id: salId,
    expense_no: salNo,
    expense_account_id: findAcc(state, "6101").id,
    account_code: "6101",
    account_name: "Gaji",
    payee: "Sari Dewi (Kasir - Contoh)",
    description: "Gaji kasir (Simulasi Bagian 11)",
    business_date: bDate,
    due_date: bDate,
    total_amount: 300000,
    paid_at_posting: 300000,
    status: "POSTED"
  });
  postJournal(state, {
    entryDate: bDate,
    description: `Gaji (${salNo}) — Sari Dewi`,
    eventType: "EXPENSE_POSTED",
    sourceType: "EXPENSE",
    sourceId: salId,
    actorId: "8",
    lines: [
      { account: "6101", debit: 300000 },
      { account: "1101", credit: 300000, cashFlowClass: "OPERATING", shiftId: shift1.id }
    ]
  });

  const elId = nextId(state);
  const elNo = nextDoc(state, "BBN", bDate);
  state.expenses.push({
    id: elId,
    expense_no: elNo,
    expense_account_id: findAcc(state, "6102").id,
    account_code: "6102",
    account_name: "Listrik",
    payee: "PLN (Tagihan Listrik - Contoh)",
    description: "Beban listrik akrual belum dibayar (Simulasi Bagian 11)",
    business_date: bDate,
    due_date: "2026-12-25",
    total_amount: 100000,
    paid_at_posting: 0,
    status: "POSTED"
  });
  postJournal(state, {
    entryDate: bDate,
    description: `Listrik (${elNo}) — PLN`,
    eventType: "EXPENSE_POSTED",
    sourceType: "EXPENSE",
    sourceId: elId,
    actorId: "8",
    lines: [
      { account: "6102", debit: 100000 },
      { account: "2102", credit: 100000 }
    ]
  });

  addAudit(state, "1", "SECTION11_DEMO_INITIALIZED", "system", "1");
  return state;
}

function normalizeDemoState(state: DemoState): DemoState {
  if (!Array.isArray(state.roles) || state.roles.length === 0) {
    state.roles = ROLE_DEFS.map((r) => ({ ...r, permissions: [...r.permissions] }));
  } else {
    state.roles = state.roles.map((r) => ({
      ...r,
      permissions: Array.isArray(r.permissions)
        ? r.permissions.map((p: any) => (typeof p === "string" ? p : String(p.code)))
        : []
    }));
  }

  const defaultById = new Map(DEFAULT_DEMO_USERS.map((u) => [u.id, u]));
  state.users = (state.users || []).map((u, idx) => {
    const def = defaultById.get(String(u.id));
    let roleIds: string[] = Array.isArray(u.role_ids) && u.role_ids.length > 0 ? u.role_ids.map(String) : [];
    if (roleIds.length === 0 && u.roleCode) {
      const matched = state.roles.find((r) => r.code === u.roleCode);
      if (matched) roleIds = [String(matched.id)];
    }
    if (roleIds.length === 0 && def) roleIds = [...def.role_ids];
    if (roleIds.length === 0) roleIds = ["4"];
    const primaryRole = state.roles.find((r) => r.id === roleIds[0]);

    return {
      ...def,
      ...u,
      id: String(u.id),
      employee_code: u.employee_code ?? def?.employee_code ?? `EMP-${String(idx + 1).padStart(3, "0")}`,
      phone: u.phone ?? def?.phone ?? null,
      job_title: u.job_title ?? def?.job_title ?? primaryRole?.name ?? null,
      department: u.department ?? def?.department ?? "Operasional",
      work_schedule: u.work_schedule ?? def?.work_schedule ?? "Reguler",
      employment_status: u.employment_status ?? def?.employment_status ?? "TETAP",
      hire_date: u.hire_date ?? def?.hire_date ?? null,
      address: u.address ?? def?.address ?? null,
      duty_summary: u.duty_summary ?? def?.duty_summary ?? primaryRole?.description ?? null,
      notes: u.notes ?? def?.notes ?? null,
      role_ids: roleIds,
      roleCode: primaryRole?.code || u.roleCode || "CASHIER",
      is_active: u.is_active !== undefined ? Boolean(u.is_active) : true,
      password: u.password || "OmonPassword123!",
      row_version: Number(u.row_version || 1),
      last_login_at: u.last_login_at ?? null
    };
  });

  // Hydrate real OMON OMON Cafe & Resto categories, 47 menus & active recipes into existing sessions
  if (!Array.isArray(state.categories)) state.categories = [];
  for (const c of OMON_DEMO_CATEGORIES) {
    const existing = state.categories.find((x) => x.id === c.id || x.name.toLowerCase() === c.name.toLowerCase());
    if (!existing) {
      state.categories.push({ ...c });
    } else {
      existing.display_order = c.display_order;
    }
  }
  state.categories.sort((a, b) => Number(a.display_order || 0) - Number(b.display_order || 0));

  if (!Array.isArray(state.menus)) state.menus = [];
  if (!Array.isArray(state.recipes)) state.recipes = [];

  const nao = state.menus.find((m) => m.sku === "MNU-NAO-01");
  if (nao) {
    nao.description = nao.description ?? "Menu simulasi standar Bagian 11 (Nasi, Ayam, Bumbu)";
    nao.image_url = nao.image_url ?? "menu-images/paket-ayam.jpg";
  }

  for (const item of OMON_DEMO_MENU_ITEMS) {
    const cat = state.categories.find((c) => c.id === item.category_id) || state.categories[0];
    let existingMenu = state.menus.find((m) => m.sku === item.sku);
    if (!existingMenu) {
      existingMenu = {
        id: item.id,
        sku: item.sku,
        category_id: cat?.id || item.category_id,
        name: item.name,
        description: item.description,
        sale_price: item.sale_price,
        image_url: item.image_url,
        is_active: true,
        row_version: 1
      };
      state.menus.push(existingMenu);
    } else {
      if (existingMenu.description === undefined) existingMenu.description = item.description;
      if (existingMenu.image_url === undefined) existingMenu.image_url = item.image_url;
    }

    const hasActiveRecipe = state.recipes.some((r) => r.menu_item_id === existingMenu.id && r.status === "ACTIVE");
    if (!hasActiveRecipe) {
      state.recipes.push({
        id: `rv-${existingMenu.id}`,
        menu_item_id: existingMenu.id,
        version_no: 1,
        effective_from: "2026-12-15",
        status: "ACTIVE",
        lines: item.demo_recipe.map((l) => ({ ...l }))
      });
    }
  }

  if (!Array.isArray(state.refunds)) state.refunds = [];
  if (Array.isArray(state.tables)) {
    state.tables = state.tables.map((t) => ({ ...t, row_version: Number(t.row_version) > 0 ? Number(t.row_version) : 1 }));
  }

  return state;
}

function loadState(): DemoState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return normalizeDemoState(JSON.parse(raw) as DemoState);
  } catch {
    // fallback to fresh state
  }
  const fresh = normalizeDemoState(buildInitialState());
  saveState(fresh);
  return fresh;
}

function saveState(state: DemoState) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota error
  }
}

export function resetStaticDemoState() {
  const fresh = normalizeDemoState(buildInitialState());
  saveState(fresh);
  window.dispatchEvent(new CustomEvent("omon-demo-reset"));
}

function getDemoUserRoleObjs(state: DemoState, u: any) {
  const roleIds: string[] = Array.isArray(u.role_ids) && u.role_ids.length > 0 ? u.role_ids.map(String) : [];
  return state.roles
    .filter((r) => roleIds.includes(String(r.id)))
    .map((r) => ({ id: String(r.id), code: String(r.code), name: String(r.name), description: r.description || null }));
}

function getDemoUserPermissions(state: DemoState, u: any): string[] {
  const roleIds: string[] = Array.isArray(u.role_ids) && u.role_ids.length > 0 ? u.role_ids.map(String) : [];
  const perms = new Set<string>();
  for (const r of state.roles) {
    if (!roleIds.includes(String(r.id))) continue;
    for (const p of r.permissions || []) {
      perms.add(typeof p === "string" ? p : String(p.code));
    }
  }
  return [...perms].sort();
}

function formatDemoUserDto(state: DemoState, u: any) {
  const roleObjs = getDemoUserRoleObjs(state, u);
  const effectivePermissions = getDemoUserPermissions(state, u);
  return {
    id: String(u.id),
    employee_code: u.employee_code ?? null,
    full_name: String(u.full_name),
    username: String(u.username),
    email: u.email ?? null,
    phone: u.phone ?? null,
    job_title: u.job_title ?? null,
    department: u.department ?? null,
    work_schedule: u.work_schedule ?? null,
    employment_status: String(u.employment_status || "TETAP"),
    hire_date: u.hire_date ?? null,
    address: u.address ?? null,
    duty_summary: u.duty_summary ?? null,
    notes: u.notes ?? null,
    is_active: Boolean(u.is_active),
    last_login_at: u.last_login_at ?? null,
    row_version: Number(u.row_version || 1),
    roles: roleObjs,
    effective_permissions: effectivePermissions
  };
}

function formatDemoRoleDto(r: any) {
  const permByCode = new Map(PERMISSION_CATALOG.map((p) => [p.code, p]));
  const perms = (r.permissions || [])
    .map((p: any) => {
      const code = typeof p === "string" ? p : String(p.code);
      const meta = permByCode.get(code);
      return meta ? { id: meta.id, code: meta.code, name: meta.name } : { id: code, code, name: code };
    });
  return {
    id: String(r.id),
    code: String(r.code),
    name: String(r.name),
    description: r.description || "",
    permissions: perms
  };
}

function ensureDemoActiveUserManagerRemains(
  state: DemoState,
  targetUserId: string,
  nextIsActive: boolean,
  nextRoleIds: string[]
) {
  const hasManageRole = (rIds: string[]) =>
    state.roles.some((r) => rIds.includes(String(r.id)) && (r.permissions || []).includes("users.manage"));

  const otherActiveManager = state.users.some(
    (u) => String(u.id) !== String(targetUserId) && Boolean(u.is_active) && hasManageRole(u.role_ids || [])
  );
  if (otherActiveManager) return;
  if (nextIsActive && hasManageRole(nextRoleIds)) return;

  throw new ApiError(
    422,
    "LAST_ADMIN_PROTECTED",
    "Minimal harus ada satu pengguna aktif yang memiliki izin kelola pengguna (Pemilik atau Administrator) agar sistem tidak terkunci."
  );
}

function getSessionUser(state: DemoState) {
  if (!state.sessionUserId) return null;
  const u = state.users.find((x) => x.id === state.sessionUserId);
  if (!u || !u.is_active) return null;
  const roleObjs = getDemoUserRoleObjs(state, u);
  const permissions = getDemoUserPermissions(state, u);
  return {
    id: u.id,
    employee_code: u.employee_code ?? null,
    username: u.username,
    full_name: u.full_name,
    email: u.email ?? null,
    phone: u.phone ?? null,
    job_title: u.job_title ?? null,
    department: u.department ?? null,
    work_schedule: u.work_schedule ?? null,
    employment_status: u.employment_status ?? "TETAP",
    hire_date: u.hire_date ?? null,
    address: u.address ?? null,
    duty_summary: u.duty_summary ?? null,
    notes: u.notes ?? null,
    is_active: Boolean(u.is_active),
    row_version: Number(u.row_version || 1),
    roles: roleObjs.map((r) => r.code),
    role_names: roleObjs.map((r) => r.name),
    role_details: roleObjs,
    permissions
  };
}

function requireUser(state: DemoState, perm?: string) {
  const user = getSessionUser(state);
  if (!user) throw new ApiError(401, "UNAUTHORIZED", "Silakan masuk terlebih dahulu.");
  if (perm && !user.permissions.includes(perm)) {
    throw new ApiError(403, "FORBIDDEN", `Akses ditolak: izin '${perm}' diperlukan untuk tindakan ini.`);
  }
  return user;
}

function signedAccBal(cls: string, debit: number, credit: number): number {
  return cls === "ASSET" || cls === "COGS" || cls === "EXPENSE" ? debit - credit : credit - debit;
}

function computeOrderSummary(state: DemoState, orderId: string) {
  const fuls = state.fulfillments.filter((f) => f.order_id === orderId);
  const pays = state.payments.filter((p) => p.order_id === orderId);
  const gross = fuls.reduce((a, f) => a + f.gross_amount, 0);
  const disc = fuls.reduce((a, f) => a + f.discount_amount, 0);
  const billed = fuls.reduce((a, f) => a + f.net_amount, 0);
  const cogs = fuls.reduce((a, f) => a + f.total_cogs, 0);
  const paid = pays.filter((p) => p.status === "SUCCEEDED").reduce((a, p) => a + p.amount_applied, 0);
  const hold = pays
    .filter((p) => p.status === "PENDING" || p.status === "NEEDS_VERIFICATION")
    .reduce((a, p) => a + p.amount_applied, 0);
  return {
    gross_total: String(gross),
    discount_total: String(disc),
    billed_total: String(billed),
    cogs_total: String(cogs),
    paid_total: String(paid),
    pending_hold_total: String(hold),
    remaining_bill: String(Math.max(0, billed - paid)),
    available_to_pay: String(Math.max(0, billed - paid - hold))
  };
}

function computeShiftRecon(state: DemoState, shift: any) {
  let cashIn = 0;
  let cashOut = 0;
  for (const je of state.journals) {
    for (const l of je.lines) {
      if (l.account_code === "1101" && l.shift_id === shift.id && l.cash_flow_class !== "OPENING") {
        cashIn += l.debit;
        cashOut += l.credit;
      }
    }
  }
  const expected = shift.opening_cash + cashIn - cashOut;
  const variance = shift.counted_cash !== null && shift.counted_cash !== undefined ? shift.counted_cash - expected : null;
  return {
    shift: {
      ...shift,
      opening_cash: String(shift.opening_cash),
      expected_cash: String(expected),
      counted_cash: shift.counted_cash !== null && shift.counted_cash !== undefined ? String(shift.counted_cash) : null,
      variance: variance !== null ? String(variance) : null
    },
    cash_drawer: {
      opening_cash: String(shift.opening_cash),
      cash_in: String(cashIn),
      cash_out: String(cashOut),
      expected_cash: String(expected),
      counted_cash: shift.counted_cash !== null && shift.counted_cash !== undefined ? String(shift.counted_cash) : null,
      variance: variance !== null ? String(variance) : null,
      breakdown: []
    },
    open_orders: state.orders.filter((o) => o.shift_id === shift.id && o.status !== "CLOSED" && o.status !== "CANCELLED"),
    pending_qris_payments: state.payments.filter((p) => p.shift_id === shift.id && p.method === "QRIS" && (p.status === "PENDING" || p.status === "NEEDS_VERIFICATION"))
  };
}

function computeReports(state: DemoState, name: string, qs: URLSearchParams): any {
  const from = qs.get("from") || "2026-12-15";
  const to = qs.get("to") || "2026-12-15";
  const asOf = qs.get("as_of") || to;

  const linesUpTo = (d: string) => state.journals.filter((j) => j.entry_date <= d).flatMap((j) => j.lines.map((l) => ({ ...l, entry_date: j.entry_date, posted_at: j.posted_at, journal_entry_id: j.id, journal_no: j.journal_no, description: j.description, event_type: j.event_type, source_type: j.source_type, source_id: j.source_id })));
  const linesBetween = (f: string, t: string) => state.journals.filter((j) => j.entry_date >= f && j.entry_date <= t).flatMap((j) => j.lines.map((l) => ({ ...l, entry_date: j.entry_date, posted_at: j.posted_at, journal_entry_id: j.id, journal_no: j.journal_no, description: j.description, event_type: j.event_type, source_type: j.source_type, source_id: j.source_id })));

  const buildPL = (f: string, t: string) => {
    const ls = linesBetween(f, t);
    const byAcc = new Map<string, { acc: DemoAccount; d: number; c: number }>();
    for (const l of ls) {
      const acc = findAcc(state, l.account_id);
      if (!["REVENUE", "COGS", "EXPENSE", "OTHER_INCOME"].includes(acc.class)) continue;
      const cur = byAcc.get(acc.code) || { acc, d: 0, c: 0 };
      cur.d += l.debit;
      cur.c += l.credit;
      byAcc.set(acc.code, cur);
    }
    let gross = 0, disc = 0, ret = 0, cogs = 0, exp = 0, other = 0;
    const revenue: any[] = [], cogsL: any[] = [], expenses: any[] = [], otherIncome: any[] = [];
    for (const { acc, d, c } of [...byAcc.values()].sort((a, b) => a.acc.code.localeCompare(b.acc.code))) {
      if (acc.class === "REVENUE") {
        const amt = c - d;
        if (acc.normal_side === "CREDIT") gross += amt;
        else if (acc.code === "4102") disc += d - c;
        else ret += d - c;
        revenue.push({ account_id: acc.id, code: acc.code, name: acc.name, amount: String(amt) });
      } else if (acc.class === "COGS") {
        cogs += d - c;
        cogsL.push({ account_id: acc.id, code: acc.code, name: acc.name, amount: String(d - c) });
      } else if (acc.class === "EXPENSE") {
        exp += d - c;
        expenses.push({ account_id: acc.id, code: acc.code, name: acc.name, amount: String(d - c) });
      } else if (acc.class === "OTHER_INCOME") {
        other += c - d;
        otherIncome.push({ account_id: acc.id, code: acc.code, name: acc.name, amount: String(c - d) });
      }
    }
    const netSales = gross - disc - ret;
    const gp = netSales - cogs;
    const margin = netSales > 0 ? ((gp / netSales) * 100).toFixed(2) : null;
    const netProfit = gp - exp + other;
    return {
      from: f,
      to: t,
      summary: {
        gross_sales: String(gross),
        sales_discounts: String(disc),
        sales_returns: String(ret),
        net_sales: String(netSales),
        cogs: String(cogs),
        gross_profit: String(gp),
        gross_margin_pct: margin,
        operating_expenses: String(exp),
        other_income: String(other),
        net_profit: String(netProfit)
      },
      sections: { revenue, cogs: cogsL, expenses, other_income: otherIncome }
    };
  };

  const buildBS = (d: string) => {
    const fyStart = `${d.slice(0, 4)}-01-01`;
    const ls = linesUpTo(d);
    const byCode = new Map<string, { d: number; c: number }>();
    let priorNet = 0;
    let ytdNet = 0;
    for (const l of ls) {
      const cur = byCode.get(l.account_code) || { d: 0, c: 0 };
      cur.d += l.debit;
      cur.c += l.credit;
      byCode.set(l.account_code, cur);
      const acc = findAcc(state, l.account_id);
      if (["REVENUE", "COGS", "EXPENSE", "OTHER_INCOME"].includes(acc.class)) {
        const delta = acc.class === "REVENUE" || acc.class === "OTHER_INCOME" ? l.credit - l.debit : -(l.debit - l.credit);
        if (l.entry_date < fyStart) priorNet += delta;
        else ytdNet += delta;
      }
    }
    const assets: any[] = [], liabilities: any[] = [], equity: any[] = [];
    let totA = 0, totL = 0, totE = 0;
    for (const acc of state.accounts) {
      if (!["ASSET", "LIABILITY", "EQUITY"].includes(acc.class)) continue;
      const t = byCode.get(acc.code) || { d: 0, c: 0 };
      const bal = signedAccBal(acc.class, t.d, t.c);
      if (bal === 0 && !["1101", "1102", "1103", "1104", "1105", "2101", "2102", "3101"].includes(acc.code)) continue;
      const row = { account_id: acc.id, code: acc.code, name: acc.name, is_control: acc.is_control, balance: String(bal) };
      if (acc.class === "ASSET") { assets.push(row); totA += bal; }
      else if (acc.class === "LIABILITY") { liabilities.push(row); totL += bal; }
      else { equity.push(row); totE += bal; }
    }
    if (priorNet !== 0) {
      equity.push({ account_id: null, code: "3102-HIST", name: "Saldo laba tahun sebelumnya", is_control: false, balance: String(priorNet) });
      totE += priorNet;
    }
    equity.push({ account_id: null, code: "3199-YTD", name: `Laba/(Rugi) tahun berjalan (${fyStart} s.d. ${d})`, is_control: false, balance: String(ytdNet) });
    totE += ytdNet;
    return {
      as_of: d,
      assets,
      liabilities,
      equity,
      totals: {
        total_assets: String(totA),
        total_liabilities: String(totL),
        total_equity: String(totE),
        total_liabilities_and_equity: String(totL + totE),
        balance_difference: String(totA - (totL + totE)),
        is_balanced: totA === totL + totE
      }
    };
  };

  const buildCF = (f: string, t: string) => {
    const allCashLines = linesUpTo(t).filter((l) => findAcc(state, l.account_id).is_cash_equivalent);
    let opening = 0;
    let ending = 0;
    const groups: Record<"OPERATING" | "INVESTING" | "FINANCING", Map<string, { inflow: number; outflow: number }>> = {
      OPERATING: new Map(),
      INVESTING: new Map(),
      FINANCING: new Map()
    };
    for (const l of allCashLines) {
      ending += l.debit - l.credit;
      if (l.entry_date < f || (l.entry_date >= f && l.entry_date <= t && l.cash_flow_class === "OPENING")) {
        opening += l.debit - l.credit;
      } else if (l.entry_date >= f && l.entry_date <= t && (l.cash_flow_class === "OPERATING" || l.cash_flow_class === "INVESTING" || l.cash_flow_class === "FINANCING")) {
        const g = groups[l.cash_flow_class];
        const cur = g.get(l.event_type) || { inflow: 0, outflow: 0 };
        cur.inflow += l.debit;
        cur.outflow += l.credit;
        g.set(l.event_type, cur);
      }
    }
    const fmt = (m: Map<string, { inflow: number; outflow: number }>) => {
      const items = [...m.entries()].map(([event_type, v]) => ({
        event_type,
        inflow: String(v.inflow),
        outflow: String(v.outflow),
        net: String(v.inflow - v.outflow)
      }));
      const net = items.reduce((a, b) => a + Number(b.net), 0);
      return { items, net: String(net) };
    };
    const op = fmt(groups.OPERATING), inv = fmt(groups.INVESTING), fin = fmt(groups.FINANCING);
    const netChange = Number(op.net) + Number(inv.net) + Number(fin.net);
    return {
      from: f,
      to: t,
      opening_balance: String(opening),
      operating: op,
      investing: inv,
      financing: fin,
      net_cash_change: String(netChange),
      ending_balance: String(opening + netChange),
      ledger_ending_balance: String(ending),
      reconciliation_diff: String(opening + netChange - ending)
    };
  };

  const buildPayables = (d: string) => {
    const supRows = state.purchases
      .filter((p) => p.status === "POSTED" && p.business_date <= d)
      .map((p) => {
        const sub = state.payablePayments.filter((pp) => pp.purchase_id === p.id && pp.business_date <= d).reduce((a, b) => a + b.amount, 0);
        const paid = p.paid_at_posting + sub;
        const rem = p.total_amount - paid;
        return {
          type: "PURCHASE",
          id: p.id,
          doc_no: p.purchase_no,
          ref: p.supplier_invoice_no,
          counterparty: p.supplier_name,
          business_date: p.business_date,
          due_date: p.due_date,
          total_amount: String(p.total_amount),
          paid_as_of: String(paid),
          remaining_as_of: String(rem),
          aging_bucket: rem > 0 ? "BELUM_JATUH_TEMPO" : "LUNAS"
        };
      });
    const expRows = state.expenses
      .filter((e) => e.status === "POSTED" && e.business_date <= d)
      .map((e) => {
        const sub = state.payablePayments.filter((pp) => pp.expense_id === e.id && pp.business_date <= d).reduce((a, b) => a + b.amount, 0);
        const paid = e.paid_at_posting + sub;
        const rem = e.total_amount - paid;
        return {
          type: "EXPENSE",
          id: e.id,
          doc_no: e.expense_no,
          ref: e.account_name,
          counterparty: e.payee,
          business_date: e.business_date,
          due_date: e.due_date,
          total_amount: String(e.total_amount),
          paid_as_of: String(paid),
          remaining_as_of: String(rem),
          aging_bucket: rem > 0 ? "BELUM_JATUH_TEMPO" : "LUNAS"
        };
      });
    const sTot = supRows.reduce((a, b) => a + Number(b.remaining_as_of), 0);
    const eTot = expRows.reduce((a, b) => a + Number(b.remaining_as_of), 0);
    return {
      as_of: d,
      supplier_payables: supRows,
      expense_payables: expRows,
      totals: {
        supplier_payable_total: String(sTot),
        expense_payable_total: String(eTot),
        grand_payable_total: String(sTot + eTot)
      }
    };
  };

  if (name === "profit-loss") return buildPL(from, to);
  if (name === "balance-sheet") return buildBS(asOf);
  if (name === "cash-flow") return buildCF(from, to);
  if (name === "purchases-payables") return buildPayables(asOf);

  if (name === "trial-balance") {
    const ls = linesUpTo(to);
    const map = new Map<string, { od: number; oc: number; md: number; mc: number }>();
    for (const l of ls) {
      const cur = map.get(l.account_code) || { od: 0, oc: 0, md: 0, mc: 0 };
      if (l.entry_date < from) { cur.od += l.debit; cur.oc += l.credit; }
      else { cur.md += l.debit; cur.mc += l.credit; }
      map.set(l.account_code, cur);
    }
    let tod = 0, toc = 0, tmd = 0, tmc = 0, ted = 0, tec = 0;
    const accounts = state.accounts
      .filter((a) => map.has(a.code))
      .map((a) => {
        const v = map.get(a.code)!;
        const onet = v.od - v.oc;
        const od = onet > 0 ? onet : 0, oc = onet < 0 ? -onet : 0;
        const enet = onet + v.md - v.mc;
        const ed = enet > 0 ? enet : 0, ec = enet < 0 ? -enet : 0;
        tod += od; toc += oc; tmd += v.md; tmc += v.mc; ted += ed; tec += ec;
        return {
          code: a.code, name: a.name,
          opening_debit: String(od), opening_credit: String(oc),
          mutation_debit: String(v.md), mutation_credit: String(v.mc),
          ending_debit: String(ed), ending_credit: String(ec)
        };
      });
    return {
      from, to, accounts,
      totals: {
        opening_debit: String(tod), opening_credit: String(toc),
        mutation_debit: String(tmd), mutation_credit: String(tmc),
        ending_debit: String(ted), ending_credit: String(tec),
        ending_diff: String(ted - tec)
      },
      is_balanced: ted === tec && tmd === tmc
    };
  }

  if (name === "general-ledger") {
    const code = qs.get("account_code") || "1101";
    const acc = findAcc(state, code);
    const all = linesUpTo(to).filter((l) => l.account_code === code);
    let opening = 0;
    const entries: any[] = [];
    for (const l of all) {
      if (l.entry_date < from) opening += signedAccBal(acc.class, l.debit, l.credit);
    }
    let run = opening;
    for (const l of all.filter((x) => x.entry_date >= from)) {
      run += signedAccBal(acc.class, l.debit, l.credit);
      entries.push({
        journal_entry_id: l.journal_entry_id,
        journal_no: l.journal_no,
        journal_line_id: l.id,
        entry_date: l.entry_date,
        description: l.description,
        memo: l.memo,
        source_type: l.source_type,
        source_id: l.source_id,
        debit: String(l.debit),
        credit: String(l.credit),
        running_balance: String(run)
      });
    }
    return { account: acc, from, to, opening_balance: String(opening), entries, ending_balance: String(run) };
  }

  if (name === "journals-turnover") {
    const ls = linesBetween(from, to);
    const dd = ls.reduce((a, b) => a + b.debit, 0);
    const dc = ls.reduce((a, b) => a + b.credit, 0);
    const arD = ls.filter((l) => l.account_code === "1103").reduce((a, b) => a + b.debit, 0);
    const arC = ls.filter((l) => l.account_code === "1103").reduce((a, b) => a + b.credit, 0);
    const offset = Math.min(arD, arC);
    const entryCount = state.journals.filter((j) => j.entry_date >= from && j.entry_date <= to).length;
    return {
      from, to, entry_count: entryCount,
      detailed_total_debit: String(dd),
      detailed_total_credit: String(dc),
      ar_customer_offset_turnover: String(offset),
      condensed_diagram_debit: String(dd - offset),
      condensed_diagram_credit: String(dc - offset),
      is_balanced: dd === dc
    };
  }

  if (name === "reconciliation") {
    const bs = buildBS(asOf);
    const gl = (code: string) => Number([...bs.assets, ...bs.liabilities].find((a) => a.code === code)?.balance || "0");
    const sub1103 =
      state.fulfillments.filter((f) => f.business_date <= asOf).reduce((a, f) => a + f.net_amount, 0) -
      state.payments.filter((p) => p.status === "SUCCEEDED" && p.business_date <= asOf).reduce((a, p) => a + p.amount_applied, 0);
    const qrisPaid = state.payments.filter((p) => p.method === "QRIS" && p.status === "SUCCEEDED" && p.business_date <= asOf).reduce((a, p) => a + p.amount_applied, 0);
    const qrisSettled = state.qrisSettlements.filter((s) => s.status === "POSTED" && s.business_date <= asOf).reduce((a, s) => a + s.gross_amount, 0);
    const sub1104 = qrisPaid - qrisSettled;
    const sub1105 = state.movements.filter((m) => m.business_date <= asOf).reduce((a, m) => a + Number(m.value_delta), 0);
    const ap = buildPayables(asOf);
    const sub2101 = Number(ap.totals.supplier_payable_total);
    const sub2102 = Number(ap.totals.expense_payable_total);
    const checks = [
      { key: "AR_CUSTOMER", account_code: "1103", label: "Piutang Pelanggan", gl_balance: String(gl("1103")), subledger_balance: String(sub1103), diff: String(gl("1103") - sub1103) },
      { key: "AR_QRIS", account_code: "1104", label: "Piutang QRIS", gl_balance: String(gl("1104")), subledger_balance: String(sub1104), diff: String(gl("1104") - sub1104) },
      { key: "INVENTORY", account_code: "1105", label: "Persediaan Bahan (Kartu Stok)", gl_balance: String(gl("1105")), subledger_balance: String(sub1105), diff: String(gl("1105") - sub1105) },
      { key: "AP_SUPPLIER", account_code: "2101", label: "Utang Pemasok", gl_balance: String(gl("2101")), subledger_balance: String(sub2101), diff: String(gl("2101") - sub2101) },
      { key: "AP_EXPENSE", account_code: "2102", label: "Utang Beban", gl_balance: String(gl("2102")), subledger_balance: String(sub2102), diff: String(gl("2102") - sub2102) },
      { key: "REFUND_PAYABLE", account_code: "2104", label: "Utang Pengembalian Dana", gl_balance: String(gl("2104")), subledger_balance: "0", diff: String(gl("2104")) }
    ];
    return {
      as_of: asOf,
      trial_balance_balanced: true,
      balance_sheet_diff: bs.totals.balance_difference,
      all_subledgers_matched: bs.totals.is_balanced && checks.every((c) => c.diff === "0"),
      checks
    };
  }

  // Dashboard
  const pl = buildPL(from, to);
  const bs = buildBS(to);
  const cf = buildCF(from, to);
  const ap = buildPayables(to);
  const recon = computeReports(state, "reconciliation", qs);
  const bal = (code: string) => [...bs.assets, ...bs.liabilities].find((a) => a.code === code)?.balance || "0";
  const fuls = state.fulfillments.filter((f) => f.business_date >= from && f.business_date <= to);
  const ordIds = new Set(fuls.map((f) => f.order_id));
  const menuAgg = new Map<string, { id: string; name: string; qty: number; net: number; cogs: number }>();
  for (const f of fuls) {
    for (const it of f.items) {
      const cur = menuAgg.get(it.menu_item_id) || { id: it.menu_item_id, name: it.name_snapshot, qty: 0, net: 0, cogs: 0 };
      cur.qty += it.qty;
      cur.net += it.net_amount;
      cur.cogs += it.cogs_amount;
      menuAgg.set(it.menu_item_id, cur);
    }
  }
  const cashRec = cf.operating.items
    .filter((i: any) => i.event_type === "PAYMENT_CASH_RECEIVED" || i.event_type === "QRIS_SETTLEMENT_POSTED")
    .reduce((a: number, b: any) => a + Number(b.inflow), 0);
  const lowStock = state.ingredients
    .filter((i) => i.on_hand_qty < i.minimum_qty)
    .map((i) => ({ ingredient_id: i.id, name: i.name, ending_qty: String(i.on_hand_qty), minimum_qty: String(i.minimum_qty), unit_code: i.base_unit_code }));

  return {
    from,
    to,
    kpis: {
      net_sales: pl.summary.net_sales,
      cash_received_period: String(cashRec),
      transaction_count: ordIds.size,
      avg_transaction_value: ordIds.size > 0 ? String(Math.round(Number(pl.summary.net_sales) / ordIds.size)) : "0",
      cogs: pl.summary.cogs,
      gross_profit: pl.summary.gross_profit,
      gross_margin_pct: pl.summary.gross_margin_pct,
      operating_expenses: pl.summary.operating_expenses,
      net_profit: pl.summary.net_profit,
      cash_drawer: bal("1101"),
      bank_balance: bal("1102"),
      ar_customer: bal("1103"),
      ar_qris: bal("1104"),
      inventory_value: bal("1105"),
      payables_total: ap.totals.grand_payable_total,
      low_stock_count: lowStock.length
    },
    top_menus: [...menuAgg.values()].map((m) => ({
      menu_item_id: m.id,
      menu_name: m.name,
      category_name: "Makanan Utama",
      qty_served: m.qty,
      net_sales: String(m.net),
      cogs: String(m.cogs),
      gross_profit: String(m.net - m.cogs),
      margin_pct: m.net > 0 ? (((m.net - m.cogs) / m.net) * 100).toFixed(2) : null
    })),
    low_stock_items: lowStock,
    reconciliation_ok: recon.all_subledgers_matched
  };
}

function menuWithAvailability(state: DemoState, menu: any) {
  const cat = state.categories.find((c) => c.id === menu.category_id);
  const activeRecipe = state.recipes.find((r) => r.menu_item_id === menu.id && r.status === "ACTIVE");
  let maxPortions = 0;
  let estCogs = 0;
  if (activeRecipe) {
    maxPortions = Number.POSITIVE_INFINITY;
    for (const l of activeRecipe.lines) {
      const ing = state.ingredients.find((i) => i.id === l.ingredient_id);
      if (!ing) { maxPortions = 0; break; }
      const avail = ing.on_hand_qty - ing.reserved_qty;
      const p = Math.floor(avail / l.qty_base_per_portion);
      if (p < maxPortions) maxPortions = p;
      const wac = ing.on_hand_qty > 0 ? ing.stock_value / ing.on_hand_qty : 0;
      estCogs += l.qty_base_per_portion * wac;
    }
    if (!Number.isFinite(maxPortions)) maxPortions = 0;
  }
  return {
    ...menu,
    sale_price: String(menu.sale_price),
    category_name: cat?.name || "Umum",
    active_recipe_id: activeRecipe?.id || null,
    active_recipe_version: activeRecipe?.version_no || null,
    available_portions: Math.max(0, maxPortions),
    estimated_cogs: activeRecipe ? String(Math.round(estCogs)) : null
  };
}

export async function handleStaticDemoRequest<T>(
  rawPath: string,
  method = "GET",
  body?: any
): Promise<T> {
  const [pathname, queryString] = rawPath.split("?");
  const qs = new URLSearchParams(queryString || "");
  const state = loadState();

  const finish = <R>(res: R): R => {
    saveState(state);
    return res;
  };

  // --- AUTH ---
  if (pathname === "/auth/demo-accounts" && method === "GET") {
    return {
      data: state.users.map((u) => ({
        id: String(u.id),
        employee_code: u.employee_code ?? null,
        username: String(u.username),
        full_name: String(u.full_name),
        job_title: u.job_title ?? null,
        department: u.department ?? null,
        duty_summary: u.duty_summary ?? null,
        is_active: Boolean(u.is_active),
        roles: getDemoUserRoleObjs(state, u)
      }))
    } as T;
  }

  if (pathname === "/auth/login" && method === "POST") {
    const uname = String(body?.username || "").trim().toLowerCase();
    const pwd = String(body?.password || "");
    const u = state.users.find((x) => x.username.toLowerCase() === uname);
    const expectedPwd = String(u?.password || "OmonPassword123!");
    if (!u || pwd !== expectedPwd) {
      throw new ApiError(401, "INVALID_CREDENTIALS", "Nama pengguna atau kata sandi salah (sandi demo bawaan: OmonPassword123!)");
    }
    if (!u.is_active) {
      throw new ApiError(
        403,
        "USER_INACTIVE",
        "Akun pengguna ini sedang dinonaktifkan. Hubungi Pemilik atau Administrator untuk mengaktifkannya kembali."
      );
    }
    u.last_login_at = nowUtcStr();
    state.sessionUserId = u.id;
    addAudit(state, u.id, "AUTH_LOGIN", "sessions", u.id);
    return finish({ user: getSessionUser(state), csrf_token: "static-demo-csrf" }) as T;
  }

  if (pathname === "/auth/logout" && method === "POST") {
    if (state.sessionUserId) addAudit(state, state.sessionUserId, "AUTH_LOGOUT", "sessions", state.sessionUserId);
    state.sessionUserId = null;
    return finish({ ok: true }) as T;
  }

  if (pathname === "/auth/me" && method === "GET") {
    const user = getSessionUser(state);
    if (!user) throw new ApiError(401, "UNAUTHORIZED", "Belum masuk");
    return { user, csrf_token: "static-demo-csrf" } as T;
  }

  if (pathname === "/auth/profile" && method === "PUT") {
    const actor = requireUser(state);
    const target = state.users.find((x) => String(x.id) === String(actor.id));
    if (!target) throw new ApiError(404, "NOT_FOUND", "Pengguna tidak ditemukan.");

    const fullName = String(body?.full_name || "").trim();
    if (fullName.length < 2) throw new ApiError(422, "VALIDATION_ERROR", "Nama lengkap minimal 2 karakter.");

    const email = body?.email ? String(body.email).trim() : null;
    if (email && state.users.some((x) => String(x.id) !== String(target.id) && x.email?.toLowerCase() === email.toLowerCase())) {
      throw new ApiError(409, "EMAIL_EXISTS", "Email sudah digunakan karyawan lain.");
    }

    const newPassword = body?.new_password ? String(body.new_password) : "";
    if (newPassword) {
      if (newPassword.length < 8) {
        throw new ApiError(422, "VALIDATION_ERROR", "Kata sandi baru minimal 8 karakter.");
      }
      const curPwd = String(body?.current_password || "");
      const expectedPwd = String(target.password || "OmonPassword123!");
      if (!curPwd || curPwd !== expectedPwd) {
        throw new ApiError(422, "INVALID_CURRENT_PASSWORD", "Kata sandi saat ini tidak sesuai.");
      }
      target.password = newPassword;
    }

    target.full_name = fullName;
    target.email = email;
    target.phone = body?.phone ? String(body.phone).trim() : null;
    target.work_schedule = body?.work_schedule ? String(body.work_schedule).trim() : null;
    target.address = body?.address ? String(body.address).trim() : null;
    target.notes = body?.notes ? String(body.notes).trim() : null;
    target.row_version = Number(target.row_version || 1) + 1;

    addAudit(state, actor.id, "USER_SELF_PROFILE_UPDATED", "users", target.id);
    return finish({ data: formatDemoUserDto(state, target) }) as T;
  }

  // --- SETTINGS / USERS / ROLES ---
  if (pathname === "/settings" && method === "GET") {
    requireUser(state);
    return { data: state.settings } as T;
  }
  if (pathname === "/settings" && method === "PUT") {
    const user = requireUser(state, "settings.manage");
    state.settings = {
      ...state.settings,
      name: body.name,
      address: body.address,
      phone: body.phone,
      receipt_footer: body.receipt_footer,
      receipt_width_mm: Number(body.receipt_width_mm),
      row_version: state.settings.row_version + 1
    };
    addAudit(state, user.id, "SETTINGS_UPDATED", "restaurant_settings", "1");
    return finish({ data: state.settings }) as T;
  }
  if (pathname === "/users" && method === "GET") {
    requireUser(state, "users.view");
    return {
      data: state.users.map((u) => formatDemoUserDto(state, u))
    } as T;
  }
  if (pathname === "/users" && method === "POST") {
    const actor = requireUser(state, "users.manage");
    const fullName = String(body?.full_name || "").trim();
    const username = String(body?.username || "").trim();
    const password = String(body?.password || "");
    const roleIds: string[] = Array.isArray(body?.role_ids)
      ? [...new Set<string>(body.role_ids.map((x: unknown) => String(x)).filter(Boolean))]
      : [];

    if (fullName.length < 2) throw new ApiError(422, "VALIDATION_ERROR", "Nama lengkap minimal 2 karakter.");
    if (username.length < 3 || !/^[a-zA-Z0-9._-]+$/.test(username)) {
      throw new ApiError(422, "VALIDATION_ERROR", "Username minimal 3 karakter dan hanya boleh huruf, angka, titik, strip, atau garis bawah.");
    }
    if (password.length < 8) throw new ApiError(422, "VALIDATION_ERROR", "Kata sandi minimal 8 karakter.");
    if (roleIds.length === 0) throw new ApiError(422, "ROLE_REQUIRED", "Pilih minimal satu peran.");
    if (state.users.some((x) => x.username.toLowerCase() === username.toLowerCase())) {
      throw new ApiError(409, "USERNAME_EXISTS", "Username sudah digunakan karyawan lain.");
    }

    const email = body?.email ? String(body.email).trim() : null;
    if (email && state.users.some((x) => x.email?.toLowerCase() === email.toLowerCase())) {
      throw new ApiError(409, "EMAIL_EXISTS", "Email sudah digunakan karyawan lain.");
    }

    let empCode = body?.employee_code ? String(body.employee_code).trim() : "";
    if (!empCode) {
      let seq = state.users.length + 1;
      while (state.users.some((x) => x.employee_code === `EMP-${String(seq).padStart(3, "0")}`)) seq += 1;
      empCode = `EMP-${String(seq).padStart(3, "0")}`;
    } else if (state.users.some((x) => x.employee_code?.toLowerCase() === empCode.toLowerCase())) {
      throw new ApiError(409, "EMPLOYEE_CODE_EXISTS", "Kode karyawan sudah digunakan.");
    }

    const primaryRole = state.roles.find((r) => String(r.id) === roleIds[0]);
    const newUser = {
      id: nextId(state),
      employee_code: empCode,
      username,
      full_name: fullName,
      email,
      phone: body?.phone ? String(body.phone).trim() : null,
      job_title: body?.job_title ? String(body.job_title).trim() : primaryRole?.name || null,
      department: body?.department ? String(body.department).trim() : "Operasional",
      work_schedule: body?.work_schedule ? String(body.work_schedule).trim() : "Reguler",
      employment_status: body?.employment_status || "TETAP",
      hire_date: body?.hire_date ? String(body.hire_date).trim() : null,
      address: body?.address ? String(body.address).trim() : null,
      duty_summary: body?.duty_summary ? String(body.duty_summary).trim() : primaryRole?.description || null,
      notes: body?.notes ? String(body.notes).trim() : null,
      role_ids: roleIds,
      roleCode: primaryRole?.code || "CASHIER",
      is_active: body?.is_active !== undefined ? Boolean(body.is_active) : true,
      password,
      row_version: 1,
      last_login_at: null
    };
    state.users.push(newUser);
    addAudit(state, actor.id, "USER_CREATED", "users", newUser.id);
    return finish({ data: formatDemoUserDto(state, newUser) }) as T;
  }

  const userStatusMatch = pathname.match(/^\/users\/([^/]+)\/status$/);
  if (userStatusMatch && method === "PATCH") {
    const actor = requireUser(state, "users.manage");
    const targetId = userStatusMatch[1];
    const target = state.users.find((x) => String(x.id) === targetId);
    if (!target) throw new ApiError(404, "NOT_FOUND", "Pengguna tidak ditemukan.");

    const nextActive = Boolean(body?.is_active);
    if (String(target.id) === String(actor.id) && !nextActive) {
      throw new ApiError(
        422,
        "SELF_DEACTIVATE_FORBIDDEN",
        "Anda tidak dapat menonaktifkan akun Anda sendiri yang sedang digunakan."
      );
    }
    ensureDemoActiveUserManagerRemains(state, target.id, nextActive, target.role_ids || []);

    target.is_active = nextActive;
    target.row_version = Number(target.row_version || 1) + 1;
    addAudit(state, actor.id, nextActive ? "USER_ACTIVATED" : "USER_DEACTIVATED", "users", target.id);
    return finish({ data: formatDemoUserDto(state, target) }) as T;
  }

  const userRolesMatch = pathname.match(/^\/users\/([^/]+)\/roles$/);
  if (userRolesMatch && method === "PUT") {
    const actor = requireUser(state, "users.manage");
    const targetId = userRolesMatch[1];
    const target = state.users.find((x) => String(x.id) === targetId);
    if (!target) throw new ApiError(404, "NOT_FOUND", "Pengguna tidak ditemukan.");

    const roleIds: string[] = Array.isArray(body?.role_ids)
      ? [...new Set<string>(body.role_ids.map((x: unknown) => String(x)).filter(Boolean))]
      : [];
    if (roleIds.length === 0) throw new ApiError(422, "ROLE_REQUIRED", "Pilih minimal satu peran.");

    const nextActive = body?.is_active !== undefined ? Boolean(body.is_active) : Boolean(target.is_active);
    if (String(target.id) === String(actor.id) && !nextActive) {
      throw new ApiError(
        422,
        "SELF_DEACTIVATE_FORBIDDEN",
        "Anda tidak dapat menonaktifkan akun Anda sendiri yang sedang digunakan."
      );
    }
    ensureDemoActiveUserManagerRemains(state, target.id, nextActive, roleIds);

    const primaryRole = state.roles.find((r) => String(r.id) === roleIds[0]);
    target.role_ids = roleIds;
    target.roleCode = primaryRole?.code || target.roleCode;
    target.is_active = nextActive;
    target.row_version = Number(target.row_version || 1) + 1;
    addAudit(state, actor.id, "USER_ROLES_UPDATED", "users", target.id);
    return finish({ ok: true }) as T;
  }

  const userEditMatch = pathname.match(/^\/users\/([^/]+)$/);
  if (userEditMatch && method === "PUT") {
    const actor = requireUser(state, "users.manage");
    const targetId = userEditMatch[1];
    const target = state.users.find((x) => String(x.id) === targetId);
    if (!target) throw new ApiError(404, "NOT_FOUND", "Pengguna tidak ditemukan.");

    if (body?.row_version !== undefined && Number(target.row_version || 1) !== Number(body.row_version)) {
      throw new ApiError(409, "VERSION_CONFLICT", "Profil pengguna telah diubah oleh petugas lain. Muat ulang halaman.");
    }

    const fullName = String(body?.full_name || "").trim();
    const username = String(body?.username || "").trim();
    const roleIds: string[] = Array.isArray(body?.role_ids)
      ? [...new Set<string>(body.role_ids.map((x: unknown) => String(x)).filter(Boolean))]
      : [];
    const nextActive = Boolean(body?.is_active);

    if (fullName.length < 2) throw new ApiError(422, "VALIDATION_ERROR", "Nama lengkap minimal 2 karakter.");
    if (username.length < 3 || !/^[a-zA-Z0-9._-]+$/.test(username)) {
      throw new ApiError(422, "VALIDATION_ERROR", "Username minimal 3 karakter dan hanya boleh huruf, angka, titik, strip, atau garis bawah.");
    }
    if (roleIds.length === 0) throw new ApiError(422, "ROLE_REQUIRED", "Pilih minimal satu peran.");
    if (String(target.id) === String(actor.id) && !nextActive) {
      throw new ApiError(
        422,
        "SELF_DEACTIVATE_FORBIDDEN",
        "Anda tidak dapat menonaktifkan akun Anda sendiri yang sedang digunakan."
      );
    }
    ensureDemoActiveUserManagerRemains(state, target.id, nextActive, roleIds);

    if (state.users.some((x) => String(x.id) !== targetId && x.username.toLowerCase() === username.toLowerCase())) {
      throw new ApiError(409, "USERNAME_EXISTS", "Username sudah digunakan karyawan lain.");
    }
    const email = body?.email ? String(body.email).trim() : null;
    if (email && state.users.some((x) => String(x.id) !== targetId && x.email?.toLowerCase() === email.toLowerCase())) {
      throw new ApiError(409, "EMAIL_EXISTS", "Email sudah digunakan karyawan lain.");
    }
    const empCode = body?.employee_code ? String(body.employee_code).trim() : null;
    if (empCode && state.users.some((x) => String(x.id) !== targetId && x.employee_code?.toLowerCase() === empCode.toLowerCase())) {
      throw new ApiError(409, "EMPLOYEE_CODE_EXISTS", "Kode karyawan sudah digunakan.");
    }

    const newPwd = body?.new_password ? String(body.new_password) : "";
    if (newPwd && newPwd.length < 8) {
      throw new ApiError(422, "VALIDATION_ERROR", "Kata sandi baru minimal 8 karakter.");
    }

    const primaryRole = state.roles.find((r) => String(r.id) === roleIds[0]);
    target.employee_code = empCode;
    target.full_name = fullName;
    target.username = username;
    target.email = email;
    target.phone = body?.phone ? String(body.phone).trim() : null;
    target.job_title = body?.job_title ? String(body.job_title).trim() : null;
    target.department = body?.department ? String(body.department).trim() : null;
    target.work_schedule = body?.work_schedule ? String(body.work_schedule).trim() : null;
    target.employment_status = body?.employment_status || "TETAP";
    target.hire_date = body?.hire_date ? String(body.hire_date).trim() : null;
    target.address = body?.address ? String(body.address).trim() : null;
    target.duty_summary = body?.duty_summary ? String(body.duty_summary).trim() : null;
    target.notes = body?.notes ? String(body.notes).trim() : null;
    target.is_active = nextActive;
    target.role_ids = roleIds;
    target.roleCode = primaryRole?.code || target.roleCode;
    if (newPwd) target.password = newPwd;
    target.row_version = Number(target.row_version || 1) + 1;

    addAudit(state, actor.id, "USER_PROFILE_UPDATED", "users", target.id);
    return finish({ data: formatDemoUserDto(state, target) }) as T;
  }

  if (pathname === "/roles" && method === "GET") {
    requireUser(state, "users.view");
    return { data: state.roles.map((r) => formatDemoRoleDto(r)) } as T;
  }
  if (pathname === "/permissions" && method === "GET") {
    requireUser(state, "users.view");
    return { data: PERMISSION_CATALOG } as T;
  }
  const rolePermMatch = pathname.match(/^\/roles\/([^/]+)\/permissions$/);
  if (rolePermMatch && method === "PUT") {
    const actor = requireUser(state, "users.manage");
    const roleId = rolePermMatch[1];
    const role = state.roles.find((r) => String(r.id) === roleId);
    if (!role) throw new ApiError(404, "NOT_FOUND", "Peran tidak ditemukan.");

    const permById = new Map(PERMISSION_CATALOG.map((p) => [p.id, p.code]));
    const nextPermCodes = [
      ...new Set(
        (Array.isArray(body?.permission_ids) ? body.permission_ids : [])
          .map((pid: any) => permById.get(String(pid)) || (PERMISSION_CATALOG.some((p) => p.code === String(pid)) ? String(pid) : null))
          .filter(Boolean) as string[]
      )
    ];

    if (!nextPermCodes.includes("users.manage")) {
      const otherManagerExists = state.users.some(
        (u) =>
          Boolean(u.is_active) &&
          (u.role_ids || []).some((rid: string) => {
            if (String(rid) === roleId) return false;
            const otherRole = state.roles.find((r) => String(r.id) === String(rid));
            return Boolean(otherRole?.permissions?.includes("users.manage"));
          })
      );
      if (!otherManagerExists) {
        throw new ApiError(
          422,
          "LAST_ADMIN_PROTECTED",
          "Izin 'users.manage' tidak dapat dicabut karena tidak ada peran aktif lain yang memilikinya."
        );
      }
    }

    role.permissions = nextPermCodes;
    addAudit(state, actor.id, "ROLE_PERMISSIONS_UPDATED", "roles", roleId);
    return finish({ ok: true }) as T;
  }

  if (pathname === "/registers" && method === "GET") {
    requireUser(state);
    return { data: state.registers } as T;
  }
  if (pathname === "/registers" && method === "POST") {
    const actor = requireUser(state, "settings.manage");
    const code = String(body?.code || "").trim().toUpperCase();
    const name = String(body?.name || "").trim();
    if (code.length < 2 || name.length < 2) {
      throw new ApiError(422, "VALIDATION_ERROR", "Kode dan nama laci kasir minimal 2 karakter.");
    }
    const acc = findAcc(state, String(body?.cash_account_id || "1"));
    const reg = {
      id: nextId(state),
      code,
      name,
      cash_account_id: acc.id,
      cash_account_code: acc.code,
      cash_account_name: acc.name,
      is_active: true
    };
    state.registers.push(reg);
    addAudit(state, actor.id, "REGISTER_CREATED", "registers", reg.id);
    return finish({ data: { id: reg.id } }) as T;
  }
  if (pathname === "/units" && method === "GET") {
    requireUser(state);
    return { data: state.units } as T;
  }
  if (pathname === "/suppliers" && method === "GET") {
    requireUser(state);
    return { data: state.suppliers } as T;
  }
  if (pathname === "/accounts" && method === "GET") {
    requireUser(state);
    return { data: state.accounts } as T;
  }
  if (pathname === "/menu-categories" && method === "GET") {
    requireUser(state);
    const sorted = [...state.categories].sort((a, b) => Number(a.display_order || 0) - Number(b.display_order || 0));
    return { data: sorted } as T;
  }
  if (pathname === "/menu-categories" && method === "POST") {
    const user = requireUser(state, "catalog.manage");
    const name = String(body?.name || "").trim();
    if (name.length < 2) throw new ApiError(422, "VALIDATION_ERROR", "Nama kategori minimal 2 karakter.");
    const cat = {
      id: nextId(state),
      name,
      display_order: Number(body?.display_order ?? state.categories.length + 1),
      is_active: true
    };
    state.categories.push(cat);
    addAudit(state, user.id, "MENU_CATEGORY_CREATED", "menu_categories", cat.id);
    return finish({ data: { id: cat.id } }) as T;
  }

  // --- TABLES ---
  if (pathname === "/tables" && method === "GET") {
    requireUser(state);
    return {
      data: state.tables.map((t) => {
        const ao = state.orders.find((o) => o.service_type === "DINE_IN" && o.table_id === t.id && o.status !== "CLOSED" && o.status !== "CANCELLED");
        const sum = ao ? computeOrderSummary(state, ao.id) : null;
        return {
          ...t,
          row_version: Number(t.row_version) > 0 ? Number(t.row_version) : 1,
          active_order: ao
            ? {
                id: ao.id,
                order_no: ao.order_no,
                status: ao.status,
                payment_status: ao.payment_status,
                opened_at: ao.opened_at,
                opened_by_name: ao.opened_by_name,
                billed_total: sum!.billed_total,
                paid_total: sum!.paid_total,
                remaining_bill: sum!.remaining_bill
              }
            : null
        };
      })
    } as T;
  }
  if (pathname === "/tables" && method === "POST") {
    const user = requireUser(state, "settings.manage");
    const tableNo = String(body?.table_no || "").trim().toUpperCase();
    const area = String(body?.area || "Ruang Utama").trim();
    const capacity = Number(body?.capacity ?? 4);
    if (!tableNo) throw new ApiError(422, "VALIDATION_ERROR", "Nomor meja wajib diisi.");
    if (!area) throw new ApiError(422, "VALIDATION_ERROR", "Area meja wajib diisi.");
    if (!Number.isInteger(capacity) || capacity <= 0 || capacity > 50) {
      throw new ApiError(422, "VALIDATION_ERROR", "Kapasitas meja harus angka bulat antara 1 dan 50.");
    }
    if (state.tables.some((t) => String(t.table_no).toUpperCase() === tableNo)) {
      throw new ApiError(409, "TABLE_NO_EXISTS", `Nomor meja '${tableNo}' sudah terdaftar.`);
    }
    const created = {
      id: nextId(state),
      table_no: tableNo,
      area,
      capacity,
      is_active: body?.is_active !== false,
      row_version: 1
    };
    state.tables.push(created);
    addAudit(state, user.id, "TABLE_CREATED", "dining_tables", created.id);
    return finish({ data: { id: created.id } }) as T;
  }
  const tableEditMatch = pathname.match(/^\/tables\/([^/]+)$/);
  if (tableEditMatch && method === "PUT") {
    const user = requireUser(state, "settings.manage");
    const target = state.tables.find((t) => t.id === tableEditMatch[1]);
    if (!target) throw new ApiError(404, "NOT_FOUND", "Meja tidak ditemukan");
    const tableNo = String(body?.table_no || "").trim().toUpperCase();
    const area = String(body?.area || "Ruang Utama").trim();
    const capacity = Number(body?.capacity ?? target.capacity);
    const nextActive = body?.is_active === false ? false : true;
    if (!tableNo) throw new ApiError(422, "VALIDATION_ERROR", "Nomor meja wajib diisi.");
    if (!area) throw new ApiError(422, "VALIDATION_ERROR", "Area meja wajib diisi.");
    if (!Number.isInteger(capacity) || capacity <= 0 || capacity > 50) {
      throw new ApiError(422, "VALIDATION_ERROR", "Kapasitas meja harus angka bulat antara 1 dan 50.");
    }
    if (body?.row_version !== undefined && Number(body.row_version) !== (Number(target.row_version) || 1)) {
      throw new ApiError(409, "ROW_VERSION_CONFLICT", "Data meja telah diubah oleh petugas lain. Muat ulang halaman sebelum menyimpan.");
    }
    if (state.tables.some((t) => t.id !== target.id && String(t.table_no).toUpperCase() === tableNo)) {
      throw new ApiError(409, "TABLE_NO_EXISTS", `Nomor meja '${tableNo}' sudah digunakan meja lain.`);
    }
    if (!nextActive) {
      const activeOrd = state.orders.find(
        (o) => o.service_type === "DINE_IN" && o.table_id === target.id && o.status !== "CLOSED" && o.status !== "CANCELLED"
      );
      if (activeOrd) {
        throw new ApiError(
          409,
          "TABLE_HAS_ACTIVE_ORDER",
          `Meja tidak dapat dinonaktifkan karena masih memiliki pesanan aktif (${activeOrd.order_no}).`
        );
      }
    }
    target.table_no = tableNo;
    target.area = area;
    target.capacity = capacity;
    target.is_active = nextActive;
    target.row_version = (Number(target.row_version) || 1) + 1;
    // Update table_no snapshot on active orders if any
    for (const o of state.orders) {
      if (o.table_id === target.id) o.table_no = tableNo;
    }
    addAudit(state, user.id, "TABLE_UPDATED", "dining_tables", target.id);
    return finish({ ok: true }) as T;
  }

  // --- INGREDIENTS & MENU ITEMS ---
  if (pathname === "/ingredients" && method === "GET") {
    requireUser(state);
    return {
      data: state.ingredients.map((i) => ({
        ...i,
        minimum_qty: String(i.minimum_qty),
        on_hand_qty: String(i.on_hand_qty),
        reserved_qty: String(i.reserved_qty),
        available_qty: String(i.on_hand_qty - i.reserved_qty),
        stock_value: String(i.stock_value)
      }))
    } as T;
  }
  if (pathname === "/ingredients" && method === "POST") {
    const user = requireUser(state, "catalog.manage");
    const u = state.units.find((x) => x.id === body.base_unit_id) || state.units[0];
    const ing = {
      id: nextId(state),
      sku: String(body.sku).toUpperCase(),
      name: String(body.name),
      base_unit_id: u.id,
      base_unit_code: u.code,
      base_unit_name: u.name,
      dimension: u.dimension,
      minimum_qty: Number(body.minimum_qty || 0),
      is_active: true,
      on_hand_qty: 0,
      reserved_qty: 0,
      stock_value: 0,
      last_movement_at: null,
      row_version: 1,
      units: [{ id: nextId(state), unit_id: u.id, code: u.code, name: u.name, factor_to_base: "1" }]
    };
    state.ingredients.push(ing);
    addAudit(state, user.id, "INGREDIENT_CREATED", "ingredients", ing.id);
    return finish({ data: ing }) as T;
  }
  if (pathname === "/menu-items" && method === "GET") {
    requireUser(state);
    const activeOnly = qs.get("active") === "true";
    const catOrder = new Map(state.categories.map((c) => [c.id, Number(c.display_order || 99)]));
    const list = state.menus
      .filter((m) => (!activeOnly ? true : Boolean(m.is_active)))
      .sort((a, b) => {
        const oa = catOrder.get(a.category_id) ?? 99;
        const ob = catOrder.get(b.category_id) ?? 99;
        if (oa !== ob) return oa - ob;
        return String(a.sku).localeCompare(String(b.sku));
      });
    return { data: list.map((m) => menuWithAvailability(state, m)) } as T;
  }
  if (pathname === "/menu-items" && method === "POST") {
    const user = requireUser(state, "catalog.manage");
    const sku = String(body.sku || "").trim().toUpperCase();
    if (state.menus.some((x) => x.sku === sku)) {
      throw new ApiError(409, "DUPLICATE_CONFLICT", `SKU menu ${sku} sudah digunakan.`);
    }
    const m = {
      id: nextId(state),
      sku,
      category_id: String(body.category_id),
      name: String(body.name).trim(),
      description: body.description ? String(body.description).trim() : null,
      sale_price: Math.round(Number(body.sale_price)),
      image_url: body.image_url ? String(body.image_url).trim() : null,
      is_active: true,
      row_version: 1
    };
    state.menus.push(m);
    addAudit(state, user.id, "MENU_ITEM_CREATED", "menu_items", m.id);
    return finish({ data: m }) as T;
  }

  const menuItemEditMatch = pathname.match(/^\/menu-items\/([^/]+)$/);
  if (menuItemEditMatch && method === "PUT") {
    const user = requireUser(state, "catalog.manage");
    const menuId = menuItemEditMatch[1];
    const target = state.menus.find((m) => String(m.id) === menuId);
    if (!target) throw new ApiError(404, "NOT_FOUND", "Menu tidak ditemukan.");
    if (body?.category_id) target.category_id = String(body.category_id);
    if (body?.name) target.name = String(body.name).trim();
    if (body?.description !== undefined) target.description = body.description ? String(body.description).trim() : null;
    if (body?.sale_price !== undefined) target.sale_price = Math.round(Number(body.sale_price));
    if (body?.image_url !== undefined) target.image_url = body.image_url ? String(body.image_url).trim() : null;
    if (body?.is_active !== undefined) target.is_active = Boolean(body.is_active);
    target.row_version = Number(target.row_version || 1) + 1;
    addAudit(state, user.id, "MENU_ITEM_UPDATED", "menu_items", target.id);
    return finish({ ok: true }) as T;
  }

  const recipeMatch = pathname.match(/^\/menu-items\/([^/]+)\/recipes$/);
  if (recipeMatch && method === "POST") {
    const user = requireUser(state, "recipes.manage");
    const menuId = recipeMatch[1];
    state.recipes.forEach((r) => {
      if (r.menu_item_id === menuId && r.status === "ACTIVE") r.status = "RETIRED";
    });
    const maxV = state.recipes.filter((r) => r.menu_item_id === menuId).reduce((a, b) => Math.max(a, b.version_no), 0);
    const rv = {
      id: nextId(state),
      menu_item_id: menuId,
      version_no: maxV + 1,
      effective_from: todayJkt(),
      status: "ACTIVE",
      lines: (body.lines || []).map((l: any) => ({
        ingredient_id: String(l.ingredient_id),
        qty_base_per_portion: Number(l.qty_base_per_portion)
      }))
    };
    state.recipes.push(rv);
    addAudit(state, user.id, "RECIPE_ACTIVATED", "recipe_versions", rv.id);
    return finish({ data: rv }) as T;
  }

  // --- SHIFTS ---
  if (pathname === "/shifts/current" && method === "GET") {
    requireUser(state);
    const open = [...state.shifts].reverse().find((s) => s.status === "OPEN" || s.status === "COUNTED");
    return { data: open ? computeShiftRecon(state, open) : null } as T;
  }
  if (pathname === "/shifts/open" && method === "POST") {
    const user = requireUser(state, "shifts.open");
    const reg = state.registers.find((r) => r.id === body.register_id) || state.registers[0];
    if (state.shifts.some((s) => s.register_id === reg.id && (s.status === "OPEN" || s.status === "COUNTED"))) {
      throw new ApiError(409, "SHIFT_ALREADY_OPEN", `Laci ${reg.name} masih memiliki sif aktif.`);
    }
    const bDate = body.business_date || todayJkt();
    const s = {
      id: nextId(state),
      shift_no: nextDoc(state, "SIF", bDate),
      register_id: reg.id,
      register_code: reg.code,
      register_name: reg.name,
      cash_account_id: reg.cash_account_id,
      cashier_id: user.id,
      cashier_name: user.full_name,
      business_date: bDate,
      opened_at: nowUtcStr(),
      closed_at: null,
      opening_cash: Math.round(Number(body.opening_cash || 0)),
      expected_cash: null,
      counted_cash: null,
      variance: null,
      status: "OPEN",
      handover_note: null
    };
    state.shifts.push(s);
    addAudit(state, user.id, "SHIFT_OPENED", "shifts", s.id);
    return finish({ data: s }) as T;
  }
  const shiftCountMatch = pathname.match(/^\/shifts\/([^/]+)\/count$/);
  if (shiftCountMatch && method === "POST") {
    const user = requireUser(state, "shifts.close");
    const s = state.shifts.find((x) => x.id === shiftCountMatch[1]);
    if (!s) throw new ApiError(404, "NOT_FOUND", "Sif tidak ditemukan");
    s.counted_cash = Math.round(Number(body.counted_cash));
    s.status = "COUNTED";
    const recon = computeShiftRecon(state, s);
    s.expected_cash = Number(recon.cash_drawer.expected_cash);
    s.variance = Number(recon.cash_drawer.variance);
    if (s.variance !== 0) {
      const appId = nextId(state);
      state.approvals.unshift({
        id: appId,
        action_type: "SHIFT_VARIANCE",
        entity_type: "shifts",
        entity_id: s.id,
        amount: String(Math.abs(s.variance)),
        requested_by: user.id,
        requested_by_name: user.full_name,
        reason: body.note || `Selisih kas sif ${s.shift_no}`,
        status: "PENDING",
        decided_by: null,
        decided_by_name: null
      });
      s.variance_approval_id = appId;
    }
    return finish({ data: recon }) as T;
  }
  const shiftCloseMatch = pathname.match(/^\/shifts\/([^/]+)\/close$/);
  if (shiftCloseMatch && method === "POST") {
    const user = requireUser(state, "shifts.close");
    const s = state.shifts.find((x) => x.id === shiftCloseMatch[1]);
    if (!s) throw new ApiError(404, "NOT_FOUND", "Sif tidak ditemukan");
    const recon = computeShiftRecon(state, s);
    if (Number(recon.cash_drawer.variance) !== 0) {
      const app = state.approvals.find((a) => a.id === s.variance_approval_id);
      if (!app || app.status !== "APPROVED") {
        throw new ApiError(409, "VARIANCE_APPROVAL_REQUIRED", "Selisih kas sif wajib disetujui manajer/pemilik terlebih dahulu di menu Persetujuan.");
      }
      app.status = "USED";
    }
    s.status = "CLOSED";
    s.closed_at = nowUtcStr();
    s.handover_note = body.handover_note || null;
    addAudit(state, user.id, "SHIFT_CLOSED", "shifts", s.id);
    return finish({ data: computeShiftRecon(state, s) }) as T;
  }

  // --- ORDERS & KITCHEN ---
  if (pathname === "/orders" && method === "GET") {
    requireUser(state, "orders.view");
    const st = qs.get("status");
    const from = qs.get("from");
    const to = qs.get("to");
    const search = (qs.get("search") || "").trim().toLowerCase();
    const hasPagination = qs.has("page") || qs.has("limit");
    const page = Math.max(1, Number.parseInt(qs.get("page") || "1", 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(qs.get("limit") || (hasPagination ? "10" : "100"), 10) || (hasPagination ? 10 : 100)));

    const filtered = state.orders
      .filter((o) => {
        if (st && st !== "ALL") {
          if (st === "OPEN" && (o.status === "CLOSED" || o.status === "CANCELLED")) return false;
          if (st !== "OPEN" && o.status !== st) return false;
        }
        if (from && o.business_date < from) return false;
        if (to && o.business_date > to) return false;
        if (search) {
          const rec = state.receipts.find((r) => r.order_id === o.id);
          const hay = `${o.order_no} ${o.table_no || ""} ${o.opened_by_name || ""} ${rec?.receipt_no || ""}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      })
      .slice()
      .reverse();

    const total = filtered.length;
    const sliced = filtered.slice((page - 1) * limit, page * limit);
    const list = sliced.map((o) => {
      const sum = computeOrderSummary(state, o.id);
      const rec = state.receipts.find((r) => r.order_id === o.id) || null;
      const pays = state.payments.filter((p) => p.order_id === o.id && p.status === "SUCCEEDED");
      const methods = Array.from(new Set(pays.map((p) => p.method))).join(", ") || null;
      const refundedTotal = (state.refunds || [])
        .filter((rf) => rf.order_id === o.id && ["AUTHORIZED", "PENDING_PAYOUT", "COMPLETED"].includes(rf.status))
        .reduce((acc, rf) => acc + Number(rf.amount || 0), 0);
      const orderJournalIds = new Set(
        state.journals.filter((j) => j.lines.some((l) => l.order_id === o.id)).map((j) => j.id)
      );
      const reversedCount = state.journals.filter((j) => j.reversal_of_id && orderJournalIds.has(j.reversal_of_id)).length;
      const totalPortions = (o.items || []).reduce((acc: number, i: any) => acc + (Number(i.qty_ordered) - Number(i.qty_cancelled || 0)), 0);
      return {
        ...o,
        total_portions: totalPortions,
        billed_total: sum.billed_total,
        paid_total: sum.paid_total,
        remaining_bill: sum.remaining_bill,
        payment_methods: methods,
        refunded_total: String(refundedTotal),
        reversed_journal_count: reversedCount,
        has_reversal: refundedTotal > 0 || reversedCount > 0,
        receipt_id: rec ? rec.id : null,
        receipt_no: rec ? rec.receipt_no : null,
        reprint_count: rec ? Number(rec.reprint_count || 0) : 0
      };
    });
    return {
      data: list,
      meta: { page, limit, total, total_pages: Math.max(1, Math.ceil(total / limit)) }
    } as T;
  }
  if (pathname === "/orders" && method === "POST") {
    const user = requireUser(state, "orders.create");
    const shift = state.shifts.find((s) => s.id === body.shift_id && s.status === "OPEN");
    if (!shift) throw new ApiError(409, "SHIFT_NOT_OPEN", "Buka sif kasir terlebih dahulu.");
    let tableNo: string | null = null;
    if (body.service_type === "DINE_IN") {
      const tbl = state.tables.find((t) => t.id === body.table_id);
      if (!tbl || tbl.is_active === false) throw new ApiError(422, "TABLE_REQUIRED", "Meja aktif wajib dipilih.");
      if (state.orders.some((o) => o.service_type === "DINE_IN" && o.table_id === tbl.id && o.status !== "CLOSED" && o.status !== "CANCELLED")) {
        throw new ApiError(409, "TABLE_ALREADY_OCCUPIED", `Meja ${tbl.table_no} sudah memiliki pesanan aktif.`);
      }
      tableNo = tbl.table_no;
    }
    const bDate = shift.business_date;
    const ord = {
      id: nextId(state),
      order_no: nextDoc(state, "ORD", bDate),
      shift_id: shift.id,
      shift_no: shift.shift_no,
      table_id: body.service_type === "DINE_IN" ? body.table_id : null,
      table_no: tableNo,
      service_type: body.service_type,
      opened_by: user.id,
      opened_by_name: user.full_name,
      opened_at: nowUtcStr(),
      closed_at: null,
      status: "DRAFT",
      payment_status: "UNBILLED",
      business_date: bDate,
      notes: body.notes || null,
      items: [] as any[]
    };
    state.orders.push(ord);
    return finish({ data: ord }) as T;
  }

  const orderDetailMatch = pathname.match(/^\/orders\/([^/]+)$/);
  if (orderDetailMatch && method === "GET") {
    requireUser(state, "orders.view");
    const o = state.orders.find((x) => x.id === orderDetailMatch[1]);
    if (!o) throw new ApiError(404, "NOT_FOUND", "Pesanan tidak ditemukan");
    const tickets = state.tickets.filter((t) => t.order_id === o.id);
    const fuls = state.fulfillments.filter((f) => f.order_id === o.id);
    const pays = state.payments.filter((p) => p.order_id === o.id).map((p) => ({
      ...p,
      amount_applied: String(p.amount_applied),
      cash_received: p.cash_received !== undefined ? String(p.cash_received) : null,
      change_given: p.change_given !== undefined ? String(p.change_given) : null
    }));
    const rec = state.receipts.find((r) => r.order_id === o.id) || null;
    const refunds = (state.refunds || []).filter((rf) => rf.order_id === o.id);
    const journals = state.journals
      .filter((j) => j.lines.some((l) => l.order_id === o.id))
      .map((j) => {
        const revBy = state.journals.find((x) => x.reversal_of_id === j.id);
        const totalDebit = j.lines.reduce((acc, l) => acc + Number(l.debit || 0), 0);
        return {
          id: j.id,
          journal_no: j.journal_no,
          entry_date: j.entry_date,
          description: j.description,
          status: j.status,
          reversal_of_id: j.reversal_of_id || null,
          reversed_by_id: revBy ? revBy.id : null,
          reversed_by_no: revBy ? revBy.journal_no : null,
          total_debit: String(totalDebit)
        };
      });
    return {
      data: {
        ...o,
        items: o.items.map((it: any) => ({ ...it, unit_price: String(it.unit_price), discount_amount: String(it.discount_amount || 0) })),
        summary: computeOrderSummary(state, o.id),
        tickets,
        fulfillments: fuls,
        payments: pays,
        refunds,
        journals,
        receipt: rec
      }
    } as T;
  }

  const orderItemsMatch = pathname.match(/^\/orders\/([^/]+)\/items$/);
  if (orderItemsMatch && method === "POST") {
    requireUser(state, "orders.create");
    const o = state.orders.find((x) => x.id === orderItemsMatch[1]);
    if (!o) throw new ApiError(404, "NOT_FOUND", "Pesanan tidak ditemukan");
    const added: any[] = [];
    for (const reqIt of body.items || []) {
      const m = state.menus.find((x) => x.id === reqIt.menu_item_id);
      const rv = state.recipes.find((r) => r.menu_item_id === m?.id && r.status === "ACTIVE");
      if (!m || !rv) throw new ApiError(422, "ACTIVE_RECIPE_MISSING", "Menu atau resep aktif tidak ditemukan");
      const oi = {
        id: nextId(state),
        line_no: o.items.length + 1,
        menu_item_id: m.id,
        recipe_version_id: rv.id,
        name_snapshot: m.name,
        unit_price: m.sale_price,
        qty_ordered: Number(reqIt.qty),
        qty_cancelled: 0,
        qty_served: 0,
        discount_amount: 0,
        notes: reqIt.notes || null,
        status: "DRAFT"
      };
      o.items.push(oi);
      added.push(oi);
    }
    return finish({ data: added }) as T;
  }

  const sendKitchenMatch = pathname.match(/^\/orders\/([^/]+)\/send-to-kitchen$/);
  if (sendKitchenMatch && method === "POST") {
    const user = requireUser(state, "orders.create");
    const o = state.orders.find((x) => x.id === sendKitchenMatch[1]);
    if (!o) throw new ApiError(404, "NOT_FOUND", "Pesanan tidak ditemukan");
    const drafts = o.items.filter((i: any) => i.status === "DRAFT");
    if (drafts.length === 0) throw new ApiError(422, "NO_DRAFT_ITEMS", "Tidak ada item draf baru.");

    // Combined cart shortage validation
    const need = new Map<string, number>();
    for (const oi of drafts) {
      const rv = state.recipes.find((r) => r.id === oi.recipe_version_id)!;
      for (const rl of rv.lines) {
        need.set(rl.ingredient_id, (need.get(rl.ingredient_id) || 0) + rl.qty_base_per_portion * oi.qty_ordered);
      }
    }
    const shortages: any[] = [];
    for (const [ingId, reqQty] of need.entries()) {
      const ing = state.ingredients.find((i) => i.id === ingId)!;
      const avail = ing.on_hand_qty - ing.reserved_qty;
      if (avail < reqQty) {
        shortages.push({ ingredient_id: ing.id, ingredient_name: ing.name, required_qty: String(reqQty), available_qty: String(avail), unit: ing.base_unit_code });
      }
    }
    if (shortages.length > 0) {
      throw new ApiError(422, "STOCK_INSUFFICIENT", "Stok bahan tidak mencukupi untuk pesanan ini.", { shortages });
    }
    for (const [ingId, reqQty] of need.entries()) {
      const ing = state.ingredients.find((i) => i.id === ingId)!;
      ing.reserved_qty += reqQty;
    }

    const isAdd = state.tickets.some((t) => t.order_id === o.id);
    const ticket = {
      id: nextId(state),
      ticket_no: nextDoc(state, "TKT", o.business_date),
      order_id: o.id,
      order_no: o.order_no,
      service_type: o.service_type,
      table_no: o.table_no,
      is_addition: isAdd,
      reprint_count: 0,
      sent_at: nowUtcStr(),
      started_at: null,
      ready_at: null,
      status: "QUEUED",
      items: drafts.map((oi: any) => {
        oi.status = "SENT";
        return {
          id: nextId(state),
          order_item_id: oi.id,
          name_snapshot: oi.name_snapshot,
          notes: oi.notes,
          qty: oi.qty_ordered,
          qty_ready: 0,
          qty_served: 0,
          qty_cancelled: 0,
          status: "QUEUED"
        };
      })
    };
    state.tickets.push(ticket);
    if (o.status === "DRAFT") o.status = "SENT";
    addAudit(state, user.id, "ORDER_SENT_TO_KITCHEN", "kitchen_tickets", ticket.id);
    return finish({ data: { ticket, items: ticket.items } }) as T;
  }

  if (pathname === "/kitchen/tickets" && method === "GET") {
    requireUser(state, "kitchen.view");
    return {
      data: state.tickets.filter((t) => t.status === "QUEUED" || t.status === "IN_PROGRESS" || t.status === "READY")
    } as T;
  }

  const kdsActionMatch = pathname.match(/^\/kitchen\/tickets\/([^/]+)\/(start|ready|reprint)$/);
  if (kdsActionMatch && method === "POST") {
    const [, tId, act] = kdsActionMatch;
    const user = requireUser(state, act === "reprint" ? "kitchen.view" : "kitchen.update");
    const t = state.tickets.find((x) => x.id === tId);
    if (!t) throw new ApiError(404, "NOT_FOUND", "Tiket dapur tidak ditemukan");
    if (act === "start") {
      t.status = "IN_PROGRESS";
      t.started_at = nowUtcStr();
      const o = state.orders.find((x) => x.id === t.order_id);
      if (o && o.status === "SENT") o.status = "IN_PROGRESS";
    } else if (act === "ready") {
      t.status = "READY";
      t.ready_at = nowUtcStr();
    } else {
      t.reprint_count += 1;
    }
    addAudit(state, user.id, `KITCHEN_TICKET_${act.toUpperCase()}`, "kitchen_tickets", t.id);
    return finish({ data: t }) as T;
  }

  const fulfillMatch = pathname.match(/^\/orders\/([^/]+)\/fulfillments$/);
  if (fulfillMatch && method === "POST") {
    const user = requireUser(state, "orders.fulfill");
    const o = state.orders.find((x) => x.id === fulfillMatch[1]);
    if (!o) throw new ApiError(404, "NOT_FOUND", "Pesanan tidak ditemukan");
    const fulId = nextId(state);
    const fulNo = nextDoc(state, "FUL", o.business_date);
    let totalGross = 0;
    let totalCogs = 0;
    const fItems: any[] = [];
    const mvRefs: any[] = [];

    for (const reqIt of body.items || []) {
      const ticket = state.tickets.find((t) => t.order_id === o.id && t.items.some((ti: any) => ti.id === reqIt.ticket_item_id));
      const ti = ticket?.items.find((x: any) => x.id === reqIt.ticket_item_id);
      const oi = o.items.find((x: any) => x.id === ti?.order_item_id);
      if (!ti || !oi) throw new ApiError(404, "NOT_FOUND", "Item tiket tidak ditemukan");
      const qty = Number(reqIt.qty);
      const rv = state.recipes.find((r) => r.id === oi.recipe_version_id)!;
      let itemCogs = 0;
      for (const rl of rv.lines) {
        const res = consumeIngredient(state, {
          ingredientId: rl.ingredient_id,
          qtyOut: rl.qty_base_per_portion * qty,
          consumeReservation: true,
          businessDate: o.business_date,
          sourceType: "FULFILLMENT",
          sourceId: fulId,
          movementType: "RECIPE_USAGE"
        });
        itemCogs += res.costOut;
        mvRefs.push(res.movementRef);
      }
      ti.qty_served += qty;
      if (ti.qty_served + ti.qty_cancelled >= ti.qty) ti.status = "SERVED";
      oi.qty_served += qty;
      if (oi.qty_served + oi.qty_cancelled >= oi.qty_ordered) oi.status = "SERVED";
      if (ticket.items.every((x: any) => x.qty_served + x.qty_cancelled >= x.qty)) ticket.status = "SERVED";

      const lineAmt = oi.unit_price * qty;
      totalGross += lineAmt;
      totalCogs += itemCogs;
      fItems.push({ id: nextId(state), order_item_id: oi.id, menu_item_id: oi.menu_item_id, name_snapshot: oi.name_snapshot, qty, price_snapshot: oi.unit_price, discount_allocated: 0, net_amount: lineAmt, cogs_amount: itemCogs });
    }

    const je = postJournal(state, {
      entryDate: o.business_date,
      description: `Penyerahan menu ${o.order_no} (${fulNo})`,
      eventType: "ORDER_FULFILLMENT",
      sourceType: "FULFILLMENT",
      sourceId: fulId,
      actorId: user.id,
      lines: [
        { account: "1103", debit: totalGross, orderId: o.id },
        ...(totalCogs > 0 ? [{ account: "5101", debit: totalCogs, orderId: o.id }] : []),
        { account: "4101", credit: totalGross, orderId: o.id },
        ...(totalCogs > 0 ? [{ account: "1105", credit: totalCogs, orderId: o.id }] : [])
      ]
    });
    for (const mv of mvRefs) {
      mv.journal_entry_id = je.id;
      mv.journal_no = je.journal_no;
    }

    state.fulfillments.push({
      id: fulId,
      fulfillment_no: fulNo,
      order_id: o.id,
      business_date: o.business_date,
      served_at: nowUtcStr(),
      served_by_name: user.full_name,
      gross_amount: totalGross,
      discount_amount: 0,
      net_amount: totalGross,
      total_cogs: totalCogs,
      items: fItems
    });
    o.status = o.items.every((i: any) => i.qty_served + i.qty_cancelled >= i.qty_ordered) ? "SERVED" : "PARTIALLY_SERVED";
    o.payment_status = "UNPAID";
    const sum = computeOrderSummary(state, o.id);
    return finish({ data: { fulfillment_id: fulId, fulfillment_no: fulNo, billed_total: sum.billed_total, remaining_bill: sum.remaining_bill, journal_no: je.journal_no } }) as T;
  }

  // --- PAYMENTS, SIM QRIS & RECEIPT ---
  const payMatch = pathname.match(/^\/orders\/([^/]+)\/payments$/);
  if (payMatch && method === "POST") {
    const user = requireUser(state, "payments.create");
    const o = state.orders.find((x) => x.id === payMatch[1]);
    if (!o) throw new ApiError(404, "NOT_FOUND", "Pesanan tidak ditemukan");
    const sum = computeOrderSummary(state, o.id);
    const amt = Math.round(Number(body.amount_applied));
    if (amt <= 0 || amt > Number(sum.available_to_pay)) {
      throw new ApiError(409, "PAYMENT_EXCEEDS_BILL", "Nominal pembayaran melebihi sisa tagihan tersedia.");
    }
    const payId = nextId(state);
    const payNo = nextDoc(state, "PAY", o.business_date);

    if (body.method === "CASH") {
      const rec = Math.round(Number(body.cash_received ?? amt));
      if (rec < amt) throw new ApiError(422, "CASH_RECEIVED_INSUFFICIENT", "Uang tunai diterima kurang dari tagihan.");
      const chg = rec - amt;
      state.payments.push({
        id: payId,
        payment_no: payNo,
        order_id: o.id,
        order_no: o.order_no,
        shift_id: body.shift_id,
        method: "CASH",
        amount_applied: amt,
        cash_received: rec,
        change_given: chg,
        status: "SUCCEEDED",
        business_date: o.business_date,
        confirmed_at: nowUtcStr()
      });
      postJournal(state, {
        entryDate: o.business_date,
        description: `Pelunasan tunai ${o.order_no} (${payNo})`,
        eventType: "PAYMENT_CASH_RECEIVED",
        sourceType: "PAYMENT",
        sourceId: payId,
        actorId: user.id,
        lines: [
          { account: "1101", debit: amt, cashFlowClass: "OPERATING", shiftId: body.shift_id, orderId: o.id },
          { account: "1103", credit: amt, orderId: o.id }
        ]
      });
      const after = computeOrderSummary(state, o.id);
      o.payment_status = after.remaining_bill === "0" ? "PAID" : "PARTIALLY_PAID";
      return finish({ data: { payment_id: payId, payment_no: payNo, method: "CASH", status: "SUCCEEDED", amount_applied: String(amt), cash_received: String(rec), change_given: String(chg), remaining_bill: after.remaining_bill } }) as T;
    }

    const mRef = `QR-${payNo}`;
    const qrPayload = `00020101021226SIMULATED-OMONOMON-520458125303360540${amt}5802ID5914OMON OMON SIM62${mRef}`;
    state.payments.push({
      id: payId,
      payment_no: payNo,
      order_id: o.id,
      order_no: o.order_no,
      shift_id: body.shift_id,
      method: "QRIS",
      amount_applied: amt,
      provider: "simulated",
      merchant_ref: mRef,
      qr_payload: qrPayload,
      status: "PENDING",
      business_date: o.business_date,
      confirmed_at: null
    });
    return finish({ data: { payment_id: payId, payment_no: payNo, method: "QRIS", status: "PENDING", merchant_ref: mRef, qr_payload: qrPayload, amount_applied: String(amt) } }) as T;
  }

  if (pathname === "/payments/simulate-qris-webhook" && method === "POST") {
    const user = requireUser(state, "payments.verify");
    const p = state.payments.find((x) => x.id === body.payment_id);
    if (!p) throw new ApiError(404, "NOT_FOUND", "Pembayaran QRIS tidak ditemukan");
    if (p.status !== "SUCCEEDED") {
      p.status = "SUCCEEDED";
      p.provider_ref = `SIM-REF-${p.payment_no}`;
      p.confirmed_at = nowUtcStr();
      postJournal(state, {
        entryDate: p.business_date,
        description: `Konfirmasi pembayaran QRIS ${p.payment_no} (Ref: ${p.provider_ref})`,
        eventType: "PAYMENT_QRIS_CONFIRMED",
        sourceType: "PAYMENT",
        sourceId: p.id,
        actorId: user.id,
        lines: [
          { account: "1104", debit: p.amount_applied, orderId: p.order_id },
          { account: "1103", credit: p.amount_applied, orderId: p.order_id }
        ]
      });
      const o = state.orders.find((x) => x.id === p.order_id);
      if (o) {
        const after = computeOrderSummary(state, o.id);
        o.payment_status = after.remaining_bill === "0" ? "PAID" : "PARTIALLY_PAID";
      }
    }
    return finish({ data: { payment_id: p.id, processing_status: "PROCESSED" } }) as T;
  }

  const closeOrderMatch = pathname.match(/^\/orders\/([^/]+)\/close$/);
  if (closeOrderMatch && method === "POST") {
    const user = requireUser(state, "orders.close");
    const o = state.orders.find((x) => x.id === closeOrderMatch[1]);
    if (!o) throw new ApiError(404, "NOT_FOUND", "Pesanan tidak ditemukan");
    const sum = computeOrderSummary(state, o.id);
    if (Number(sum.remaining_bill) > 0) throw new ApiError(409, "ORDER_UNPAID", "Tagihan belum lunas.");
    o.status = "CLOSED";
    o.payment_status = "PAID";
    o.closed_at = nowUtcStr();
    const recNo = nextDoc(state, "STR", o.business_date);
    const pays = state.payments.filter((p) => p.order_id === o.id && p.status === "SUCCEEDED");
    const receipt = {
      id: nextId(state),
      receipt_no: recNo,
      order_id: o.id,
      reprint_count: 0,
      is_copy: false,
      snapshot: {
        receipt_no: recNo,
        order_no: o.order_no,
        issued_at_wib: `${o.business_date.split("-").reverse().join("/")} WIB`,
        restaurant: { name: state.settings.name, address: state.settings.address, phone: state.settings.phone, footer: state.settings.receipt_footer, width_mm: state.settings.receipt_width_mm },
        cashier_name: user.full_name,
        service_type: o.service_type,
        table_no: o.table_no,
        items: o.items.filter((i: any) => i.qty_served > 0).map((i: any) => ({ name: i.name_snapshot, qty: i.qty_served, unit_price: String(i.unit_price), discount: "0", subtotal: String(i.unit_price * i.qty_served) })),
        gross_total: sum.gross_total,
        discount_total: sum.discount_total,
        net_total: sum.billed_total,
        payments: pays.map((p) => ({
          payment_no: p.payment_no,
          method: p.method,
          amount_applied: String(p.amount_applied),
          cash_received: p.cash_received !== undefined ? String(p.cash_received) : null,
          change_given: p.change_given !== undefined ? String(p.change_given) : null,
          provider_ref: p.provider_ref || null
        }))
      }
    };
    state.receipts.push(receipt);
    addAudit(state, user.id, "ORDER_CLOSED_RECEIPT_ISSUED", "receipts", receipt.id);
    return finish({ data: { order_id: o.id, status: "CLOSED", receipt } }) as T;
  }

  const receiptGetMatch = pathname.match(/^\/receipts\/([^/]+)$/);
  if (receiptGetMatch && method === "GET") {
    requireUser(state, "orders.view");
    const rec = state.receipts.find((r) => r.id === receiptGetMatch[1]);
    if (!rec) throw new ApiError(404, "NOT_FOUND", "Struk tidak ditemukan");
    return { data: { ...rec, is_copy: Number(rec.reprint_count || 0) > 0 } } as T;
  }

  const reprintMatch = pathname.match(/^\/receipts\/([^/]+)\/reprint$/);
  if (reprintMatch && method === "POST") {
    const user = requireUser(state, "orders.close");
    const rec = state.receipts.find((r) => r.id === reprintMatch[1]);
    if (!rec) throw new ApiError(404, "NOT_FOUND", "Struk tidak ditemukan");
    rec.reprint_count += 1;
    rec.is_copy = true;
    addAudit(state, user.id, "RECEIPT_REPRINTED", "receipts", rec.id);
    return finish({ data: { ...rec, watermark: "SALINAN" } }) as T;
  }

  if (pathname === "/refunds" && method === "GET") {
    requireUser(state, "payments.view");
    return { data: state.refunds || [] } as T;
  }
  if (pathname === "/refunds" && method === "POST") {
    const user = requireUser(state, "refunds.approve");
    const o = state.orders.find((x) => x.id === body?.order_id);
    if (!o) throw new ApiError(404, "NOT_FOUND", "Pesanan tidak ditemukan");
    const pay = state.payments.find((p) => p.id === body?.payment_id && p.order_id === o.id && p.status === "SUCCEEDED");
    if (!pay) throw new ApiError(409, "INVALID_REFUND_PAYMENT", "Pembayaran asli tidak ditemukan atau belum BERHASIL.");
    const appr = state.approvals.find((a) => a.id === body?.approval_id);
    if (!appr || appr.status !== "APPROVED" || appr.action_type !== "REFUND" || appr.entity_id !== o.id) {
      throw new ApiError(422, "APPROVAL_REQUIRED", "Persetujuan REFUND yang sah dari pemeriksa berbeda diperlukan.");
    }
    const items = Array.isArray(body?.items) ? body.items : [];
    const totalAmt = items.reduce((acc: number, it: any) => acc + Math.round(Number(it.amount || 0)), 0);
    if (totalAmt <= 0) throw new ApiError(422, "INVALID_REFUND_AMOUNT", "Nominal refund harus lebih dari 0.");
    const prevRefunded = (state.refunds || [])
      .filter((rf) => rf.payment_id === pay.id && ["AUTHORIZED", "PENDING_PAYOUT", "COMPLETED"].includes(rf.status))
      .reduce((acc, rf) => acc + Number(rf.amount || 0), 0);
    if (totalAmt > Number(pay.amount_applied) - prevRefunded) {
      throw new ApiError(409, "REFUND_EXCEEDS_PAYMENT", "Nominal refund melebihi sisa hak refund pembayaran ini.");
    }
    const bDate = body?.business_date || todayJkt();
    const rfId = nextId(state);
    const rfNo = nextDoc(state, "RFD", bDate);
    const payoutMethod = String(body?.payout_method || "CASH");
    const creditAcc = payoutMethod === "BANK" ? "1102" : payoutMethod === "QRIS_RECEIVABLE_REDUCTION" ? "1104" : "1101";
    const cashFlow = creditAcc === "1101" || creditAcc === "1102" ? "OPERATING" : null;
    const j = postJournal(state, {
      entryDate: bDate,
      description: `Refund ${rfNo} atas ${o.order_no} — ${String(body?.reason || "")}`,
      eventType: "REFUND_COMPLETED",
      sourceType: "REFUND",
      sourceId: rfId,
      actorId: user.id,
      lines: [
        { account: "4103", debit: totalAmt, memo: `Retur penjualan ${o.order_no}`, orderId: o.id },
        { account: creditAcc, credit: totalAmt, memo: `Pengembalian dana ${rfNo}`, cashFlowClass: cashFlow, orderId: o.id, shiftId: body?.shift_id || o.shift_id }
      ]
    });
    const rf = {
      id: rfId,
      refund_no: rfNo,
      order_id: o.id,
      order_no: o.order_no,
      payment_id: pay.id,
      payment_no: pay.payment_no,
      payout_method: payoutMethod,
      amount: String(totalAmt),
      status: "COMPLETED",
      reason: String(body?.reason || ""),
      requested_by: appr.requested_by,
      requested_by_name: appr.requested_by_name,
      completed_at: nowUtcStr(),
      created_at: nowUtcStr(),
      journal_no: j.journal_no
    };
    state.refunds.unshift(rf);
    appr.status = "USED";
    addAudit(state, user.id, "REFUND_COMPLETED", "refunds", rfId);
    return finish({ data: { refund_id: rfId, refund_no: rfNo, journal_no: j.journal_no, amount: String(totalAmt) } }) as T;
  }

  // --- INVENTORY & STOCK COUNTS ---
  if (pathname === "/inventory/balances" && method === "GET") {
    const user = requireUser(state, "inventory.view");
    const q = (qs.get("search") || "").trim().toLowerCase();
    const canCost = user.permissions.includes("inventory.cost_view");
    return {
      data: state.ingredients
        .filter((i) => !q || i.name.toLowerCase().includes(q) || i.sku.toLowerCase().includes(q))
        .map((i) => ({
          id: i.id,
          ingredient_id: i.id,
          sku: i.sku,
          name: i.name,
          base_unit_code: i.base_unit_code,
          base_unit_name: i.base_unit_name,
          minimum_qty: String(i.minimum_qty),
          on_hand_qty: String(i.on_hand_qty),
          reserved_qty: String(i.reserved_qty),
          available_qty: String(i.on_hand_qty - i.reserved_qty),
          below_minimum: i.on_hand_qty - i.reserved_qty < i.minimum_qty,
          row_version: i.row_version,
          ...(canCost ? { stock_value: String(i.stock_value), avg_unit_cost: i.on_hand_qty > 0 ? (i.stock_value / i.on_hand_qty).toFixed(4) : "0" } : {})
        }))
    } as T;
  }
  if (pathname === "/inventory/movements" && method === "GET") {
    requireUser(state, "inventory.view");
    const ingF = qs.get("ingredient_id");
    const fromD = qs.get("from");
    const toD = qs.get("to");
    return {
      data: state.movements
        .filter((m) => (!ingF || m.ingredient_id === ingF) && (!fromD || m.business_date >= fromD) && (!toD || m.business_date <= toD))
        .slice()
        .reverse()
    } as T;
  }
  if (pathname === "/stock-counts" && method === "GET") {
    requireUser(state, "inventory.view");
    return { data: state.stockCounts } as T;
  }
  if (pathname === "/stock-counts" && method === "POST") {
    const user = requireUser(state, "stock_counts.create");
    const bDate = body.business_date || todayJkt();
    const scId = nextId(state);
    const appId = nextId(state);
    const lines = (body.lines || []).map((l: any) => {
      const ing = state.ingredients.find((i) => i.id === l.ingredient_id)!;
      const act = Number(l.actual_qty);
      return {
        id: nextId(state),
        ingredient_id: ing.id,
        sku: ing.sku,
        ingredient_name: ing.name,
        unit_code: ing.base_unit_code,
        system_qty: String(ing.on_hand_qty),
        actual_qty: String(act),
        variance_qty: String(act - ing.on_hand_qty),
        explanation: l.explanation || body.reason
      };
    });
    state.approvals.unshift({
      id: appId,
      action_type: "STOCK_COUNT_POST",
      entity_type: "stock_counts",
      entity_id: scId,
      amount: "0",
      requested_by: user.id,
      requested_by_name: user.full_name,
      reason: body.reason || "Stok opname",
      status: "PENDING",
      decided_by: null,
      decided_by_name: null
    });
    const sc = {
      id: scId,
      document_no: nextDoc(state, "OPN", bDate),
      business_date: bDate,
      cutoff_at: nowUtcStr(),
      status: "PENDING_APPROVAL",
      counted_by_name: user.full_name,
      approval_id: appId,
      lines
    };
    state.stockCounts.unshift(sc);
    return finish({ data: sc }) as T;
  }
  const postScMatch = pathname.match(/^\/stock-counts\/([^/]+)\/post$/);
  if (postScMatch && method === "POST") {
    const user = requireUser(state, "stock_counts.post");
    const sc = state.stockCounts.find((x) => x.id === postScMatch[1]);
    if (!sc) throw new ApiError(404, "NOT_FOUND", "Dokumen opname tidak ditemukan");
    if (sc.status === "POSTED") throw new ApiError(409, "ALREADY_POSTED", "Stok opname sudah diposting.");
    const app = state.approvals.find((a) => a.id === sc.approval_id);
    if (!app || app.status !== "APPROVED") {
      throw new ApiError(409, "APPROVAL_REQUIRED", "Stok opname wajib disetujui pemeriksa terlebih dahulu di menu Persetujuan & Audit.");
    }
    const bDate = sc.business_date || todayJkt();
    const jLines: Array<{ account: string; debit?: number; credit?: number; memo?: string }> = [];
    for (const ln of sc.lines || []) {
      const ing = state.ingredients.find((i) => i.id === ln.ingredient_id);
      if (!ing) continue;
      const actual = Number(ln.actual_qty);
      if (actual < ing.reserved_qty) {
        throw new ApiError(422, "RESERVED_CONFLICT", `Saldo fisik ${ing.name} (${actual}) lebih kecil dari reservasi dapur aktif (${ing.reserved_qty}).`);
      }
      const diff = actual - ing.on_hand_qty;
      if (diff === 0) continue;
      if (diff < 0) {
        const res = consumeIngredient(state, {
          ingredientId: ing.id,
          qtyOut: Math.abs(diff),
          consumeReservation: false,
          businessDate: bDate,
          sourceType: "STOCK_COUNT",
          sourceId: sc.id,
          movementType: "STOCK_COUNT_SHORTAGE"
        });
        if (res.costOut > 0) {
          jLines.push({ account: "6109", debit: res.costOut, memo: `Selisih kurang ${ing.name} (${sc.document_no})` });
          jLines.push({ account: "1105", credit: res.costOut, memo: `Pengurangan persediaan ${ing.name}` });
        }
      } else {
        const unitCost = ing.on_hand_qty > 0 ? ing.stock_value / ing.on_hand_qty : 0;
        const valIn = Math.round(diff * unitCost);
        receiveIngredient(state, {
          ingredientId: ing.id,
          qtyIn: diff,
          valueIn: valIn,
          businessDate: bDate,
          sourceType: "STOCK_COUNT",
          sourceId: sc.id,
          movementType: "STOCK_COUNT_OVERAGE"
        });
        if (valIn > 0) {
          jLines.push({ account: "1105", debit: valIn, memo: `Selisih lebih ${ing.name} (${sc.document_no})` });
          jLines.push({ account: "7101", credit: valIn, memo: `Pendapatan selisih lebih ${ing.name}` });
        }
      }
    }
    let journalNo: string | null = null;
    if (jLines.length >= 2) {
      const je = postJournal(state, {
        entryDate: bDate,
        description: `Penyesuaian stok opname ${sc.document_no}`,
        eventType: "STOCK_COUNT_POSTED",
        sourceType: "STOCK_COUNT",
        sourceId: sc.id,
        actorId: user.id,
        lines: jLines
      });
      journalNo = je.journal_no;
    }
    sc.status = "POSTED";
    addAudit(state, user.id, "STOCK_COUNT_POSTED", "stock_counts", sc.id);
    return finish({ data: { stock_count_id: sc.id, status: "POSTED", journal_no: journalNo } }) as T;
  }

  // --- PURCHASES, EXPENSES, PAYABLES, QRIS, TREASURY, JOURNALS, PERIODS ---
  if (pathname === "/purchases" && method === "GET") {
    requireUser(state, "purchases.view");
    return {
      data: state.purchases.slice().reverse().map((p) => {
        const sub = state.payablePayments.filter((pp) => pp.purchase_id === p.id).reduce((a, b) => a + b.amount, 0);
        const totPaid = p.paid_at_posting + sub;
        return { ...p, total_amount: String(p.total_amount), total_paid: String(totPaid), remaining_payable: String(p.total_amount - totPaid) };
      })
    } as T;
  }
  if (pathname === "/purchases" && method === "POST") {
    const user = requireUser(state, "purchases.create");
    const sup = state.suppliers.find((s) => s.id === body.supplier_id) || state.suppliers[0];
    if (state.purchases.some((p) => p.supplier_id === sup.id && p.supplier_invoice_no === body.supplier_invoice_no)) {
      throw new ApiError(409, "DUPLICATE_SUPPLIER_INVOICE", "Nomor faktur pemasok sudah tercatat.");
    }
    const bDate = body.business_date || todayJkt();
    const purId = nextId(state);
    const purNo = nextDoc(state, "PO", bDate);
    let total = 0;
    const itemRecs: Array<{ ingId: string; qtyBase: number; acq: number }> = [];
    for (const it of body.items || []) {
      const ing = state.ingredients.find((i) => i.id === it.ingredient_id)!;
      const u = ing.units.find((x: any) => x.unit_id === it.unit_id) || ing.units[0];
      const qtyBase = Number(it.qty_bought) * Number(u.factor_to_base);
      const acq = Math.round(Number(it.qty_bought) * Number(it.unit_price));
      total += acq;
      itemRecs.push({ ingId: ing.id, qtyBase, acq });
    }
    const paid = Math.round(Number(body.paid_at_posting || 0));
    const unpaid = total - paid;
    state.purchases.push({
      id: purId,
      purchase_no: purNo,
      supplier_id: sup.id,
      supplier_name: sup.name,
      supplier_invoice_no: body.supplier_invoice_no,
      business_date: bDate,
      due_date: body.due_date || bDate,
      total_amount: total,
      paid_at_posting: paid,
      status: "POSTED"
    });
    const je = postJournal(state, {
      entryDate: bDate,
      description: `Pembelian bahan ${purNo} (Faktur: ${body.supplier_invoice_no})`,
      eventType: "PURCHASE_POSTED",
      sourceType: "PURCHASE",
      sourceId: purId,
      actorId: user.id,
      lines: [
        { account: "1105", debit: total, supplierId: sup.id },
        ...(paid > 0 ? [{ account: body.payment_account_id || "1102", credit: paid, cashFlowClass: "OPERATING" as const, shiftId: body.shift_id || null, supplierId: sup.id }] : []),
        ...(unpaid > 0 ? [{ account: "2101", credit: unpaid, supplierId: sup.id }] : [])
      ]
    });
    for (const r of itemRecs) {
      receiveIngredient(state, { ingredientId: r.ingId, qtyIn: r.qtyBase, valueIn: r.acq, businessDate: bDate, sourceType: "PURCHASE", sourceId: purId, movementType: "PURCHASE_RECEIPT", journalEntry: je });
    }
    return finish({ data: { purchase_id: purId, purchase_no: purNo, journal_no: je.journal_no } }) as T;
  }

  if (pathname === "/expenses" && method === "GET") {
    requireUser(state, "expenses.view");
    return {
      data: state.expenses.slice().reverse().map((e) => {
        const sub = state.payablePayments.filter((pp) => pp.expense_id === e.id).reduce((a, b) => a + b.amount, 0);
        return { ...e, total_amount: String(e.total_amount), remaining_payable: String(e.total_amount - e.paid_at_posting - sub) };
      })
    } as T;
  }
  if (pathname === "/expenses" && method === "POST") {
    const user = requireUser(state, "expenses.create");
    const acc = findAcc(state, body.expense_account_id);
    const bDate = body.business_date || todayJkt();
    const total = Math.round(Number(body.total_amount));
    const paid = Math.round(Number(body.paid_at_posting || 0));
    const unpaid = total - paid;
    const expId = nextId(state);
    const expNo = nextDoc(state, "BBN", bDate);
    state.expenses.push({
      id: expId,
      expense_no: expNo,
      expense_account_id: acc.id,
      account_code: acc.code,
      account_name: acc.name,
      payee: body.payee,
      description: body.description,
      business_date: bDate,
      due_date: body.due_date || bDate,
      total_amount: total,
      paid_at_posting: paid,
      status: "POSTED"
    });
    postJournal(state, {
      entryDate: bDate,
      description: `${acc.name} (${expNo}) — ${body.payee}`,
      eventType: "EXPENSE_POSTED",
      sourceType: "EXPENSE",
      sourceId: expId,
      actorId: user.id,
      lines: [
        { account: acc.id, debit: total },
        ...(paid > 0 ? [{ account: body.payment_account_id || "1102", credit: paid, cashFlowClass: acc.code === "1201" ? ("INVESTING" as const) : ("OPERATING" as const), shiftId: body.shift_id || null }] : []),
        ...(unpaid > 0 ? [{ account: "2102", credit: unpaid }] : [])
      ]
    });
    return finish({ data: { expense_id: expId, expense_no: expNo } }) as T;
  }

  if (pathname === "/payable-payments" && method === "POST") {
    const user = requireUser(state, "payables.pay");
    const amt = Math.round(Number(body.amount));
    const bDate = body.business_date || todayJkt();
    const ppId = nextId(state);
    const ppNo = nextDoc(state, "BYR", bDate);
    state.payablePayments.push({
      id: ppId,
      payment_no: ppNo,
      purchase_id: body.purchase_id || null,
      expense_id: body.expense_id || null,
      amount: amt,
      business_date: bDate
    });
    postJournal(state, {
      entryDate: bDate,
      description: `Pelunasan utang (${ppNo})`,
      eventType: body.purchase_id ? "AP_SUPPLIER_PAID" : "AP_EXPENSE_PAID",
      sourceType: "PAYABLE_PAYMENT",
      sourceId: ppId,
      actorId: user.id,
      lines: [
        { account: body.purchase_id ? "2101" : "2102", debit: amt },
        { account: body.payment_account_id, credit: amt, cashFlowClass: "OPERATING", shiftId: body.shift_id || null }
      ]
    });
    return finish({ data: { payable_payment_id: ppId, payment_no: ppNo } }) as T;
  }

  if (pathname === "/treasury-transactions" && method === "GET") {
    requireUser(state, "journals.view");
    return { data: state.treasuryTransactions.slice().reverse().map((t) => ({ ...t, amount: String(t.amount) })) } as T;
  }
  if (pathname === "/treasury-transactions" && method === "POST") {
    const user = requireUser(state, "treasury.post");
    const amt = Math.round(Number(body.amount));
    const bDate = body.business_date || todayJkt();
    const trId = nextId(state);
    const docNo = nextDoc(state, "KAS", bDate);
    state.treasuryTransactions.push({ id: trId, document_no: docNo, kind: body.kind, amount: amt, business_date: bDate, reason: body.reason });
    const lines =
      body.kind === "CASH_TO_BANK"
        ? [{ account: "1102", debit: amt, cashFlowClass: "INTERNAL_TRANSFER" as const }, { account: "1101", credit: amt, cashFlowClass: "INTERNAL_TRANSFER" as const, shiftId: body.source_shift_id || null }]
        : body.kind === "BANK_TO_CASH"
          ? [{ account: "1101", debit: amt, cashFlowClass: "INTERNAL_TRANSFER" as const, shiftId: body.destination_shift_id || null }, { account: "1102", credit: amt, cashFlowClass: "INTERNAL_TRANSFER" as const }]
          : body.kind === "OWNER_DRAW"
            ? [{ account: "3103", debit: amt }, { account: "1102", credit: amt, cashFlowClass: "FINANCING" as const }]
            : [{ account: "1102", debit: amt, cashFlowClass: "FINANCING" as const }, { account: "3101", credit: amt }];
    postJournal(state, {
      entryDate: bDate,
      description: `${body.kind} ${docNo}: ${body.reason}`,
      eventType: `TREASURY_${body.kind}`,
      sourceType: "TREASURY_TRANSACTION",
      sourceId: trId,
      actorId: user.id,
      lines
    });
    return finish({ data: { treasury_id: trId, document_no: docNo } }) as T;
  }

  if (pathname === "/qris/outstanding" && method === "GET") {
    requireUser(state, "payments.view");
    const qrisPays = state.payments.filter((p) => p.method === "QRIS" && p.status === "SUCCEEDED").map((p) => {
      const settled = state.qrisSettlements
        .filter((s) => s.status === "POSTED")
        .flatMap((s) => s.items)
        .filter((it: any) => it.payment_id === p.id);
      const sg = settled.reduce((a: number, b: any) => a + b.allocated_gross, 0);
      const sf = settled.reduce((a: number, b: any) => a + b.allocated_fee, 0);
      return {
        payment_id: p.id,
        payment_no: p.payment_no,
        order_no: p.order_no,
        provider_ref: p.provider_ref,
        amount_applied: String(p.amount_applied),
        settled_gross: String(sg),
        settled_fee: String(sf),
        outstanding_amount: String(p.amount_applied - sg)
      };
    });
    return { data: qrisPays } as T;
  }
  if (pathname === "/qris/settlements" && method === "GET") {
    requireUser(state, "payments.view");
    return {
      data: state.qrisSettlements.map((s) => ({
        ...s,
        gross_amount: String(s.gross_amount),
        fee_amount: String(s.fee_amount),
        net_amount: String(s.net_amount)
      }))
    } as T;
  }
  if (pathname === "/payment-notifications" && method === "GET") {
    requireUser(state, "payments.view");
    return { data: state.paymentNotifications } as T;
  }

  if (pathname === "/journals" && method === "GET") {
    requireUser(state, "journals.view");
    const f = qs.get("from"), t = qs.get("to");
    return {
      data: state.journals
        .filter((j) => (!f || j.entry_date >= f) && (!t || j.entry_date <= t))
        .slice()
        .reverse()
        .map((j) => ({
          ...j,
          lines: j.lines.map((l) => ({ ...l, debit: String(l.debit), credit: String(l.credit) }))
        }))
    } as T;
  }
  const reverseJournalMatch = pathname.match(/^\/journals\/([^/]+)\/reverse$/);
  if (reverseJournalMatch && method === "POST") {
    const user = requireUser(state, "journals.reverse");
    const orig = state.journals.find((j) => j.id === reverseJournalMatch[1]);
    if (!orig) throw new ApiError(404, "NOT_FOUND", "Jurnal asli tidak ditemukan");
    if (state.journals.some((j) => j.reversal_of_id === orig.id)) {
      throw new ApiError(409, "JOURNAL_ALREADY_REVERSED", "Jurnal ini sudah pernah dibalik sebelumnya.");
    }
    const appr = state.approvals.find((a) => a.id === body?.approval_id);
    if (!appr || appr.status !== "APPROVED" || appr.action_type !== "JOURNAL_REVERSAL" || appr.entity_id !== orig.id) {
      throw new ApiError(422, "APPROVAL_REQUIRED", "Persetujuan JOURNAL_REVERSAL yang sah dari pemeriksa berbeda diperlukan.");
    }
    const reason = String(body?.reason || "").trim();
    if (reason.length < 3) throw new ApiError(422, "VALIDATION_ERROR", "Alasan pembalikan minimal 3 karakter.");
    const bDate = body?.business_date || todayJkt();
    const rev = postJournal(state, {
      entryDate: bDate,
      description: `Jurnal pembalik ${orig.journal_no} — ${reason}`,
      eventType: "JOURNAL_REVERSAL",
      sourceType: "JOURNAL_REVERSAL",
      sourceId: orig.id,
      actorId: user.id,
      lines: orig.lines.map((l) => ({
        account: l.account_code,
        debit: Number(l.credit || 0),
        credit: Number(l.debit || 0),
        memo: `Pembalik ${orig.journal_no}: ${reason}`,
        cashFlowClass: l.cash_flow_class,
        shiftId: l.shift_id,
        orderId: l.order_id,
        supplierId: l.supplier_id
      }))
    });
    rev.reversal_of_id = orig.id;
    appr.status = "USED";
    addAudit(state, user.id, "JOURNAL_REVERSED", "journal_entries", orig.id);
    return finish({ data: { journalEntryId: rev.id, journalNo: rev.journal_no } }) as T;
  }
  if (pathname === "/periods" && method === "GET") {
    requireUser(state, "journals.view");
    return { data: state.periods.slice().reverse() } as T;
  }
  const periodCloseMatch = pathname.match(/^\/periods\/([^/]+)\/close$/);
  if (periodCloseMatch && method === "POST") {
    const user = requireUser(state, "periods.close");
    const p = state.periods.find((x) => x.id === periodCloseMatch[1]);
    if (!p) throw new ApiError(404, "NOT_FOUND", "Periode tidak ditemukan");
    p.status = "CLOSED";
    p.closed_by_name = user.full_name;
    addAudit(state, user.id, "PERIOD_CLOSED", "accounting_periods", p.id);
    return finish({ data: p }) as T;
  }

  // --- APPROVALS & AUDIT ---
  if (pathname === "/approvals" && method === "GET") {
    requireUser(state, "approvals.view");
    const st = qs.get("status");
    const et = qs.get("entity_type");
    const eid = qs.get("entity_id");
    const filtered = state.approvals.filter(
      (a) => (!st || a.status === st) && (!et || a.entity_type === et) && (!eid || String(a.entity_id) === eid)
    );
    return { data: filtered } as T;
  }
  if (pathname === "/approvals" && method === "POST") {
    const user = requireUser(state);
    const reason = String(body?.reason || "").trim();
    if (reason.length < 3) throw new ApiError(422, "VALIDATION_ERROR", "Alasan pengajuan minimal 3 karakter.");
    const created = {
      id: nextId(state),
      action_type: String(body?.action_type || ""),
      entity_type: String(body?.entity_type || ""),
      entity_id: String(body?.entity_id || ""),
      entity_version: Number(body?.entity_version || 1),
      amount: String(Math.round(Number(body?.amount || 0))),
      requested_by: user.id,
      requested_by_name: user.full_name,
      reason,
      status: "PENDING",
      decided_by: null,
      decided_by_name: null,
      decision_note: null,
      created_at: nowUtcStr()
    };
    state.approvals.unshift(created);
    addAudit(state, user.id, "APPROVAL_REQUESTED", "approvals", created.id);
    return finish({ data: created }) as T;
  }
  const approveMatch = pathname.match(/^\/approvals\/([^/]+)\/(approve|reject)$/);
  if (approveMatch && method === "POST") {
    const user = requireUser(state, "approvals.decide");
    const a = state.approvals.find((x) => x.id === approveMatch[1]);
    if (!a) throw new ApiError(404, "NOT_FOUND", "Permintaan tidak ditemukan");
    if (a.requested_by === user.id) {
      addAudit(state, user.id, "SELF_APPROVAL_REJECTED", "approvals", a.id);
      throw new ApiError(403, "SELF_APPROVAL_FORBIDDEN", "Pembuat permintaan tidak boleh menyetujui permintaannya sendiri.");
    }
    a.status = approveMatch[2] === "approve" ? "APPROVED" : "REJECTED";
    a.decided_by = user.id;
    a.decided_by_name = user.full_name;
    addAudit(state, user.id, `APPROVAL_${a.status}`, "approvals", a.id);
    return finish({ data: a }) as T;
  }
  if (pathname === "/audit-logs" && method === "GET") {
    requireUser(state, "audit.view");
    return { data: state.auditLogs } as T;
  }

  // --- REPORTS ---
  const repMatch = pathname.match(/^\/reports\/([^/]+)$/);
  if (repMatch && method === "GET") {
    requireUser(state, repMatch[1] === "dashboard" ? "dashboard.view" : "reports.view");
    return { data: computeReports(state, repMatch[1], qs) } as T;
  }

  throw new ApiError(404, "NOT_FOUND", `Endpoint demo ${method} ${pathname} tidak ditemukan.`);
}

export function exportStaticReportCsv(reportName: string, data: any) {
  const esc = (v: unknown) => {
    const s = String(v ?? "");
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  let rows: string[][] = [];
  if (reportName === "balance-sheet") {
    rows = [
      ["Kelompok", "Kode", "Akun", "Saldo (Rp)"],
      ...(data.assets || []).map((r: any) => ["Aset", r.code, r.name, r.balance]),
      ...(data.liabilities || []).map((r: any) => ["Liabilitas", r.code, r.name, r.balance]),
      ...(data.equity || []).map((r: any) => ["Ekuitas", r.code, r.name, r.balance])
    ];
  } else if (reportName === "profit-loss") {
    rows = [
      ["Pos", "Jumlah (Rp)"],
      ["Penjualan Bruto", data.summary?.gross_sales],
      ["Diskon Penjualan", data.summary?.sales_discounts],
      ["Retur Penjualan", data.summary?.sales_returns],
      ["Penjualan Bersih", data.summary?.net_sales],
      ["HPP Bahan Langsung", data.summary?.cogs],
      ["Laba Kotor", data.summary?.gross_profit],
      ["Total Beban Operasional", data.summary?.operating_expenses],
      ["Laba/(Rugi) Periode", data.summary?.net_profit]
    ];
  } else if (reportName === "trial-balance") {
    rows = [
      ["Kode", "Akun", "Awal (D)", "Awal (K)", "Mutasi (D)", "Mutasi (K)", "Akhir (D)", "Akhir (K)"],
      ...(data.accounts || []).map((a: any) => [a.code, a.name, a.opening_debit, a.opening_credit, a.mutation_debit, a.mutation_credit, a.ending_debit, a.ending_credit])
    ];
  } else if (reportName === "cash-flow") {
    rows = [
      ["Aktivitas", "Kas Masuk (Rp)", "Kas Keluar (Rp)", "Arus Neto (Rp)"],
      ["Saldo Kas & Bank Awal", "", "", data.opening_balance],
      ...(data.operating?.items || []).map((it: any) => [it.event_type, it.inflow, it.outflow, it.net]),
      ["Arus Kas Neto Operasi", "", "", data.operating?.net],
      ["Arus Kas Neto Investasi", "", "", data.investing?.net],
      ["Arus Kas Neto Pendanaan", "", "", data.financing?.net],
      ["Kenaikan/(Penurunan) Bersih", "", "", data.net_cash_change],
      ["Saldo Kas & Bank Akhir", "", "", data.ending_balance]
    ];
  } else if (reportName === "general-ledger") {
    rows = [
      ["Tanggal", "No. Jurnal", "Sumber", "Uraian", "Debit (Rp)", "Kredit (Rp)", "Saldo Berjalan (Rp)"],
      ...(data.entries || []).map((e: any) => [e.entry_date, e.journal_no, `${e.source_type} #${e.source_id}`, e.memo || e.description, e.debit, e.credit, e.running_balance])
    ];
  } else if (reportName === "purchases-payables") {
    rows = [
      ["Jenis", "No. Dokumen", "Pihak", "Referensi", "Jatuh Tempo", "Total (Rp)", "Dibayar (Rp)", "Sisa Utang (Rp)", "Status"],
      ...(data.supplier_payables || []).map((r: any) => ["Utang Pemasok", r.doc_no, r.counterparty, r.ref, r.due_date, r.total_amount, r.paid_as_of, r.remaining_as_of, r.aging_bucket]),
      ...(data.expense_payables || []).map((r: any) => ["Utang Beban", r.doc_no, r.counterparty, r.ref, r.due_date, r.total_amount, r.paid_as_of, r.remaining_as_of, r.aging_bucket])
    ];
  } else {
    rows = [["Data"], [JSON.stringify(data)]];
  }
  const csv = "\uFEFF" + rows.map((r) => r.map(esc).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `omon-omon-${reportName}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
