/**
 * e-Belge modülü tip tanımları.
 *
 * Tüm ekranlar backend üzerinden GERÇEK veriyle çalışır (NES entegratörü → GİB);
 * mock veri katmanı yoktur. Bu tipler `services/ebelgeApi.ts` yanıtlarının şeklidir.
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

/** Belge detay drawer'ı için zaman çizelgesi olayı. */
export interface TimelineEvent {
  dot: 'success' | 'warn' | 'err' | 'primary' | '';
  title: string;
  detail?: string;
  meta?: string;
  time: string;
}

