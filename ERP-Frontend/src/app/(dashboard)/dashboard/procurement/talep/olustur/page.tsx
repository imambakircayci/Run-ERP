import { redirect } from 'next/navigation';

export default async function TalepOlusturLegacyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const id = sp.id;
  const idStr = Array.isArray(id) ? id[0] : id;
  const q = idStr?.trim() ? `?id=${encodeURIComponent(idStr.trim())}` : '';
  redirect(`/dashboard/procurement/talep/yeni${q}`);
}
