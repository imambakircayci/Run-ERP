import type { Metadata } from 'next';
import LegalDocumentView from '@/features/legal/LegalDocumentView';
import { LEGAL_DOCUMENTS } from '@/features/legal/legalDocuments';

export const metadata: Metadata = {
  title: 'Gizlilik Politikası',
};

export default function GizlilikPolitikasiPage() {
  return <LegalDocumentView doc={LEGAL_DOCUMENTS['gizlilik-politikasi']} />;
}
