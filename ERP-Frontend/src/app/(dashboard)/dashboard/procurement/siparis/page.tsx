import { redirect } from 'next/navigation';
import { PROCUREMENT_SIPARIS_YENI_RESET_QS } from '@/features/procurement/procurementUi';

/** Hub kısayolu adres çubuğundaki kalıcı `?pr=` kalıntısını sıfırlamak için tek seferlik `_f` ekler. */
export default function ProcurementSiparisHubRedirectPage() {
  redirect(`/dashboard/procurement/siparis/yeni?${PROCUREMENT_SIPARIS_YENI_RESET_QS}=1`);
}
