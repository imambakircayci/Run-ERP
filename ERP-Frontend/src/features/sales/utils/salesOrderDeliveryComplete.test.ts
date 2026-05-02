/**
 * İrsaliye teslim seçici — NORMAL / RETURN süzüm kuralları (plan: doğrulama).
 */

import { describe, expect, it } from 'vitest';
import type { SalesOrderFlowSummaryItem } from '@/features/sales/services/salesApi';
import {
  deliveryFlowSummaryBaseEligible,
  filterFlowSummariesForDeliveryPickerKind,
  flowSummaryRowIsReturnOrder,
  orderFlowSummaryEligibleForDeliveryPicker,
  orderFlowSummaryEligibleForReturnWarehouseDelivery,
  orderFlowSummaryEligibleForTeslimat,
} from './salesOrderDeliveryComplete';

function row(partial: Partial<SalesOrderFlowSummaryItem>): SalesOrderFlowSummaryItem {
  return {
    id: partial.id ?? '00000000-0000-0000-0000-000000000001',
    partner_id: partial.partner_id ?? '00000000-0000-0000-0000-000000000002',
    order_date: partial.order_date ?? '2026-05-02',
    created_at: partial.created_at ?? '2026-05-02T08:00:00.000Z',
    updated_at: partial.updated_at ?? '2026-05-02T08:00:00.000Z',
    document_no: partial.document_no ?? null,
    reference_no: partial.reference_no ?? null,
    status: partial.status ?? 'CONFIRMED',
    currency_code: partial.currency_code ?? 'TRY',
    delivery_ratio: partial.delivery_ratio ?? 0,
    invoice_ratio: partial.invoice_ratio ?? 0,
    posted_delivery_count: partial.posted_delivery_count ?? 0,
    posted_invoice_count: partial.posted_invoice_count ?? 0,
    teklif_step: partial.teklif_step ?? 'none',
    siparis_step: partial.siparis_step ?? 'active',
    teslimat_step: partial.teslimat_step ?? 'partial',
    fatura_step: partial.fatura_step ?? 'pending',
    efatura_step: partial.efatura_step ?? 'pending',
    order_kind: partial.order_kind ?? 'NORMAL',
    ...partial,
  } as SalesOrderFlowSummaryItem;
}

describe('delivery picker eligibility', () => {
  it('eligible NORMAL row passes orderFlowSummaryEligibleForTeslimat only', () => {
    const n = row({ order_kind: 'NORMAL', delivery_note_policy: 'REQUIRED', status: 'CONFIRMED', teslimat_step: 'pending' });
    expect(orderFlowSummaryEligibleForTeslimat(n)).toBe(true);
    expect(flowSummaryRowIsReturnOrder(n)).toBe(false);
    expect(orderFlowSummaryEligibleForReturnWarehouseDelivery(n)).toBe(false);
    expect(orderFlowSummaryEligibleForDeliveryPicker(n)).toBe(true);
  });

  it('RETURN row excluded from teslim picker for NORMAL only helper', () => {
    const r = row({
      order_kind: 'RETURN',
      delivery_note_policy: 'REQUIRED',
      status: 'CONFIRMED',
      teslimat_step: 'partial',
    });
    expect(orderFlowSummaryEligibleForTeslimat(r)).toBe(false);
    expect(flowSummaryRowIsReturnOrder(r)).toBe(true);
    expect(orderFlowSummaryEligibleForReturnWarehouseDelivery(r)).toBe(true);
    expect(orderFlowSummaryEligibleForDeliveryPicker(r)).toBe(true);
  });

  it('deliveryFlowSummaryBaseEligible rejects NOT_USED policy', () => {
    const x = row({ delivery_note_policy: 'NOT_USED', status: 'CONFIRMED', teslimat_step: 'pending' });
    expect(deliveryFlowSummaryBaseEligible(x)).toBe(false);
  });

  it('filterFlowSummariesForDeliveryPickerKind separates kinds', () => {
    const a = row({
      id: 'a1111111-1111-4111-a111-111111111111',
      order_kind: 'NORMAL',
      delivery_note_policy: 'REQUIRED',
      teslimat_step: 'pending',
    });
    const b = row({
      id: 'b2222222-2222-4222-b222-222222222222',
      order_kind: 'RETURN',
      delivery_note_policy: 'REQUIRED',
      teslimat_step: 'pending',
    });
    const both = orderFlowSummaryEligibleForDeliveryPicker(a) && orderFlowSummaryEligibleForDeliveryPicker(b);
    expect(both).toBe(true);
    expect(filterFlowSummariesForDeliveryPickerKind([a, b], 'orders')).toHaveLength(1);
    expect(filterFlowSummariesForDeliveryPickerKind([a, b], 'returns')).toHaveLength(1);
    expect(filterFlowSummariesForDeliveryPickerKind([a, b], 'all')).toHaveLength(2);
  });
});
