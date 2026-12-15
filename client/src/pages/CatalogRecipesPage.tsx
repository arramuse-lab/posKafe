import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  Image as ImageIcon,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Trash2,
  Utensils,
  ZoomIn,
  ZoomOut
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { apiFetch } from "../lib/api";
import { formatRupiah } from "../lib/format";
import {
  OMON_MENU_IMAGE_PRESETS,
  OMON_POSTER_IMAGE_PATH,
  resolvePublicAssetUrl
} from "../lib/omonMenuCatalog";
import {
  EmptyState,
  ErrorBanner,
  LoadingState,
  Modal,
  StatusBadge,
  SuccessBanner
} from "../components/UiPrimitives";

type CatalogTab = "manage" | "menu_book";
type MenuBookSection = "ALL" | "FOOD" | "SNACK" | "DRINK" | "POSTER";

const DRINK_CATEGORIES = new Set(["Kopi Hot / Es", "Non Kopi", "Milkshake"]);
const SNACK_CATEGORIES = new Set(["Cemilan"]);

function classifyCategorySection(catName: string): "FOOD" | "SNACK" | "DRINK" {
  if (DRINK_CATEGORIES.has(catName)) return "DRINK";
  if (SNACK_CATEGORIES.has(catName)) return "SNACK";
  return "FOOD";
}

