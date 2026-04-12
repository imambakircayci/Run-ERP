import { redirect } from 'next/navigation';

/** Kanonik virman fişi — ara pano yok, doğrudan fiş ekranı */
export default function VirmanHubPage() {
  redirect('/dashboard/fis-giris?context=virman');
}
