import { redirect } from 'next/navigation';

export default function LegacyBankaListePathRedirect() {
  redirect('/dashboard/finance-management/banka');
}
