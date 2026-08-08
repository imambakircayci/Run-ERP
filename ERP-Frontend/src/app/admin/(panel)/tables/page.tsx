'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  CopyPlus,
  Database,
  KeyRound,
  Loader2,
  Lock,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  Table2,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import {
  getAdminCatalog,
  getAdminTableColumns,
  listAdminDocuments,
  getTenants,
  searchAdminLookup,
  updateAdminTableRow,
  insertAdminTableRow,
  deleteAdminTableRow,
  type AdminCatalog,
  type AdminDocumentList,
  type AdminLookups,
  type AdminLookupOption,
  type AdminTableColumn,
  type AdminTableRef,
} from '@/features/admin/services/adminApi';
import { withStepUp } from '@/features/admin/services/stepUp';
import { useAdminStore } from '@/features/admin/store/adminStore';
import type { TenantAdminListItem } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { AdminAvatar, AdminHero, ADMIN_SURFACE, C } from '@/features/admin/adminUi';

const PAGE_SIZE = 50;

/* ── Yardımcılar ─────────────────────────────────────────────────────────── */

function toStr(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
}

function shortId(value: unknown): string {
  const s = String(value ?? '');
  return s.length > 12 ? `${s.slice(0, 8)}…` : s;
}

function fmtDateValue(value: unknown, withTime: boolean): string {
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) return String(value);
  const p = (n: number) => String(n).padStart(2, '0');
  let s = `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`;
  if (withTime) s += ` ${p(d.getHours())}:${p(d.getMinutes())}`;
  return s;
}

type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

function statusTone(value: string): Tone {
  const v = value.toLocaleLowerCase('tr');
  if (/(posted|confirmed|completed|tamamla|onayl|tahsil|closed|kapal|approved|active|aktif|delivered|teslim)/.test(v))
    return 'success';
  if (/(cancel|iptal|karşılıksız|karsiliksiz|protest|reject|red|blocked|blok|error|hata)/.test(v))
    return 'danger';
  if (/(partial|kısmi|kismi|submitted|gönder|released|serbest|ibraz|pending|bekle|hold)/.test(v))
    return 'warning';
  if (/(draft|taslak|open|açık|acik|planned|planlan|new|yeni|portföy|portfoy)/.test(v))
    return 'info';
  return 'neutral';
}

const TONE_STYLES: Record<Tone, { bg: string; fg: string }> = {
  success: { bg: C.successSoft, fg: '#15803d' },
  warning: { bg: C.warningSoft, fg: '#a16207' },
  danger: { bg: C.dangerSoft, fg: '#b91c1c' },
  info: { bg: C.primarySoft, fg: C.primaryStrong },
  neutral: { bg: C.neutralSoft, fg: C.ink3 },
};

function isNumericColumn(c: AdminTableColumn): boolean {
  return (
    !c.ref &&
    !c.primary_key &&
    c.name !== 'status' &&
    !c.name.endsWith('_status') &&
    (c.type === 'Decimal' || c.type === 'int' || c.type === 'float')
  );
}

/** Bir hücrenin panoya/dışa aktarılacak düz metin karşılığı (çözümlenmiş etiket). */
function cellText(
  c: AdminTableColumn,
  value: unknown,
  lookups: AdminLookups,
  valueLabels: AdminLookups,
): string {
  if (value === null || value === undefined) return '';
  if (c.ref) return lookups[c.name]?.[String(value)] ?? String(value);
  const codeLabel = valueLabels[c.name]?.[String(value)];
  if (codeLabel) return codeLabel;
  if (c.type === 'bool') return value === true || value === 'true' ? 'Evet' : 'Hayır';
  if (c.type === 'datetime' || c.type === 'date') {
    return fmtDateValue(value, c.type === 'datetime');
  }
  return String(value);
}

const EMPTY_CATALOG: AdminCatalog = {
  processes: [],
  documents: [],
  orphan_tables: [],
  all_tables: [],
  modules: [],
};

/** Düzenleme modunda eklenmek üzere bekleyen yeni satır. */
type NewRow = {
  tempId: string;
  values: Record<string, string>;
  labels: Record<string, string | null>;
};

/* ── Ana sayfa ───────────────────────────────────────────────────────────── */

