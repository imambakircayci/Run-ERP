import { redirect } from 'next/navigation';

export default function LegacyKasaUyarlamalarPage() {
  redirect('/dashboard/finance-management/uyarlamalar/kasa');
}
