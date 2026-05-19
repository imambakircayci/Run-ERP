import type { Metadata } from 'next';
import LegalDocumentView from '@/features/legal/LegalDocumentView';
import { LEGAL_DOCUMENTS } from '@/features/legal/legalDocuments';

export const metadata: Metadata = {
  title: 'KVKK Aydınlatma Metni',
};

export default function KvkkAydinlatmaPage() {
  return <LegalDocumentView doc={LEGAL_DOCUMENTS['kvkk-aydinlatma-metni']} />;
}
