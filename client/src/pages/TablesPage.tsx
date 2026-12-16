import React, { useCallback, useEffect, useState } from "react";
import { ArrowRight, Clock, Pencil, Plus, RefreshCw, Users } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { apiFetch } from "../lib/api";
import { elapsedMinutes, formatRupiah } from "../lib/format";
import {
  ErrorBanner,
  LoadingState,
  Modal,
  StatusBadge,
  SuccessBanner
} from "../components/UiPrimitives";

interface TableItem {
  id: string;
  table_no: string;
  area: string;
  capacity: number;
  is_active: boolean;
  row_version?: number;
  active_order: {
    id: string;
    order_no: string;
    status: string;
    payment_status: string;
    opened_at: string;
    opened_by_name: string;
    billed_total: string;
    paid_total: string;
    remaining_bill: string;
  } | null;
}

export const TablesPage: React.FC<{ onOpenOrderInPos: (orderId: string) => void }> = ({
  onOpenOrderInPos
}) => {
  const { can } = useAuth();
  const canManageTables = can("settings.manage");

  const [tables, setTables] = useState<TableItem[]>([]);
  const [recentClosed, setRecentClosed] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingTable, setEditingTable] = useState<TableItem | null>(null);
  const [formNo, setFormNo] = useState("");
  const [formArea, setFormArea] = useState("Ruang Utama");
  const [formCapacity, setFormCapacity] = useState("4");
  const [formActive, setFormActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<unknown>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tRes, cRes] = await Promise.all([
        apiFetch<{ data: TableItem[] }>("/tables"),
        apiFetch<{ data: any[] }>("/orders?status=CLOSED&page=1&limit=10")
      ]);
      setTables(tRes.data);
      setRecentClosed(cRes.data);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openCreateModal = () => {
    setEditingTable(null);
    setFormNo("");
    setFormArea("Ruang Utama");
    setFormCapacity("4");
    setFormActive(true);
    setFormError(null);
    setEditorOpen(true);
  };

  const openEditModal = (t: TableItem) => {
    setEditingTable(t);
    setFormNo(t.table_no);
    setFormArea(t.area);
    setFormCapacity(String(t.capacity));
    setFormActive(Boolean(t.is_active));
    setFormError(null);
    setEditorOpen(true);
  };

  const handleSaveTable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormError(null);
    const cleanNo = formNo.trim().toUpperCase();
    const cleanArea = formArea.trim();
    const capNum = Number.parseInt(formCapacity, 10);
    if (!cleanNo) {
      setFormError(new Error("Nomor meja wajib diisi."));
      return;
    }
    if (!cleanArea) {
      setFormError(new Error("Area meja wajib diisi."));
      return;
    }
    if (!Number.isInteger(capNum) || capNum < 1 || capNum > 50) {
      setFormError(new Error("Kapasitas meja harus angka bulat antara 1 sampai 50 kursi."));
      return;
    }

    setSaving(true);
    try {
      if (editingTable) {
        await apiFetch(`/tables/${editingTable.id}`, {
          method: "PUT",
          body: {
            table_no: cleanNo,
            area: cleanArea,
            capacity: capNum,
            is_active: formActive,
            ...(editingTable.row_version ? { row_version: editingTable.row_version } : {})
          }
        });
        setSuccess(`Meja ${cleanNo} berhasil diperbarui.`);
      } else {
        await apiFetch("/tables", {
          method: "POST",
          body: {
            table_no: cleanNo,
            area: cleanArea,
            capacity: capNum,
            is_active: formActive
          }
        });
        setSuccess(`Meja baru ${cleanNo} berhasil ditambahkan.`);
      }
      setEditorOpen(false);
      await load();
    } catch (err) {
      setFormError(err);
    } finally {
      setSaving(false);
    }
  };

  const tableStatusBadge = (t: TableItem) => {
    if (!t.is_active) return <StatusBadge status="INACTIVE" customLabel="Nonaktif" />;
    const ao = t.active_order;
    if (!ao) return <StatusBadge status="ACTIVE" customLabel="Kosong" />;
    if (ao.status === "SENT") return <StatusBadge status="SENT" customLabel="Dipesan" />;
    if (ao.status === "IN_PROGRESS") return <StatusBadge status="IN_PROGRESS" customLabel="Sedang Disiapkan" />;
    if (ao.status === "SERVED" && Number(ao.remaining_bill) > 0) {
      return <StatusBadge status="UNPAID" customLabel="Tersaji · Belum Lunas" />;
    }
    if (ao.status === "SERVED") return <StatusBadge status="SERVED" customLabel="Tersaji" />;
    return <StatusBadge status={ao.status} />;
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold m-0">Meja &amp; Tagihan Terbuka</h1>
          <p className="text-sm mt-1 mb-0" style={{ color: "var(--fg-secondary)" }}>
            Satu meja makan di tempat hanya dapat memiliki satu pesanan aktif agar tidak terjadi tagihan ganda.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManageTables && (
            <button id="btn-add-table" type="button" className="btn btn-primary" onClick={openCreateModal}>
              <Plus size={15} aria-hidden="true" /> Tambah Meja
            </button>
          )}
          <button type="button" className="btn btn-secondary" onClick={load}>
            <RefreshCw size={15} aria-hidden="true" /> Segarkan
          </button>
        </div>
      </div>

      <ErrorBanner error={error} onRetry={load} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {loading ? (
        <LoadingState label="Memuat status meja..." />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {tables.map((t) => {
              const ao = t.active_order;
              return (
                <div
                  key={t.id}
                  className="sheet p-4 flex flex-col justify-between gap-3"
                  style={{
                    borderLeft: !t.is_active
                      ? "4px solid var(--border-strong)"
                      : ao
                        ? "4px solid var(--warm)"
                        : "4px solid var(--accent)",
                    opacity: t.is_active ? 1 : 0.72
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-lg font-extrabold truncate">Meja {t.table_no}</div>
                      <div className="text-xs flex items-center gap-1.5 mt-0.5" style={{ color: "var(--fg-muted)" }}>
                        <span className="truncate">{t.area}</span> · <Users size={12} aria-hidden="true" /> {t.capacity}
                      </div>
                    </div>
                    {tableStatusBadge(t)}
                  </div>

                  {ao ? (
                    <div className="space-y-1.5 text-xs pt-2" style={{ borderTop: "1px solid var(--border-hairline)" }}>
                      <div className="flex justify-between">
                        <span>No. Pesanan</span>
                        <span className="mono font-bold">{ao.order_no}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Petugas</span>
                        <span>{ao.opened_by_name}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="inline-flex items-center gap-1">
                          <Clock size={12} aria-hidden="true" /> Lama Tunggu
                        </span>
                        <span className="mono">{elapsedMinutes(ao.opened_at)} menit</span>
                      </div>
                      <div className="flex justify-between font-bold text-sm pt-1">
                        <span>Sisa Tagihan</span>
                        <span className="money" style={{ color: "var(--warm)" }}>
                          {formatRupiah(ao.remaining_bill)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 mt-2">
                        <button
                          type="button"
                          className="btn btn-primary btn-sm flex-1"
                          onClick={() => onOpenOrderInPos(ao.id)}
                        >
                          Buka di Kasir <ArrowRight size={14} aria-hidden="true" />
                        </button>
                        {canManageTables && (
                          <button
                            id={`btn-edit-table-${t.id}`}
                            type="button"
                            className="btn btn-secondary btn-sm"
                            aria-label={`Edit Meja ${t.table_no}`}
                            onClick={() => openEditModal(t)}
                          >
                            <Pencil size={13} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div
                      className="flex items-center justify-between gap-2 text-xs pt-2"
                      style={{ color: "var(--fg-muted)", borderTop: "1px solid var(--border-hairline)" }}
                    >
                      <span>{t.is_active ? "Siap menerima tamu baru" : "Meja dinonaktifkan"}</span>
                      {canManageTables && (
                        <button
                          id={`btn-edit-table-${t.id}`}
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => openEditModal(t)}
                        >
                          <Pencil size={13} aria-hidden="true" /> Edit
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <section className="sheet overflow-hidden">
            <div className="px-4 py-3 font-bold text-sm" style={{ borderBottom: "1px solid var(--border-hairline)" }}>
              Pesanan Selesai Terbaru
            </div>
            <div className="table-wrap">
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>No. Pesanan</th>
                    <th>Meja / Layanan</th>
                    <th>Petugas</th>
                    <th>Status</th>
                    <th className="money">Total Tagihan</th>
                    <th className="money">Dibayar</th>
                  </tr>
                </thead>
                <tbody>
                  {recentClosed.map((o) => (
                    <tr key={o.id}>
                      <td className="mono font-semibold">{o.order_no}</td>
                      <td>{o.table_no ? `Meja ${o.table_no}` : "Bungkus"}</td>
                      <td>{o.opened_by_name}</td>
                      <td><StatusBadge status={o.status} /></td>
                      <td className="money">{formatRupiah(o.billed_total)}</td>
                      <td className="money">{formatRupiah(o.paid_total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      <Modal
        open={editorOpen}
        title={editingTable ? `Edit Meja ${editingTable.table_no}` : "Tambah Meja Baru"}
        onClose={() => !saving && setEditorOpen(false)}
        maxWidth="480px"
      >
        <form onSubmit={handleSaveTable} className="space-y-4" noValidate>
          <ErrorBanner error={formError} onDismiss={() => setFormError(null)} />

          <div>
            <label htmlFor="table-no" className="field-label">Nomor / Kode Meja</label>
            <input
              id="table-no"
              className="field-input"
              value={formNo}
              onChange={(e) => setFormNo(e.target.value)}
              maxLength={24}
              placeholder="Contoh: M01, VIP-1, TERAS-2"
              required
            />
          </div>

          <div>
            <label htmlFor="table-area" className="field-label">Area / Zona</label>
            <input
              id="table-area"
              className="field-input"
              value={formArea}
              onChange={(e) => setFormArea(e.target.value)}
              maxLength={64}
              placeholder="Contoh: Ruang Utama, Teras, Lantai 2"
              required
            />
          </div>

          <div>
            <label htmlFor="table-capacity" className="field-label">Kapasitas Kursi</label>
            <input
              id="table-capacity"
              type="number"
              min={1}
              max={50}
              className="field-input"
              value={formCapacity}
              onChange={(e) => setFormCapacity(e.target.value)}
              required
            />
          </div>

          <div className="sheet-subtle p-3 space-y-1">
            <label htmlFor="table-active" className="flex items-center gap-2.5 text-sm font-semibold cursor-pointer">
              <input
                id="table-active"
                type="checkbox"
                checked={formActive}
                disabled={Boolean(editingTable?.active_order)}
                onChange={(e) => setFormActive(e.target.checked)}
                className="w-4 h-4"
              />
              <span>Meja Aktif (tersedia untuk dipilih di Kasir)</span>
            </label>
            {editingTable?.active_order && (
              <p className="text-xs m-0" style={{ color: "var(--warm)" }}>
                Status aktif terkunci karena meja sedang dipakai pesanan {editingTable.active_order.order_no}.
              </p>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={saving}
              onClick={() => setEditorOpen(false)}
            >
              Batal
            </button>
            <button id="btn-save-table" type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "Menyimpan..." : editingTable ? "Simpan Perubahan" : "Tambah Meja"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
