import EInvoiceMatchDetail from '@/features/procurement/EInvoiceMatchDetail';

export default async function EInvoiceMatchDetailPage({ params }: { params: Promise<{ uuid: string }> }) {
  const { uuid } = await params;
  return <EInvoiceMatchDetail uuid={uuid} />;
}
