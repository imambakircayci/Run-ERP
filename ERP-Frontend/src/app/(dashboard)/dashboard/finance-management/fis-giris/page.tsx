import { redirect } from 'next/navigation';

export default async function LegacyFinanceFisAliasRedirect({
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
  redirect(`/dashboard/fis-giris?${q.toString()}`);
}
