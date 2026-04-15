'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Pencil, Plus, RefreshCw } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import { MATERIAL_CREATE, MATERIAL_UPDATE, MATERIAL_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import {
  createMaterialGroup,
  listMaterialGroups,
  patchMaterialGroup,
} from '@/features/materials/services/materialGroupApi';
import {
  createUnitOfMeasure,
  listUnitsOfMeasure,
  patchUnitOfMeasure,
} from '@/features/materials/services/unitOfMeasureApi';
import {
  listWithholdingCodes,
  patchWithholdingCode,
} from '@/features/materials/services/withholdingCodeApi';
import type { APIResponse, MaterialGroupResponse, UnitOfMeasureResponse, WithholdingCodeOption } from '@/types';
import type { AxiosError } from 'axios';

const selectClass =
  'block w-full h-11 px-3 rounded-xl border border-border bg-white text-text-heading text-sm focus:outline-none focus:ring-4 focus:ring-primary/12 focus:border-primary';

export default function GruplarVeBirimlerPage() {
  const { hasAllPermissions } = usePermissions();
  const canView = hasAllPermissions([MATERIAL_VIEW]);
  const canCreate = hasAllPermissions([MATERIAL_VIEW, MATERIAL_CREATE]);
  const canUpdate = hasAllPermissions([MATERIAL_VIEW, MATERIAL_UPDATE]);

  const [groups, setGroups] = useState<MaterialGroupResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [gCode, setGCode] = useState('');
  const [gName, setGName] = useState('');
  const [gParent, setGParent] = useState('');
  const [gBusy, setGBusy] = useState(false);

  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editGName, setEditGName] = useState('');
  const [editGParent, setEditGParent] = useState('');
  const [editGActive, setEditGActive] = useState(true);

  const [uCode, setUCode] = useState('');
  const [uName, setUName] = useState('');
  const [uIso, setUIso] = useState('');
  const [uBusy, setUBusy] = useState(false);

  const [editingUnitId, setEditingUnitId] = useState<string | null>(null);
  const [editUName, setEditUName] = useState('');
  const [editUIso, setEditUIso] = useState('');
  const [editUActive, setEditUActive] = useState(true);

  const [withholdingCodes, setWithholdingCodes] = useState<WithholdingCodeOption[]>([]);
  const [withholdingBusy, setWithholdingBusy] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [g, u, wh] = await Promise.all([
        listMaterialGroups(),
        listUnitsOfMeasure(),
        listWithholdingCodes(),
      ]);
      setGroups(g);
      setUnits(u);
      setWithholdingCodes(wh);
    } catch {
      setError('Veriler yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, []);

  async function handleToggleWithholding(code: string, newEnabled: boolean) {
    if (!canUpdate) return;
    setWithholdingBusy((prev) => ({ ...prev, [code]: true }));
    try {
      const updated = await patchWithholdingCode(code, newEnabled);
      setWithholdingCodes((prev) => prev.map((c) => (c.code === updated.code ? updated : c)));
    } catch {
      setError(`Tevkifat kodu ${code} güncellenemedi.`);
    } finally {
      setWithholdingBusy((prev) => ({ ...prev, [code]: false }));
    }
  }

  useEffect(() => {
    if (canView) void load();
  }, [canView, load]);

  async function handleAddGroup(e: FormEvent) {
    e.preventDefault();
    if (!canCreate) return;
    setGBusy(true);
    setError('');
    try {
      await createMaterialGroup({
        code: gCode.trim(),
        name: gName.trim(),
        parent_id: gParent || undefined,
      });
      setGCode('');
      setGName('');
      setGParent('');
      await load();
    } catch (err) {
      const ax = err as AxiosError<APIResponse>;
      setError(ax.response?.data?.message || 'Grup eklenemedi.');
    } finally {
      setGBusy(false);
    }
  }

  async function handleSaveGroup(id: string) {
    if (!canUpdate) return;
    setGBusy(true);
    setError('');
    try {
      await patchMaterialGroup(id, {
        name: editGName.trim(),
        parent_id: editGParent || null,
        is_active: editGActive,
      });
      setEditingGroupId(null);
      await load();
    } catch (err) {
      const ax = err as AxiosError<APIResponse>;
      setError(ax.response?.data?.message || 'Grup güncellenemedi.');
    } finally {
      setGBusy(false);
    }
  }

  async function handleAddUnit(e: FormEvent) {
    e.preventDefault();
    if (!canCreate) return;
    setUBusy(true);
    setError('');
    try {
      await createUnitOfMeasure({
        code: uCode.trim().toUpperCase(),
        name: uName.trim(),
        international_code: uIso.trim() || undefined,
      });
      setUCode('');
      setUName('');
      setUIso('');
      await load();
    } catch (err) {
      const ax = err as AxiosError<APIResponse>;
      setError(ax.response?.data?.message || 'Birim eklenemedi.');
    } finally {
      setUBusy(false);
    }
  }

  async function handleSaveUnit(id: string) {
    if (!canUpdate) return;
    setUBusy(true);
    setError('');
    try {
      await patchUnitOfMeasure(id, {
        name: editUName.trim(),
        international_code: editUIso.trim() || null,
        is_active: editUActive,
      });
      setEditingUnitId(null);
      await load();
    } catch (err) {
      const ax = err as AxiosError<APIResponse>;
      setError(ax.response?.data?.message || 'Birim güncellenemedi.');
    } finally {
      setUBusy(false);
    }
  }

  function startEditGroup(g: MaterialGroupResponse) {
    setEditingGroupId(g.id);
    setEditGName(g.name);
    setEditGParent(g.parent_id ?? '');
    setEditGActive(g.is_active);
  }

  function startEditUnit(u: UnitOfMeasureResponse) {
    if (u.is_system) return;
    setEditingUnitId(u.id);
    setEditUName(u.name);
    setEditUIso(u.international_code ?? '');
    setEditUActive(u.is_active);
  }

  if (!canView) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Bu sayfayı görüntülemek için yetkiniz yok.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-text-heading">Grup ve birimler</h1>
          <p className="mt-1 text-sm text-text-body">Malzeme grupları ve ölçü birimleri tanımları.</p>
        </div>
        <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Yenile
        </Button>
      </div>

      {error && (
        <div className="rounded-xl border border-error/30 bg-error/10 px-4 py-3 text-sm text-error">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
          <h2 className="text-lg font-semibold text-text-heading">Malzeme grupları</h2>
          {canCreate && (
            <form onSubmit={handleAddGroup} className="grid gap-3 sm:grid-cols-2 border border-border rounded-xl p-4 bg-slate-50/50">
              <Input label="Kod" value={gCode} onChange={(e) => setGCode(e.target.value)} required maxLength={20} />
              <Input label="Ad" value={gName} onChange={(e) => setGName(e.target.value)} required maxLength={200} />
              <div className="sm:col-span-2 space-y-1.5">
                <label className="block text-sm font-semibold text-slate-800">Üst grup</label>
                <select className={selectClass} value={gParent} onChange={(e) => setGParent(e.target.value)}>
                  <option value="">— Yok —</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.code} — {g.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <Button type="submit" disabled={gBusy}>
                  <Plus className="h-4 w-4" />
                  {gBusy ? 'Ekleniyor…' : 'Ekle'}
                </Button>
              </div>
            </form>
          )}
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 text-left text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-semibold">Kod</th>
                  <th className="px-3 py-2 font-semibold">Ad</th>
                  <th className="px-3 py-2 font-semibold">Durum</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {groups.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-3 py-6 text-center text-text-muted">
                      {loading ? 'Yükleniyor…' : 'Grup yok.'}
                    </td>
                  </tr>
                ) : (
                  groups.map((g) => (
                    <tr key={g.id}>
                      {editingGroupId === g.id ? (
                        <>
                          <td className="px-3 py-2 font-medium">{g.code}</td>
                          <td className="px-3 py-2">
                            <Input label="" value={editGName} onChange={(e) => setEditGName(e.target.value)} />
                          </td>
                          <td className="px-3 py-2">
                            <label className="flex items-center gap-2 text-xs">
                              <input
                                type="checkbox"
                                checked={editGActive}
                                onChange={(e) => setEditGActive(e.target.checked)}
                              />
                              Aktif
                            </label>
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex flex-col gap-1">
                              <select
                                className={selectClass + ' h-9 text-xs'}
                                value={editGParent}
                                onChange={(e) => setEditGParent(e.target.value)}
                              >
                                <option value="">Üst yok</option>
                                {groups
                                  .filter((x) => x.id !== g.id)
                                  .map((x) => (
                                    <option key={x.id} value={x.id}>
                                      {x.code}
                                    </option>
                                  ))}
                              </select>
                              <Button type="button" size="sm" disabled={!canUpdate || gBusy} onClick={() => void handleSaveGroup(g.id)}>
                                Kaydet
                              </Button>
                              <Button type="button" size="sm" variant="secondary" onClick={() => setEditingGroupId(null)}>
                                İptal
                              </Button>
                            </div>
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="px-3 py-2 font-medium">{g.code}</td>
                          <td className="px-3 py-2">{g.name}</td>
                          <td className="px-3 py-2">{g.is_active ? 'Aktif' : 'Pasif'}</td>
                          <td className="px-3 py-2">
                            {canUpdate && (
                              <button
                                type="button"
                                className="rounded-lg p-1.5 text-primary hover:bg-primary/10"
                                aria-label="Düzenle"
                                onClick={() => startEditGroup(g)}
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                            )}
                          </td>
                        </>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-text-heading">Ölçü birimleri</h2>
            <p className="text-xs text-text-muted">
              Adet, kg, metre, paket, koli ve diğer temel birimler her şirket için otomatik tanımlıdır; silinemez veya
              düzenlenemez. İhtiyacınız olan ek birimleri aşağıdan ekleyebilirsiniz.
            </p>
          </div>
          {canCreate && (
            <form onSubmit={handleAddUnit} className="grid gap-3 sm:grid-cols-3 border border-border rounded-xl p-4 bg-slate-50/50 items-end">
              <Input label="Kod" value={uCode} onChange={(e) => setUCode(e.target.value)} required maxLength={10} />
              <Input label="Ad" value={uName} onChange={(e) => setUName(e.target.value)} required maxLength={100} />
              <Input label="ISO kodu" value={uIso} onChange={(e) => setUIso(e.target.value)} maxLength={10} />
              <div className="sm:col-span-3">
                <Button type="submit" disabled={uBusy}>
                  <Plus className="h-4 w-4" />
                  {uBusy ? 'Ekleniyor…' : 'Ekle'}
                </Button>
              </div>
            </form>
          )}
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 text-left text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-semibold">Kod</th>
                  <th className="px-3 py-2 font-semibold">Ad</th>
                  <th className="px-3 py-2 font-semibold">ISO</th>
                  <th className="px-3 py-2 font-semibold">Durum</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {units.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-6 text-center text-text-muted">
                      {loading ? 'Yükleniyor…' : 'Birim listesi boş. Backend yeniden başlatıldıysa bir süre sonra yenileyin veya yöneticiye bildirin.'}
                    </td>
                  </tr>
                ) : (
                  units.map((u) => (
                    <tr key={u.id}>
                      {editingUnitId === u.id ? (
                        <>
                          <td className="px-3 py-2 font-medium">{u.code}</td>
                          <td className="px-3 py-2">
                            <Input label="" value={editUName} onChange={(e) => setEditUName(e.target.value)} />
                          </td>
                          <td className="px-3 py-2">
                            <Input label="" value={editUIso} onChange={(e) => setEditUIso(e.target.value)} maxLength={10} />
                          </td>
                          <td className="px-3 py-2">
                            <label className="flex items-center gap-2 text-xs">
                              <input
                                type="checkbox"
                                checked={editUActive}
                                onChange={(e) => setEditUActive(e.target.checked)}
                              />
                              Aktif
                            </label>
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex flex-col gap-1">
                              <Button type="button" size="sm" disabled={!canUpdate || uBusy} onClick={() => void handleSaveUnit(u.id)}>
                                Kaydet
                              </Button>
                              <Button type="button" size="sm" variant="secondary" onClick={() => setEditingUnitId(null)}>
                                İptal
                              </Button>
                            </div>
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="px-3 py-2 font-medium">
                            <span className="inline-flex flex-wrap items-center gap-1.5">
                              {u.code}
                              {(u.is_system ?? false) && (
                                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                                  Sistem
                                </span>
                              )}
                            </span>
                          </td>
                          <td className="px-3 py-2">{u.name}</td>
                          <td className="px-3 py-2">{u.international_code ?? '—'}</td>
                          <td className="px-3 py-2">{u.is_active ? 'Aktif' : 'Pasif'}</td>
                          <td className="px-3 py-2">
                            {canUpdate && !(u.is_system ?? false) && (
                              <button
                                type="button"
                                className="rounded-lg p-1.5 text-primary hover:bg-primary/10"
                                aria-label="Düzenle"
                                onClick={() => startEditUnit(u)}
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                            )}
                          </td>
                        </>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Tevkifat kodları */}
        <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-text-heading">Tevkifat kodları</h2>
              <p className="mt-0.5 text-sm text-text-muted">
                Kullanacağınız KDV tevkifat kodlarını seçin. Seçilenler malzeme formunda listelenecektir.
              </p>
            </div>
          </div>
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 text-left text-slate-600">
                <tr>
                  <th className="px-4 py-2 font-semibold w-12">Aktif</th>
                  <th className="px-4 py-2 font-semibold w-16">Kod</th>
                  <th className="px-4 py-2 font-semibold">Açıklama</th>
                  <th className="px-4 py-2 font-semibold w-20 text-right">Oran</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {withholdingCodes.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-text-muted">
                      {loading ? 'Yükleniyor…' : 'Tevkifat kodu bulunamadı.'}
                    </td>
                  </tr>
                ) : (
                  withholdingCodes.map((wh) => (
                    <tr key={wh.code} className={wh.is_enabled ? '' : 'opacity-50'}>
                      <td className="px-4 py-2">
                        <input
                          type="checkbox"
                          className="rounded border-border h-4 w-4 cursor-pointer"
                          checked={wh.is_enabled}
                          disabled={!canUpdate || withholdingBusy[wh.code]}
                          onChange={(e) => void handleToggleWithholding(wh.code, e.target.checked)}
                          aria-label={`${wh.code} aktif/pasif`}
                        />
                      </td>
                      <td className="px-4 py-2 font-semibold text-text-heading">{wh.code}</td>
                      <td className="px-4 py-2 text-text-body">{wh.name}</td>
                      <td className="px-4 py-2 text-right font-semibold text-primary">{wh.rate_label}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </div>
  );
}
