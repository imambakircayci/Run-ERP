import { redirect } from 'next/navigation';

export default function CariFisYaratRedirectPage() {
  redirect('/dashboard/fis-giris?context=cari');
}
