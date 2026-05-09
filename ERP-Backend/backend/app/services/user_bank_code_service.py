from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.models.finance.user_bank_code import UserBankCode
from app.models.general_bank_code import GeneralBankCode
from app.schemas.general_bank_code import GeneralBankCodeResponse as GeneralBankCodeListItem
from app.schemas.general_bank_code import _norm_bank, _norm_bankcode
from app.schemas.user_bank_code import (
    UserBankCodeCreate,
    UserBankCodePutBody,
    UserBankCodeResponse,
    UserBankCodeUpdate,
)


class UserBankCodeService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def _get_general(self, bankcode: str, bank: str) -> GeneralBankCode | None:
        result = await self._session.execute(
            select(GeneralBankCode).where(
                GeneralBankCode.bankcode == bankcode,
                GeneralBankCode.bank == bank,
            ),
        )
        return result.scalar_one_or_none()

    async def _get_by_pk(
        self,
        company_code: str,
        bankcode: str,
        bank: str,
        branch: str,
        bank_acc_num: str,
    ) -> UserBankCode | None:
        result = await self._session.execute(
            select(UserBankCode).where(
                UserBankCode.company_code == company_code,
                UserBankCode.bankcode == bankcode,
                UserBankCode.bank == bank,
                UserBankCode.branch == branch,
                UserBankCode.bank_acc_num == bank_acc_num,
            ),
        )
        return result.scalar_one_or_none()

    def _merge_general(self, body: UserBankCodeCreate, gen: GeneralBankCode) -> UserBankCodeCreate:
        d = body.model_dump()
        if not (d.get("bankdesc") or "").strip():
            d["bankdesc"] = (gen.bankdesc or "").strip()
        if d.get("bankacc") is None or not str(d.get("bankacc") or "").strip():
            d["bankacc"] = gen.bankacc
        if d.get("checkacc") is None or not str(d.get("checkacc") or "").strip():
            d["checkacc"] = gen.checkacc
        if d.get("swift") is None or not str(d.get("swift") or "").strip():
            d["swift"] = gen.swift
        return UserBankCodeCreate(**d)

    async def list_general_templates(self) -> list[GeneralBankCodeListItem]:
        result = await self._session.execute(
            select(GeneralBankCode).order_by(GeneralBankCode.bankcode, GeneralBankCode.bank),
        )
        rows = result.scalars().all()
        return [GeneralBankCodeListItem.model_validate(r) for r in rows]

    async def list_distinct_branches_for_bank(self, bankcode: str, bank: str) -> list[dict[str, str]]:
        """Tenant uyarlamalarındaki (user_bank_codes) ilgili banka için benzersiz şube kodları."""
        try:
            bc = _norm_bankcode(bankcode)
            bk = _norm_bank(bank)
        except ValueError:
            return []
        result = await self._session.execute(
            select(UserBankCode.branch, UserBankCode.city, UserBankCode.district)
            .where(UserBankCode.bankcode == bc, UserBankCode.bank == bk)
            .order_by(UserBankCode.branch),
        )
        seen: set[str] = set()
        out: list[dict[str, str]] = []
        for br, city, district in result.all():
            if br in seen:
                continue
            seen.add(br)
            loc = ", ".join(x for x in (district or "", city or "") if x)
            label = f"{br} — {loc}" if loc else br
            out.append({"branch": br, "display_label": label})
        return out

    async def list_all(self) -> list[UserBankCodeResponse]:
        result = await self._session.execute(
            select(UserBankCode).order_by(
                UserBankCode.company_code,
                UserBankCode.bankcode,
                UserBankCode.bank,
                UserBankCode.branch,
            ),
        )
        rows = result.scalars().all()
        return [UserBankCodeResponse.model_validate(r) for r in rows]

    async def create(self, body: UserBankCodeCreate) -> UserBankCodeResponse:
        gen = await self._get_general(body.bankcode, body.bank)
        merged = self._merge_general(body, gen) if gen else body

        if await self._get_by_pk(
            merged.company_code,
            merged.bankcode,
            merged.bank,
            merged.branch,
            merged.bank_acc_num,
        ):
            raise ERPException(status_code=409, detail="Bu anahtar ile kayıt zaten var.")

        row = UserBankCode(
            company_code=merged.company_code,
            bankcode=merged.bankcode,
            bank=merged.bank,
            branch=merged.branch,
            bank_acc_num=merged.bank_acc_num,
            bankdesc=merged.bankdesc,
            iban=merged.iban,
            bankacc=merged.bankacc,
            currency=merged.currency,
            checkacc=merged.checkacc,
            swift=merged.swift,
            address_line1=merged.address_line1,
            address_line2=merged.address_line2,
            city=merged.city,
            district=merged.district,
            postal_code=merged.postal_code,
            country_code=merged.country_code,
        )
        self._session.add(row)
        await self._session.flush()
        return UserBankCodeResponse.model_validate(row)

    async def update(self, body: UserBankCodePutBody) -> UserBankCodeResponse:
        row = await self._get_by_pk(
            body.company_code,
            body.bankcode,
            body.bank,
            body.branch,
            body.bank_acc_num,
        )
        if row is None:
            raise ERPException(status_code=404, detail="Kayıt bulunamadı.")

        patch = UserBankCodeUpdate.model_validate(
            body.model_dump(
                exclude={"company_code", "bankcode", "bank", "branch", "bank_acc_num"},
                exclude_unset=True,
            ),
        )
        data = patch.model_dump(exclude_unset=True)
        for k, v in data.items():
            setattr(row, k, v)
        await self._session.flush()
        return UserBankCodeResponse.model_validate(row)

    async def delete(
        self,
        company_code: str,
        bankcode: str,
        bank: str,
        branch: str,
        bank_acc_num: str,
    ) -> None:
        row = await self._get_by_pk(company_code, bankcode, bank, branch, bank_acc_num)
        if row is None:
            raise ERPException(status_code=404, detail="Kayıt bulunamadı.")
        await self._session.delete(row)
