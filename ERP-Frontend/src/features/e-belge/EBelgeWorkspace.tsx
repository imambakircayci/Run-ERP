'use client';

import { useState } from 'react';
import type { EbTab, OutgoingDoc } from './types';
import { OverviewView } from './sections/OverviewView';
import { OutboxView } from './sections/OutboxView';
import { InboxView } from './sections/InboxView';
import { DespatchView } from './sections/DespatchView';
import { QueryView } from './sections/QueryView';
import { ErrorsView } from './sections/ErrorsView';
import { CreateInvoiceView } from './sections/CreateInvoiceView';
import { SendableView } from './sections/SendableView';
import { DocumentDrawer } from './components/DocumentDrawer';

const SECTION_META: Record<Exclude<EbTab, 'overview'>, { eyebrow: string; title: string; desc: string }> = {
  create: {
    eyebrow: 'e-BELGE · YENİ BELGE',
    title: 'Yeni e-Fatura / e-Arşiv',
    desc: 'Müşteriyi sorgulayın, kalemleri girin; GİB öncesi önizleyin, taslak kaydedin ya da gönderin.',
  },
  sales: {
    eyebrow: 'e-BELGE · GÖNDERİLECEKLER',
    title: 'Gönderilecek faturalar',
    desc: 'Muhasebeleşmiş satış faturalarını seçip e-Fatura / e-Arşiv olarak GİB’e gönderin.',
  },
  outbox: {
    eyebrow: 'e-BELGE · GİDEN',
    title: 'Giden e-Belgeler',
    desc: 'Gönderdiğiniz e-Fatura / e-Arşiv belgeleri, GİB durumları ve alıcı yanıtları.',
  },
  inbox: {
    eyebrow: 'e-BELGE · GELEN',
    title: 'Gelen e-Belgeler',
    desc: 'Tedarikçilerden gelen faturaları görüntüleyin, kabul veya reddedin.',
  },
  archive: {
    eyebrow: 'e-BELGE · e-ARŞİV',
    title: 'e-Arşiv belgeleri',
    desc: 'e-Arşiv kapsamındaki giden belgeler ve GİB durum takibi.',
  },
  despatch: {
    eyebrow: 'e-BELGE · e-İRSALİYE',
    title: 'e-İrsaliye',
    desc: 'Sevkiyat irsaliyeleri ve GİB durum takibi.',
  },
  query: {
    eyebrow: 'e-BELGE · MÜKELLEF',
    title: 'Mükellef sorgu',
    desc: 'VKN / TCKN ile GİB mükellef durumunu ve e-Fatura etiketlerini sorgulayın.',
  },
  errors: {
    eyebrow: 'e-BELGE · HATA KUYRUĞU',
    title: 'Hata kuyruğu',
    desc: 'Reddedilen / başarısız belgeler — manuel müdahale gerektirenler.',
  },
};

function SectionBanner({ eyebrow, title, desc }: { eyebrow: string; title: string; desc: string }) {
  return (
    <div className="page-banner eb-section-banner">
      <div className="pb-eyebrow">{eyebrow}</div>
      <div className="pb-row">
        <div className="pb-title">
          <h1>{title}</h1>
          <p>{desc}</p>
        </div>
      </div>
    </div>
  );
}

export function EBelgeWorkspace({ tab }: { tab: EbTab }) {
  const [doc, setDoc] = useState<OutgoingDoc | null>(null);
  const openDoc = (d: OutgoingDoc) => setDoc(d);
  const meta = tab === 'overview' ? null : SECTION_META[tab];

  return (
    <div className="eb-body">
      {/* Genel bakış: KPI'lı tam hero; diğer alt sekmeler: kompakt başlık şeridi */}
      {tab === 'overview' ? (
        <div className="page-banner">
          <div className="pb-eyebrow">e-BELGE · GİB ENTEGRASYONU · ÖZEL ENTEGRATÖR: NES</div>
          <div className="pb-row">
            <div className="pb-title">
              <h1>e-Belge yönetimi</h1>
              <p>e-Fatura, e-Arşiv, e-İrsaliye gönderim ve alımları, GİB durum takibi, mükellef sorgu — hepsi tek panelde.</p>
            </div>
            <div className="pb-kpis">
              <div className="pb-kpi">
                <span className="pb-kpi-lbl">Bu ay gönderim</span>
                <span className="pb-kpi-val">1.284</span>
                <span className="pb-kpi-sub">↑ 12% önceki aya göre</span>
              </div>
              <div className="pb-divider" />
              <div className="pb-kpi">
                <span className="pb-kpi-lbl">Başarı oranı</span>
                <span className="pb-kpi-val">%99.6</span>
                <span className="pb-kpi-sub">5 hata bekliyor</span>
              </div>
              <div className="pb-divider" />
              <div className="pb-kpi">
                <span className="pb-kpi-lbl">GİB onay süresi</span>
                <span className="pb-kpi-val">
                  12<span style={{ fontSize: 13, color: 'rgba(255,255,255,0.65)' }}>sn</span>
                </span>
                <span className="pb-kpi-sub">ortalama, son 24s</span>
              </div>
            </div>
          </div>
        </div>
      ) : meta ? (
        <SectionBanner eyebrow={meta.eyebrow} title={meta.title} desc={meta.desc} />
      ) : null}

      {/* Active section */}
      {tab === 'overview' ? <OverviewView /> : null}
      {tab === 'create' ? <CreateInvoiceView /> : null}
      {tab === 'sales' ? <SendableView /> : null}
      {tab === 'outbox' ? <OutboxView onOpenDoc={openDoc} /> : null}
      {tab === 'inbox' ? <InboxView /> : null}
      {tab === 'archive' ? <OutboxView lockedType="e-Arşiv" onOpenDoc={openDoc} /> : null}
      {tab === 'despatch' ? <DespatchView /> : null}
      {tab === 'query' ? <QueryView /> : null}
      {tab === 'errors' ? <ErrorsView /> : null}

      <DocumentDrawer doc={doc} onClose={() => setDoc(null)} />
    </div>
  );
}
