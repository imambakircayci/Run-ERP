'use client';

/**
 * Yeni Cari — paylaşılan PartnerEditorForm'u create modunda çağırır.
 * Form içeriği /components/partners/PartnerEditorForm.tsx içindedir.
 */
import PartnerEditorForm from '@/components/partners/PartnerEditorForm';

export default function YeniCariPage() {
  return <PartnerEditorForm mode="create" />;
}
