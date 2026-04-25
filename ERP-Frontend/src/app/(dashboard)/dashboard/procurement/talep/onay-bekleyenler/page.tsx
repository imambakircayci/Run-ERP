import { redirect } from 'next/navigation';
import { PROCUREMENT_TALEP_LISTE_HREF } from '@/features/procurement/procurementUi';

/** Eski yer imi uyumluluğu: ayrı sekme kaldırıldı; tüm talepler tek listede süzülür. */
export default function TalepOnayBekleyenlerPage() {
  redirect(PROCUREMENT_TALEP_LISTE_HREF);
}