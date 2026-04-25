import { redirect } from 'next/navigation';

/** Eski URL uyumluluğu: sorgu dizesi korunur. */
export default async function ProcurementFaturaOlusturRedirectPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const q = new URLSearchParams();
  for (const [key, raw] of Object.entries(sp)) {
    const v = Array.isArray(raw) ? raw[0] : raw;
    if (v != null && String(v).trim() !== '') q.set(key, String(v));
  }
  const suffix = q.toString() ? `?${q.toString()}` : '';
  redirect(`/dashboard/procurement/fatura/yeni${suffix}`);
}
