"""Admin paneli gelir / lisans özet şemaları."""

from pydantic import BaseModel, Field


class CurrencyAmount(BaseModel):
    currency: str
    amount: float = Field(description="Toplam tutar")


class FinancePendingSnapshot(BaseModel):
    """Anlık bekleyen ödeme talepleri (henüz onaylanmamış)."""

    request_count: int
    seat_count: int
    amounts: list[CurrencyAmount]


class FinanceBucket(BaseModel):
    """Zaman dilimine göre toplamlar (onaylanan veya yeni oluşan bekleyen)."""

    period_start: str = Field(description="ISO tarih (UTC gün/ay başı)")
    currency: str
    request_count: int
    seat_count: int
    total_amount: float


class FinanceRangeTotals(BaseModel):
    """Seçilen tarih aralığında onaylanan işlemlerin toplamı."""

    request_count: int
    seat_count: int
    amounts: list[CurrencyAmount]


class FinancePeriodSummary(BaseModel):
    """Tahsil = onay tarihi aralıkta; yeni bekleyen = henüz onaysız ve oluşturulma tarihi aralıkta."""

    approved: FinanceRangeTotals
    pending_opened: FinanceRangeTotals


class AdminFinanceOverviewResponse(BaseModel):
    date_from: str
    date_to: str
    bucket: str
    pending_snapshot: FinancePendingSnapshot
    approved_buckets: list[FinanceBucket]
    pending_created_buckets: list[FinanceBucket]
    approved_totals_in_range: FinanceRangeTotals


class FinanceCalendarDayCell(BaseModel):
    """Tek gün — tahsil (onay tarihi) ve o gün oluşan bekleyen talepler."""

    approved_amounts: list[CurrencyAmount]
    pending_created_amounts: list[CurrencyAmount]
    approved_request_count: int
    pending_request_count: int


class AdminFinanceCalendarResponse(BaseModel):
    year: int
    month: int
    pending_snapshot: FinancePendingSnapshot
    days: dict[str, FinanceCalendarDayCell]
    month_summary: FinancePeriodSummary
    year_summary: FinancePeriodSummary


class FinanceTenantDayRow(BaseModel):
    tenant_id: str
    tenant_name: str
    currency: str
    total_amount: float
    request_count: int
    seat_count: int


class AdminFinanceDayDetailResponse(BaseModel):
    date: str
    approved_by_tenant: list[FinanceTenantDayRow]
    pending_by_tenant: list[FinanceTenantDayRow]
