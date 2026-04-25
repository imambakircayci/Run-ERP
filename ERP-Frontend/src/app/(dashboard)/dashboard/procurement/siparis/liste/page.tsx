import { redirect } from 'next/navigation';
import { PROCUREMENT_SIPARIS_LISTE_HREF } from '@/features/procurement/procurementUi';

export default function SiparisListeRedirectPage() {
  redirect(PROCUREMENT_SIPARIS_LISTE_HREF);
}
