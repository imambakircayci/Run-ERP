import { redirect } from 'next/navigation';

export default function LegacyKasaListePathRedirect() {
  redirect('/dashboard/finance-management/kasa');
}
