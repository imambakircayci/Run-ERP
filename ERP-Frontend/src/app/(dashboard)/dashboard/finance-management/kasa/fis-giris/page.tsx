import { redirect } from 'next/navigation';

/** Eski URL → kanonik /dashboard/fis-giris */
export default async function LegacyKasaFisRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const q = new URLSearchParams();
  for (const [key, val] of Object.entries(sp)) {
    if (val === undefined) continue;
    q.set(key, Array.isArray(val) ? String(val[0]) : String(val));
  }
  if (!q.has('context')) q.set('context', 'kasa');
  const qs = q.toString();
  redirect(`/dashboard/fis-giris?${qs}`);
}
