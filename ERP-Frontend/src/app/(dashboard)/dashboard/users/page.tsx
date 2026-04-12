import { redirect } from 'next/navigation';

export default function LegacyUsersPage() {
  redirect('/dashboard/license/users/create');
}
