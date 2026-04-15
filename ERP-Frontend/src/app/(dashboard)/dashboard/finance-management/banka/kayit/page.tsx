import { redirect } from 'next/navigation';

/** Tek fiş ekranı — banka işlemi `?context=banka` */
export default function BankaKayitRedirectPage() {
  redirect('/dashboard/fis-giris?context=banka');
}
