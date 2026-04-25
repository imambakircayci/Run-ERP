import { redirect } from 'next/navigation';
import { PROCUREMENT_TALEP_LISTE_HREF } from '@/features/procurement/procurementUi';

/** Birleşik süreç listesi: `/procurement/listeler?tur=sat` */
export default function TalepListeRedirectPage() {
  redirect(PROCUREMENT_TALEP_LISTE_HREF);
}
