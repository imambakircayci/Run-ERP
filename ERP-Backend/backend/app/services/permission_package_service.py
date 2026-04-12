import uuid

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.models.permission_package import PermissionPackage, PermissionPackageItem
from app.schemas.permission_package import (
    PermissionPackageCreate,
    PermissionPackageItemResponse,
    PermissionPackageResponse,
    PermissionPackageUpdate,
    label_for_permission,
)


class PermissionPackageService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list_packages(self, *, active_only: bool = False) -> list[PermissionPackageResponse]:
        stmt = select(PermissionPackage).order_by(PermissionPackage.name.asc())
        if active_only:
            stmt = stmt.where(PermissionPackage.is_active.is_(True))
        result = await self._session.execute(stmt)
        rows = result.scalars().all()
        return [await self._to_response(row) for row in rows]

    async def get_package(self, package_id: uuid.UUID) -> PermissionPackageResponse:
        row = await self._session.get(PermissionPackage, package_id)
        if not row:
            raise ERPException(status_code=404, detail="Paket bulunamadı.")
        return await self._to_response(row)

    async def create_package(self, data: PermissionPackageCreate) -> PermissionPackageResponse:
        existing = await self._session.execute(
            select(PermissionPackage).where(PermissionPackage.name == data.name),
        )
        if existing.scalar_one_or_none():
            raise ERPException(status_code=400, detail="Bu isimde bir paket zaten var.")

        row = PermissionPackage(
            name=data.name,
            description=data.description.strip() if data.description else None,
            currency=data.currency,
            duration_months=data.duration_months,
            base_price=data.base_price,
            is_active=data.is_active,
        )
        self._session.add(row)
        await self._session.flush()
        await self._replace_items(row.id, data.items)
        await self._session.refresh(row)
        return await self._to_response(row)

    async def update_package(
        self,
        package_id: uuid.UUID,
        data: PermissionPackageUpdate,
    ) -> PermissionPackageResponse:
        row = await self._session.get(PermissionPackage, package_id)
        if not row:
            raise ERPException(status_code=404, detail="Paket bulunamadı.")

        if data.name is not None and data.name != row.name:
            dup = await self._session.execute(
                select(PermissionPackage).where(
                    PermissionPackage.name == data.name,
                    PermissionPackage.id != package_id,
                ),
            )
            if dup.scalar_one_or_none():
                raise ERPException(status_code=400, detail="Bu isimde bir paket zaten var.")
            row.name = data.name
        if data.description is not None:
            row.description = data.description.strip() if data.description else None
        if data.currency is not None:
            row.currency = data.currency
        if data.duration_months is not None:
            row.duration_months = data.duration_months
        if data.base_price is not None:
            row.base_price = data.base_price
        if data.is_active is not None:
            row.is_active = data.is_active
        if data.items is not None:
            await self._replace_items(package_id, data.items)

        await self._session.flush()
        await self._session.refresh(row)
        return await self._to_response(row)

    async def delete_package(self, package_id: uuid.UUID) -> None:
        row = await self._session.get(PermissionPackage, package_id)
        if not row:
            raise ERPException(status_code=404, detail="Paket bulunamadı.")
        await self._session.execute(
            delete(PermissionPackageItem).where(PermissionPackageItem.package_id == package_id),
        )
        await self._session.delete(row)

    async def list_package_items(self, package_id: uuid.UUID) -> list[PermissionPackageItem]:
        result = await self._session.execute(
            select(PermissionPackageItem)
            .where(PermissionPackageItem.package_id == package_id)
            .order_by(PermissionPackageItem.label_snapshot.asc()),
        )
        return list(result.scalars().all())

    async def _replace_items(self, package_id: uuid.UUID, items) -> None:
        await self._session.execute(
            delete(PermissionPackageItem).where(PermissionPackageItem.package_id == package_id),
        )
        for item in items:
            label, _, _ = label_for_permission(item.permission_key)
            self._session.add(
                PermissionPackageItem(
                    package_id=package_id,
                    permission_key=item.permission_key,
                    label_snapshot=label,
                    unit_price=item.unit_price,
                    is_default_selected=item.is_default_selected,
                ),
            )

    async def _to_response(self, row: PermissionPackage) -> PermissionPackageResponse:
        items = await self.list_package_items(row.id)
        return PermissionPackageResponse(
            id=row.id,
            name=row.name,
            description=row.description,
            currency=row.currency,
            duration_months=row.duration_months,
            base_price=float(row.base_price or 0),
            is_active=row.is_active,
            items=[
                PermissionPackageItemResponse(
                    id=item.id,
                    permission_key=item.permission_key,
                    label=label_for_permission(item.permission_key)[0],
                    group=label_for_permission(item.permission_key)[1],
                    kind=label_for_permission(item.permission_key)[2],
                    unit_price=float(item.unit_price or 0),
                    is_default_selected=item.is_default_selected,
                )
                for item in items
            ],
            created_at=row.created_at.isoformat() if row.created_at else "",
            updated_at=row.updated_at.isoformat() if row.updated_at else "",
        )
