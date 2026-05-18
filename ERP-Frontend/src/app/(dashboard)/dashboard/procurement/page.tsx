import { redirect } from 'next/navigation';
import { PROCUREMENT_TALEP_LISTE_HREF } from '@/features/procurement/procurementUi';

/** Satınalma genel bakış ekranı kaldırıldı; bölüm doğrudan belge listesine yönlenir. */
export default function ProcurementSectionRedirectPage() {
  redirect(PROCUREMENT_TALEP_LISTE_HREF);
}
