import { redirect } from 'next/navigation';
import { PROCUREMENT_MAK_LISTE_HREF } from '@/features/procurement/procurementUi';

export default function MalKabulListeRedirectPage() {
  redirect(PROCUREMENT_MAK_LISTE_HREF);
}
