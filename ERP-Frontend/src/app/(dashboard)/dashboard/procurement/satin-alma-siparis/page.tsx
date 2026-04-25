import { redirect } from 'next/navigation';

/** Eski URL; sipariş modülü `/dashboard/procurement/siparis/*` altında. */
export default async function LegacySatinAlmaSiparisPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const pr = sp.pr;
  const prStr = Array.isArray(pr) ? pr[0] : pr;
  const q = prStr?.trim() ? `?pr=${encodeURIComponent(prStr.trim())}` : '';
  redirect(`/dashboard/procurement/siparis/yeni${q}`);
}
