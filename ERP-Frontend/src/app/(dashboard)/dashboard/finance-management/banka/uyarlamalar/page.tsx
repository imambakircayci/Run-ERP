import { redirect } from 'next/navigation';

export default function LegacyBankaUyarlamalarPage() {
  redirect('/dashboard/finance-management/uyarlamalar/banka');
}
