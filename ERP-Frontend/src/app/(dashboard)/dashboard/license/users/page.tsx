import { redirect } from 'next/navigation';

export default function LicenseUsersRootPage() {
  redirect('/dashboard/license/users/create');
}
