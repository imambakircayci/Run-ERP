'use client';

import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Building2, Loader2, UserPlus, X } from 'lucide-react';
import { fetchSupplierPrefill, type SupplierPrefill } from '@/features/e-belge/services/ebelgeApi';
import { createPartner } from '@/features/partners/services/partnerApi';
import type { PartnerCreatePayload, PartnerResponse } from '@/types';
import { cn } from '@/utils/cn';

/**
 * Gelen e-faturanın satıcısı cari kartı olarak kayıtlı değilse, faturanın
 * UBL'indeki bilgilerle ön-doldurulmuş cari oluşturma diyaloğu.
 *
 * UBL-TR'de adres alanlarının çoğu opsiyoneldir (genelde yalnız il + ilçe
 * gelir), bu yüzden zorunlu ama eksik alanlar sarı ile işaretlenir ve
 * doldurulmadan kaydet açılmaz. Kayıt, carinin tek doğru yolundan geçer:
 * POST /api/v1/partners (kod kuralları, roller, doğrulamalar orada).
 */
export default function SupplierFromEInvoiceDialog({
  uuid,
  open,
  onClose,
  onCreated,
}: {
  uuid: string;
  open: boolean;
  onClose: () => void;
  onCreated: (partner: PartnerResponse) => void;
}) {
  const [prefill, setPrefill] = useState<SupplierPrefill | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Düzenlenebilir alanlar
  const [name, setName] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [taxOffice, setTaxOffice] = useState('');
  const [city, setCity] = useState('');
  const [district, setDistrict] = useState('');
  const [line1, setLine1] = useState('');
  const [postal, setPostal] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setError(null);
    setPrefill(null);
    fetchSupplierPrefill(uuid)
      .then((p) => {
        if (!active) return;
        setPrefill(p);
        const s = p.suggested;
        if (s) {
          setName(s.legal_name ?? '');
          setFirstName(s.first_name ?? '');
          setLastName(s.last_name ?? '');
          setTaxOffice(s.tax_office ?? '');
          setCity(s.address.city ?? '');
          setDistrict(s.address.district ?? '');
          setLine1(s.address.line1 ?? '');
          setPostal(s.address.postal_code ?? '');
          setPhone(s.phone1 ?? '');
          setEmail(s.email1 ?? '');
        }
      })
      .catch(() => active && setError('Satıcı bilgileri faturadan okunamadı.'))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [open, uuid]);

  const s = prefill?.suggested;
  const isPerson = s?.partner_type === 'PERSON';
  const isTckn = (s?.tax_id ?? '').length === 11;

  const ready = useMemo(() => {
    if (!s) return false;
    if (isPerson ? !(firstName.trim() && lastName.trim()) : !name.trim()) return false;
    return Boolean(city.trim() && district.trim() && line1.trim());
  }, [s, isPerson, firstName, lastName, name, city, district, line1]);

  async function handleSave() {
    if (!s || !ready) return;
    setSaving(true);
    setError(null);
    try {
      const payload: PartnerCreatePayload = {
        code: s.code,
        partner_type: s.partner_type,
        country: s.country,
        group_code: s.group_code,
        tax_id: s.tax_id || null,
        // TCKN (11 hane) ile vergi dairesi birlikte gönderilemez (backend kuralı).
        tax_office: isTckn ? null : taxOffice.trim() || null,
        search_name: (isPerson ? `${firstName} ${lastName}` : name).trim().slice(0, 128),
        legal_name: isPerson ? null : name.trim(),
        first_name: isPerson ? firstName.trim() : null,
        last_name: isPerson ? lastName.trim() : null,
        phone1: phone.trim() || null,
        email1: email.trim() || null,
        website: s.website || null,
        roles: s.roles,
        // PartnerCreate kuralı: is_supplier=true ise `supplier` bloğu ZORUNLU
        // (kapalıysa gönderilmemeli). Varsayılan/boş rol ayarlarıyla açılır;
        // vade, termin vb. cari kartından düzenlenir.
        supplier: s.roles.is_supplier ? { bank_accounts: [] } : undefined,
        addresses: [
          {
            label: s.address.label,
            type: 'INVOICE',
            country: s.address.country,
            city: city.trim(),
            district: district.trim(),
            line1: line1.trim(),
            postal_code: postal.trim() || null,
            is_default_invoice: true,
          },
        ],
        contacts: [],
      } as PartnerCreatePayload;
      const created = await createPartner(payload);
      onCreated(created);
      onClose();
    } catch (e) {
      const msg = (e as { response?: { data?: { detail?: string; message?: string } } })?.response?.data;
      setError(msg?.detail || msg?.message || 'Cari oluşturulamadı.');
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  const miss = (f: string) => (prefill?.missing ?? []).includes(f);
  const inputCls = (highlight: boolean) =>
    cn(
      'h-9 w-full rounded-lg border bg-white px-2.5 text-[12.5px] outline-none focus:border-[var(--primary)]',
      highlight ? 'border-amber-400 bg-amber-50/50' : 'border-slate-200',
    );

  return (
    <div
      className="fixed inset-0 z-[210] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]"
      onClick={() => !saving && onClose()}
    >
      <div
        className="relative max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3 border-b border-slate-200 bg-gradient-to-br from-sky-50 to-white px-5 py-4">
          <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-sky-700 ring-1 ring-sky-200">
            <UserPlus className="h-5 w-5" strokeWidth={2.2} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-extrabold uppercase tracking-widest text-sky-800/90">
              e-Fatura · Tedarikçi carisi
            </p>
            <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-slate-900">
              Bu satıcı sistemde kayıtlı değil
            </h2>
            <p className="mt-1 text-[12.5px] text-slate-500">
              Bilgiler gelen faturadan dolduruldu. Kontrol edip onaylayın; cari kartı oluşturulup fatura ona bağlanacak.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
            aria-label="Kapat"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-5 py-4">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Fatura okunuyor…
            </div>
          ) : prefill?.already_exists ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] text-emerald-800">
              Bu VKN için cari zaten var: <strong>{prefill.partner_name}</strong>
            </div>
          ) : !s ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700">
              {error ?? 'Satıcı bilgisi okunamadı.'}
            </div>
          ) : (
            <div className="space-y-4">
              {(prefill?.missing ?? []).length > 0 ? (
                <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12px] text-amber-900">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    e-Faturada bazı zorunlu bilgiler yok (sarı alanlar). UBL-TR&apos;de adres alanları opsiyoneldir —
                    kaydetmeden önce doldurun.
                  </span>
                </div>
              ) : null}

              {/* Kimlik — değiştirilemez */}
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Cari kodu</div>
                  <div className="mt-0.5 font-mono text-[13px] font-semibold text-slate-800">{s.code}</div>
                </div>
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    {isTckn ? 'TCKN' : 'VKN'}
                  </div>
                  <div className="mt-0.5 font-mono text-[13px] font-semibold text-slate-800">{s.tax_id}</div>
                </div>
                <div className="col-span-2 flex items-center gap-1.5 text-[11px] text-slate-500">
                  <Building2 className="h-3 w-3" />
                  {s.partner_type === 'PERSON' ? 'Şahıs' : 'Kurum'} · Grup {s.group_code} · Rol: Satıcı
                </div>
              </div>

              {/* Düzenlenebilir alanlar */}
              <div className="grid grid-cols-2 gap-3">
                {isPerson ? (
                  <>
                    <Field label="Ad *">
                      <input className={inputCls(!firstName.trim())} value={firstName} onChange={(e) => setFirstName(e.target.value)} />
                    </Field>
                    <Field label="Soyad *">
                      <input className={inputCls(!lastName.trim())} value={lastName} onChange={(e) => setLastName(e.target.value)} />
                    </Field>
                  </>
                ) : (
                  <Field label="Ünvan *" full>
                    <input className={inputCls(!name.trim())} value={name} onChange={(e) => setName(e.target.value)} />
                  </Field>
                )}

                {!isTckn ? (
                  <Field label="Vergi dairesi">
                    <input className={inputCls(false)} value={taxOffice} onChange={(e) => setTaxOffice(e.target.value)} />
                  </Field>
                ) : null}

                <Field label="Şehir *">
                  <input className={inputCls(miss('city') && !city.trim())} value={city} onChange={(e) => setCity(e.target.value)} />
                </Field>
                <Field label="İlçe *">
                  <input className={inputCls(miss('district') && !district.trim())} value={district} onChange={(e) => setDistrict(e.target.value)} />
                </Field>
                <Field label="Adres (cadde / sokak / no) *" full>
                  <input
                    className={inputCls(!line1.trim())}
                    value={line1}
                    onChange={(e) => setLine1(e.target.value)}
                    placeholder={miss('line1') ? 'Faturada adres satırı yok — girin' : ''}
                  />
                </Field>
                <Field label="Posta kodu">
                  <input className={inputCls(false)} value={postal} onChange={(e) => setPostal(e.target.value)} />
                </Field>
                <Field label="Telefon">
                  <input className={inputCls(false)} value={phone} onChange={(e) => setPhone(e.target.value)} />
                </Field>
                <Field label="E-posta" full>
                  <input className={inputCls(false)} value={email} onChange={(e) => setEmail(e.target.value)} />
                </Field>
              </div>

              {error ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[12.5px] text-rose-700">{error}</div>
              ) : null}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="h-10 min-w-[7rem] rounded-[10px] border border-slate-200 px-4 text-[13px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
          >
            Vazgeç
          </button>
          {!prefill?.already_exists && s ? (
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={!ready || saving}
              className={cn(
                'inline-flex h-10 min-w-[11rem] items-center justify-center gap-2 rounded-[10px] px-5 text-[13px] font-semibold text-white transition',
                ready && !saving ? 'bg-[var(--primary)] hover:opacity-90' : 'bg-[var(--primary)] opacity-50',
              )}
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
              Cariyi oluştur
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Field({ label, children, full = false }: { label: string; children: React.ReactNode; full?: boolean }) {
  return (
    <div className={full ? 'col-span-2' : undefined}>
      <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</label>
      {children}
    </div>
  );
}
