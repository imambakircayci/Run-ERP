"""Admin finans özeti — license_activation_requests üzerinden tahsilat ve pipeline."""

from __future__ import annotations

import calendar
from collections import defaultdict
from collections.abc import Sequence
from datetime import date, datetime, timedelta, timezone
from typing import Literal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.license_activation_request import LicenseActivationRequest
from app.models.tenant import Tenant
from app.schemas.admin_finance import (
    AdminFinanceCalendarResponse,
    AdminFinanceDayDetailResponse,
    AdminFinanceOverviewResponse,
    CurrencyAmount,
    FinanceBucket,
    FinanceCalendarDayCell,
    FinancePendingSnapshot,
    FinancePeriodSummary,
    FinanceRangeTotals,
    FinanceTenantDayRow,
)


def _utc_bounds(date_from: date, date_to: date) -> tuple[datetime, datetime]:
    """date_to dahil: [date_from 00:00 UTC, date_to+1 gün 00:00 UTC)."""
    start = datetime(date_from.year, date_from.month, date_from.day, tzinfo=timezone.utc)
    end_excl = datetime(date_to.year, date_to.month, date_to.day, tzinfo=timezone.utc) + timedelta(days=1)
    return start, end_excl


class AdminFinanceService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    @staticmethod
    def _day_key_from_bucket(val: datetime | object | None) -> str | None:
        if val is None:
            return None
        if isinstance(val, datetime):
            return val.date().isoformat()
        return str(val)[:10]

    async def get_calendar_month(self, year: int, month: int) -> AdminFinanceCalendarResponse:
        if month < 1 or month > 12:
            month = max(1, min(12, month))
        last_day = calendar.monthrange(year, month)[1]
        day_keys = [date(year, month, d).isoformat() for d in range(1, last_day + 1)]
        day_key_set = set(day_keys)

        first = date(year, month, 1)
        if month == 12:
            next_first = date(year + 1, 1, 1)
        else:
            next_first = date(year, month + 1, 1)
        start = datetime(first.year, first.month, first.day, tzinfo=timezone.utc)
        end_excl = datetime(next_first.year, next_first.month, next_first.day, tzinfo=timezone.utc)

        pending_snapshot = await self._pending_snapshot()

        day_a = func.date_trunc("day", LicenseActivationRequest.reviewed_at).label("d")
        stmt_app = (
            select(
                day_a,
                LicenseActivationRequest.currency,
                func.count().label("n"),
                func.coalesce(func.sum(LicenseActivationRequest.total_amount), 0).label("amt"),
            )
            .where(
                LicenseActivationRequest.status == "approved",
                LicenseActivationRequest.reviewed_at.isnot(None),
                LicenseActivationRequest.reviewed_at >= start,
                LicenseActivationRequest.reviewed_at < end_excl,
            )
            .group_by(day_a, LicenseActivationRequest.currency)
        )
        res_app = await self._session.execute(stmt_app)
        app_amt: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
        app_req: dict[str, int] = defaultdict(int)
        for r in res_app.all():
            dk = self._day_key_from_bucket(r.d)
            if not dk or dk not in day_key_set:
                continue
            c = str(r.currency)
            app_amt[dk][c] += float(r.amt)
            app_req[dk] += int(r.n)

        day_p = func.date_trunc("day", LicenseActivationRequest.created_at).label("d")
        stmt_pend = (
            select(
                day_p,
                LicenseActivationRequest.currency,
                func.count().label("n"),
                func.coalesce(func.sum(LicenseActivationRequest.total_amount), 0).label("amt"),
            )
            .where(
                LicenseActivationRequest.status == "pending",
                LicenseActivationRequest.created_at >= start,
                LicenseActivationRequest.created_at < end_excl,
            )
            .group_by(day_p, LicenseActivationRequest.currency)
        )
        res_pend = await self._session.execute(stmt_pend)
        pend_amt: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
        pend_req: dict[str, int] = defaultdict(int)
        for r in res_pend.all():
            dk = self._day_key_from_bucket(r.d)
            if not dk or dk not in day_key_set:
                continue
            c = str(r.currency)
            pend_amt[dk][c] += float(r.amt)
            pend_req[dk] += int(r.n)

        days: dict[str, FinanceCalendarDayCell] = {}
        for dk in day_keys:
            days[dk] = FinanceCalendarDayCell(
                approved_amounts=[
                    CurrencyAmount(currency=c, amount=round(app_amt[dk][c], 2))
                    for c in sorted(app_amt[dk].keys())
                ],
                pending_created_amounts=[
                    CurrencyAmount(currency=c, amount=round(pend_amt[dk][c], 2))
                    for c in sorted(pend_amt[dk].keys())
                ],
                approved_request_count=app_req.get(dk, 0),
                pending_request_count=pend_req.get(dk, 0),
            )

        year_start = datetime(year, 1, 1, tzinfo=timezone.utc)
        year_end_excl = datetime(year + 1, 1, 1, tzinfo=timezone.utc)
        month_summary = FinancePeriodSummary(
            approved=await self._approved_totals_in_range(start, end_excl),
            pending_opened=await self._pending_created_totals_in_range(start, end_excl),
        )
        year_summary = FinancePeriodSummary(
            approved=await self._approved_totals_in_range(year_start, year_end_excl),
            pending_opened=await self._pending_created_totals_in_range(year_start, year_end_excl),
        )

        return AdminFinanceCalendarResponse(
            year=year,
            month=month,
            pending_snapshot=pending_snapshot,
            days=days,
            month_summary=month_summary,
            year_summary=year_summary,
        )

    async def get_day_detail(self, d: date) -> AdminFinanceDayDetailResponse:
        start, end_excl = _utc_bounds(d, d)

        stmt_app = (
            select(
                LicenseActivationRequest.tenant_id,
                Tenant.name,
                LicenseActivationRequest.currency,
                func.count().label("n"),
                func.coalesce(func.sum(LicenseActivationRequest.total_amount), 0).label("amt"),
                func.coalesce(func.sum(LicenseActivationRequest.seat_count), 0).label("seats"),
            )
            .select_from(LicenseActivationRequest)
            .join(Tenant, Tenant.id == LicenseActivationRequest.tenant_id)
            .where(
                LicenseActivationRequest.status == "approved",
                LicenseActivationRequest.reviewed_at.isnot(None),
                LicenseActivationRequest.reviewed_at >= start,
                LicenseActivationRequest.reviewed_at < end_excl,
            )
            .group_by(LicenseActivationRequest.tenant_id, Tenant.name, LicenseActivationRequest.currency)
            .order_by(Tenant.name, LicenseActivationRequest.currency)
        )
        ra = await self._session.execute(stmt_app)
        approved_rows = [
            FinanceTenantDayRow(
                tenant_id=str(r.tenant_id),
                tenant_name=str(r.name),
                currency=str(r.currency),
                total_amount=float(r.amt),
                request_count=int(r.n),
                seat_count=int(r.seats),
            )
            for r in ra.all()
        ]

        stmt_pend = (
            select(
                LicenseActivationRequest.tenant_id,
                Tenant.name,
                LicenseActivationRequest.currency,
                func.count().label("n"),
                func.coalesce(func.sum(LicenseActivationRequest.total_amount), 0).label("amt"),
                func.coalesce(func.sum(LicenseActivationRequest.seat_count), 0).label("seats"),
            )
            .select_from(LicenseActivationRequest)
            .join(Tenant, Tenant.id == LicenseActivationRequest.tenant_id)
            .where(
                LicenseActivationRequest.status == "pending",
                LicenseActivationRequest.created_at >= start,
                LicenseActivationRequest.created_at < end_excl,
            )
            .group_by(LicenseActivationRequest.tenant_id, Tenant.name, LicenseActivationRequest.currency)
            .order_by(Tenant.name, LicenseActivationRequest.currency)
        )
        rp = await self._session.execute(stmt_pend)
        pending_rows = [
            FinanceTenantDayRow(
                tenant_id=str(r.tenant_id),
                tenant_name=str(r.name),
                currency=str(r.currency),
                total_amount=float(r.amt),
                request_count=int(r.n),
                seat_count=int(r.seats),
            )
            for r in rp.all()
        ]

        return AdminFinanceDayDetailResponse(
            date=d.isoformat(),
            approved_by_tenant=approved_rows,
            pending_by_tenant=pending_rows,
        )

    async def get_overview(
        self,
        *,
        date_from: date,
        date_to: date,
        bucket: Literal["day", "month"],
    ) -> AdminFinanceOverviewResponse:
        if date_to < date_from:
            date_from, date_to = date_to, date_from

        start, end_excl = _utc_bounds(date_from, date_to)
        trunc = "month" if bucket == "month" else "day"

        pending_snapshot = await self._pending_snapshot()

        approved_buckets = await self._bucket_series(
            trunc=trunc,
            start=start,
            end_excl=end_excl,
            status="approved",
            time_col=LicenseActivationRequest.reviewed_at,
            require_time_not_null=True,
        )

        pending_created_buckets = await self._bucket_series(
            trunc=trunc,
            start=start,
            end_excl=end_excl,
            status="pending",
            time_col=LicenseActivationRequest.created_at,
            require_time_not_null=False,
        )

        approved_totals = await self._approved_totals_in_range(start, end_excl)

        return AdminFinanceOverviewResponse(
            date_from=date_from.isoformat(),
            date_to=date_to.isoformat(),
            bucket=bucket,
            pending_snapshot=pending_snapshot,
            approved_buckets=approved_buckets,
            pending_created_buckets=pending_created_buckets,
            approved_totals_in_range=approved_totals,
        )

    async def _pending_snapshot(self) -> FinancePendingSnapshot:
        stmt = (
            select(
                LicenseActivationRequest.currency,
                func.count().label("n"),
                func.coalesce(func.sum(LicenseActivationRequest.seat_count), 0).label("seats"),
                func.coalesce(func.sum(LicenseActivationRequest.total_amount), 0).label("amt"),
            )
            .where(LicenseActivationRequest.status == "pending")
            .group_by(LicenseActivationRequest.currency)
        )
        result = await self._session.execute(stmt)
        rows = result.all()
        if not rows:
            return FinancePendingSnapshot(request_count=0, seat_count=0, amounts=[])

        total_requests = sum(int(r.n) for r in rows)
        total_seats = sum(int(r.seats) for r in rows)
        amounts = [
            CurrencyAmount(currency=str(r.currency), amount=float(r.amt))
            for r in rows
        ]
        return FinancePendingSnapshot(
            request_count=total_requests,
            seat_count=total_seats,
            amounts=amounts,
        )

    async def _approved_totals_in_range(self, start: datetime, end_excl: datetime) -> FinanceRangeTotals:
        stmt = (
            select(
                LicenseActivationRequest.currency,
                func.count().label("n"),
                func.coalesce(func.sum(LicenseActivationRequest.seat_count), 0).label("seats"),
                func.coalesce(func.sum(LicenseActivationRequest.total_amount), 0).label("amt"),
            )
            .where(
                LicenseActivationRequest.status == "approved",
                LicenseActivationRequest.reviewed_at.isnot(None),
                LicenseActivationRequest.reviewed_at >= start,
                LicenseActivationRequest.reviewed_at < end_excl,
            )
            .group_by(LicenseActivationRequest.currency)
        )
        result = await self._session.execute(stmt)
        rows = result.all()
        if not rows:
            return FinanceRangeTotals(request_count=0, seat_count=0, amounts=[])

        req_count = sum(int(r.n) for r in rows)
        seats = sum(int(r.seats) for r in rows)
        amounts = [CurrencyAmount(currency=str(r.currency), amount=float(r.amt)) for r in rows]
        return FinanceRangeTotals(request_count=req_count, seat_count=seats, amounts=amounts)

    async def _pending_created_totals_in_range(self, start: datetime, end_excl: datetime) -> FinanceRangeTotals:
        stmt = (
            select(
                LicenseActivationRequest.currency,
                func.count().label("n"),
                func.coalesce(func.sum(LicenseActivationRequest.seat_count), 0).label("seats"),
                func.coalesce(func.sum(LicenseActivationRequest.total_amount), 0).label("amt"),
            )
            .where(
                LicenseActivationRequest.status == "pending",
                LicenseActivationRequest.created_at >= start,
                LicenseActivationRequest.created_at < end_excl,
            )
            .group_by(LicenseActivationRequest.currency)
        )
        result = await self._session.execute(stmt)
        rows = result.all()
        if not rows:
            return FinanceRangeTotals(request_count=0, seat_count=0, amounts=[])

        req_count = sum(int(r.n) for r in rows)
        seats = sum(int(r.seats) for r in rows)
        amounts = [CurrencyAmount(currency=str(r.currency), amount=float(r.amt)) for r in rows]
        return FinanceRangeTotals(request_count=req_count, seat_count=seats, amounts=amounts)

    async def _bucket_series(
        self,
        *,
        trunc: str,
        start: datetime,
        end_excl: datetime,
        status: str,
        time_col,
        require_time_not_null: bool,
    ) -> list[FinanceBucket]:
        bucket_expr = func.date_trunc(trunc, time_col).label("bucket")
        stmt = (
            select(
                bucket_expr,
                LicenseActivationRequest.currency,
                func.count().label("n"),
                func.coalesce(func.sum(LicenseActivationRequest.seat_count), 0).label("seats"),
                func.coalesce(func.sum(LicenseActivationRequest.total_amount), 0).label("amt"),
            )
            .where(
                LicenseActivationRequest.status == status,
                time_col >= start,
                time_col < end_excl,
            )
        )
        if require_time_not_null:
            stmt = stmt.where(time_col.isnot(None))

        stmt = stmt.group_by(bucket_expr, LicenseActivationRequest.currency).order_by(bucket_expr)
        result = await self._session.execute(stmt)
        rows: Sequence = result.all()

        out: list[FinanceBucket] = []
        for r in rows:
            b = r.bucket
            if b is None:
                continue
            if isinstance(b, datetime):
                period_start = b.date().isoformat()
            else:
                period_start = str(b)[:10]
            out.append(
                FinanceBucket(
                    period_start=period_start,
                    currency=str(r.currency),
                    request_count=int(r.n),
                    seat_count=int(r.seats),
                    total_amount=float(r.amt),
                )
            )
        return out
