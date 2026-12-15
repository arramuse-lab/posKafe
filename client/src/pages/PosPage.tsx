import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  CreditCard,
  Image as ImageIcon,
  Minus,
  Plus,
  Printer,
  QrCode,
  Receipt,
  RefreshCw,
  Search,
  Send,
  ShoppingBag,
  Utensils,
  Wallet,
  ZoomIn,
  ZoomOut
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { apiFetch, generateIdempotencyKey } from "../lib/api";
import { formatDateTimeWib, formatRupiah } from "../lib/format";
import { OMON_POSTER_IMAGE_PATH, resolvePublicAssetUrl } from "../lib/omonMenuCatalog";
import {
  EmptyState,
  ErrorBanner,
  LoadingState,
  Modal,
  StatusBadge,
  SuccessBanner,
  ThermalReceiptView
} from "../components/UiPrimitives";

interface DraftCartItem {
  menu_item_id: string;
  name: string;
  unit_price: string;
  qty: number;
  notes: string;
}

const DRAFT_STORAGE_KEY = "omon_pos_draft_cart_v1";

export const PosPage: React.FC<{ initialOrderId?: string | null }> = ({ initialOrderId }) => {
  const { can } = useAuth();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [registers, setRegisters] = useState<any[]>([]);
  const [currentShift, setCurrentShift] = useState<any>(null);
  const [categories, setCategories] = useState<any[]>([]);
  const [menuItems, setMenuItems] = useState<any[]>([]);
  const [tables, setTables] = useState<any[]>([]);
  const [openOrders, setOpenOrders] = useState<any[]>([]);
  const [activeOrder, setActiveOrder] = useState<any>(null);

  // Catalog filter & draft cart (preserved locally if network drops)
  const [search, setSearch] = useState("");
  const [selectedCat, setSelectedCat] = useState<string>("ALL");
  const [serviceType, setServiceType] = useState<"DINE_IN" | "TAKEAWAY">("DINE_IN");
  const [selectedTableId, setSelectedTableId] = useState<string>("");
  const [cart, setCart] = useState<DraftCartItem[]>(() => {
    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  // Modals
  const [openShiftModal, setOpenShiftModal] = useState(false);
  const [shiftRegId, setShiftRegId] = useState("");
  const [openingCash, setOpeningCash] = useState("500000");

  const [closeShiftModal, setCloseShiftModal] = useState(false);
  const [countedCash, setCountedCash] = useState("");
  const [shiftNote, setShiftNote] = useState("");
  const [shiftRecon, setShiftRecon] = useState<any>(null);

  const [payModalOpen, setPayModalOpen] = useState(false);
  const [payMethod, setPayMethod] = useState<"CASH" | "QRIS">("CASH");
  const [payAmount, setPayAmount] = useState("");
  const [cashReceived, setCashReceived] = useState("");
  const [pendingQrisData, setPendingQrisData] = useState<any>(null);

  const [receiptModalData, setReceiptModalData] = useState<any>(null);
  const [posterModalOpen, setPosterModalOpen] = useState(false);
  const [posterZoomed, setPosterZoomed] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // ignore storage quota
    }
  }, [cart]);

  const loadOrderDetail = useCallback(async (orderId: string) => {
    const res = await apiFetch<{ data: any }>(`/orders/${orderId}`);
    setActiveOrder(res.data);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [regRes, shiftRes, catRes, menuRes, tableRes, ordersRes] = await Promise.all([
        apiFetch<{ data: any[] }>("/registers"),
        apiFetch<{ data: any }>("/shifts/current"),
        apiFetch<{ data: any[] }>("/menu-categories"),
        apiFetch<{ data: any[] }>("/menu-items?active=true"),
        apiFetch<{ data: any[] }>("/tables"),
        apiFetch<{ data: any[] }>("/orders?status=OPEN")
      ]);
      setRegisters(regRes.data);
      if (!shiftRegId && regRes.data.length > 0) setShiftRegId(regRes.data[0].id);
      setCurrentShift(shiftRes.data);
      setCategories(catRes.data);
      setMenuItems(menuRes.data);
      setTables(tableRes.data);
      setOpenOrders(ordersRes.data);

      const targetOrderId = initialOrderId || activeOrder?.id;
      if (targetOrderId) {
        try {
          await loadOrderDetail(targetOrderId);
        } catch {
          setActiveOrder(null);
        }
      }
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [initialOrderId, activeOrder?.id, loadOrderDetail, shiftRegId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of menuItems) {
      counts.set(m.category_id, (counts.get(m.category_id) ?? 0) + 1);
    }
    return counts;
  }, [menuItems]);

  const visibleCategories = useMemo(
    () => categories.filter((c) => (categoryCounts.get(c.id) ?? 0) > 0 || selectedCat === c.id),
    [categories, categoryCounts, selectedCat]
  );

  const filteredMenus = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menuItems.filter((m) => {
      const matchCat = selectedCat === "ALL" || m.category_id === selectedCat;
      const matchSearch =
        !q ||
        String(m.name || "").toLowerCase().includes(q) ||
        String(m.sku || "").toLowerCase().includes(q) ||
        String(m.description || "").toLowerCase().includes(q) ||
        String(m.category_name || "").toLowerCase().includes(q);
      return matchCat && matchSearch;
    });
  }, [menuItems, selectedCat, search]);

  const addToCart = (menu: any) => {
    setCart((prev) => {
      const idx = prev.findIndex((x) => x.menu_item_id === menu.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
        return next;
      }
      return [
        ...prev,
        { menu_item_id: menu.id, name: menu.name, unit_price: menu.sale_price, qty: 1, notes: "" }
      ];
    });
  };

  const updateCartQty = (menuId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((it) => (it.menu_item_id === menuId ? { ...it, qty: it.qty + delta } : it))
        .filter((it) => it.qty > 0)
    );
  };

  const updateCartNote = (menuId: string, notes: string) => {
    setCart((prev) => prev.map((it) => (it.menu_item_id === menuId ? { ...it, notes } : it)));
  };

  const cartTotal = useMemo(
    () => cart.reduce((acc, it) => acc + Number(it.unit_price) * it.qty, 0),
    [cart]
  );

  // Shift Actions
  const handleOpenShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction("open_shift");
    setError(null);
    try {
      await apiFetch("/shifts/open", {
        method: "POST",
        idempotencyKey: generateIdempotencyKey("shift-open"),
        body: { register_id: shiftRegId, opening_cash: openingCash }
      });
      setOpenShiftModal(false);
      setNotice("Sif kasir berhasil dibuka. Tidak ada jurnal modal ganda yang dibuat.");
      await loadAll();
    } catch (err) {
      setError(err);
    } finally {
      setBusyAction(null);
    }
  };

  const handleCountShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentShift?.shift?.id) return;
    setBusyAction("count_shift");
    setError(null);
    try {
      const res = await apiFetch<{ data: any }>(`/shifts/${currentShift.shift.id}/count`, {
        method: "POST",
        idempotencyKey: generateIdempotencyKey("shift-count"),
        body: { counted_cash: countedCash, note: shiftNote || null }
      });
      setShiftRecon(res.data);
      setNotice("Kas fisik tercatat. Periksa selisih sebelum mengunci sif.");
      await loadAll();
    } catch (err) {
      setError(err);
    } finally {
      setBusyAction(null);
    }
  };

  const handleCloseShift = async () => {
    if (!currentShift?.shift?.id) return;
    setBusyAction("close_shift");
    setError(null);
    try {
      await apiFetch(`/shifts/${currentShift.shift.id}/close`, {
        method: "POST",
        idempotencyKey: generateIdempotencyKey("shift-close"),
        body: { handover_note: shiftNote || "Penutupan sif normal", allow_open_orders_handover: true }
      });
      setCloseShiftModal(false);
      setShiftRecon(null);
      setCountedCash("");
      setShiftNote("");
      setNotice("Sif kasir berhasil ditutup dan dikunci.");
      await loadAll();
    } catch (err) {
      setError(err);
    } finally {
      setBusyAction(null);
    }
  };

  // Order creation / Add items / Send to Kitchen
  const handleSaveAndDispatch = async (sendNow: boolean) => {
    if (!currentShift?.shift?.id) {
      setError(new Error("Buka sif kasir terlebih dahulu sebelum membuat pesanan."));
      return;
    }
    if (cart.length === 0 && !activeOrder) {
      setError(new Error("Pilih minimal satu menu ke keranjang."));
      return;
    }
    setBusyAction("dispatch");
    setError(null);
    try {
      let orderId = activeOrder?.id as string | undefined;

      if (!orderId) {
        if (serviceType === "DINE_IN" && !selectedTableId) {
          throw new Error("Pilih meja untuk layanan Makan di Tempat.");
        }
        const created = await apiFetch<{ data: any }>("/orders", {
          method: "POST",
          idempotencyKey: generateIdempotencyKey("order-create"),
          body: {
            shift_id: currentShift.shift.id,
            service_type: serviceType,
            table_id: serviceType === "DINE_IN" ? selectedTableId : null
          }
        });
        orderId = created.data.id;
      }

      if (cart.length > 0) {
        await apiFetch(`/orders/${orderId}/items`, {
          method: "POST",
          idempotencyKey: generateIdempotencyKey("order-items"),
          body: {
            items: cart.map((c) => ({
              menu_item_id: c.menu_item_id,
              qty: c.qty,
              notes: c.notes || null
            }))
          }
        });
        setCart([]);
      }

      if (sendNow) {
        await apiFetch(`/orders/${orderId}/send-to-kitchen`, {
          method: "POST",
          idempotencyKey: generateIdempotencyKey("order-send")
        });
        setNotice("Pesanan berhasil dikirim ke dapur dan bahan telah direservasi.");
      } else {
        setNotice("Draf pesanan berhasil disimpan.");
      }

      await loadOrderDetail(orderId!);
      await loadAll();
    } catch (err) {
      setError(err);
    } finally {
      setBusyAction(null);
    }
  };

  const handleFulfillAllReady = async () => {
    if (!activeOrder) return;
    const fulfillItems: Array<{ ticket_item_id: string; qty: number }> = [];
    for (const t of activeOrder.tickets || []) {
      for (const ti of t.items || []) {
        const rem = Number(ti.qty) - Number(ti.qty_served) - Number(ti.qty_cancelled);
        if (rem > 0) {
          fulfillItems.push({ ticket_item_id: ti.id, qty: rem });
        }
      }
    }
    if (fulfillItems.length === 0) {
      setError(new Error("Seluruh porsi pada pesanan ini sudah dikonfirmasi tersaji."));
      return;
    }

    setBusyAction("fulfill");
    setError(null);
    try {
      const res = await apiFetch<{ data: any }>(`/orders/${activeOrder.id}/fulfillments`, {
        method: "POST",
        idempotencyKey: generateIdempotencyKey("fulfill"),
        body: { items: fulfillItems }
      });
      setNotice(
        `Penyerahan ${res.data.fulfillment_no} berhasil dicatat. Stok bahan berkurang & tagihan ${formatRupiah(res.data.billed_total)} terbentuk.`
      );
      await loadOrderDetail(activeOrder.id);
      await loadAll();
    } catch (err) {
      setError(err);
    } finally {
      setBusyAction(null);
    }
  };

  const openPaymentDialog = () => {
    if (!activeOrder) return;
    const avail = activeOrder.summary?.available_to_pay || "0";
    setPayAmount(avail);
    setCashReceived(avail);
    setPayMethod("CASH");
    setPendingQrisData(null);
    setPayModalOpen(true);
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrder || !currentShift?.shift?.id) return;
    setBusyAction("pay");
    setError(null);
    try {
      const res = await apiFetch<{ data: any }>(`/orders/${activeOrder.id}/payments`, {
        method: "POST",
        idempotencyKey: generateIdempotencyKey("pay"),
        body: {
          shift_id: currentShift.shift.id,
          method: payMethod,
          amount_applied: payAmount,
          ...(payMethod === "CASH" ? { cash_received: cashReceived || payAmount } : { provider: "simulated" })
        }
      });

      if (payMethod === "QRIS") {
        setPendingQrisData(res.data);
        setNotice("QRIS simulasi dibuat (status MENUNGGU). Bagian tagihan ditahan agar tidak dibayar ganda.");
      } else {
        setNotice(
          `Pembayaran tunai ${formatRupiah(res.data.amount_applied)} berhasil. Kembalian: ${formatRupiah(res.data.change_given)}.`
        );
        setPayModalOpen(false);
      }

      await loadOrderDetail(activeOrder.id);
      await loadAll();
    } catch (err) {
      setError(err);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSimulateQrisSuccess = async (paymentId: string) => {
    setBusyAction("sim_qris");
    setError(null);
    try {
      await apiFetch("/payments/simulate-qris-webhook", {
        method: "POST",
        body: { payment_id: paymentId, status: "SUCCEEDED" }
      });
      setPendingQrisData(null);
      setPayModalOpen(false);
      setNotice("Notifikasi webhook QRIS simulasi BERHASIL diterima. Piutang dipindah ke Piutang QRIS (1104).");
      if (activeOrder) await loadOrderDetail(activeOrder.id);
      await loadAll();
    } catch (err) {
      setError(err);
    } finally {
      setBusyAction(null);
    }
  };

  const handleCloseOrderAndReceipt = async () => {
    if (!activeOrder) return;
    setBusyAction("close_order");
    setError(null);
    try {
      const res = await apiFetch<{ data: any }>(`/orders/${activeOrder.id}/close`, {
        method: "POST",
        idempotencyKey: generateIdempotencyKey("order-close")
      });
      if (res.data.receipt) {
        setReceiptModalData(res.data.receipt);
      }
      setNotice(`Pesanan ${activeOrder.order_no} berhasil ditutup (${res.data.status}).`);
      setActiveOrder(null);
      await loadAll();
    } catch (err) {
      setError(err);
    } finally {
      setBusyAction(null);
    }
  };

  const handleReprintReceipt = async () => {
    if (!receiptModalData?.id) return;
    setBusyAction("reprint");
    try {
      const res = await apiFetch<{ data: any }>(`/receipts/${receiptModalData.id}/reprint`, {
        method: "POST"
      });
      setReceiptModalData(res.data);
      setNotice("Cetak ulang dicatat di log audit dengan tanda SALINAN (tanpa transaksi baru).");
    } catch (err) {
      setError(err);
    } finally {
      setBusyAction(null);
    }
  };

  const availableTables = tables.filter((t) => t.is_active && !t.active_order);
  const hasUnservedTicketItems = Boolean(
    activeOrder?.tickets?.some((t: any) =>
      t.items?.some((ti: any) => Number(ti.qty) - Number(ti.qty_served) - Number(ti.qty_cancelled) > 0)
    )
  );
  const hasDraftItems = Boolean(activeOrder?.items?.some((i: any) => i.status === "DRAFT"));
  const canCloseOrder =
    activeOrder &&
    !hasDraftItems &&
    !hasUnservedTicketItems &&
    activeOrder.summary?.remaining_bill === "0" &&
    activeOrder.status !== "CLOSED";

  const changePreview =
    payMethod === "CASH" && Number(cashReceived) >= Number(payAmount)
      ? Number(cashReceived) - Number(payAmount)
      : 0;

  if (loading && menuItems.length === 0) {
    return <LoadingState label="Menyiapkan layar kasir..." />;
  }

  return (
    <div className="space-y-4">
      {/* Shift Status Bar */}
      <section className="sheet px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="font-bold text-base">Kasir &amp; Pesanan</div>
          {currentShift?.shift ? (
            <>
              <StatusBadge status={currentShift.shift.status} customLabel={`Sif ${currentShift.shift.shift_no}`} />
              <span className="text-xs" style={{ color: "var(--fg-secondary)" }}>
                {currentShift.shift.register_name} · Kasir: {currentShift.shift.cashier_name} · Kas Awal:{" "}
                <strong className="mono">{formatRupiah(currentShift.shift.opening_cash)}</strong>
              </span>
            </>
          ) : (
            <StatusBadge status="CANCELLED" customLabel="Belum Ada Sif Aktif" />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!currentShift?.shift && can("shifts.open") && (
            <button
              id="btn-open-shift-modal"
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setOpenShiftModal(true)}
            >
              <Wallet size={15} aria-hidden="true" /> Buka Sif
            </button>
          )}
          {currentShift?.shift && can("shifts.close") && (
            <button
              id="btn-close-shift-modal"
              type="button"
              className="btn btn-warm btn-sm"
              onClick={() => {
                setShiftRecon(null);
                setCloseShiftModal(true);
              }}
            >
              Tutup Sif
            </button>
          )}
          <button type="button" className="btn btn-secondary btn-sm" onClick={loadAll}>
            <RefreshCw size={14} aria-hidden="true" /> Segarkan
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm lg:hidden"
            onClick={() => setMobileCartOpen((v) => !v)}
          >
            <ShoppingBag size={14} aria-hidden="true" /> Keranjang ({cart.reduce((a, b) => a + b.qty, 0)})
          </button>
        </div>
      </section>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={notice} onDismiss={() => setNotice(null)} />

      {/* Open orders quick bar */}
      {openOrders.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1" aria-label="Pesanan terbuka">
          <button
            type="button"
            className={`btn btn-sm shrink-0 ${!activeOrder ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setActiveOrder(null)}
          >
            + Pesanan Baru
          </button>
          {openOrders.map((ord) => (
            <button
              key={ord.id}
              type="button"
              className={`btn btn-sm shrink-0 ${activeOrder?.id === ord.id ? "btn-warm" : "btn-secondary"}`}
              onClick={() => loadOrderDetail(ord.id)}
            >
              <span>{ord.table_no ? `Meja ${ord.table_no}` : "Bungkus"}</span>
              <span className="mono text-xs opacity-80">{ord.order_no.slice(-4)}</span>
            </button>
          ))}
        </div>
      )}

      {/* Main Split View: Catalog Left / Cart & Active Order Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Menu Catalog */}
        <section className="lg:col-span-7 space-y-3 min-w-0">
          <div className="sheet p-3 space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div className="flex-1 min-w-[200px]">
                <label htmlFor="pos-menu-search" className="field-label">
                  Cari Menu ({filteredMenus.length} dari {menuItems.length} menu)
                </label>
                <div className="flex items-center gap-2">
                  <Search size={16} style={{ color: "var(--fg-muted)" }} aria-hidden="true" />
                  <input
                    id="pos-menu-search"
                    type="search"
                    className="field-input"
                    placeholder="Ketik nama menu, kategori, deskripsi, atau SKU..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
              </div>
              <button
                id="btn-pos-menu-poster"
                type="button"
                className="btn btn-secondary btn-sm shrink-0"
                style={{ minHeight: "44px" }}
                onClick={() => {
                  setPosterZoomed(false);
                  setPosterModalOpen(true);
                }}
              >
                <ImageIcon size={15} aria-hidden="true" /> Poster Menu Asli
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5" aria-label="Filter kategori menu">
              <button
                type="button"
                className={`btn btn-sm ${selectedCat === "ALL" ? "btn-primary" : "btn-secondary"}`}
                onClick={() => setSelectedCat("ALL")}
              >
                Semua ({menuItems.length})
              </button>
              {visibleCategories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  className={`btn btn-sm ${selectedCat === cat.id ? "btn-primary" : "btn-secondary"}`}
                  onClick={() => setSelectedCat(cat.id)}
                >
                  {cat.name} ({categoryCounts.get(cat.id) ?? 0})
                </button>
              ))}
            </div>
          </div>

          {filteredMenus.length === 0 ? (
            <EmptyState
              title="Menu tidak ditemukan"
              description="Tambahkan menu & resep aktif di halaman Menu & Resep atau ubah kata kunci pencarian."
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {filteredMenus.map((menu) => {
                const avail = Number(menu.available_portions ?? 0);
                const disabled = !menu.active_recipe_id || avail <= 0;
                const thumbUrl = resolvePublicAssetUrl(menu.image_url);
                return (
                  <button
                    key={menu.id}
                    id={`menu-card-${menu.sku}`}
                    type="button"
                    disabled={disabled}
                    onClick={() => addToCart(menu)}
                    className="sheet p-0 overflow-hidden text-left flex flex-col justify-between transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-55"
                  >
                    <div className="w-full">
                      <div
                        className="w-full overflow-hidden flex items-center justify-center"
                        style={{
                          height: "112px",
                          backgroundColor: "var(--bg-subtle)",
                          borderBottom: "1px solid var(--border-hairline)"
                        }}
                      >
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt={menu.name}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div
                            className="flex flex-col items-center justify-center gap-1"
                            style={{ color: "var(--fg-muted)" }}
                          >
                            <Utensils size={22} aria-hidden="true" />
                            <span className="text-[11px] font-medium">{menu.category_name}</span>
                          </div>
                        )}
                      </div>

                      <div className="p-3 pb-2.5 space-y-1.5">
                        <div className="font-bold text-sm leading-snug">{menu.name}</div>
                        {menu.description && (
                          <p
                            className="text-xs leading-relaxed m-0 line-clamp-2"
                            style={{ color: "var(--fg-secondary)" }}
                          >
                            {menu.description}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
                          <span className="text-[11px] mono" style={{ color: "var(--fg-muted)" }}>
                            {menu.category_name} · {menu.sku}
                          </span>
                          <span
                            className={`badge shrink-0 ${avail > 5 ? "badge-green" : avail > 0 ? "badge-warm" : "badge-danger"}`}
                          >
                            {menu.active_recipe_id ? `${avail} porsi` : "Tanpa Resep"}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div
                      className="w-full px-3 py-2.5 flex items-center justify-between"
                      style={{ borderTop: "1px solid var(--border-hairline)" }}
                    >
                      <span className="font-extrabold mono text-base" style={{ color: "var(--accent)" }}>
                        {formatRupiah(menu.sale_price)}
                      </span>
                      <span className="text-xs font-semibold" style={{ color: "var(--warm)" }}>
                        {disabled ? "Habis" : "+ Tambah"}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Right: Active Order + Cart Panel */}
        <section
          className={`lg:col-span-5 sheet overflow-hidden ${mobileCartOpen ? "block" : "hidden lg:block"}`}
          aria-label="Keranjang dan detail pesanan"
        >
          <div
            className="px-4 py-3 flex items-center justify-between"
            style={{ borderBottom: "1px solid var(--border-hairline)", backgroundColor: "var(--bg-subtle)" }}
          >
            <div>
              <h2 className="text-base font-bold m-0">
                {activeOrder ? `Pesanan ${activeOrder.order_no}` : "Keranjang Pesanan Baru"}
              </h2>
              {activeOrder && (
                <div className="text-xs mt-0.5" style={{ color: "var(--fg-secondary)" }}>
                  {activeOrder.service_type === "DINE_IN" ? `Meja ${activeOrder.table_no}` : "Bungkus"} ·{" "}
                  {formatDateTimeWib(activeOrder.opened_at)}
                </div>
              )}
            </div>
            {activeOrder && <StatusBadge status={activeOrder.status} />}
          </div>

          <div className="p-4 space-y-4">
            {/* Service Type & Table Selection for New Order */}
            {!activeOrder && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    className={`btn btn-sm ${serviceType === "DINE_IN" ? "btn-primary" : "btn-secondary"}`}
                    onClick={() => setServiceType("DINE_IN")}
                  >
                    <Utensils size={14} aria-hidden="true" /> Makan di Tempat
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${serviceType === "TAKEAWAY" ? "btn-primary" : "btn-secondary"}`}
                    onClick={() => setServiceType("TAKEAWAY")}
                  >
                    <ShoppingBag size={14} aria-hidden="true" /> Bungkus
                  </button>
                </div>

                {serviceType === "DINE_IN" && (
                  <div>
                    <label htmlFor="pos-table-select" className="field-label">
                      Pilih Meja Kosong
                    </label>
                    <select
                      id="pos-table-select"
                      className="field-input"
                      value={selectedTableId}
                      onChange={(e) => setSelectedTableId(e.target.value)}
                    >
                      <option value="">-- Pilih Meja --</option>
                      {availableTables.map((t) => (
                        <option key={t.id} value={t.id}>
                          Meja {t.table_no} ({t.area} · {t.capacity} kursi)
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}

            {/* Existing Active Order Items */}
            {activeOrder && activeOrder.items?.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--fg-muted)" }}>
                  Item Pada Pesanan
                </div>
                <div className="divide-y divide-[var(--border-hairline)] border border-[var(--border-hairline)] rounded-md">
                  {activeOrder.items.map((it: any) => (
                    <div key={it.id} className="p-2.5 flex items-center justify-between gap-2 text-sm">
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{it.name_snapshot}</div>
                        <div className="text-xs" style={{ color: "var(--fg-secondary)" }}>
                          Pesan: {it.qty_ordered} · Tersaji: {it.qty_served} · Batal: {it.qty_cancelled}
                          {it.notes ? ` · "${it.notes}"` : ""}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="money font-bold text-xs">
                          {formatRupiah(Number(it.unit_price) * (it.qty_ordered - it.qty_cancelled))}
                        </div>
                        <StatusBadge status={it.status} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* New Draft Cart Lines */}
            {cart.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--warm)" }}>
                  {activeOrder ? "Item Tambahan Belum Dikirim" : "Isi Keranjang"}
                </div>
                <div className="divide-y divide-[var(--border-hairline)] border border-[var(--border-hairline)] rounded-md">
                  {cart.map((c) => (
                    <div key={c.menu_item_id} className="p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-sm">{c.name}</div>
                          <div className="text-xs mono" style={{ color: "var(--fg-secondary)" }}>
                            {formatRupiah(c.unit_price)} / porsi
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            aria-label={`Kurangi ${c.name}`}
                            onClick={() => updateCartQty(c.menu_item_id, -1)}
                          >
                            <Minus size={14} />
                          </button>
                          <span className="w-8 text-center font-bold mono">{c.qty}</span>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            aria-label={`Tambah ${c.name}`}
                            onClick={() => updateCartQty(c.menu_item_id, 1)}
                          >
                            <Plus size={14} />
                          </button>
                        </div>
                      </div>
                      <div>
                        <label htmlFor={`note-${c.menu_item_id}`} className="sr-only">
                          Catatan khusus untuk {c.name}
                        </label>
                        <input
                          id={`note-${c.menu_item_id}`}
                          type="text"
                          className="field-input"
                          style={{ minHeight: "36px", fontSize: "0.8125rem" }}
                          placeholder="Catatan khusus (mis. sambal pisah, tidak pedas)..."
                          value={c.notes}
                          onChange={(e) => updateCartNote(c.menu_item_id, e.target.value)}
                        />
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex justify-between items-center text-sm font-bold pt-1">
                  <span>Estimasi Tambahan</span>
                  <span className="money">{formatRupiah(cartTotal)}</span>
                </div>
              </div>
            )}

            {/* Action Buttons: Save / Send to Kitchen */}
            {(cart.length > 0 || hasDraftItems) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  id="btn-save-draft"
                  type="button"
                  className="btn btn-secondary"
                  disabled={busyAction !== null}
                  onClick={() => handleSaveAndDispatch(false)}
                >
                  Simpan Draf
                </button>
                <button
                  id="btn-send-kitchen"
                  type="button"
                  className="btn btn-primary"
                  disabled={busyAction !== null}
                  onClick={() => handleSaveAndDispatch(true)}
                >
                  <Send size={15} aria-hidden="true" />
                  {busyAction === "dispatch" ? "Mengirim..." : "Kirim ke Dapur"}
                </button>
              </div>
            )}

            {/* Active Order Billing, Fulfillment, Payment & Close Controls */}
            {activeOrder && (
              <div
                className="sheet-subtle p-3.5 space-y-3"
                style={{ borderColor: "var(--border-hairline)" }}
              >
                <div className="space-y-1 text-sm">
                  <div className="flex justify-between">
                    <span>Tagihan Tersaji</span>
                    <span className="money font-bold">{formatRupiah(activeOrder.summary?.billed_total)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Sudah Dibayar</span>
                    <span className="money" style={{ color: "var(--success)" }}>
                      {formatRupiah(activeOrder.summary?.paid_total)}
                    </span>
                  </div>
                  {Number(activeOrder.summary?.pending_hold_total) > 0 && (
                    <div className="flex justify-between text-xs" style={{ color: "var(--warm)" }}>
                      <span>QRIS Menunggu Konfirmasi</span>
                      <span className="money">{formatRupiah(activeOrder.summary?.pending_hold_total)}</span>
                    </div>
                  )}
                  <div
                    className="flex justify-between pt-1.5 font-extrabold text-base"
                    style={{ borderTop: "1px solid var(--border-hairline)" }}
                  >
                    <span>Sisa Tagihan</span>
                    <span className="money" style={{ color: "var(--accent)" }}>
                      {formatRupiah(activeOrder.summary?.remaining_bill)}
                    </span>
                  </div>
                </div>

                {/* Pending QRIS quick action */}
                {(activeOrder.payments || [])
                  .filter((p: any) => p.status === "PENDING" || p.status === "NEEDS_VERIFICATION")
                  .map((p: any) => (
                    <div key={p.id} className="sheet p-2.5 text-xs space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-bold">QRIS {p.payment_no}</span>
                        <StatusBadge status={p.status} />
                      </div>
                      <div className="mono">{formatRupiah(p.amount_applied)} · Ref: {p.merchant_ref}</div>
                      {can("payments.verify") && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm w-full"
                          disabled={busyAction !== null}
                          onClick={() => handleSimulateQrisSuccess(p.id)}
                        >
                          Simulasikan Webhook QRIS Berhasil
                        </button>
                      )}
                    </div>
                  ))}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {hasUnservedTicketItems && can("orders.fulfill") && (
                    <button
                      id="btn-confirm-fulfill"
                      type="button"
                      className="btn btn-warm"
                      disabled={busyAction !== null}
                      onClick={handleFulfillAllReady}
                    >
                      <CheckCircle2 size={15} aria-hidden="true" />
                      {busyAction === "fulfill" ? "Mencatat..." : "Konfirmasi Tersaji"}
                    </button>
                  )}

                  {Number(activeOrder.summary?.available_to_pay) > 0 && can("payments.create") && (
                    <button
                      id="btn-open-payment"
                      type="button"
                      className="btn btn-primary"
                      disabled={busyAction !== null}
                      onClick={openPaymentDialog}
                    >
                      <CreditCard size={15} aria-hidden="true" /> Bayar Tagihan
                    </button>
                  )}

                  {canCloseOrder && can("orders.close") && (
                    <button
                      id="btn-close-order"
                      type="button"
                      className="btn btn-primary sm:col-span-2"
                      disabled={busyAction !== null}
                      onClick={handleCloseOrderAndReceipt}
                    >
                      <Receipt size={15} aria-hidden="true" /> Tutup Pesanan &amp; Terbitkan Struk
                    </button>
                  )}

                  {activeOrder.receipt && (
                    <button
                      type="button"
                      className="btn btn-secondary sm:col-span-2"
                      onClick={() => setReceiptModalData(activeOrder.receipt)}
                    >
                      <Printer size={15} aria-hidden="true" /> Lihat / Cetak Struk
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Modal: Open Shift */}
      <Modal open={openShiftModal} title="Buka Sif Kasir" onClose={() => setOpenShiftModal(false)} maxWidth="460px">
        <form onSubmit={handleOpenShift} className="space-y-4">
          <p className="text-sm m-0" style={{ color: "var(--fg-secondary)" }}>
            Uang awal adalah saldo fisik yang sudah berada di laci. Membuka sif tidak membuat jurnal penjualan atau modal baru.
          </p>
          <div>
            <label htmlFor="open-shift-register" className="field-label">Perangkat / Laci Kasir</label>
            <select
              id="open-shift-register"
              className="field-input"
              required
              value={shiftRegId}
              onChange={(e) => setShiftRegId(e.target.value)}
            >
              {registers.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.code} — {r.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="open-shift-cash" className="field-label">Uang Awal di Laci (Rp)</label>
            <input
              id="open-shift-cash"
              type="number"
              min="0"
              step="1"
              required
              className="field-input mono"
              value={openingCash}
              onChange={(e) => setOpeningCash(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-secondary" onClick={() => setOpenShiftModal(false)}>
              Batal
            </button>
            <button id="btn-submit-open-shift" type="submit" className="btn btn-primary" disabled={busyAction !== null}>
              {busyAction === "open_shift" ? "Membuka..." : "Buka Sif Sekarang"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Blind Count & Close Shift */}
      <Modal open={closeShiftModal} title="Hitung Kas Fisik & Tutup Sif" onClose={() => setCloseShiftModal(false)}>
        <div className="space-y-4">
          <form onSubmit={handleCountShift} className="space-y-3">
            <p className="text-sm m-0" style={{ color: "var(--fg-secondary)" }}>
              Langkah 1: Hitung seluruh uang tunai fisik di laci terlebih dahulu (QRIS tidak termasuk kas laci).
            </p>
            <div>
              <label htmlFor="close-counted-cash" className="field-label">Jumlah Kas Fisik Dihitung (Rp)</label>
              <input
                id="close-counted-cash"
                type="number"
                min="0"
                step="1"
                required
                className="field-input mono"
                value={countedCash}
                onChange={(e) => setCountedCash(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="close-shift-note" className="field-label">Catatan / Berita Acara Serah Terima</label>
              <input
                id="close-shift-note"
                type="text"
                className="field-input"
                value={shiftNote}
                onChange={(e) => setShiftNote(e.target.value)}
              />
            </div>
            <button id="btn-submit-count-shift" type="submit" className="btn btn-secondary w-full" disabled={busyAction !== null}>
              {busyAction === "count_shift" ? "Menghitung..." : "Simpan Hitungan & Cocokkan Sistem"}
            </button>
          </form>

          {(() => {
            const r = shiftRecon || currentShift;
            if (!r?.cash_drawer || r.shift?.counted_cash === null || r.shift?.counted_cash === undefined) {
              return null;
            }
            return (
              <div className="sheet-subtle p-4 space-y-2 text-sm">
                <div className="font-bold">Hasil Rekonsiliasi Sif</div>
                <div className="flex justify-between">
                  <span>Kas Awal</span>
                  <span className="money">{formatRupiah(r.cash_drawer.opening_cash)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Debit Kas Laci (Masuk)</span>
                  <span className="money">{formatRupiah(r.cash_drawer.cash_in)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Kredit Kas Laci (Keluar)</span>
                  <span className="money">-{formatRupiah(r.cash_drawer.cash_out)}</span>
                </div>
                <div className="flex justify-between font-bold">
                  <span>Kas Seharusnya</span>
                  <span className="money">{formatRupiah(r.cash_drawer.expected_cash)}</span>
                </div>
                <div className="flex justify-between font-bold">
                  <span>Kas Fisik</span>
                  <span className="money">{formatRupiah(r.cash_drawer.counted_cash)}</span>
                </div>
                <div className="flex justify-between font-extrabold">
                  <span>Selisih Fisik</span>
                  <span
                    className="money"
                    style={{ color: r.cash_drawer.variance === "0" ? "var(--success)" : "var(--danger)" }}
                  >
                    {formatRupiah(r.cash_drawer.variance)}
                  </span>
                </div>
                {r.cash_drawer.variance !== "0" && (
                  <div className="text-xs p-2 rounded" style={{ backgroundColor: "var(--warm-soft)", color: "var(--warm)" }}>
                    Terdapat selisih kas. Permintaan persetujuan manajer/pemilik telah dibuat otomatis di menu Persetujuan.
                  </div>
                )}
                <button
                  id="btn-confirm-close-shift"
                  type="button"
                  className="btn btn-primary w-full mt-2"
                  disabled={busyAction !== null}
                  onClick={handleCloseShift}
                >
                  {busyAction === "close_shift" ? "Mengunci Sif..." : "Kunci & Tutup Sif"}
                </button>
              </div>
            );
          })()}
        </div>
      </Modal>

      {/* Modal: Payment */}
      <Modal open={payModalOpen} title="Pembayaran Tagihan" onClose={() => setPayModalOpen(false)} maxWidth="540px">
        {activeOrder && (
          <div className="space-y-4">
            <div className="sheet-subtle p-3.5 text-sm space-y-1">
              <div className="flex justify-between">
                <span>Total Tagihan Tersaji</span>
                <span className="money font-bold">{formatRupiah(activeOrder.summary?.billed_total)}</span>
              </div>
              <div className="flex justify-between">
                <span>Sudah Dibayar</span>
                <span className="money">{formatRupiah(activeOrder.summary?.paid_total)}</span>
              </div>
              <div className="flex justify-between font-extrabold text-base">
                <span>Sisa Bisa Dibayar</span>
                <span className="money" style={{ color: "var(--accent)" }}>
                  {formatRupiah(activeOrder.summary?.available_to_pay)}
                </span>
              </div>
            </div>

            {pendingQrisData ? (
              <div className="sheet p-4 space-y-3 text-center">
                <QrCode size={40} className="mx-auto" style={{ color: "var(--accent)" }} aria-hidden="true" />
                <div className="font-bold">Menunggu Pembayaran QRIS (Simulasi)</div>
                <div className="text-2xl font-extrabold mono">{formatRupiah(pendingQrisData.amount_applied)}</div>
                <div className="text-xs mono break-all p-2 rounded" style={{ backgroundColor: "var(--bg-subtle)" }}>
                  {pendingQrisData.qr_payload}
                </div>
                <div className="text-xs" style={{ color: "var(--warm)" }}>
                  Jangan menandai lunas hanya dari layar ponsel pelanggan. Tunggu konfirmasi webhook atau verifikasi bukti merchant.
                </div>
                <button
                  id="btn-sim-qris-webhook"
                  type="button"
                  className="btn btn-primary w-full"
                  disabled={busyAction !== null}
                  onClick={() => handleSimulateQrisSuccess(pendingQrisData.payment_id)}
                >
                  {busyAction === "sim_qris" ? "Memverifikasi..." : "Simulasikan Pembayaran QRIS Berhasil (Webhook)"}
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmitPayment} className="space-y-4">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    className={`btn ${payMethod === "CASH" ? "btn-primary" : "btn-secondary"}`}
                    onClick={() => setPayMethod("CASH")}
                  >
                    Tunai (Kas Laci)
                  </button>
                  <button
                    type="button"
                    className={`btn ${payMethod === "QRIS" ? "btn-primary" : "btn-secondary"}`}
                    onClick={() => setPayMethod("QRIS")}
                  >
                    QRIS (Simulasi)
                  </button>
                </div>

                <div>
                  <label htmlFor="pay-amount-applied" className="field-label">
                    Nominal Diterapkan ke Tagihan (Rp) — mendukung bayar sebagian/gabungan
                  </label>
                  <input
                    id="pay-amount-applied"
                    type="number"
                    min="1"
                    max={activeOrder.summary?.available_to_pay}
                    required
                    className="field-input mono"
                    value={payAmount}
                    onChange={(e) => {
                      setPayAmount(e.target.value);
                      if (payMethod === "CASH") setCashReceived(e.target.value);
                    }}
                  />
                </div>

                {payMethod === "CASH" && (
                  <div className="space-y-2">
                    <label htmlFor="pay-cash-received" className="field-label">
                      Uang Tunai Diterima dari Pelanggan (Rp)
                    </label>
                    <input
                      id="pay-cash-received"
                      type="number"
                      min={payAmount || "1"}
                      required
                      className="field-input mono"
                      value={cashReceived}
                      onChange={(e) => setCashReceived(e.target.value)}
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: "Uang Pas", val: payAmount },
                        { label: "Rp50.000", val: "50000" },
                        { label: "Rp100.000", val: "100000" },
                        { label: "Rp250.000", val: "250000" }
                      ].map((q) => (
                        <button
                          key={q.label}
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setCashReceived(q.val)}
                        >
                          {q.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex justify-between text-sm font-bold pt-1">
                      <span>Kembalian</span>
                      <span className="money" style={{ color: "var(--warm)" }}>
                        {formatRupiah(changePreview)}
                      </span>
                    </div>
                  </div>
                )}

                <div className="flex justify-end gap-2">
                  <button type="button" className="btn btn-secondary" onClick={() => setPayModalOpen(false)}>
                    Batal
                  </button>
                  <button id="btn-submit-payment" type="submit" className="btn btn-primary" disabled={busyAction !== null}>
                    {busyAction === "pay"
                      ? "Menyimpan..."
                      : payMethod === "CASH"
                        ? "Terima Pembayaran Tunai"
                        : "Buat Kode QRIS"}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </Modal>

      {/* Modal: Thermal Receipt */}
      <Modal
        open={Boolean(receiptModalData)}
        title="Struk Pembayaran"
        onClose={() => setReceiptModalData(null)}
        maxWidth="460px"
      >
        {receiptModalData && (
          <ThermalReceiptView
            receipt={receiptModalData}
            onReprint={handleReprintReceipt}
            reprinting={busyAction === "reprint"}
          />
        )}
      </Modal>

      {/* Modal: Poster Menu Asli */}
      <Modal
        open={posterModalOpen}
        title="Poster Menu Asli — OMON OMON Cafe & Resto"
        onClose={() => {
          setPosterModalOpen(false);
          setPosterZoomed(false);
        }}
        maxWidth={posterZoomed ? "1040px" : "680px"}
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs m-0" style={{ color: "var(--fg-secondary)" }}>
              Klik gambar atau tombol zoom untuk memeriksa detail harga dan isi paket pada poster menu asli.
            </p>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setPosterZoomed((z) => !z)}
            >
              {posterZoomed ? (
                <>
                  <ZoomOut size={14} aria-hidden="true" /> Perkecil
                </>
              ) : (
                <>
                  <ZoomIn size={14} aria-hidden="true" /> Perbesar Poster
                </>
              )}
            </button>
          </div>
          <div
            className="overflow-auto rounded-lg"
            style={{
              maxHeight: "72vh",
              border: "1px solid var(--border-hairline)",
              backgroundColor: "var(--bg-subtle)"
            }}
          >
            <img
              id="pos-poster-image"
              src={resolvePublicAssetUrl(OMON_POSTER_IMAGE_PATH) || ""}
              alt="Poster Daftar Menu Asli OMON OMON Cafe & Resto"
              onClick={() => setPosterZoomed((z) => !z)}
              style={{
                width: posterZoomed ? "135%" : "100%",
                maxWidth: posterZoomed ? "none" : "100%",
                height: "auto",
                display: "block",
                cursor: posterZoomed ? "zoom-out" : "zoom-in"
              }}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
};