export default function AdminTablesPage() {
  const systemKey = useAdminStore((s) => s.token);

  const [tenants, setTenants] = useState<TenantAdminListItem[]>([]);
  const [catalog, setCatalog] = useState<AdminCatalog>(EMPTY_CATALOG);
  const [tenantId, setTenantId] = useState('');

  const [phase, setPhase] = useState<'select' | 'result'>('select');

  const [tableKey, setTableKey] = useState('');
  const [columns, setColumns] = useState<AdminTableColumn[]>([]);
  const [primaryKey, setPrimaryKey] = useState('id');
  const [loadingCols, setLoadingCols] = useState(false);

  const [criteria, setCriteria] = useState<Record<string, string>>({});
  const [output, setOutput] = useState<Record<string, boolean>>({});

  const [runId, setRunId] = useState(0);
  const [list, setList] = useState<AdminDocumentList | null>(null);
  const [loadingList, setLoadingList] = useState(false);
  const [page, setPage] = useState(0);

  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Düzenleme modu.
  const [editMode, setEditMode] = useState(false);
  const [edits, setEdits] = useState<Record<string, Record<string, string>>>({});
  const [editLabels, setEditLabels] = useState<Record<string, Record<string, string | null>>>({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // Seçili satırlar (kopyalama için).
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // Düzenleme modunda bekleyen satır işlemleri.
  const [deleted, setDeleted] = useState<Set<string>>(new Set());
  const [newRows, setNewRows] = useState<NewRow[]>([]);
  const newRowSeq = useRef(0);

  useEffect(() => {
    if (!systemKey) return;
    void Promise.all([getTenants(systemKey), getAdminCatalog(systemKey)])
      .then(([tn, cat]) => {
        setTenants(tn);
        setCatalog(cat);
      })
      .catch((e) => setError(getAxiosErrorMessage(e, 'Başlangıç verileri yüklenemedi.')));
  }, [systemKey]);

  // Tablo değişince düzenleme/sonuç durumunu sıfırla.
  useEffect(() => {
    setEditMode(false);
    setEdits({});
    setEditLabels({});
    setDeleted(new Set());
    setNewRows([]);
  }, [tableKey, runId]);

  // Yeni sorgu / sayfa değişince satır seçimini sıfırla.
  useEffect(() => {
    setSelected(new Set());
  }, [tableKey, runId, page]);

  const loadList = useCallback(async () => {
    if (!systemKey || !tenantId || !tableKey || phase !== 'result') {
      return;
    }
    setLoadingList(true);
    setError('');
    try {
      const res = await listAdminDocuments(systemKey, tenantId, tableKey, {
        filters: criteria,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      });
      setList(res);
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'Tablo verisi yüklenemedi.'));
      setList(null);
    } finally {
      setLoadingList(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [systemKey, tenantId, tableKey, phase, page, runId]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const totalPages = useMemo(
    () => (list ? Math.max(1, Math.ceil(list.total / PAGE_SIZE)) : 1),
    [list],
  );

  const tenantName = tenants.find((t) => t.id === tenantId)?.name ?? '';
  const tableRef = useMemo(
    () => catalog.all_tables.find((t) => t.key === tableKey) ?? null,
    [catalog.all_tables, tableKey],
  );

  const visibleColumns = useMemo(() => {
    const checked = columns.filter((c) => output[c.name]);
    return checked.length ? checked : columns;
  }, [columns, output]);

  const activeCriteriaCount = useMemo(
    () => Object.values(criteria).filter((v) => v.trim()).length,
    [criteria],
  );

  // Değişen hücreler ({pk: {kolon: yeniDeğer}}).
  const changedRows = useMemo(() => {
    const out: Record<string, Record<string, string>> = {};
    if (!list) return out;
    const byPk = new Map(list.rows.map((r) => [String(r[primaryKey]), r]));
    for (const [pk, cols] of Object.entries(edits)) {
      const row = byPk.get(pk);
      if (!row) continue;
      const diff: Record<string, string> = {};
      for (const [col, val] of Object.entries(cols)) {
        if (val !== toStr(row[col])) diff[col] = val;
      }
      if (Object.keys(diff).length) out[pk] = diff;
    }
    return out;
  }, [edits, list, primaryKey]);

  // Silinmek üzere işaretlenmemiş satırların bekleyen güncellemeleri.
  const pendingUpdates = useMemo(() => {
    const out: Record<string, Record<string, string>> = {};
    for (const [pk, cols] of Object.entries(changedRows)) {
      if (!deleted.has(pk)) out[pk] = cols;
    }
    return out;
  }, [changedRows, deleted]);

  const editFieldCount = Object.values(pendingUpdates).reduce(
    (n, cols) => n + Object.keys(cols).length,
    0,
  );
  const newCount = newRows.length;
  const deleteCount = deleted.size;
  const dirty = newCount + deleteCount + editFieldCount > 0;

  async function pickTable(key: string) {
    if (!systemKey) return;
    setTableKey(key);
    setCriteria({});
    setColumns([]);
    setOutput({});
    setList(null);
    setError('');
    setLoadingCols(true);
    try {
      const res = await getAdminTableColumns(systemKey, key);
      setColumns(res.columns);
      setPrimaryKey(res.primary_key);
      const initOutput: Record<string, boolean> = {};
      for (const c of res.columns) initOutput[c.name] = c.primary;
      setOutput(initOutput);
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'Tablo sütunları yüklenemedi.'));
      setTableKey('');
    } finally {
      setLoadingCols(false);
    }
  }

  function execute() {
    if (!tenantId) {
      setError('Önce bir şirket seçin.');
      return;
    }
    if (!tableKey) {
      setError('Önce bir tablo seçin.');
      return;
    }
    setError('');
    setPage(0);
    setPhase('result');
    setRunId((n) => n + 1);
  }

  function setOutputAll(mode: 'primary' | 'all' | 'none') {
    const next: Record<string, boolean> = {};
    for (const c of columns) {
      next[c.name] = mode === 'all' ? true : mode === 'none' ? false : c.primary;
    }
    setOutput(next);
  }

  function setCell(pk: string, col: string, value: string, label?: string | null) {
    setEdits((prev) => ({ ...prev, [pk]: { ...prev[pk], [col]: value } }));
    if (label !== undefined) {
      setEditLabels((prev) => ({ ...prev, [pk]: { ...prev[pk], [col]: label } }));
    }
  }

  function cancelEdit() {
    setEditMode(false);
    setEdits({});
    setEditLabels({});
    setDeleted(new Set());
    setNewRows([]);
  }

  function addBlankRow() {
    newRowSeq.current += 1;
    setNewRows((p) => [...p, { tempId: `new-${newRowSeq.current}`, values: {}, labels: {} }]);
  }

  function duplicateExistingRow(row: Record<string, unknown>) {
    const values: Record<string, string> = {};
    const labels: Record<string, string | null> = {};
    for (const c of columns) {
      if (!c.editable) continue;
      values[c.name] = toStr(row[c.name]);
      if (c.ref) labels[c.name] = list?.lookups?.[c.name]?.[toStr(row[c.name])] ?? null;
    }
    newRowSeq.current += 1;
    setNewRows((p) => [...p, { tempId: `new-${newRowSeq.current}`, values, labels }]);
  }

  function duplicateNewRow(nr: NewRow) {
    newRowSeq.current += 1;
    setNewRows((p) => [
      ...p,
      { tempId: `new-${newRowSeq.current}`, values: { ...nr.values }, labels: { ...nr.labels } },
    ]);
  }

  function removeNewRow(tempId: string) {
    setNewRows((p) => p.filter((r) => r.tempId !== tempId));
  }

  function newCellChange(tempId: string, col: string, value: string, label?: string | null) {
    setNewRows((p) =>
      p.map((r) =>
        r.tempId === tempId
          ? {
              ...r,
              values: { ...r.values, [col]: value },
              labels: label !== undefined ? { ...r.labels, [col]: label } : r.labels,
            }
          : r,
      ),
    );
  }

  function toggleDelete(pk: string) {
    setDeleted((prev) => {
      const next = new Set(prev);
      if (next.has(pk)) next.delete(pk);
      else next.add(pk);
      return next;
    });
  }

  async function doSave() {
    if (!systemKey) return;
    setSaving(true);
    setError('');
    const errors: string[] = [];
    let inserted = 0;
    let removed = 0;

    // 1. Yeni kayıtlar
    for (const nr of newRows) {
      const payload: Record<string, unknown> = {};
      for (const c of columns) {
        if (!c.editable) continue;
        const v = nr.values[c.name];
        if (v !== undefined && v !== '') payload[c.name] = v;
      }
      try {
        await withStepUp(() => insertAdminTableRow(systemKey, tenantId, tableKey, payload), 'Tabloya kayıt ekleme');
        inserted += 1;
      } catch (e) {
        errors.push(getAxiosErrorMessage(e, 'Yeni kayıt eklenemedi.'));
      }
    }

    // 2. Güncellemeler
    for (const [pk, diff] of Object.entries(pendingUpdates)) {
      const payload: Record<string, unknown> = {};
      for (const [col, val] of Object.entries(diff)) payload[col] = val === '' ? null : val;
      try {
        await withStepUp(() => updateAdminTableRow(systemKey, tenantId, tableKey, pk, payload), 'Tablo kaydı güncelleme');
      } catch (e) {
        errors.push(getAxiosErrorMessage(e, `Kayıt ${shortId(pk)} güncellenemedi.`));
      }
    }

    // 3. Silmeler
    for (const pk of deleted) {
      try {
        await withStepUp(() => deleteAdminTableRow(systemKey, tenantId, tableKey, pk), 'Tablo kaydı silme');
        removed += 1;
      } catch (e) {
        errors.push(getAxiosErrorMessage(e, `Kayıt ${shortId(pk)} silinemedi.`));
      }
    }

    setSaving(false);
    setConfirmOpen(false);
    if (errors.length) {
      setError(errors.join(' · '));
    } else {
      const parts: string[] = [];
      if (inserted) parts.push(`${inserted} kayıt eklendi`);
      if (editFieldCount) parts.push(`${editFieldCount} alan güncellendi`);
      if (removed) parts.push(`${removed} kayıt silindi`);
      setSuccess(parts.join(' · ') || 'Kaydedildi.');
      window.setTimeout(() => setSuccess(''), 4000);
    }
    setEditMode(false);
    setEdits({});
    setEditLabels({});
    setDeleted(new Set());
    setNewRows([]);
    await loadList();
  }

  const resultRows = list?.rows ?? [];
  const allSelected =
    resultRows.length > 0 && resultRows.every((r) => selected.has(String(r[primaryKey])));

  function toggleRow(pk: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(pk)) next.delete(pk);
      else next.add(pk);
      return next;
    });
  }

  function toggleAll() {
    setSelected((prev) => {
      if (resultRows.length && resultRows.every((r) => prev.has(String(r[primaryKey])))) {
        return new Set();
      }
      return new Set(resultRows.map((r) => String(r[primaryKey])));
    });
  }

  async function copyText(text: string, okMessage: string) {
    try {
      await navigator.clipboard.writeText(text);
      setSuccess(okMessage);
      window.setTimeout(() => setSuccess(''), 2500);
    } catch {
      setError('Kopyalama başarısız oldu — tarayıcı pano izni gerekebilir.');
    }
  }

  function copyCell(text: string) {
    void copyText(text, 'Hücre değeri panoya kopyalandı.');
  }

  function copyRows() {
    const target = selected.size
      ? resultRows.filter((r) => selected.has(String(r[primaryKey])))
      : resultRows;
    if (!target.length) return;
    const lk = list?.lookups ?? {};
    const vl = list?.value_labels ?? {};
    const clean = (s: string) => s.replace(/[\t\r\n]+/g, ' ');
    const header = visibleColumns.map((c) => clean(c.label)).join('\t');
    const body = target.map((r) =>
      visibleColumns.map((c) => clean(cellText(c, r[c.name], lk, vl))).join('\t'),
    );
    void copyText(
      [header, ...body].join('\n'),
      `${target.length} satır panoya kopyalandı (Excel'e yapıştırılabilir).`,
    );
  }

  return (
    <div className="mx-auto max-w-[1600px] space-y-3">
      <AdminHero
        eyebrow="Sistem Yönetimi · Veri Tabanı Aracı"
        title="Tablo Görüntüleyici"
        description="Bir tablo seçin, seçim kriterlerini girin ve ‘Çalıştır’a basın. Sonuç ızgarasında ‘Düzenle’ ile hücreler doğrudan düzenlenip topluca kaydedilir."
      />

      <div
        className="flex items-stretch gap-0 overflow-hidden rounded-[12px] text-[12.5px]"
        style={{ background: C.warningSoft, color: '#92400e', border: '1px solid #fadfa3' }}
      >
        <span className="shrink-0" style={{ width: 3, background: C.warning }} aria-hidden />
        <span className="flex items-start gap-2.5 px-3.5 py-3">
          <span
            className="mt-px grid h-6 w-6 shrink-0 place-items-center rounded-lg"
            style={{ background: '#fae6b8', color: '#b45309' }}
          >
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
          </span>
          <span className="leading-relaxed">
            Bu ekrandaki düzenlemeler <b>canlı müşteri verisini</b> değiştirir ve bağlı bakiye/özet
            hesaplarını otomatik yeniden hesaplamaz. Yalnızca destek amacıyla, ne yaptığınızdan emin
            olarak kullanın.
          </span>
        </span>
      </div>

      {error ? (
        <div
          className="rounded-[12px] px-4 py-3 text-[13px]"
          style={{ background: C.dangerSoft, color: '#b91c1c', border: `1px solid ${C.borderSoft}` }}
        >
          {error}
        </div>
      ) : null}
      {success ? (
        <div
          className="rounded-[12px] px-4 py-3 text-[13px]"
          style={{ background: C.successSoft, color: '#15803d', border: `1px solid ${C.borderSoft}` }}
        >
          {success}
        </div>
      ) : null}

      {phase === 'select' ? (
        <SelectionScreen
          tenants={tenants}
          tenantId={tenantId}
          onTenantChange={setTenantId}
          tables={catalog.all_tables}
          tableKey={tableKey}
          tableLabel={tableRef?.label ?? ''}
          onPickTable={(k) => void pickTable(k)}
          loadingCols={loadingCols}
          columns={columns}
          criteria={criteria}
          onCriteriaChange={setCriteria}
          output={output}
          onToggleOutput={(name) => setOutput((p) => ({ ...p, [name]: !p[name] }))}
          onOutputAll={setOutputAll}
          activeCriteriaCount={activeCriteriaCount}
          canRun={Boolean(tenantId && tableKey && columns.length)}
          onRun={execute}
        />
      ) : (
        <div className="overflow-hidden rounded-[16px]" style={ADMIN_SURFACE}>
          {/* Üst bar */}
          <div
            className="flex flex-wrap items-center gap-3 px-3.5 py-3"
            style={{ borderBottom: `1px solid ${C.borderSoft}`, background: 'rgba(248,251,255,0.55)' }}
          >
            <button
              type="button"
              onClick={() => setPhase('select')}
              disabled={editMode}
              title={editMode ? 'Önce kaydedin veya iptal edin.' : 'Seçim ekranına dön'}
              className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border bg-white px-3 text-[12.5px] font-semibold transition disabled:opacity-40"
              style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink2 }}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
              Seçim ekranı
            </button>
            <span
              className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px]"
              style={{ background: C.primarySoft, color: C.primary }}
            >
              <Table2 className="h-4 w-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <div className="truncate text-[13.5px] font-semibold leading-tight" style={{ color: C.ink }}>
                {list?.document.label ?? tableRef?.label ?? tableKey}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]" style={{ color: C.ink4 }}>
                <span>{tenantName}</span>
                <span aria-hidden>·</span>
                <span
                  className="rounded-full px-1.5 py-px text-[10.5px] font-semibold"
                  style={{ background: C.neutralSoft, color: C.ink3 }}
                >
                  {list ? `${list.total} kayıt` : '…'}
                </span>
                <span
                  className="rounded-full px-1.5 py-px text-[10.5px] font-semibold"
                  style={{ background: C.neutralSoft, color: C.ink3 }}
                >
                  {visibleColumns.length} / {columns.length} sütun
                </span>
                {activeCriteriaCount ? (
                  <span
                    className="rounded-full px-1.5 py-px text-[10.5px] font-semibold"
                    style={{ background: C.primarySoft, color: C.primaryStrong }}
                  >
                    {activeCriteriaCount} filtre
                  </span>
                ) : null}
                <span
                  className="rounded-[5px] px-1.5 py-px font-mono text-[10px]"
                  style={{ background: C.neutralSoft, color: C.ink3 }}
                >
                  {tableKey}
                </span>
              </div>
            </div>

            <div className="ml-auto flex flex-wrap items-center gap-2">
              {editMode ? (
                <>
                  <button
                    type="button"
                    onClick={addBlankRow}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border bg-white px-3 text-[12px] font-semibold transition hover:bg-[#eefcf3]"
                    style={{ borderColor: 'rgba(22,163,74,0.35)', color: '#15803d' }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Yeni satır
                  </button>
                  <span
                    className="inline-flex h-9 items-center gap-1.5 rounded-[10px] px-2.5 text-[11.5px] font-semibold"
                    style={{ background: C.primarySoft, color: C.primaryStrong }}
                  >
                    <span style={{ width: 6, height: 6, borderRadius: 999, background: C.primary }} />
                    {dirty
                      ? [
                          newCount ? `${newCount} yeni` : '',
                          editFieldCount ? `${editFieldCount} alan` : '',
                          deleteCount ? `${deleteCount} silinecek` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')
                      : 'Satır ekleyin, düzenleyin veya silin'}
                  </span>
                  <button
                    type="button"
                    onClick={cancelEdit}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border bg-white px-3 text-[12px] font-semibold transition"
                    style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink2 }}
                  >
                    <X className="h-3.5 w-3.5" />
                    İptal
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmOpen(true)}
                    disabled={!dirty}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[10px] px-4 text-[12.5px] font-semibold text-white transition hover:brightness-105 disabled:opacity-40"
                    style={{
                      background: 'linear-gradient(135deg,#0066cc,#00a8e8)',
                      boxShadow: dirty ? '0 6px 16px rgba(0,102,204,0.28)' : 'none',
                    }}
                  >
                    <Save className="h-3.5 w-3.5" />
                    Kaydet
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={copyRows}
                    disabled={loadingList || resultRows.length === 0}
                    title={
                      selected.size
                        ? `${selected.size} seçili satırı kopyala`
                        : 'Tüm sonucu kopyala'
                    }
                    className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border bg-white px-3 text-[12px] font-semibold transition hover:bg-[#eef5ff] disabled:opacity-50"
                    style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink2 }}
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Kopyala{selected.size ? ` (${selected.size})` : ''}
                  </button>
                  <button
                    type="button"
                    onClick={() => void loadList()}
                    disabled={loadingList}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border bg-white px-3 text-[12px] font-semibold transition disabled:opacity-50"
                    style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink2 }}
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? 'animate-spin' : ''}`} />
                    Yenile
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditMode(true)}
                    disabled={loadingList || !list}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[10px] px-4 text-[12.5px] font-semibold text-white transition hover:brightness-105 disabled:opacity-40"
                    style={{
                      background: 'linear-gradient(135deg,#0066cc,#00a8e8)',
                      boxShadow: '0 6px 16px rgba(0,102,204,0.26)',
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Düzenle
                  </button>
                </>
              )}
            </div>
          </div>

          {editMode ? (
            <div
              className="flex items-center gap-2 px-3.5 py-2 text-[11.5px]"
              style={{ borderBottom: `1px solid ${C.borderSoft}`, background: C.primarySoft, color: C.primaryStrong }}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden />
              Düzenleme modu — hücreleri düzenleyin, satır sonundaki düğmelerle çoğaltın/silin,
              ‘Yeni satır’ ekleyin. Hiçbiri ‘Kaydet’e basana kadar yazılmaz.
            </div>
          ) : null}

          <Se16Grid
            columns={visibleColumns}
            rows={list?.rows ?? []}
            primaryKey={primaryKey}
            lookups={list?.lookups ?? {}}
            valueLabels={list?.value_labels ?? {}}
            loading={loadingList}
            editMode={editMode}
            edits={edits}
            editLabels={editLabels}
            onCellChange={setCell}
            systemKey={systemKey ?? ''}
            tenantId={tenantId}
            selected={selected}
            allSelected={allSelected}
            onToggleRow={toggleRow}
            onToggleAll={toggleAll}
            onCopyCell={copyCell}
            newRows={newRows}
            deleted={deleted}
            onNewCellChange={newCellChange}
            onDuplicateExisting={duplicateExistingRow}
            onDuplicateNew={duplicateNewRow}
            onToggleDelete={toggleDelete}
            onRemoveNew={removeNewRow}
          />

          <div
            className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-2.5 text-[12px]"
            style={{ borderTop: `1px solid ${C.borderSoft}`, background: 'rgba(248,251,255,0.6)', color: C.ink3 }}
          >
            <span className="font-semibold" style={{ color: C.ink2 }}>
              {list && list.total > 0
                ? `${page * PAGE_SIZE + 1}–${Math.min((page + 1) * PAGE_SIZE, list.total)} / ${list.total}`
                : '0 kayıt'}
            </span>
            <div className="ml-auto flex items-center gap-1.5">
              <button
                type="button"
                className="inline-flex h-8 w-8 items-center justify-center rounded-[9px] border bg-white transition hover:bg-[#eef5ff] disabled:opacity-35 disabled:hover:bg-white"
                style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink2 }}
                disabled={page <= 0 || loadingList || editMode}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                aria-label="Önceki sayfa"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span
                className="inline-flex h-8 items-center rounded-[8px] px-2.5 font-mono text-[11.5px] font-semibold"
                style={{ background: '#fff', border: '1px solid rgba(15,45,98,0.14)', color: C.ink2 }}
              >
                {page + 1} / {totalPages}
              </span>
              <button
                type="button"
                className="inline-flex h-8 w-8 items-center justify-center rounded-[9px] border bg-white transition hover:bg-[#eef5ff] disabled:opacity-35 disabled:hover:bg-white"
                style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink2 }}
                disabled={page >= totalPages - 1 || loadingList || editMode}
                onClick={() => setPage((p) => p + 1)}
                aria-label="Sonraki sayfa"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Değişiklikler kaydedilsin mi?"
        description={`${tenantName} şirketinin "${
          list?.document.label ?? tableKey
        }" tablosunda ${[
          newCount ? `${newCount} yeni kayıt eklenecek` : '',
          editFieldCount ? `${editFieldCount} alan güncellenecek` : '',
          deleteCount ? `${deleteCount} kayıt silinecek` : '',
        ]
          .filter(Boolean)
          .join(', ')}. Bu işlem doğrudan canlı veritabanına yazılır ve geri alınamaz.`}
        confirmLabel="Evet, kaydet"
        cancelLabel="Vazgeç"
        tone="danger"
        loading={saving}
        onConfirm={() => void doSave()}
        onClose={() => setConfirmOpen(false)}
      />
    </div>
  );
}

/* ── Seçim ekranı ────────────────────────────────────────────────────────── */

function SelectionScreen({
  tenants,
  tenantId,
  onTenantChange,
  tables,
  tableKey,
  tableLabel,
  onPickTable,
  loadingCols,
  columns,
  criteria,
  onCriteriaChange,
  output,
  onToggleOutput,
  onOutputAll,
  activeCriteriaCount,
  canRun,
  onRun,
}: {
  tenants: TenantAdminListItem[];
  tenantId: string;
  onTenantChange: (id: string) => void;
  tables: AdminTableRef[];
  tableKey: string;
  tableLabel: string;
  onPickTable: (key: string) => void;
  loadingCols: boolean;
  columns: AdminTableColumn[];
  criteria: Record<string, string>;
  onCriteriaChange: (next: Record<string, string>) => void;
  output: Record<string, boolean>;
  onToggleOutput: (name: string) => void;
  onOutputAll: (mode: 'primary' | 'all' | 'none') => void;
  activeCriteriaCount: number;
  canRun: boolean;
  onRun: () => void;
}) {
  const outputCount = columns.filter((c) => output[c.name]).length;

  return (
    <div className="overflow-hidden rounded-[16px]" style={ADMIN_SURFACE}>
      <div
        className="flex items-center gap-3 px-5 py-4"
        style={{
          borderBottom: `1px solid ${C.borderSoft}`,
          background: 'linear-gradient(180deg,rgba(232,244,255,0.7),rgba(248,251,255,0.25))',
        }}
      >
        <span
          className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px]"
          style={{
            background: 'linear-gradient(135deg,#0066cc,#00a8e8)',
            color: '#fff',
            boxShadow: '0 8px 18px rgba(0,102,204,0.30)',
          }}
        >
          <Database className="h-[18px] w-[18px]" aria-hidden />
        </span>
        <div className="min-w-0">
          <div className="text-[14px] font-semibold leading-tight" style={{ color: C.ink }}>
            Genel Tablo Görüntüleme
          </div>
          <div className="mt-0.5 text-[11.5px]" style={{ color: C.ink4 }}>
            Şirket ve tablo seçin · seçim kriterlerini girin · çalıştırın
          </div>
        </div>
      </div>

      {/* Tablo + şirket */}
      <div className="grid gap-5 px-5 py-5 sm:grid-cols-2">
        <div>
          <label className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.05em]" style={{ color: C.ink3 }}>
            <Building2 className="h-3.5 w-3.5" aria-hidden />
            Şirket
          </label>
          <CompanySearchHelp tenants={tenants} value={tenantId} onChange={onTenantChange} />
        </div>
        <div>
          <label className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.05em]" style={{ color: C.ink3 }}>
            <Table2 className="h-3.5 w-3.5" aria-hidden />
            Tablo
          </label>
          <TableSearchHelp
            tables={tables}
            valueKey={tableKey}
            valueLabel={tableLabel}
            onPick={onPickTable}
          />
        </div>
      </div>

      {/* Seçim kriterleri */}
      {loadingCols ? (
        <div className="flex items-center justify-center gap-2 py-16" style={{ color: C.ink3 }}>
          <Loader2 className="h-5 w-5 animate-spin" style={{ color: C.primary }} />
          Tablo alanları yükleniyor…
        </div>
      ) : columns.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-16 text-center">
          <span
            className="grid h-12 w-12 place-items-center rounded-2xl"
            style={{ background: C.neutralSoft, color: C.ink4 }}
          >
            <Table2 className="h-5 w-5" aria-hidden />
          </span>
          <div className="text-[13px]" style={{ color: C.ink3 }}>
            Seçim kriterlerini görmek için yukarıdan bir tablo seçin.
          </div>
        </div>
      ) : (
        <>
          <div
            className="flex flex-wrap items-center gap-2 px-4 py-2.5"
            style={{ borderTop: `1px solid ${C.borderSoft}`, borderBottom: `1px solid ${C.borderSoft}`, background: 'rgba(248,251,255,0.4)' }}
          >
            <span className="text-[11px] font-bold uppercase tracking-[0.05em]" style={{ color: C.ink3 }}>
              Seçim kriterleri
            </span>
            <span className="text-[11px]" style={{ color: C.ink4 }}>
              {activeCriteriaCount} alanda filtre · {outputCount} sütun çıktıda
            </span>
            <span className="ml-auto flex items-center gap-1">
              <span className="mr-1 text-[10.5px] font-semibold uppercase" style={{ color: C.ink4 }}>
                Çıktı:
              </span>
              {(['primary', 'all', 'none'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onOutputAll(m)}
                  className="inline-flex h-7 items-center rounded-[8px] border px-2.5 text-[11px] font-semibold transition"
                  style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink2, background: '#fff' }}
                >
                  {m === 'primary' ? 'Önemli' : m === 'all' ? 'Tümü' : 'Hiçbiri'}
                </button>
              ))}
            </span>
          </div>

          <div style={{ overflow: 'auto', maxHeight: '46vh' }}>
            <table style={{ borderCollapse: 'separate', borderSpacing: 0, width: '100%', fontSize: 12.5 }}>
              <thead>
                <tr>
                  {['Çıktı', 'Alan', 'Seçim değeri'].map((h, i) => (
                    <th
                      key={h}
                      style={{
                        position: 'sticky',
                        top: 0,
                        zIndex: 2,
                        padding: '8px 14px',
                        textAlign: i === 0 ? 'center' : 'left',
                        background: 'linear-gradient(180deg,#f6f9ff,#e8f1fd)',
                        borderBottom: `1px solid ${C.borderSoft}`,
                        whiteSpace: 'nowrap',
                        width: i === 0 ? 64 : i === 1 ? '40%' : undefined,
                      }}
                    >
                      <span
                        className="text-[10.5px] font-bold uppercase tracking-[0.055em]"
                        style={{ color: C.ink3 }}
                      >
                        {h}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {columns.map((c, i) => {
                  const val = criteria[c.name] ?? '';
                  const filled = val.trim().length > 0;
                  return (
                    <tr
                      key={c.name}
                      className="transition-colors hover:bg-[#eef5ff]"
                      style={{
                        background: filled
                          ? 'rgba(0,102,204,0.06)'
                          : i % 2
                            ? 'rgba(248,251,255,0.5)'
                            : '#fff',
                      }}
                    >
                      <td
                        style={{
                          padding: '8px 14px',
                          textAlign: 'center',
                          borderBottom: `1px solid ${C.borderSoft}`,
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(output[c.name])}
                          onChange={() => onToggleOutput(c.name)}
                          style={{ width: 15, height: 15, accentColor: C.primary, cursor: 'pointer' }}
                          aria-label={`${c.label} sütununu çıktıya ekle`}
                        />
                      </td>
                      <td style={{ padding: '8px 14px', borderBottom: `1px solid ${C.borderSoft}` }}>
                        <span className="flex flex-wrap items-baseline gap-x-1.5">
                          <span className="font-semibold" style={{ color: C.ink }}>
                            {c.label}
                          </span>
                          <span className="font-mono text-[10px]" style={{ color: C.ink4 }}>
                            {c.name}
                          </span>
                          {!c.editable ? (
                            <Lock className="h-2.5 w-2.5" style={{ color: C.ink4 }} aria-hidden />
                          ) : null}
                        </span>
                      </td>
                      <td style={{ padding: '6px 14px', borderBottom: `1px solid ${C.borderSoft}` }}>
                        <input
                          value={val}
                          onChange={(e) => onCriteriaChange({ ...criteria, [c.name]: e.target.value })}
                          placeholder={c.type === 'str' ? 'içeren değer…' : 'değer…'}
                          className="h-9 w-full max-w-[340px] rounded-[9px] border bg-white px-2.5 text-[12.5px] outline-none transition focus:border-[#0066cc] focus:ring-2 focus:ring-[#0066cc]/12"
                          style={{
                            borderColor: val.trim() ? C.primary : 'rgba(15,45,98,0.14)',
                            background: val.trim() ? C.primarySoft : '#fff',
                            color: C.ink2,
                          }}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div
            className="flex flex-wrap items-center gap-3 px-4 py-3"
            style={{ borderTop: `1px solid ${C.borderSoft}`, background: 'rgba(248,251,255,0.5)' }}
          >
            {activeCriteriaCount ? (
              <button
                type="button"
                onClick={() => onCriteriaChange({})}
                className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border bg-white px-3 text-[12px] font-semibold transition"
                style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink3 }}
              >
                <X className="h-3.5 w-3.5" />
                Kriterleri temizle
              </button>
            ) : null}
            <span className="text-[11.5px]" style={{ color: C.ink4 }}>
              Metin alanları kısmi (içeren), diğer alanlar tam eşleşme uygular.
            </span>
            <button
              type="button"
              onClick={onRun}
              disabled={!canRun}
              className="ml-auto inline-flex h-11 items-center gap-2 rounded-[12px] px-7 text-[13px] font-bold text-white transition hover:brightness-105 disabled:opacity-40"
              style={{
                background: 'linear-gradient(135deg,#0066cc,#00a8e8)',
                boxShadow: '0 10px 26px rgba(0,102,204,0.34)',
              }}
            >
              <Play className="h-4 w-4" aria-hidden />
              Çalıştır
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/* ── Tablo arama yardımı (F4 benzeri diyalog) ────────────────────────────── */

function TableSearchHelp({
  tables,
  valueKey,
  valueLabel,
  onPick,
}: {
  tables: AdminTableRef[];
  valueKey: string;
  valueLabel: string;
  onPick: (key: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');

  const filtered = useMemo(() => {
    const term = q.trim().toLocaleLowerCase('tr');
    if (!term) return tables;
    return tables.filter(
      (t) =>
        t.label.toLocaleLowerCase('tr').includes(term) ||
        t.key.toLowerCase().includes(term) ||
        t.module.toLocaleLowerCase('tr').includes(term),
    );
  }, [tables, q]);

  function pick(key: string) {
    onPick(key);
    setOpen(false);
    setQ('');
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-11 w-full items-center gap-2.5 rounded-[12px] border bg-white px-3.5 text-left text-[13px] font-medium transition hover:border-[#0066cc] hover:shadow-[0_4px_12px_rgba(0,102,204,0.08)]"
        style={{ borderColor: valueKey ? C.primary : 'rgba(15,45,98,0.14)', color: valueLabel ? C.ink : C.ink4 }}
      >
        <Table2 className="h-3.5 w-3.5 shrink-0" style={{ color: C.ink4 }} aria-hidden />
        <span className="flex-1 truncate">{valueLabel || 'Tablo seçin…'}</span>
        {valueKey ? (
          <span className="font-mono text-[10px]" style={{ color: C.ink4 }}>
            {valueKey}
          </span>
        ) : null}
        <Search className="h-3.5 w-3.5 shrink-0" style={{ color: C.ink3 }} aria-hidden />
      </button>

      {open ? (
        <div
          className="fixed inset-0 z-[70] flex items-start justify-center bg-slate-950/45 p-4 pt-[8vh] backdrop-blur-sm"
          onClick={() => setOpen(false)}
        >
          <div
            className="flex max-h-[80vh] w-full max-w-3xl flex-col overflow-hidden rounded-[16px] bg-white shadow-[0_30px_80px_rgba(8,31,72,0.35)]"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div
              className="flex items-center gap-3 px-4 py-3"
              style={{ borderBottom: `1px solid ${C.borderSoft}`, background: 'rgba(248,251,255,.6)' }}
            >
              <span
                className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px]"
                style={{ background: 'linear-gradient(135deg,#0066cc,#00a8e8)', color: '#fff' }}
              >
                <Table2 className="h-4 w-4" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-semibold" style={{ color: C.ink }}>
                  Tablo arama yardımı
                </div>
                <div className="text-[11px]" style={{ color: C.ink4 }}>
                  Görüntülemek istediğiniz tabloyu seçin.
                </div>
              </div>
              <span
                className="rounded-full px-2 py-px text-[10.5px] font-semibold"
                style={{ background: C.neutralSoft, color: C.ink3 }}
              >
                {filtered.length} tablo
              </span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="grid h-7 w-7 shrink-0 place-items-center rounded-md"
                style={{ color: C.ink3, background: C.neutralSoft }}
                aria-label="Kapat"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-3" style={{ borderBottom: `1px solid ${C.borderSoft}` }}>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                  style={{ color: C.ink4 }}
                  aria-hidden
                />
                <input
                  autoFocus
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Tablo adı, teknik anahtar veya modül ara…"
                  className="h-10 w-full rounded-[11px] border bg-white pl-9 pr-3 text-[13px] outline-none transition focus:border-[#0066cc] focus:ring-2 focus:ring-[#0066cc]/12"
                  style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink2 }}
                />
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
              <table style={{ borderCollapse: 'separate', borderSpacing: 0, width: '100%', fontSize: 12.5 }}>
                <thead>
                  <tr>
                    {['Açıklama', 'Teknik tablo adı', 'Modül'].map((h, i) => (
                      <th
                        key={h}
                        style={{
                          position: 'sticky',
                          top: 0,
                          zIndex: 2,
                          padding: '8px 16px',
                          textAlign: 'left',
                          background: 'linear-gradient(180deg,#f6f9ff,#e8f1fd)',
                          borderBottom: `1px solid ${C.borderSoft}`,
                          whiteSpace: 'nowrap',
                          width: i === 2 ? 130 : undefined,
                        }}
                      >
                        <span
                          className="text-[10.5px] font-bold uppercase tracking-[0.055em]"
                          style={{ color: C.ink3 }}
                        >
                          {h}
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filtered.length === 0 ? (
                    <tr>
                      <td colSpan={3}>
                        <div className="py-14 text-center text-[13px]" style={{ color: C.ink4 }}>
                          Eşleşen tablo bulunamadı.
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filtered.map((t, i) => {
                      const active = t.key === valueKey;
                      return (
                        <tr
                          key={t.key}
                          onClick={() => pick(t.key)}
                          className="cursor-pointer transition-colors hover:bg-[#eef5ff]"
                          style={{
                            background: active
                              ? C.primarySoft
                              : i % 2
                                ? 'rgba(248,251,255,0.5)'
                                : '#fff',
                          }}
                        >
                          <td style={{ padding: '9px 16px', borderBottom: `1px solid ${C.borderSoft}` }}>
                            <span className="inline-flex items-center gap-2">
                              <Table2
                                className="h-3.5 w-3.5 shrink-0"
                                style={{ color: active ? C.primary : C.ink4 }}
                                aria-hidden
                              />
                              <span
                                className="font-semibold"
                                style={{ color: active ? C.primaryStrong : C.ink }}
                              >
                                {t.label}
                              </span>
                            </span>
                          </td>
                          <td style={{ padding: '9px 16px', borderBottom: `1px solid ${C.borderSoft}` }}>
                            <span className="font-mono text-[11.5px]" style={{ color: C.ink3 }}>
                              {t.key}
                            </span>
                          </td>
                          <td style={{ padding: '9px 16px', borderBottom: `1px solid ${C.borderSoft}` }}>
                            <span
                              className="rounded-full px-2 py-[2px] text-[11px] font-semibold"
                              style={{ background: C.neutralSoft, color: C.ink3 }}
                            >
                              {t.module}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

/* ── Hücre değeri (salt-okunur görünüm) ──────────────────────────────────── */

function CellValue({
  column,
  value,
  lookups,
  valueLabels,
}: {
  column: AdminTableColumn;
  value: unknown;
  lookups: AdminLookups;
  valueLabels: AdminLookups;
}) {
  if (value === null || value === undefined || value === '') {
    return <span style={{ color: C.ink4 }}>—</span>;
  }
  if (column.ref) {
    const label = lookups[column.name]?.[String(value)];
    return (
      <span title={String(value)}>
        <span style={{ color: label ? C.ink : C.ink3 }}>{label ?? shortId(value)}</span>
      </span>
    );
  }
  const codeLabel = valueLabels[column.name]?.[String(value)];
  if (codeLabel) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <span className="font-mono text-[11px]" style={{ color: C.ink3 }}>
          {String(value)}
        </span>
        <span style={{ color: C.ink }}>{codeLabel}</span>
      </span>
    );
  }
  if (column.name === 'status' || column.name.endsWith('_status')) {
    const tone = statusTone(String(value));
    const st = TONE_STYLES[tone];
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-full px-2 py-[2px] text-[11px] font-semibold"
        style={{ background: st.bg, color: st.fg }}
      >
        <span style={{ width: 5, height: 5, borderRadius: 999, background: st.fg }} />
        {String(value)}
      </span>
    );
  }
  if (column.type === 'bool') {
    const v = value === true || value === 'true';
    return (
      <span
        className="rounded-full px-2 py-[2px] text-[11px] font-semibold"
        style={v ? { background: C.successSoft, color: '#15803d' } : { background: C.neutralSoft, color: C.ink3 }}
      >
        {v ? 'Evet' : 'Hayır'}
      </span>
    );
  }
  if (column.type === 'datetime' || column.type === 'date') {
    return <span style={{ color: C.ink2 }}>{fmtDateValue(value, column.type === 'datetime')}</span>;
  }
  if (column.primary_key) {
    return (
      <span
        className="font-mono text-[11.5px] font-semibold"
        style={{ color: '#b45309' }}
        title={`${String(value)} · birincil anahtar`}
      >
        {shortId(value)}
      </span>
    );
  }
  if (column.type === 'Decimal' || column.type === 'int' || column.type === 'float') {
    return <span className="font-mono tabular-nums" style={{ color: C.ink }}>{String(value)}</span>;
  }
  return <span style={{ color: C.ink2 }}>{String(value)}</span>;
}

/* ── Hücre düzenleyici (düzenleme modu) ──────────────────────────────────── */

function CellEditor({
  column,
  value,
  fkLabel,
  changed,
  systemKey,
  tenantId,
  onChange,
}: {
  column: AdminTableColumn;
  value: string;
  fkLabel: string | null;
  changed: boolean;
  systemKey: string;
  tenantId: string;
  onChange: (value: string, label?: string | null) => void;
}) {
  const accent = changed ? C.primary : 'rgba(15,45,98,0.18)';
  const bg = changed ? C.primarySoft : '#fff';

  if (column.ref) {
    return (
      <LookupPicker
        systemKey={systemKey}
        tenantId={tenantId}
        refTable={column.ref}
        valueId={value}
        valueLabel={fkLabel}
        changed={changed}
        onChange={(id, label) => onChange(id, label)}
      />
    );
  }
  if (column.type === 'bool') {
    return (
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 w-full rounded-[7px] border px-2 text-[12px] outline-none transition"
        style={{ borderColor: accent, background: bg, color: C.ink2 }}
      >
        <option value="">(boş)</option>
        <option value="true">Evet</option>
        <option value="false">Hayır</option>
      </select>
    );
  }
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={column.nullable ? '(boş)' : ''}
      className="h-8 w-full rounded-[7px] border px-2 font-mono text-[11.5px] outline-none transition focus:border-[#0066cc]"
      style={{ borderColor: accent, background: bg, color: C.ink2, minWidth: 120 }}
    />
  );
}

/* ── Satır işlem düğmesi ─────────────────────────────────────────────────── */

function RowActionButton({
  icon,
  title,
  tone,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  tone: 'neutral' | 'danger' | 'success';
  onClick: () => void;
}) {
  const color = tone === 'danger' ? '#dc2626' : tone === 'success' ? '#15803d' : C.ink3;
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      className="grid h-[22px] w-[22px] shrink-0 place-items-center rounded-[6px] border bg-white transition hover:brightness-95"
      style={{ borderColor: 'rgba(15,45,98,0.16)', color }}
    >
      {icon}
    </button>
  );
}

/* ── ALV ızgarası ────────────────────────────────────────────────────────── */

function Se16Grid({
  columns,
  rows,
  primaryKey,
  lookups,
  valueLabels,
  loading,
  editMode,
  edits,
  editLabels,
  onCellChange,
  systemKey,
  tenantId,
  selected,
  allSelected,
  onToggleRow,
  onToggleAll,
  onCopyCell,
  newRows,
  deleted,
  onNewCellChange,
  onDuplicateExisting,
  onDuplicateNew,
  onToggleDelete,
  onRemoveNew,
}: {
  columns: AdminTableColumn[];
  rows: Record<string, unknown>[];
  primaryKey: string;
  lookups: AdminLookups;
  valueLabels: AdminLookups;
  loading: boolean;
  editMode: boolean;
  edits: Record<string, Record<string, string>>;
  editLabels: Record<string, Record<string, string | null>>;
  onCellChange: (pk: string, col: string, value: string, label?: string | null) => void;
  systemKey: string;
  tenantId: string;
  selected: Set<string>;
  allSelected: boolean;
  onToggleRow: (pk: string) => void;
  onToggleAll: () => void;
  onCopyCell: (text: string) => void;
  newRows: NewRow[];
  deleted: Set<string>;
  onNewCellChange: (tempId: string, col: string, value: string, label?: string | null) => void;
  onDuplicateExisting: (row: Record<string, unknown>) => void;
  onDuplicateNew: (nr: NewRow) => void;
  onToggleDelete: (pk: string) => void;
  onRemoveNew: (tempId: string) => void;
}) {
  const colCount = columns.length || 1;
  const line = `1px solid ${C.borderSoft}`;
  const lead = editMode ? 116 : 56;
  const isEmpty = !loading && rows.length === 0 && newRows.length === 0;
  const frozenBorder = '1px solid rgba(15,45,98,0.20)';
  const frozenShadow = '4px 0 8px -3px rgba(15,45,98,0.18)';

  return (
    <div style={{ overflow: 'auto', maxHeight: '62vh', paddingBottom: 16, scrollbarGutter: 'stable' }}>
      <table
        style={{
          borderCollapse: 'separate',
          borderSpacing: 0,
          fontSize: 12.5,
          width: '100%',
          minWidth: 'max-content',
        }}
      >
        <thead>
          <tr>
            <th
              style={{
                position: 'sticky',
                top: 0,
                left: 0,
                zIndex: 6,
                width: lead,
                minWidth: lead,
                padding: '8px',
                textAlign: 'center',
                background: 'linear-gradient(180deg,#eef4ff,#e1ebfa)',
                borderBottom: line,
                borderRight: line,
              }}
            >
              {editMode ? (
                <span className="text-[10px] font-bold uppercase" style={{ color: C.ink4 }}>
                  İşlem
                </span>
              ) : (
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={onToggleAll}
                  style={{ width: 15, height: 15, accentColor: C.primary, cursor: 'pointer' }}
                  aria-label="Tümünü seç"
                />
              )}
            </th>
            {columns.map((c, ci) => {
              const pk = c.primary_key;
              return (
                <th
                  key={c.name}
                  style={{
                    position: 'sticky',
                    top: 0,
                    ...(ci === 0 ? { left: lead, zIndex: 5 } : { zIndex: 3 }),
                    padding: '9px 14px',
                    textAlign: editMode ? 'left' : isNumericColumn(c) ? 'right' : 'left',
                    background: pk
                      ? 'linear-gradient(180deg,#fef6e7,#fbe7c2)'
                      : 'linear-gradient(180deg,#f6f9ff,#e8f1fd)',
                    borderBottom: line,
                    borderRight: ci === 0 ? frozenBorder : line,
                    boxShadow: ci === 0 ? frozenShadow : '0 1px 0 rgba(15,45,98,0.05)',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <span
                    className="inline-flex items-center gap-1 text-[10.5px] font-bold uppercase tracking-[0.055em]"
                    style={{ color: pk ? '#b45309' : C.ink3 }}
                    title={pk ? `${c.name} · birincil anahtar` : c.name}
                  >
                    {pk ? <KeyRound className="h-2.5 w-2.5" aria-hidden /> : null}
                    {c.label}
                    {!pk && !c.editable ? (
                      <Lock className="h-2.5 w-2.5 opacity-55" aria-hidden />
                    ) : null}
                  </span>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {loading ? (
            Array.from({ length: 8 }).map((_, r) => (
              <tr key={r}>
                <td style={{ padding: '11px 8px', borderBottom: line, borderRight: line }} />
                {columns.map((c, ci) => (
                  <td key={c.name} style={{ padding: '11px 14px', borderBottom: line, borderRight: line }}>
                    <div
                      className="h-2.5 animate-pulse rounded-full"
                      style={{ background: C.neutralSoft, width: `${42 + ((r * 7 + ci * 13) % 6) * 9}%` }}
                    />
                  </td>
                ))}
              </tr>
            ))
          ) : isEmpty ? (
            <tr>
              <td colSpan={colCount + 1}>
                <div className="flex flex-col items-center gap-2.5 py-16 text-center">
                  <span
                    className="grid h-12 w-12 place-items-center rounded-2xl"
                    style={{ background: C.neutralSoft, color: C.ink4 }}
                  >
                    <Database className="h-5 w-5" aria-hidden />
                  </span>
                  <div className="text-[13px] font-semibold" style={{ color: C.ink2 }}>
                    Kayıt bulunamadı
                  </div>
                  <div className="max-w-xs text-[12px]" style={{ color: C.ink4 }}>
                    Seçim kriterlerini değiştirip yeniden çalıştırmayı deneyin.
                  </div>
                </div>
              </td>
            </tr>
          ) : (
            <>
              {/* Eklenmeyi bekleyen yeni satırlar */}
              {newRows.map((nr) => (
                <tr key={nr.tempId} style={{ background: '#eafaf1' }}>
                  <td
                    style={{
                      position: 'sticky',
                      left: 0,
                      zIndex: 3,
                      padding: '4px 6px',
                      background: '#eafaf1',
                      borderBottom: line,
                      borderRight: line,
                    }}
                  >
                    <span className="flex items-center justify-center gap-1">
                      <span
                        className="rounded-[5px] px-1 py-px text-[9px] font-bold uppercase"
                        style={{ background: '#16a34a', color: '#fff' }}
                      >
                        Yeni
                      </span>
                      <RowActionButton
                        icon={<CopyPlus className="h-3.5 w-3.5" />}
                        title="Bu satırı çoğalt"
                        tone="neutral"
                        onClick={() => onDuplicateNew(nr)}
                      />
                      <RowActionButton
                        icon={<X className="h-3.5 w-3.5" />}
                        title="Yeni satırı kaldır"
                        tone="danger"
                        onClick={() => onRemoveNew(nr.tempId)}
                      />
                    </span>
                  </td>
                  {columns.map((c, ci) => {
                    const frozen = ci === 0;
                    return (
                      <td
                        key={c.name}
                        style={{
                          padding: c.editable ? '5px 10px' : '9px 14px',
                          borderBottom: line,
                          borderRight: frozen ? frozenBorder : line,
                          maxWidth: 340,
                          whiteSpace: 'nowrap',
                          background: '#eafaf1',
                          ...(frozen
                            ? { position: 'sticky', left: lead, zIndex: 2, boxShadow: frozenShadow }
                            : null),
                        }}
                      >
                        {c.editable ? (
                          <CellEditor
                            column={c}
                            value={nr.values[c.name] ?? ''}
                            fkLabel={nr.labels[c.name] ?? null}
                            changed={false}
                            systemKey={systemKey}
                            tenantId={tenantId}
                            onChange={(v, label) => onNewCellChange(nr.tempId, c.name, v, label)}
                          />
                        ) : (
                          <span className="text-[11px] italic" style={{ color: C.ink4 }}>
                            (otomatik)
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}

              {/* Mevcut satırlar */}
              {rows.map((row, i) => {
                const pk = String(row[primaryKey]);
                const rowEdits = edits[pk] ?? {};
                const rowLabels = editLabels[pk] ?? {};
                const isSel = selected.has(pk);
                const isDel = deleted.has(pk);
                const rowBg = isDel
                  ? '#fdecee'
                  : isSel
                    ? '#e3f0ff'
                    : i % 2 === 1
                      ? '#f3f7fd'
                      : '#fff';
                return (
                  <tr
                    key={pk || i}
                    style={{ background: rowBg, opacity: isDel ? 0.75 : 1 }}
                    className="transition-colors hover:bg-[#eef5ff]"
                  >
                    <td
                      style={{
                        position: 'sticky',
                        left: 0,
                        zIndex: 3,
                        padding: '4px 6px',
                        background: rowBg,
                        borderBottom: line,
                        borderRight: line,
                      }}
                    >
                      <span className="flex items-center justify-center gap-1">
                        {!editMode ? (
                          <input
                            type="checkbox"
                            checked={isSel}
                            onChange={() => onToggleRow(pk)}
                            style={{ width: 14, height: 14, accentColor: C.primary, cursor: 'pointer' }}
                            aria-label={`Satır ${i + 1} seç`}
                          />
                        ) : null}
                        <span style={{ color: C.ink4, fontSize: 10.5, fontFamily: 'monospace' }}>
                          {i + 1}
                        </span>
                        {editMode && isDel ? (
                          <RowActionButton
                            icon={<Undo2 className="h-3.5 w-3.5" />}
                            title="Silmeyi geri al"
                            tone="success"
                            onClick={() => onToggleDelete(pk)}
                          />
                        ) : editMode ? (
                          <>
                            <RowActionButton
                              icon={<CopyPlus className="h-3.5 w-3.5" />}
                              title="Bu satırı çoğalt"
                              tone="neutral"
                              onClick={() => onDuplicateExisting(row)}
                            />
                            <RowActionButton
                              icon={<Trash2 className="h-3.5 w-3.5" />}
                              title="Bu satırı sil"
                              tone="danger"
                              onClick={() => onToggleDelete(pk)}
                            />
                          </>
                        ) : null}
                      </span>
                    </td>
                    {columns.map((c, ci) => {
                      const numeric = isNumericColumn(c);
                      const editable = editMode && c.editable && !isDel;
                      const hasEdit = c.name in rowEdits;
                      const editedValue = hasEdit ? rowEdits[c.name] : toStr(row[c.name]);
                      const changed = hasEdit && rowEdits[c.name] !== toStr(row[c.name]);
                      const frozen = ci === 0;
                      return (
                        <td
                          key={c.name}
                          onDoubleClick={
                            editMode
                              ? undefined
                              : () => onCopyCell(cellText(c, row[c.name], lookups, valueLabels))
                          }
                          title={editMode ? undefined : 'Çift tıklayarak kopyalayın'}
                          style={{
                            padding: editable ? '5px 10px' : '9px 14px',
                            borderBottom: line,
                            borderRight: frozen ? frozenBorder : line,
                            maxWidth: 340,
                            whiteSpace: 'nowrap',
                            textAlign: editable ? 'left' : numeric ? 'right' : 'left',
                            background: frozen
                              ? changed
                                ? '#d6e6fb'
                                : rowBg
                              : changed
                                ? 'rgba(0,102,204,0.10)'
                                : undefined,
                            ...(frozen
                              ? {
                                  position: 'sticky',
                                  left: lead,
                                  zIndex: 2,
                                  fontWeight: 600,
                                  boxShadow: frozenShadow,
                                }
                              : null),
                          }}
                        >
                          {editable ? (
                            <CellEditor
                              column={c}
                              value={editedValue}
                              fkLabel={
                                c.name in rowLabels
                                  ? rowLabels[c.name]
                                  : lookups[c.name]?.[toStr(row[c.name])] ?? null
                              }
                              changed={changed}
                              systemKey={systemKey}
                              tenantId={tenantId}
                              onChange={(v, label) => onCellChange(pk, c.name, v, label)}
                            />
                          ) : (
                            <div
                              className="truncate"
                              style={isDel ? { textDecoration: 'line-through' } : undefined}
                            >
                              <CellValue
                                column={c}
                                value={row[c.name]}
                                lookups={lookups}
                                valueLabels={valueLabels}
                              />
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </>
          )}
        </tbody>
      </table>
    </div>
  );
}

/* ── FK arama yardımı ────────────────────────────────────────────────────── */

function LookupPicker({
  systemKey,
  tenantId,
  refTable,
  valueId,
  valueLabel,
  changed,
  onChange,
}: {
  systemKey: string;
  tenantId: string;
  refTable: string;
  valueId: string;
  valueLabel: string | null;
  changed?: boolean;
  onChange: (id: string, label: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [opts, setOpts] = useState<AdminLookupOption[]>([]);
  const [loading, setLoading] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLoading(true);
    const t = window.setTimeout(() => {
      searchAdminLookup(systemKey, tenantId, refTable, q)
        .then((r) => alive && setOpts(r))
        .catch(() => alive && setOpts([]))
        .finally(() => alive && setLoading(false));
    }, 300);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [open, q, systemKey, tenantId, refTable]);

  const accent = changed ? C.primary : 'rgba(15,45,98,0.18)';

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex h-8 w-full items-center gap-1.5 rounded-[7px] border px-2 text-left text-[11.5px] transition"
        style={{
          borderColor: accent,
          background: changed ? C.primarySoft : '#fff',
          color: valueLabel || valueId ? C.ink2 : C.ink4,
          minWidth: 150,
        }}
      >
        <Search className="h-3 w-3 shrink-0" style={{ color: C.ink4 }} aria-hidden />
        <span className="flex-1 truncate">{valueLabel || valueId || '(boş)'}</span>
        <ChevronDown className="h-3 w-3 shrink-0" style={{ color: C.ink4 }} aria-hidden />
      </button>
      {open ? (
        <div
          className="absolute left-0 z-[91] mt-1 w-[18rem] overflow-hidden rounded-[10px] border bg-white shadow-[0_20px_50px_rgba(8,31,72,0.25)]"
          style={{ borderColor: C.borderSoft }}
        >
          <div className="p-2">
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="İsim / kod ara…"
              className="h-8 w-full rounded-[8px] border bg-white px-2.5 text-[12.5px] outline-none"
              style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink2 }}
            />
          </div>
          <div className="max-h-[40vh] overflow-y-auto px-1 pb-1">
            <button
              type="button"
              onClick={() => {
                onChange('', null);
                setOpen(false);
              }}
              className="block w-full rounded-[8px] px-2.5 py-1.5 text-left text-[12px]"
              style={{ color: C.ink4 }}
            >
              (boş bırak)
            </button>
            {loading ? (
              <div className="px-2.5 py-3 text-[12px]" style={{ color: C.ink4 }}>
                Aranıyor…
              </div>
            ) : opts.length === 0 ? (
              <div className="px-2.5 py-3 text-[12px]" style={{ color: C.ink4 }}>
                Sonuç yok.
              </div>
            ) : (
              opts.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => {
                    onChange(o.id, o.label);
                    setOpen(false);
                  }}
                  className="block w-full rounded-[8px] px-2.5 py-1.5 text-left text-[12.5px] transition hover:bg-[#eef5ff]"
                  style={{ color: C.ink2 }}
                >
                  {o.label}
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* ── Şirket arama yardımı ────────────────────────────────────────────────── */

function CompanySearchHelp({
  tenants,
  value,
  onChange,
}: {
  tenants: TenantAdminListItem[];
  value: string;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const selected = tenants.find((t) => t.id === value) ?? null;

  const filtered = useMemo(() => {
    const term = q.trim().toLocaleLowerCase('tr');
    if (!term) return tenants;
    return tenants.filter((t) =>
      [t.name, t.slug, t.registration_contact_email]
        .filter(Boolean)
        .some((v) => String(v).toLocaleLowerCase('tr').includes(term)),
    );
  }, [tenants, q]);

  function pick(id: string) {
    onChange(id);
    setOpen(false);
    setQ('');
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-11 w-full items-center gap-2.5 rounded-[12px] border bg-white px-3.5 text-left text-[13px] font-medium transition hover:border-[#0066cc] hover:shadow-[0_4px_12px_rgba(0,102,204,0.08)]"
        style={{ borderColor: value ? C.primary : 'rgba(15,45,98,0.14)', color: selected ? C.ink : C.ink4 }}
      >
        <Building2 className="h-3.5 w-3.5 shrink-0" style={{ color: C.ink4 }} aria-hidden />
        <span className="flex-1 truncate">{selected ? selected.name : 'Şirket seçin…'}</span>
        <Search className="h-3.5 w-3.5 shrink-0" style={{ color: C.ink3 }} aria-hidden />
      </button>

      {open ? (
        <div
          className="fixed inset-0 z-[70] flex items-start justify-center bg-slate-950/45 p-4 pt-[10vh] backdrop-blur-sm"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-[16px] bg-white shadow-[0_30px_80px_rgba(8,31,72,0.35)]"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div
              className="flex items-center justify-between gap-3 px-4 py-3"
              style={{ borderBottom: `1px solid ${C.borderSoft}`, background: 'rgba(248,251,255,.6)' }}
            >
              <div className="text-[13.5px] font-semibold" style={{ color: C.ink }}>
                Şirket arama yardımı
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="grid h-7 w-7 place-items-center rounded-md"
                style={{ color: C.ink3, background: C.neutralSoft }}
                aria-label="Kapat"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-3">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                  style={{ color: C.ink4 }}
                  aria-hidden
                />
                <input
                  autoFocus
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Şirket adı, slug veya e-posta ara…"
                  className="h-9 w-full rounded-[10px] border bg-white pl-9 pr-3 text-[13px] outline-none"
                  style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink2 }}
                />
              </div>
            </div>
            <div className="max-h-[46vh] overflow-y-auto px-2 pb-2">
              {filtered.length === 0 ? (
                <div className="py-10 text-center text-[13px]" style={{ color: C.ink4 }}>
                  Eşleşen şirket bulunamadı.
                </div>
              ) : (
                filtered.map((t) => {
                  const active = t.id === value;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => pick(t.id)}
                      className="flex w-full items-center gap-3 rounded-[10px] px-2.5 py-2 text-left transition"
                      style={{ background: active ? C.primarySoft : 'transparent' }}
                    >
                      <AdminAvatar name={t.name} size={32} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold" style={{ color: C.ink }}>
                          {t.name}
                        </span>
                        <span className="block truncate font-mono text-[11px]" style={{ color: C.ink3 }}>
                          {t.slug}
                        </span>
                      </span>
                      <span className="shrink-0 text-[11px]" style={{ color: C.ink4 }}>
                        {t.total_user_count ?? 0} kullanıcı
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
