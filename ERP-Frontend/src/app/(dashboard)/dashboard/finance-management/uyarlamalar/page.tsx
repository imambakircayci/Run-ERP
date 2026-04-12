import { redirect } from 'next/navigation';

/** Varsayılan: kasa uyarlamaları (birleşik tek sayfa yok). */
export default function UyarlamalarIndexPage() {
  redirect('/dashboard/finance-management/uyarlamalar/kasa');
}
