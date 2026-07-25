import re
import uuid
from decimal import Decimal
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import DuplicateRecordError
from app.models.finance.branch import Branch
from app.models.partner import Partner
from app.models.partner_branch import PartnerBranch
from app.repositories.partner_repository import PartnerRepository
from app.services.accounting_setup_service import AccountingSetupService
from app.schemas.partner import (
    PartnerAddressCreate,
    PartnerContactCreate,
    PartnerCreate,
    PartnerPatch,
    PartnerResponse,
    is_valid_tckn,
    is_valid_vkn,
)

_LEGACY_CODE_RE = re.compile(r"^[A-Z0-9._-]{3,32}$")
_AUTO_CODE_RE = re.compile(r"^[A-Z0-9]{10}$")


class PartnerService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = PartnerRepository(session)

    def _normalize_code(self, code: str) -> str:
        return code.strip().upper()

    def _validate_partner_code(self, code: str, *, allow_legacy: bool) -> None:
        if allow_legacy and _LEGACY_CODE_RE.match(code):
            return
        if not _AUTO_CODE_RE.match(code) or code[-1].isalpha():
            raise ValueError("Partner kodu 10 karakter olmalı, yalnızca harf/rakam içermeli ve son karakteri rakam olmalıdır.")

    def _normalize_tax_id(self, tax_id: str | None) -> str | None:
        if not tax_id:
            return None
        digits = re.sub(r"\D", "", tax_id)
        return digits or None

    def _validate_tax_id(self, tax_id: str | None, *, allow_legacy: bool) -> None:
        """VKN/TCKN algoritma doğrulaması.

        allow_legacy=True → değeri değişmeyen mevcut kayıtlar için doğrulama atlanır;
        böylece eski/hatalı veriye sahip cariler düzenlenebilir kalır
        (bkz. _validate_partner_code ile aynı yaklaşım).
        """
        if not tax_id or allow_legacy:
            return
        if len(tax_id) == 10:
            if not is_valid_vkn(tax_id):
                raise ValueError("Geçersiz VKN. Vergi kimlik numarasının doğrulama basamağı hatalı.")
        elif len(tax_id) == 11:
            if not is_valid_tckn(tax_id):
                raise ValueError("Geçersiz TCKN. T.C. kimlik numarasının doğrulama basamağı hatalı.")
        else:
            raise ValueError("VKN 10 hane, TCKN 11 hane olmalıdır.")

    def _validate_address_defaults(self, addresses: list[dict[str, Any]]) -> None:
        inv = sum(1 for a in addresses if a.get("is_default_invoice"))
        dlv = sum(1 for a in addresses if a.get("is_default_delivery"))
        if inv > 1:
            raise ValueError("En fazla bir varsayılan fatura adresi seçilebilir.")
        if dlv > 1:
            raise ValueError("En fazla bir varsayılan sevk adresi seçilebilir.")

    def _ensure_sub_id(self, raw: str | None) -> str:
        if raw and str(raw).strip():
            try:
                return str(uuid.UUID(str(raw).strip()))
            except ValueError:
                return str(uuid.uuid4())
        return str(uuid.uuid4())

    def _dump_addresses(self, items: list[PartnerAddressCreate]) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        for a in items:
            d = a.model_dump()
            incoming = d.pop("id", None)
            d["id"] = self._ensure_sub_id(incoming)
            out.append(d)
        return out

    def _dump_contacts(self, items: list[PartnerContactCreate] | None) -> list[dict[str, Any]]:
        if not items:
            return []
        out: list[dict[str, Any]] = []
        for c in items:
            d = c.model_dump()
            incoming = d.pop("id", None)
            d["id"] = self._ensure_sub_id(incoming)
            out.append(d)
        return out

    def _dump_customer(self, customer: Any | None) -> dict[str, Any] | None:
        if customer is None:
            return None
        data = customer.model_dump()
        data.pop("credit_limit", None)
        return data

    def _credit_from_create(self, data: PartnerCreate) -> tuple[Decimal | None, str, bool]:
        lim: Decimal | None = data.credit_limit
        if lim is None and data.customer is not None and data.customer.credit_limit is not None:
            lim = Decimal(str(data.customer.credit_limit))
        elif lim is not None:
            lim = Decimal(str(lim))
        cur = (data.credit_limit_currency or "TRY").strip().upper()[:3]
        return lim, cur, bool(data.credit_blocked)

    def _dump_supplier(self, supplier: Any | None) -> dict[str, Any] | None:
        if supplier is None:
            return None
        data = supplier.model_dump()
        accounts = data.get("bank_accounts") or []
        for account in accounts:
            incoming = account.pop("id", None) if isinstance(account, dict) else None
            account["id"] = self._ensure_sub_id(incoming)
        return data

    def _to_response(self, p: Partner, *, branch_ids: list[uuid.UUID] | None = None) -> PartnerResponse:
        tags = p.tags if isinstance(p.tags, list) else []
        addresses = p.addresses if isinstance(p.addresses, list) else []
        contacts = p.contacts if isinstance(p.contacts, list) else []
        return PartnerResponse(
            id=p.id,
            code=p.code,
            partner_type=p.partner_type,
            status=p.status,
            legal_name=p.legal_name,
            first_name=p.first_name,
            last_name=p.last_name,
            search_name=p.search_name,
            group_code=p.group_code,
            tags=tags,
            note=p.note,
            country=p.country,
            tax_id=p.tax_id,
            tax_office=p.tax_office,
            mersis_no=p.mersis_no,
            trade_registry_no=p.trade_registry_no,
            phone1=p.phone1,
            phone2=p.phone2,
            email1=p.email1,
            email2=p.email2,
            website=p.website,
            credit_limit=p.credit_limit,
            credit_limit_currency=p.credit_limit_currency or "TRY",
            credit_blocked=bool(p.credit_blocked),
            addresses=addresses,
            contacts=contacts,
            roles={
                "is_customer": bool(p.is_customer),
                "is_supplier": bool(p.is_supplier),
                "is_personnel": bool(p.is_personnel),
            },
            customer=p.customer_json,
            supplier=p.supplier_json,
            created_at=p.created_at,
            updated_at=p.updated_at,
            created_by=p.created_by,
            updated_by=p.updated_by,
            all_branches=bool(p.all_branches),
            branch_ids=branch_ids or [],
        )

    async def _branch_ids_map(self, partner_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[uuid.UUID]]:
        if not partner_ids:
            return {}
        stmt = select(PartnerBranch.partner_id, PartnerBranch.branch_id).where(
            PartnerBranch.partner_id.in_(partner_ids),
        )
        r = await self._session.execute(stmt)
        out: dict[uuid.UUID, list[uuid.UUID]] = {}
        for pid, bid in r.all():
            out.setdefault(pid, []).append(bid)
        return out

    async def _apply_partner_branches(
        self,
        partner_id: uuid.UUID,
        *,
        all_branches: bool,
        branch_ids: list[uuid.UUID],
    ) -> None:
        await self._session.execute(delete(PartnerBranch).where(PartnerBranch.partner_id == partner_id))
        if all_branches:
            return
        ids = list(dict.fromkeys(branch_ids))
        if not ids:
            def_br = await AccountingSetupService(self._session).get_default_branch()
            if not def_br:
                raise ValueError("Şube tanımı yok; varsayılan şube atanamadı.")
            ids = [def_br.id]
        for bid in ids:
            br = await self._session.get(Branch, bid)
            if not br or not br.is_active:
                raise ValueError("Geçersiz veya pasif şube seçildi.")
            self._session.add(PartnerBranch(partner_id=partner_id, branch_id=bid))
        await self._session.flush()

    async def list_partners(
        self,
        *,
        skip: int = 0,
        limit: int = 200,
        status: str | None = None,
    ) -> list[PartnerResponse]:
        rows = await self._repo.list_ordered(skip=skip, limit=limit, status=status)
        bmap = await self._branch_ids_map([p.id for p in rows])
        return [self._to_response(p, branch_ids=bmap.get(p.id, [])) for p in rows]

    async def get_partner(self, partner_id: uuid.UUID) -> PartnerResponse | None:
        p = await self._repo.get_by_id(partner_id)
        if not p:
            return None
        bmap = await self._branch_ids_map([p.id])
        return self._to_response(p, branch_ids=bmap.get(p.id, []))

    async def create_partner(self, data: PartnerCreate, *, user_id: uuid.UUID) -> PartnerResponse:
        code = self._normalize_code(data.code)
        self._validate_partner_code(code, allow_legacy=False)

        existing = await self._repo.get_by_code(code)
        if existing:
            raise DuplicateRecordError("Bu partner kodu zaten kullanılıyor.")
        normalized_tax_id = self._normalize_tax_id(data.tax_id)
        self._validate_tax_id(normalized_tax_id, allow_legacy=False)
        if normalized_tax_id:
            existing_tax = await self._repo.get_by_tax_id(normalized_tax_id)
            if existing_tax:
                raise DuplicateRecordError("Bu VKN/TCKN zaten kullanılıyor.")

        addresses = self._dump_addresses(data.addresses)
        self._validate_address_defaults(addresses)
        contacts = self._dump_contacts(data.contacts)

        tags = data.tags or []

        customer_json = self._dump_customer(data.customer) if data.roles.is_customer else None
        supplier_json = self._dump_supplier(data.supplier) if data.roles.is_supplier else None
        cl, clc, clb = self._credit_from_create(data)

        row = Partner(
            code=code,
            partner_type=data.partner_type,
            status="ACTIVE",
            all_branches=data.all_branches,
            legal_name=data.legal_name.strip() if data.legal_name else None,
            first_name=data.first_name.strip() if data.first_name else None,
            last_name=data.last_name.strip() if data.last_name else None,
            search_name=data.search_name.strip() if data.search_name else None,
            group_code=data.group_code.strip() if data.group_code else None,
            tags=tags,
            note=data.note.strip() if data.note else None,
            country=data.country,
            tax_id=normalized_tax_id,
            tax_office=data.tax_office.strip() if data.tax_office else None,
            mersis_no=data.mersis_no.strip() if data.mersis_no else None,
            trade_registry_no=data.trade_registry_no.strip() if data.trade_registry_no else None,
            phone1=data.phone1.strip() if data.phone1 else None,
            phone2=data.phone2.strip() if data.phone2 else None,
            email1=data.email1.strip() if data.email1 else None,
            email2=data.email2.strip() if data.email2 else None,
            website=data.website.strip() if data.website else None,
            addresses=addresses,
            contacts=contacts,
            is_customer=data.roles.is_customer,
            is_supplier=data.roles.is_supplier,
            is_personnel=data.roles.is_personnel,
            customer_json=customer_json,
            supplier_json=supplier_json,
            credit_limit=cl,
            credit_limit_currency=clc,
            credit_blocked=clb,
            created_by=user_id,
            updated_by=user_id,
        )
        created = await self._repo.create(row)
        await self._apply_partner_branches(
            created.id,
            all_branches=data.all_branches,
            branch_ids=data.branch_ids,
        )
        bmap = await self._branch_ids_map([created.id])
        return self._to_response(created, branch_ids=bmap.get(created.id, []))

    async def replace_partner(
        self,
        partner_id: uuid.UUID,
        data: PartnerCreate,
        *,
        user_id: uuid.UUID,
    ) -> PartnerResponse | None:
        p = await self._repo.get_by_id(partner_id)
        if not p:
            return None

        code = self._normalize_code(data.code)
        self._validate_partner_code(code, allow_legacy=code == p.code)

        if code != p.code:
            existing = await self._repo.get_by_code(code)
            if existing:
                raise DuplicateRecordError("Bu partner kodu zaten kullanılıyor.")

        normalized_tax_id = self._normalize_tax_id(data.tax_id)
        self._validate_tax_id(normalized_tax_id, allow_legacy=normalized_tax_id == p.tax_id)
        if normalized_tax_id and normalized_tax_id != p.tax_id:
            existing_tax = await self._repo.get_by_tax_id(normalized_tax_id)
            if existing_tax:
                raise DuplicateRecordError("Bu VKN/TCKN zaten kullanılıyor.")

        addresses = self._dump_addresses(data.addresses)
        self._validate_address_defaults(addresses)
        contacts = self._dump_contacts(data.contacts)

        tags = data.tags or []

        customer_json = self._dump_customer(data.customer) if data.roles.is_customer else None
        supplier_json = self._dump_supplier(data.supplier) if data.roles.is_supplier else None

        p.code = code
        p.partner_type = data.partner_type
        p.legal_name = data.legal_name.strip() if data.legal_name else None
        p.first_name = data.first_name.strip() if data.first_name else None
        p.last_name = data.last_name.strip() if data.last_name else None
        p.search_name = data.search_name.strip() if data.search_name else None
        p.group_code = data.group_code.strip() if data.group_code else None
        p.tags = tags
        p.note = data.note.strip() if data.note else None
        p.country = data.country
        p.tax_id = normalized_tax_id
        p.tax_office = data.tax_office.strip() if data.tax_office else None
        p.mersis_no = data.mersis_no.strip() if data.mersis_no else None
        p.trade_registry_no = data.trade_registry_no.strip() if data.trade_registry_no else None
        p.phone1 = data.phone1.strip() if data.phone1 else None
        p.phone2 = data.phone2.strip() if data.phone2 else None
        p.email1 = data.email1.strip() if data.email1 else None
        p.email2 = data.email2.strip() if data.email2 else None
        p.website = data.website.strip() if data.website else None
        p.addresses = addresses
        p.contacts = contacts
        p.is_customer = data.roles.is_customer
        p.is_supplier = data.roles.is_supplier
        p.is_personnel = data.roles.is_personnel
        p.customer_json = customer_json
        p.supplier_json = supplier_json
        p.all_branches = data.all_branches
        p.updated_by = user_id
        cl, clc, clb = self._credit_from_create(data)
        p.credit_limit = cl
        p.credit_limit_currency = clc
        p.credit_blocked = clb

        await self._session.flush()
        await self._apply_partner_branches(
            p.id,
            all_branches=data.all_branches,
            branch_ids=data.branch_ids,
        )
        await self._session.refresh(p)
        bmap = await self._branch_ids_map([p.id])
        return self._to_response(p, branch_ids=bmap.get(p.id, []))

    async def patch_partner(
        self,
        partner_id: uuid.UUID,
        body: PartnerPatch,
        *,
        user_id: uuid.UUID,
    ) -> PartnerResponse | None:
        p = await self._repo.get_by_id(partner_id)
        if not p:
            return None

        changed = False
        if body.status is not None and body.status != p.status:
            p.status = body.status
            changed = True
        if body.note is not None:
            p.note = body.note.strip() or None
            changed = True
        if body.search_name is not None:
            p.search_name = body.search_name.strip() or None
            changed = True
        if body.phone1 is not None:
            p.phone1 = body.phone1.strip() or None
            changed = True
        if body.email1 is not None:
            p.email1 = body.email1.strip() or None
            changed = True
        if "credit_limit" in body.model_fields_set:
            p.credit_limit = Decimal(str(body.credit_limit)) if body.credit_limit is not None else None
            changed = True
        if body.credit_limit_currency is not None:
            p.credit_limit_currency = body.credit_limit_currency.strip().upper()[:3]
            changed = True
        if body.credit_blocked is not None:
            p.credit_blocked = bool(body.credit_blocked)
            changed = True

        if changed:
            p.updated_by = user_id
        await self._session.flush()
        await self._session.refresh(p)
        bmap = await self._branch_ids_map([p.id])
        return self._to_response(p, branch_ids=bmap.get(p.id, []))
