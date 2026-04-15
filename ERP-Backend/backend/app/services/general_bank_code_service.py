from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.models.general_bank_code import GeneralBankCode
from app.schemas.general_bank_code import (
    GeneralBankCodeCreate,
    GeneralBankCodeResponse,
    GeneralBankCodeUpdate,
)


class GeneralBankCodeService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def _get_by_pk(self, bankcode: str, bank: str) -> GeneralBankCode | None:
        result = await self._session.execute(
            select(GeneralBankCode).where(
                GeneralBankCode.bankcode == bankcode,
                GeneralBankCode.bank == bank,
            ),
        )
        return result.scalar_one_or_none()

    async def list_all(self) -> list[GeneralBankCodeResponse]:
        result = await self._session.execute(
            select(GeneralBankCode).order_by(GeneralBankCode.bankcode, GeneralBankCode.bank),
        )
        rows = result.scalars().all()
        return [GeneralBankCodeResponse.model_validate(r) for r in rows]

    async def create(self, body: GeneralBankCodeCreate) -> GeneralBankCodeResponse:
        if await self._get_by_pk(body.bankcode, body.bank) is not None:
            raise ERPException(status_code=409, detail="Bu BANKCODE ve BANK kombinasyonu zaten var.")

        row = GeneralBankCode(
            bankcode=body.bankcode,
            bank=body.bank,
            bankdesc=body.bankdesc,
            bankacc=body.bankacc,
            currency=body.currency,
            checkacc=body.checkacc,
            swift=body.swift,
        )
        self._session.add(row)
        await self._session.flush()
        return GeneralBankCodeResponse.model_validate(row)

    async def update(
        self,
        bankcode: str,
        bank: str,
        body: GeneralBankCodeUpdate,
    ) -> GeneralBankCodeResponse:
        row = await self._get_by_pk(bankcode, bank)
        if row is None:
            raise ERPException(status_code=404, detail="Kayıt bulunamadı.")

        data = body.model_dump(exclude_unset=True)
        for k, v in data.items():
            setattr(row, k, v)
        await self._session.flush()
        return GeneralBankCodeResponse.model_validate(row)

    async def delete(self, bankcode: str, bank: str) -> None:
        row = await self._get_by_pk(bankcode, bank)
        if row is None:
            raise ERPException(status_code=404, detail="Kayıt bulunamadı.")
        await self._session.delete(row)
