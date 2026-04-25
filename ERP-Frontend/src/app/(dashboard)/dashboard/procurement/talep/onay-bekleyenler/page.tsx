import { redirect } from 'next/navigation';
import { PROCUREMENT_TALEP_ONAY_BEKLEYENLER_HREF } from '@/features/procurement/procurementUi';

/** Eski yer imi: birleşik listede doğrudan «onay bekliyor» süzümü. */
export default function TalepOnayBekleyenlerPage() {
  redirect(PROCUREMENT_TALEP_ONAY_BEKLEYENLER_HREF);
}