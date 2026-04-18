from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation
from xml.etree import ElementTree

import httpx
from sqlalchemy import Select, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.models.exchange_rate import ExchangeRate
from app.schemas.exchange_rate import ExchangeRateRowResponse

TCMB_URL_TEMPLATE = "https://www.tcmb.gov.tr/kurlar/{year_month}/{day_month_year}.xml"
RATE_TYPE_FOREX_BUYING = "FOREX_BUYING"


@dataclass
class _TcmbParsedRate:
    currency_code: str
    unit: int
    value: Decimal


@dataclass
class ExchangeRateResolveResult:
    requested_date: date
    resolved_date: date
    used_fallback: bool
    rates: list[ExchangeRateRowResponse]


class TcmbExchangeRateService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    @staticmethod
    def _build_tcmb_url(rate_date: date) -> str:
        return TCMB_URL_TEMPLATE.format(
            year_month=rate_date.strftime("%Y%m"),
            day_month_year=rate_date.strftime("%d%m%Y"),
        )

    @staticmethod
    def _parse_decimal(raw_value: str) -> Decimal | None:
        normalized = raw_value.strip().replace(",", ".")
        if not normalized:
            return None
        try:
            value = Decimal(normalized)
        except InvalidOperation:
            return None
        if value <= 0:
            return None
        return value

    @classmethod
    def _parse_tcmb_xml(cls, xml_text: str) -> list[_TcmbParsedRate]:
        try:
            root = ElementTree.fromstring(xml_text)
        except ElementTree.ParseError as exc:
            raise ERPException(status_code=502, detail="TCMB yanıtı ayrıştırılamadı.") from exc

        parsed: list[_TcmbParsedRate] = []
        for currency_node in root.findall("Currency"):
            currency_code = (currency_node.attrib.get("CurrencyCode") or "").strip().upper()
            if len(currency_code) != 3:
                continue

            forex_buying_text = currency_node.findtext("ForexBuying", default="").strip()
            value = cls._parse_decimal(forex_buying_text)
            if value is None:
                continue

            unit_text = currency_node.findtext("Unit", default="1").strip()
            try:
                unit = int(unit_text)
            except ValueError:
                unit = 1
            if unit <= 0:
                unit = 1

            parsed.append(
                _TcmbParsedRate(
                    currency_code=currency_code,
                    unit=unit,
                    value=value,
                ),
            )
        return parsed

    async def _fetch_rates_for_date(self, rate_date: date) -> tuple[str, list[_TcmbParsedRate]] | None:
        url = self._build_tcmb_url(rate_date)
        timeout = httpx.Timeout(15.0)
        async with httpx.AsyncClient(timeout=timeout) as client:
            response = await client.get(url)

        if response.status_code == 404:
            return None
        if response.status_code >= 400:
            raise ERPException(
                status_code=502,
                detail="TCMB servisine erişim sırasında hata oluştu.",
            )

        parsed = self._parse_tcmb_xml(response.text)
        if not parsed:
            return None
        return url, parsed

    async def _get_existing_rows(
        self,
        rate_date: date,
        currency_codes: list[str],
    ) -> dict[str, ExchangeRate]:
        stmt: Select[tuple[ExchangeRate]] = select(ExchangeRate).where(
            ExchangeRate.rate_date == rate_date,
            ExchangeRate.rate_type == RATE_TYPE_FOREX_BUYING,
            ExchangeRate.currency_code.in_(currency_codes),
        )
        result = await self._session.execute(stmt)
        rows = result.scalars().all()
        return {row.currency_code: row for row in rows}

    async def pull_and_upsert_for_date(
        self,
        requested_date: date,
        max_fallback_days: int = 7,
    ) -> ExchangeRateResolveResult:
        for offset in range(max_fallback_days + 1):
            candidate_date = requested_date - timedelta(days=offset)
            fetched = await self._fetch_rates_for_date(candidate_date)
            if fetched is None:
                continue

            source_url, parsed_rates = fetched
            codes = [item.currency_code for item in parsed_rates]
            existing_by_code = await self._get_existing_rows(candidate_date, codes)
            now_rows: list[ExchangeRate] = []

            for item in parsed_rates:
                row = existing_by_code.get(item.currency_code)
                if row is None:
                    row = ExchangeRate(
                        rate_date=candidate_date,
                        currency_code=item.currency_code,
                        rate_type=RATE_TYPE_FOREX_BUYING,
                        unit=item.unit,
                        value=item.value,
                        source_url=source_url,
                    )
                    self._session.add(row)
                else:
                    row.unit = item.unit
                    row.value = item.value
                    row.source_url = source_url
                now_rows.append(row)

            await self._session.flush()
            now_rows.sort(key=lambda row: row.currency_code)
            response_rows = [ExchangeRateRowResponse.model_validate(row) for row in now_rows]
            return ExchangeRateResolveResult(
                requested_date=requested_date,
                resolved_date=candidate_date,
                used_fallback=(candidate_date != requested_date),
                rates=response_rows,
            )

        raise ERPException(
            status_code=404,
            detail="Seçilen tarih ve fallback aralığında TCMB kuru bulunamadı.",
        )

    async def get_rates_by_date(
        self,
        requested_date: date,
        currency_code: str | None = None,
        max_fallback_days: int = 7,
    ) -> ExchangeRateResolveResult:
        normalized_currency = currency_code.strip().upper() if currency_code else None
        for offset in range(max_fallback_days + 1):
            candidate_date = requested_date - timedelta(days=offset)
            stmt: Select[tuple[ExchangeRate]] = select(ExchangeRate).where(
                ExchangeRate.rate_date == candidate_date,
                ExchangeRate.rate_type == RATE_TYPE_FOREX_BUYING,
            )
            if normalized_currency:
                stmt = stmt.where(ExchangeRate.currency_code == normalized_currency)
            stmt = stmt.order_by(ExchangeRate.currency_code)

            result = await self._session.execute(stmt)
            rows = result.scalars().all()
            if not rows:
                continue

            return ExchangeRateResolveResult(
                requested_date=requested_date,
                resolved_date=candidate_date,
                used_fallback=(candidate_date != requested_date),
                rates=[ExchangeRateRowResponse.model_validate(row) for row in rows],
            )

        raise ERPException(
            status_code=404,
            detail="İstenen tarih aralığında kayıtlı genel kur bulunamadı.",
        )
