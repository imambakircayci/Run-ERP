import { redirect } from 'next/navigation';
import { PROCUREMENT_FATURA_LISTE_HREF } from '@/features/procurement/procurementUi';

export default function FaturaListeRedirectPage() {
  redirect(PROCUREMENT_FATURA_LISTE_HREF);
}
