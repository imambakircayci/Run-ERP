import type { LicenseActivationRequestResponse } from '@/types';

function formatPeriodTR(starts: string, ends: string) {
  const o: Intl.DateTimeFormatOptions = { day: '2-digit', month: '2-digit', year: 'numeric' };
  return `${new Date(starts).toLocaleDateString('tr-TR', o)} – ${new Date(ends).toLocaleDateString('tr-TR', o)}`;
}

export function describeLicenseActivationRequest(request: LicenseActivationRequestResponse): {
  badge: string;
  title: string;
  detail: string;
  periodLine: string;
} {
  const periodPlain = formatPeriodTR(request.starts_at, request.ends_at);
  if (request.request_kind === 'seat_change') {
    return {
      badge: 'Kullanıcı miktarı artışı',
      title: 'Kullanıcı miktarı artışı (ek ödeme)',
      detail:
        'Mevcut sözleşme döneminde kalan süreye göre, mevcut lisans tutarınıza göre ek kullanıcı miktarı ücreti tahsil edilir.',
      periodLine: `Geçerli lisans dönemi: ${periodPlain} · Talep tutarı (ek): ${request.total_amount.toLocaleString('tr-TR', { minimumFractionDigits: 2 })} ${request.currency}`,
    };
  }
  if (!request.is_renewal) {
    return {
      badge: 'İlk başlatma',
      title: 'İlk lisans başlatma',
      detail: 'Şirket için ilk lisans dönemi. Ödeme onayından sonra sözleşme aktifleşir.',
      periodLine: `Planlanan dönem: ${periodPlain}`,
    };
  }
  if (request.renewal_quote_mode === 'addon_catalog') {
    return {
      badge: 'Modül ekleme',
      title: 'Lisansa modül ekleme (katalog)',
      detail:
        'Mevcut lisans döneminizde kalan süreye göre oransal ücret; yeni modüller mevcut bitiş tarihine kadar geçerlidir.',
      periodLine: `Geçerli lisans dönemi: ${periodPlain} · Tutar: ${request.total_amount.toLocaleString('tr-TR', { minimumFractionDigits: 2 })} ${request.currency}`,
    };
  }
  if (request.renewal_quote_mode === 'registration_catalog') {
    return {
      badge: 'Paket değişikliği',
      title: 'Paket değişikliği ve yenileme',
      detail: 'Katalogdan yeni paket seçilerek lisans süresi uzatılıyor; paket adı ve kapsam güncellenir.',
      periodLine: `Yeni dönem: ${periodPlain}`,
    };
  }
  if (request.renewal_quote_mode === 'current_license') {
    return {
      badge: 'Süre uzatma',
      title: 'Süre uzatma (aynı kapsam)',
      detail: 'Mevcut paket kapsamı korunarak yalnızca bitiş tarihi ileri alınır.',
      periodLine: `Uzatılan dönem: ${periodPlain}`,
    };
  }
  return {
    badge: 'Yenileme',
    title: 'Lisans yenileme',
    detail: 'Mevcut lisans üzerinden dönem uzatması (eski kayıtlarda seçim modu boş olabilir).',
    periodLine: `Yeni dönem: ${periodPlain}`,
  };
}