export const CatalogRecipesPage: React.FC = () => {
  const { can } = useAuth();
  const [activeTab, setActiveTab] = useState<CatalogTab>("manage");

  const [menus, setMenus] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [ingredients, setIngredients] = useState<any[]>([]);
  const [units, setUnits] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Filters for manage table
  const [search, setSearch] = useState("");
  const [selectedCat, setSelectedCat] = useState("ALL");

  // Filters for digital menu book
  const [bookSearch, setBookSearch] = useState("");
  const [bookSection, setBookSection] = useState<MenuBookSection>("ALL");
  const [posterZoomed, setPosterZoomed] = useState(false);

  // Create menu modal
  const [menuModal, setMenuModal] = useState(false);
  const [mSku, setMSku] = useState("");
  const [mName, setMName] = useState("");
  const [mCat, setMCat] = useState("");
  const [mPrice, setMPrice] = useState("25000");
  const [mDesc, setMDesc] = useState("");
  const [mImageUrl, setMImageUrl] = useState("");

  // Edit menu modal
  const [editTarget, setEditTarget] = useState<any>(null);
  const [eName, setEName] = useState("");
  const [eCat, setECat] = useState("");
  const [ePrice, setEPrice] = useState("");
  const [eDesc, setEDesc] = useState("");
  const [eImageUrl, setEImageUrl] = useState("");
  const [eActive, setEActive] = useState(true);

  // Create ingredient modal
  const [ingModal, setIngModal] = useState(false);
  const [iSku, setISku] = useState("");
  const [iName, setIName] = useState("");
  const [iUnit, setIUnit] = useState("");
  const [iMin, setIMin] = useState("0");

  // Recipe version modal
  const [recipeTarget, setRecipeTarget] = useState<any>(null);
  const [recipeLines, setRecipeLines] = useState<Array<{ ingredient_id: string; qty_base_per_portion: string }>>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [mRes, cRes, iRes, uRes] = await Promise.all([
        apiFetch<{ data: any[] }>("/menu-items"),
        apiFetch<{ data: any[] }>("/menu-categories"),
        apiFetch<{ data: any[] }>("/ingredients"),
        apiFetch<{ data: any[] }>("/units")
      ]);
      setMenus(mRes.data);
      setCategories(cRes.data);
      setIngredients(iRes.data);
      setUnits(uRes.data);
      if (cRes.data[0]) setMCat((prev) => prev || cRes.data[0].id);
      if (uRes.data[0]) setIUnit((prev) => prev || uRes.data[0].id);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of menus) {
      map.set(m.category_id, (map.get(m.category_id) ?? 0) + 1);
    }
    return map;
  }, [menus]);

  const filteredMenus = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menus.filter((m) => {
      const matchCat = selectedCat === "ALL" || m.category_id === selectedCat;
      const matchSearch =
        !q ||
        String(m.name || "").toLowerCase().includes(q) ||
        String(m.sku || "").toLowerCase().includes(q) ||
        String(m.description || "").toLowerCase().includes(q) ||
        String(m.category_name || "").toLowerCase().includes(q);
      return matchCat && matchSearch;
    });
  }, [menus, selectedCat, search]);

  const activeBookMenus = useMemo(() => menus.filter((m) => m.is_active), [menus]);

  const groupedBookCategories = useMemo(() => {
    const q = bookSearch.trim().toLowerCase();
    const byCat = new Map<string, any[]>();
    for (const m of activeBookMenus) {
      const section = classifyCategorySection(String(m.category_name || ""));
      if (bookSection !== "ALL" && bookSection !== section) continue;
      if (
        q &&
        !String(m.name || "").toLowerCase().includes(q) &&
        !String(m.description || "").toLowerCase().includes(q) &&
        !String(m.category_name || "").toLowerCase().includes(q) &&
        !String(m.sku || "").toLowerCase().includes(q)
      ) {
        continue;
      }
      const list = byCat.get(m.category_id) ?? [];
      list.push(m);
      byCat.set(m.category_id, list);
    }
    return categories
      .filter((c) => (byCat.get(c.id)?.length ?? 0) > 0)
      .map((c) => ({
        category: c,
        items: byCat.get(c.id) ?? []
      }));
  }, [activeBookMenus, categories, bookSearch, bookSection]);

  const handleCreateMenu = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch("/menu-items", {
        method: "POST",
        body: {
          sku: mSku,
          name: mName,
          category_id: mCat,
          sale_price: mPrice,
          description: mDesc.trim() || null,
          image_url: mImageUrl.trim() || null
        }
      });
      setMenuModal(false);
      setMSku("");
      setMName("");
      setMDesc("");
      setMImageUrl("");
      setNotice("Menu baru ditambahkan. Tetapkan versi resep aktif agar dapat dijual di kasir.");
      await load();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const openEditMenu = (menu: any) => {
    setEditTarget(menu);
    setEName(menu.name || "");
    setECat(menu.category_id || (categories[0]?.id ?? ""));
    setEPrice(String(menu.sale_price ?? "0"));
    setEDesc(menu.description || "");
    setEImageUrl(menu.image_url || "");
    setEActive(Boolean(menu.is_active));
  };

  const handleUpdateMenu = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/menu-items/${editTarget.id}`, {
        method: "PUT",
        body: {
          name: eName,
          category_id: eCat,
          sale_price: ePrice,
          description: eDesc.trim() || null,
          image_url: eImageUrl.trim() || null,
          is_active: eActive,
          row_version: editTarget.row_version
        }
      });
      setEditTarget(null);
      setNotice("Perubahan detail menu disimpan. Transaksi historis tetap memakai snapshot harga lamanya.");
      await load();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateIngredient = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch("/ingredients", {
        method: "POST",
        body: { sku: iSku, name: iName, base_unit_id: iUnit, minimum_qty: iMin }
      });
      setIngModal(false);
      setISku("");
      setIName("");
      setNotice("Bahan baru ditambahkan dengan saldo awal nol.");
      await load();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const openRecipeEditor = (menu: any) => {
    setRecipeTarget(menu);
    setRecipeLines(
      ingredients[0]
        ? [{ ingredient_id: ingredients[0].id, qty_base_per_portion: "100" }]
        : []
    );
  };

  const handleSaveRecipe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recipeTarget) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/menu-items/${recipeTarget.id}/recipes`, {
        method: "POST",
        body: {
          activate_immediately: true,
          lines: recipeLines
        }
      });
      setRecipeTarget(null);
      setNotice("Versi resep baru disimpan dan diaktifkan. Transaksi lama tetap memakai versi resep historisnya.");
      await load();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const renderImagePreview = (urlValue: string) => {
    const resolved = resolvePublicAssetUrl(urlValue);
    if (!resolved) return null;
    return (
      <div
        className="mt-2 rounded-lg overflow-hidden"
        style={{
          height: "110px",
          border: "1px solid var(--border-hairline)",
          backgroundColor: "var(--bg-subtle)"
        }}
      >
        <img src={resolved} alt="Pratinjau foto menu" className="w-full h-full object-cover" />
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold m-0">Menu, Bahan &amp; Resep Berversi</h1>
          <p className="text-sm mt-1 mb-0" style={{ color: "var(--fg-secondary)" }}>
            Kelola katalog menu OMON OMON Cafe &amp; Resto, foto sajian, serta versi resep tanpa mengubah histori struk dan HPP.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {can("catalog.manage") && (
            <>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setIngModal(true)}>
                <Plus size={14} aria-hidden="true" /> Tambah Bahan
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setMenuModal(true)}>
                <Plus size={14} aria-hidden="true" /> Tambah Menu
              </button>
            </>
          )}
          <button type="button" className="btn btn-secondary btn-sm" onClick={load}>
            <RefreshCw size={14} aria-hidden="true" /> Segarkan
          </button>
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Tampilan katalog menu">
        <button
          id="tab-catalog-manage"
          type="button"
          role="tab"
          aria-selected={activeTab === "manage"}
          className={`flash-tab ${activeTab === "manage" ? "is-active" : ""}`}
          onClick={() => setActiveTab("manage")}
        >
          <Utensils size={15} aria-hidden="true" /> Daftar Menu &amp; Resep ({menus.length})
        </button>
        <button
          id="tab-catalog-book"
          type="button"
          role="tab"
          aria-selected={activeTab === "menu_book"}
          className={`flash-tab ${activeTab === "menu_book" ? "is-active" : ""}`}
          onClick={() => setActiveTab("menu_book")}
        >
          <BookOpen size={15} aria-hidden="true" /> Buku Menu &amp; Poster Asli
        </button>
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={notice} onDismiss={() => setNotice(null)} />

      {loading ? (
        <LoadingState />
      ) : activeTab === "manage" ? (
        <div className="space-y-3">
          {/* Search & Category Filter */}
          <section className="sheet p-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-6">
                <label htmlFor="catalog-search" className="field-label">
                  Cari Menu ({filteredMenus.length} dari {menus.length} menu)
                </label>
                <div className="flex items-center gap-2">
                  <Search size={16} style={{ color: "var(--fg-muted)" }} aria-hidden="true" />
                  <input
                    id="catalog-search"
                    type="search"
                    className="field-input"
                    placeholder="Ketik nama menu, SKU, atau deskripsi..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
              </div>
              <div className="md:col-span-4">
                <label htmlFor="catalog-cat-filter" className="field-label">
                  Filter Kategori
                </label>
                <select
                  id="catalog-cat-filter"
                  className="field-input"
                  value={selectedCat}
                  onChange={(e) => setSelectedCat(e.target.value)}
                >
                  <option value="ALL">Semua Kategori ({menus.length})</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({categoryCounts.get(c.id) ?? 0})
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-2 flex justify-end">
                {(search || selectedCat !== "ALL") && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm w-full"
                    style={{ minHeight: "44px" }}
                    onClick={() => {
                      setSearch("");
                      setSelectedCat("ALL");
                    }}
                  >
                    Reset Filter
                  </button>
                )}
              </div>
            </div>
          </section>

          {filteredMenus.length === 0 ? (
            <EmptyState
              title="Menu tidak ditemukan"
              description="Ubah kata kunci pencarian atau pilih kategori lain."
            />
          ) : (
            <section className="sheet overflow-hidden">
              <div className="table-wrap">
                <table className="ledger-table">
                  <thead>
                    <tr>
                      <th>Menu</th>
                      <th>Kategori</th>
                      <th className="money">Harga Jual</th>
                      <th className="money">Estimasi HPP</th>
                      <th className="num">Porsi</th>
                      <th>Resep Aktif</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMenus.map((m) => {
                      const thumbUrl = resolvePublicAssetUrl(m.image_url);
                      return (
                        <tr key={m.id}>
                          <td>
                            <div className="flex items-center gap-3 min-w-[220px]">
                              <div
                                className="w-12 h-9 rounded-md overflow-hidden shrink-0 flex items-center justify-center"
                                style={{
                                  backgroundColor: "var(--bg-subtle)",
                                  border: "1px solid var(--border-hairline)"
                                }}
                              >
                                {thumbUrl ? (
                                  <img
                                    src={thumbUrl}
                                    alt={m.name}
                                    loading="lazy"
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <Utensils size={15} style={{ color: "var(--fg-muted)" }} aria-hidden="true" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-semibold text-sm">{m.name}</span>
                                  {!m.is_active && (
                                    <StatusBadge status="CANCELLED" customLabel="Nonaktif" />
                                  )}
                                </div>
                                {m.description && (
                                  <div
                                    className="text-xs truncate max-w-[300px]"
                                    style={{ color: "var(--fg-secondary)" }}
                                    title={m.description}
                                  >
                                    {m.description}
                                  </div>
                                )}
                                <div className="mono text-[11px]" style={{ color: "var(--fg-muted)" }}>
                                  {m.sku}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="whitespace-nowrap">{m.category_name}</td>
                          <td className="money font-bold whitespace-nowrap">{formatRupiah(m.sale_price)}</td>
                          <td className="money whitespace-nowrap">
                            {m.estimated_cogs ? formatRupiah(m.estimated_cogs) : "-"}
                          </td>
                          <td className="num font-bold whitespace-nowrap">{m.available_portions}</td>
                          <td className="whitespace-nowrap">
                            {m.active_recipe_version ? (
                              <StatusBadge status="ACTIVE" customLabel={`Versi #${m.active_recipe_version}`} />
                            ) : (
                              <StatusBadge status="DRAFT" customLabel="Belum Ada Resep" />
                            )}
                          </td>
                          <td className="whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              {can("catalog.manage") && (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => openEditMenu(m)}
                                >
                                  <Pencil size={13} aria-hidden="true" /> Edit
                                </button>
                              )}
                              {can("recipes.manage") && (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => openRecipeEditor(m)}
                                >
                                  Resep
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      ) : (
        /* Tab 2: Buku Menu Digital & Poster Asli */
        <div className="space-y-4">
          <section className="sheet p-3 space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div className="flex-1 min-w-[220px]">
                <label htmlFor="menu-book-search" className="field-label">
                  Cari di Buku Menu Digital
                </label>
                <div className="flex items-center gap-2">
                  <Search size={16} style={{ color: "var(--fg-muted)" }} aria-hidden="true" />
                  <input
                    id="menu-book-search"
                    type="search"
                    className="field-input"
                    placeholder="Cari Ayam, Iga, Nila, Paket Hemat, Kopi, Milkshake..."
                    value={bookSearch}
                    onChange={(e) => setBookSearch(e.target.value)}
                  />
                </div>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm shrink-0"
                style={{ minHeight: "44px" }}
                onClick={() => window.print()}
              >
                <Printer size={15} aria-hidden="true" /> Cetak Daftar Menu
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5" aria-label="Bagian buku menu">
              {(
                [
                  { id: "ALL", label: "Semua Bagian" },
                  { id: "FOOD", label: "Makanan & Paket" },
                  { id: "SNACK", label: "Cemilan" },
                  { id: "DRINK", label: "Minuman & Milkshake" },
                  { id: "POSTER", label: "Poster Menu Asli" }
                ] as Array<{ id: MenuBookSection; label: string }>
              ).map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  className={`btn btn-sm ${bookSection === sec.id ? "btn-primary" : "btn-secondary"}`}
                  onClick={() => setBookSection(sec.id)}
                >
                  {sec.label}
                </button>
              ))}
            </div>
          </section>

          <div className="print-area space-y-5">
            {/* Brand Header */}
            <section className="sheet p-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--accent)" }}>
                  Buku Menu Resmi
                </div>
                <h2 className="text-xl font-extrabold m-0 mt-0.5">OMON OMON Cafe &amp; Resto</h2>
                <p className="text-xs m-0 mt-1" style={{ color: "var(--fg-secondary)" }}>
                  {activeBookMenus.length} menu aktif · Harga sudah tercatat langsung di sistem kasir POS.
                </p>
              </div>
              <span className="badge badge-accent">Menu Terintegrasi POS</span>
            </section>

            {/* Grouped Digital Menu Cards */}
            {bookSection !== "POSTER" && (
              groupedBookCategories.length === 0 ? (
                <EmptyState
                  title="Tidak ada menu yang cocok"
                  description="Ubah kata kunci pencarian atau pilih bagian menu lainnya."
                />
              ) : (
                groupedBookCategories.map(({ category, items }) => (
                  <section key={category.id} className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 px-1">
                      <h3 className="text-base font-extrabold m-0 flex items-center gap-2">
                        <span
                          className="inline-block w-1.5 h-5 rounded-full"
                          style={{ backgroundColor: "var(--accent)" }}
                          aria-hidden="true"
                        />
                        {category.name}
                      </h3>
                      <span className="badge badge-neutral">{items.length} menu</span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                      {items.map((item) => {
                        const thumbUrl = resolvePublicAssetUrl(item.image_url);
                        return (
                          <article
                            key={item.id}
                            className="sheet p-0 overflow-hidden flex flex-col justify-between"
                          >
                            <div>
                              <div
                                className="w-full overflow-hidden flex items-center justify-center"
                                style={{
                                  height: "132px",
                                  backgroundColor: "var(--bg-subtle)",
                                  borderBottom: "1px solid var(--border-hairline)"
                                }}
                              >
                                {thumbUrl ? (
                                  <img
                                    src={thumbUrl}
                                    alt={item.name}
                                    loading="lazy"
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <div
                                    className="flex flex-col items-center justify-center gap-1"
                                    style={{ color: "var(--fg-muted)" }}
                                  >
                                    <Utensils size={24} aria-hidden="true" />
                                    <span className="text-xs font-medium">{category.name}</span>
                                  </div>
                                )}
                              </div>
                              <div className="p-3.5 pb-2 space-y-1">
                                <div className="font-bold text-sm leading-snug">{item.name}</div>
                                {item.description && (
                                  <p
                                    className="text-xs leading-relaxed m-0"
                                    style={{ color: "var(--fg-secondary)" }}
                                  >
                                    {item.description}
                                  </p>
                                )}
                              </div>
                            </div>

                            <div
                              className="px-3.5 py-2.5 flex items-center justify-between"
                              style={{ borderTop: "1px solid var(--border-hairline)" }}
                            >
                              <span className="font-extrabold mono text-base" style={{ color: "var(--accent)" }}>
                                {formatRupiah(item.sale_price)}
                              </span>
                              <span className="text-[11px] mono" style={{ color: "var(--fg-muted)" }}>
                                {item.sku}
                              </span>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </section>
                ))
              )
            )}

            {/* Original Poster Viewer */}
            {(bookSection === "ALL" || bookSection === "POSTER") && (
              <section id="section-original-poster" className="sheet p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-extrabold m-0 flex items-center gap-2">
                      <ImageIcon size={17} style={{ color: "var(--accent)" }} aria-hidden="true" />
                      Poster Menu Asli OMON OMON Cafe &amp; Resto
                    </h3>
                    <p className="text-xs m-0 mt-0.5" style={{ color: "var(--fg-secondary)" }}>
                      Referensi visual menu cetak asli. Klik gambar atau tombol zoom untuk memperbesar detail.
                    </p>
                  </div>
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
                    maxHeight: posterZoomed ? "80vh" : "680px",
                    border: "1px solid var(--border-hairline)",
                    backgroundColor: "var(--bg-subtle)"
                  }}
                >
                  <img
                    id="catalog-poster-image"
                    src={resolvePublicAssetUrl(OMON_POSTER_IMAGE_PATH) || ""}
                    alt="Poster Menu Asli OMON OMON Cafe & Resto"
                    onClick={() => setPosterZoomed((z) => !z)}
                    style={{
                      width: posterZoomed ? "135%" : "100%",
                      maxWidth: posterZoomed ? "none" : "760px",
                      margin: "0 auto",
                      height: "auto",
                      display: "block",
                      cursor: posterZoomed ? "zoom-out" : "zoom-in"
                    }}
                  />
                </div>
              </section>
            )}
          </div>
        </div>
      )}

      {/* Modal: Tambah Menu Baru */}
      <Modal open={menuModal} title="Tambah Menu Baru" onClose={() => setMenuModal(false)} maxWidth="500px">
        <form onSubmit={handleCreateMenu} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="m-sku" className="field-label">SKU Menu</label>
              <input
                id="m-sku"
                type="text"
                required
                placeholder="Mis. MNU-AYM-04"
                className="field-input"
                value={mSku}
                onChange={(e) => setMSku(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="m-price" className="field-label">Harga Jual (Rp)</label>
              <input
                id="m-price"
                type="number"
                min="0"
                required
                className="field-input mono"
                value={mPrice}
                onChange={(e) => setMPrice(e.target.value)}
              />
            </div>
          </div>
          <div>
            <label htmlFor="m-name" className="field-label">Nama Menu</label>
            <input
              id="m-name"
              type="text"
              required
              className="field-input"
              value={mName}
              onChange={(e) => setMName(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="m-cat" className="field-label">Kategori</label>
            <select id="m-cat" className="field-input" value={mCat} onChange={(e) => setMCat(e.target.value)}>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="m-desc" className="field-label">Deskripsi Singkat (opsional)</label>
            <input
              id="m-desc"
              type="text"
              maxLength={255}
              placeholder="Mis. Ayam bakar bumbu BBQ disajikan dengan lalapan dan sambal"
              className="field-input"
              value={mDesc}
              onChange={(e) => setMDesc(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="m-img" className="field-label">Foto Sajian</label>
            <select
              id="m-img"
              className="field-input"
              value={mImageUrl}
              onChange={(e) => setMImageUrl(e.target.value)}
            >
              {OMON_MENU_IMAGE_PRESETS.map((p) => (
                <option key={p.value || "none"} value={p.value}>{p.label}</option>
              ))}
            </select>
            {renderImagePreview(mImageUrl)}
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="btn btn-secondary" onClick={() => setMenuModal(false)}>Batal</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>Simpan Menu</button>
          </div>
        </form>
      </Modal>

      {/* Modal: Edit Menu */}
      <Modal
        open={Boolean(editTarget)}
        title={`Edit Menu — ${editTarget?.sku ?? ""}`}
        onClose={() => setEditTarget(null)}
        maxWidth="500px"
      >
        <form onSubmit={handleUpdateMenu} className="space-y-3">
          <div>
            <label htmlFor="e-name" className="field-label">Nama Menu</label>
            <input
              id="e-name"
              type="text"
              required
              className="field-input"
              value={eName}
              onChange={(e) => setEName(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="e-cat" className="field-label">Kategori</label>
              <select id="e-cat" className="field-input" value={eCat} onChange={(e) => setECat(e.target.value)}>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="e-price" className="field-label">Harga Jual (Rp)</label>
              <input
                id="e-price"
                type="number"
                min="0"
                required
                className="field-input mono"
                value={ePrice}
                onChange={(e) => setEPrice(e.target.value)}
              />
            </div>
          </div>
          <div>
            <label htmlFor="e-desc" className="field-label">Deskripsi Singkat</label>
            <input
              id="e-desc"
              type="text"
              maxLength={255}
              className="field-input"
              value={eDesc}
              onChange={(e) => setEDesc(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="e-img" className="field-label">Foto Sajian</label>
            <select
              id="e-img"
              className="field-input"
              value={
                OMON_MENU_IMAGE_PRESETS.some((p) => p.value === eImageUrl) ? eImageUrl : ""
              }
              onChange={(e) => setEImageUrl(e.target.value)}
            >
              {OMON_MENU_IMAGE_PRESETS.map((p) => (
                <option key={p.value || "none"} value={p.value}>{p.label}</option>
              ))}
            </select>
            {renderImagePreview(eImageUrl)}
          </div>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={eActive}
              onChange={(e) => setEActive(e.target.checked)}
            />
            <span>Menu aktif dan tampil di layar kasir</span>
          </label>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="btn btn-secondary" onClick={() => setEditTarget(null)}>Batal</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>Simpan Perubahan</button>
          </div>
        </form>
      </Modal>

      {/* Modal: Tambah Bahan Baku Baru */}
      <Modal open={ingModal} title="Tambah Bahan Baku Baru" onClose={() => setIngModal(false)} maxWidth="460px">
        <form onSubmit={handleCreateIngredient} className="space-y-3">
          <div>
            <label htmlFor="i-sku" className="field-label">SKU Bahan</label>
            <input id="i-sku" type="text" required className="field-input" value={iSku} onChange={(e) => setISku(e.target.value)} />
          </div>
          <div>
            <label htmlFor="i-name" className="field-label">Nama Bahan</label>
            <input id="i-name" type="text" required className="field-input" value={iName} onChange={(e) => setIName(e.target.value)} />
          </div>
          <div>
            <label htmlFor="i-unit" className="field-label">Satuan Dasar</label>
            <select id="i-unit" className="field-input" value={iUnit} onChange={(e) => setIUnit(e.target.value)}>
              {units.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.code})</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="i-min" className="field-label">Batas Minimum Stok (satuan dasar)</label>
            <input id="i-min" type="number" min="0" step="0.01" className="field-input mono" value={iMin} onChange={(e) => setIMin(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-secondary" onClick={() => setIngModal(false)}>Batal</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>Simpan Bahan</button>
          </div>
        </form>
      </Modal>

      {/* Modal: Versi Resep Baru */}
      <Modal open={Boolean(recipeTarget)} title={`Versi Resep Baru — ${recipeTarget?.name ?? ""}`} onClose={() => setRecipeTarget(null)}>
        <form onSubmit={handleSaveRecipe} className="space-y-3">
          {recipeLines.map((rl, idx) => (
            <div key={idx} className="grid grid-cols-12 gap-2 items-end">
              <div className={recipeLines.length > 1 ? "col-span-6" : "col-span-7"}>
                <label htmlFor={`rl-ing-${idx}`} className="field-label">Bahan</label>
                <select
                  id={`rl-ing-${idx}`}
                  className="field-input"
                  value={rl.ingredient_id}
                  onChange={(e) => {
                    const next = [...recipeLines];
                    next[idx] = { ...next[idx], ingredient_id: e.target.value };
                    setRecipeLines(next);
                  }}
                >
                  {ingredients.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.base_unit_code})</option>)}
                </select>
              </div>
              <div className={recipeLines.length > 1 ? "col-span-4" : "col-span-5"}>
                <label htmlFor={`rl-qty-${idx}`} className="field-label">Takaran / Porsi</label>
                <input
                  id={`rl-qty-${idx}`}
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  className="field-input mono"
                  value={rl.qty_base_per_portion}
                  onChange={(e) => {
                    const next = [...recipeLines];
                    next[idx] = { ...next[idx], qty_base_per_portion: e.target.value };
                    setRecipeLines(next);
                  }}
                />
              </div>
              {recipeLines.length > 1 && (
                <div className="col-span-2">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm w-full"
                    style={{ minHeight: "44px" }}
                    aria-label="Hapus baris bahan"
                    onClick={() => setRecipeLines((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          ))}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() =>
              ingredients[0] &&
              setRecipeLines((prev) => [...prev, { ingredient_id: ingredients[0].id, qty_base_per_portion: "1" }])
            }
          >
            + Tambah Baris Bahan
          </button>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn btn-secondary" onClick={() => setRecipeTarget(null)}>Batal</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>Simpan &amp; Aktifkan Versi</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
