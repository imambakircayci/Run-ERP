import { redirect } from 'next/navigation';

export default function LicenseHistoryRedirectPage() {
  redirect('/dashboard/license/management/history');
}
