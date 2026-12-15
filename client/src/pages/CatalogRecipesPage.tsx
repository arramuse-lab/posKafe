import React, { useCallback, useEffect, useState } from "react";
import { Plus, RefreshCw } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { apiFetch } from "../lib/api";
import { formatRupiah } from "../lib/format";
import {
  ErrorBanner,
  LoadingState,
  Modal,
  StatusBadge,
  SuccessBanner
} from "../components/UiPrimitives";

export const CatalogRecipesPage: React.FC = () => {
  const { can } = useAuth();
  const [menus, setMenus] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [ingredients, setIngredients] = useState<any[]>([]);
  const [units, setUnits] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [menuModal, setMenuModal] = useState(false);
  const [mSku, setMSku] = useState("");
  const [mName, setMName] = useState("");
  const [mCat, setMCat] = useState("");
  const [mPrice, setMPrice] = useState("25000");

  const [ingModal, setIngModal] = useState(false);
  const [iSku, setISku] = useState("");
  const [iName, setIName] = useState("");
  const [iUnit, setIUnit] = useState("");
  const [iMin, setIMin] = useState("0");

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

  const handleCreateMenu = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch("/menu-items", {
        method: "POST",
        body: { sku: mSku, name: mName, category_id: mCat, sale_price: mPrice }
      });
      setMenuModal(false);
      setMSku("");
      setMName("");
      setNotice("Menu baru ditambahkan. Tetapkan versi resep aktif agar dapat dijual di kasir.");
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

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold m-0">Menu, Bahan &amp; Resep Berversi</h1>
          <p className="text-sm mt-1 mb-0" style={{ color: "var(--fg-secondary)" }}>
            Perubahan harga atau resep baru tidak pernah mengubah struk, HPP, dan laporan transaksi lama.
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

      <ErrorBanner error={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={notice} onDismiss={() => setNotice(null)} />

      {loading ? (
        <LoadingState />
      ) : (
        <section className="sheet overflow-hidden">
          <div className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>SKU</th>
                  <th>Nama Menu</th>
                  <th>Kategori</th>
                  <th className="money">Harga Jual</th>
                  <th className="money">Estimasi HPP</th>
                  <th className="num">Porsi Tersedia</th>
                  <th>Resep Aktif</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {menus.map((m) => (
                  <tr key={m.id}>
                    <td className="mono text-xs">{m.sku}</td>
                    <td className="font-semibold">{m.name}</td>
                    <td>{m.category_name}</td>
                    <td className="money font-bold">{formatRupiah(m.sale_price)}</td>
                    <td className="money">{m.estimated_cogs ? formatRupiah(m.estimated_cogs) : "-"}</td>
                    <td className="num font-bold">{m.available_portions}</td>
                    <td>
                      {m.active_recipe_version ? (
                        <StatusBadge status="ACTIVE" customLabel={`Versi #${m.active_recipe_version}`} />
                      ) : (
                        <StatusBadge status="DRAFT" customLabel="Belum Ada Resep" />
                      )}
                    </td>
                    <td>
                      {can("recipes.manage") && (
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => openRecipeEditor(m)}>
                          Buat Versi Resep
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <Modal open={menuModal} title="Tambah Menu Baru" onClose={() => setMenuModal(false)} maxWidth="460px">
        <form onSubmit={handleCreateMenu} className="space-y-3">
          <div>
            <label htmlFor="m-sku" className="field-label">SKU Menu</label>
            <input id="m-sku" type="text" required className="field-input" value={mSku} onChange={(e) => setMSku(e.target.value)} />
          </div>
          <div>
            <label htmlFor="m-name" className="field-label">Nama Menu</label>
            <input id="m-name" type="text" required className="field-input" value={mName} onChange={(e) => setMName(e.target.value)} />
          </div>
          <div>
            <label htmlFor="m-cat" className="field-label">Kategori</label>
            <select id="m-cat" className="field-input" value={mCat} onChange={(e) => setMCat(e.target.value)}>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="m-price" className="field-label">Harga Jual (Rp)</label>
            <input id="m-price" type="number" min="0" required className="field-input mono" value={mPrice} onChange={(e) => setMPrice(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-secondary" onClick={() => setMenuModal(false)}>Batal</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>Simpan Menu</button>
          </div>
        </form>
      </Modal>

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

      <Modal open={Boolean(recipeTarget)} title={`Versi Resep Baru — ${recipeTarget?.name ?? ""}`} onClose={() => setRecipeTarget(null)}>
        <form onSubmit={handleSaveRecipe} className="space-y-3">
          {recipeLines.map((rl, idx) => (
            <div key={idx} className="grid grid-cols-12 gap-2 items-end">
              <div className="col-span-7">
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
              <div className="col-span-5">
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
