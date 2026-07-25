'use client';

/**
 * Yeni Cari — paylaşılan PartnerEditorForm'u create modunda çağırır.
 *
 * Önceden bu sayfa PartnerEditorForm'un neredeyse birebir kopyası olan
 * ~970 satırlık ayrı bir form içeriyordu. İki kopyanın zamanla ayrışması
 * "yeni carida çalışan doğrulama düzenlemede yok" tipindeki hataların
 * kaynağıydı; tek kaynağa indirildi.
 *
 * Düzenleme sayfası: cari/duzenle/[id]/page.tsx → mode="edit"
 */

import PartnerEditorForm from '@/components/partners/PartnerEditorForm';

export default function YeniCariPage() {
  return <PartnerEditorForm mode="create" />;
}
