import type { Metadata } from 'next';
import LegalDocumentView from '@/features/legal/LegalDocumentView';
import { LEGAL_DOCUMENTS } from '@/features/legal/legalDocuments';

export const metadata: Metadata = {
  title: 'Üyelik Sözleşmesi ve Kullanım Koşulları',
};

export default function UyelikSozlesmesiPage() {
  return <LegalDocumentView doc={LEGAL_DOCUMENTS['uyelik-sozlesmesi']} />;
}
