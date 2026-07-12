/**
 * e-Belge modülü tip tanımları.
 *
 * NOT: Bu tipler hem mock veriyi hem de ileride backend'ten gelecek (Nes Bilgi
 * entegratörü üzerinden GİB) gerçek veriyi karşılayacak şekilde tasarlandı.
 * Backend bağlandığında `mockData.ts` yerine servis katmanı bu tipleri döndürür.
 */

export type EbTab =
  | 'overview'
  | 'outbox'
  | 'inbox'
  | 'archive'
  | 'despatch'
  | 'query'
  | 'errors'
  | 'create'
  | 'sales';

export type EBelgeType = 'e-Fatura' | 'e-Arşiv' | 'e-İrsaliye' | 'e-Müstahsil';

export type PillVariant = 'success' | 'warning' | 'danger' | 'info' | 'default' | 'primary';

/** GİB akış hattı (4 adım): oluşturuldu → gönderildi → GİB onayı → yanıt. */
export type PipelineStep = 'done' | 'now' | 'err' | '';

export interface StatusPill {
  variant: PillVariant;
  label: string;
}

/** Giden e-Belge (Giden / e-Arşiv / e-İrsaliye sekmeleri). */
export interface OutgoingDoc {
  id: string;
  no: string;
  date: string;
  type: EBelgeType;
  typePill: PillVariant | 'despatch';
  customer: string;
  customerCode: string;
  vkn: string;
  vknError?: boolean;
  amount: string;
  amountRaw: number;
  steps: [PipelineStep, PipelineStep, PipelineStep, PipelineStep];
  pipelineLabel: string;
  pipelineError?: boolean;
  uuid: string;
  uuidFull?: string;
  envNo: string;
  response: StatusPill | null;
  /** 'draft' satırlarında belge no soluk gösterilir. */
  draft?: boolean;
  rejected?: boolean;
}

/** Gelen e-Belge (Gelen sekmesi). */
export interface IncomingDoc {
  id: string;
  no: string;
  date: string;
  sender: string;
  senderCode: string;
  vkn: string;
  type: EBelgeType;
  typePill: PillVariant | 'despatch';
  amount: string;
  scenario: 'TICARI' | 'TEMEL';
  remaining: string;
  remainingVariant: 'normal' | 'warning' | 'critical' | 'muted';
  status: StatusPill;
  /** Yanıt verilebilir (Kabul/Red) mı yoksa salt görüntülenir mi? */
  actionable: boolean;
  selected?: boolean;
  rowVariant?: 'warning';
}

export interface ErrorRow {
  id: string;
  no: string;
  type: EBelgeType;
  typePill: PillVariant | 'despatch';
  customer: string;
  code: string;
  description: string;
  firstAttempt: string;
  attempts: string;
  attemptVariant: PillVariant;
  actionLabel: string;
  rejected?: boolean;
}

export interface FeedItem {
  id: string;
  icon: 'success' | 'info' | 'danger' | 'warn';
  iconKind: 'check' | 'send' | 'alert' | 'inbox' | 'clock';
  title: string;
  subtitle: string;
  time: string;
}

export interface MetricCard {
  tone: 'primary' | 'success' | 'warning' | 'danger';
  label: string;
  value: string;
  valueDanger?: boolean;
  sub: string;
  trend: string;
  trendKind: 'up' | 'down' | 'flat';
}

export interface RecentQuery {
  vkn: string;
  title: string;
  type: EBelgeType;
  typePill: PillVariant;
  date: string;
  status: StatusPill;
}

/** Belge detay drawer'ı için zaman çizelgesi olayı. */
export interface TimelineEvent {
  dot: 'success' | 'warn' | 'err' | 'primary' | '';
  title: string;
  detail?: string;
  meta?: string;
  time: string;
}

export interface DocAttachment {
  label: string;
  meta: string;
  color: string;
}

export interface DocDetail {
  eyebrow: string;
  no: string;
  meta: string;
  badges: { variant: PillVariant | 'ghost'; label: string }[];
  timeline: TimelineEvent[];
  info: { k: string; v: string; mono?: boolean; link?: boolean }[];
  xml: string;
  attachments: DocAttachment[];
}
