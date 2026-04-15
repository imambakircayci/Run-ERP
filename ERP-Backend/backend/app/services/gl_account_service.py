from __future__ import annotations

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.finance.gl_account import GlAccount
from app.models.finance.gl_account_mapping import GlAccountMapping
from app.repositories.gl_account_mapping_repository import GlAccountMappingRepository
from app.repositories.gl_account_repository import GlAccountRepository
from app.schemas.accounting import GlAccountCreate, GlAccountImportRequest, GlAccountMappingCreate


class GlAccountService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = GlAccountRepository(session)
        self._map_repo = GlAccountMappingRepository(session)

    async def list_accounts(self, *, skip: int = 0, limit: int = 500) -> list[GlAccount]:
        return await self._repo.list_active(skip=skip, limit=limit)

    async def create_account(self, body: GlAccountCreate) -> GlAccount:
        existing = await self._repo.get_by_code(body.code.strip())
        if existing:
            raise ValueError(f"Bu hesap kodu zaten var: {body.code}")
        acc = GlAccount(
            code=body.code.strip(),
            name=body.name.strip(),
            account_type=body.account_type.strip(),
            account_class=body.account_class.strip() if body.account_class else None,
            normal_balance=body.normal_balance,
            is_reconciliation=body.is_reconciliation,
            reconciliation_kind=body.reconciliation_kind,
            parent_id=body.parent_id,
            is_postable=body.is_postable,
            currency_restriction=body.currency_restriction,
            is_active=body.is_active,
        )
        return await self._repo.create(acc)

    async def import_accounts(self, body: GlAccountImportRequest) -> dict[str, int]:
        created = 0
        updated = 0
        for item in body.accounts:
            code = item.code.strip()
            row = await self._repo.get_by_code(code)
            if row:
                if body.replace_existing:
                    row.name = item.name.strip()
                    row.account_type = item.account_type.strip()
                    row.account_class = item.account_class.strip() if item.account_class else None
                    row.normal_balance = item.normal_balance
                    row.is_reconciliation = item.is_reconciliation
                    row.reconciliation_kind = item.reconciliation_kind
                    row.is_postable = item.is_postable
                    await self._session.flush()
                    updated += 1
                continue
            acc = GlAccount(
                code=code,
                name=item.name.strip(),
                account_type=item.account_type.strip(),
                account_class=item.account_class.strip() if item.account_class else None,
                normal_balance=item.normal_balance,
                is_reconciliation=item.is_reconciliation,
                reconciliation_kind=item.reconciliation_kind,
                is_postable=item.is_postable,
            )
            await self._repo.create(acc)
            created += 1
        return {"created": created, "updated": updated}

    async def get_account(self, account_id: uuid.UUID) -> GlAccount | None:
        return await self._repo.get_by_id(account_id)

    async def list_mappings(self, *, skip: int = 0, limit: int = 200) -> list[GlAccountMapping]:
        return await self._map_repo.list_all(skip=skip, limit=limit)

    async def create_mapping(self, body: GlAccountMappingCreate) -> GlAccountMapping:
        row = GlAccountMapping(
            mapping_type=body.mapping_type.strip(),
            partner_role=body.partner_role,
            bank_account_id=body.bank_account_id,
            cash_journal_id=body.cash_journal_id,
            debit_account_id=body.debit_account_id,
            credit_account_id=body.credit_account_id,
            priority=body.priority,
            is_active=body.is_active,
            note=body.note,
        )
        return await self._map_repo.create_mapping(row)
