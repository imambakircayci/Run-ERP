import { redirect } from 'next/navigation';

export default function LicensePaymentsRedirectPage() {
  redirect('/dashboard/license/management/payments');
}
