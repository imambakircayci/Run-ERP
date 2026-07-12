"""Satış paketi (set / kit) servis katmanı.

Paket TANIMINI yönetir (liste / detay / kopya / durum geçişleri). Malzeme
bundle'ı (DYNAMIC/STATIC) ve onun arkasındaki **mal hareketi** mekanizmasına
DOKUNMAZ — burada yalnızca satış paketi başlık/satır CRUD'u vardır.
"""

import uuid
from collections.abc import Sequence
from datetime import date

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.core.procurement_document_number import max_numeric_suffix, procurement_doc_number
from app.models.inventory import MaterialMaster
from app.models.sales.sales_package import SalesPackage, SalesPackageLine
from app.schemas.sales_package import (
    SalesPackageCreate,
    SalesPackageLineCreate,
    SalesPackageLineRead,
    SalesPackageListItem,
    SalesPackageRead,
    SalesPackageUpdate,
)

PACKAGE_NUMBER_PREFIX = "PKG"


def build_auto_package_name(material_names: Sequence[str]) -> str:
    """Sabit formül: tek malzeme → adı; çoklu → ``"{ilk} + {n} kalem"``.

    Hiç (geçerli) malzeme yoksa ``"Paket"`` döner.
    """
    names = [n.strip() for n in material_names if n and n.strip()]
    if not names:
        return "Paket"
    if len(names) == 1:
        return names[0]
    return f"{names[0]} + {len(names) - 1} kalem"


def clone_line_inputs(lines: Sequence[SalesPackageLineRead | SalesPackageLine]) -> list[SalesPackageLineCreate]:
    """Mevcut satırlardan (id'siz) yeni create girdileri üret — kopyalama için."""
    return [
        SalesPackageLineCreate(
            line_no=li.line_no,
            material_id=li.material_id,
            quantity=li.quantity,
            uom_id=li.uom_id,
            unit_price=li.unit_price,
            discount_percent=li.discount_percent,
            is_mandatory=li.is_mandatory,
        )
        for li in lines
    ]


class SalesPackageService:
    def __init__(self, session: AsyncSession, *, tenant_id: uuid.UUID) -> None:
        self._session = session
        self._tenant_id = tenant_id

    # ----------------------------- numara -----------------------------

    async def generate_package_number(self, year: int | None = None) -> str:
        y = int(year or date.today().year)
        prefix = f"{PACKAGE_NUMBER_PREFIX}-{y}-"
        stmt = select(SalesPackage.package_no).where(
            SalesPackage.package_no.isnot(None),
            SalesPackage.package_no.like(f"{prefix}%"),
        )
        res = await self._session.execute(stmt)
        max_n = max_numeric_suffix([r[0] for r in res.all()], prefix)
        return procurement_doc_number(PACKAGE_NUMBER_PREFIX, y, max_n + 1)

    # --------------------------- otomatik isim ---------------------------

    async def _material_names_in_line_order(self, lines: Sequence[SalesPackageLineCreate]) -> list[str]:
        if not lines:
            return []
        ordered = sorted(lines, key=lambda li: li.line_no)
        ids = [li.material_id for li in ordered]
        rows = await self._session.execute(
            select(MaterialMaster.id, MaterialMaster.name).where(MaterialMaster.id.in_(ids)),
        )
        name_by_id = {mid: name for mid, name in rows.all()}
        return [name_by_id.get(mid, "") for mid in ids]

    async def build_auto_name_from_lines(self, lines: Sequence[SalesPackageLineCreate]) -> str:
        return build_auto_package_name(await self._material_names_in_line_order(lines))

    # ------------------------------ okuma ------------------------------

    async def get_package(self, package_id: uuid.UUID) -> SalesPackage | None:
        return await self._session.get(SalesPackage, package_id)

    async def _lines_for(self, package_id: uuid.UUID) -> list[SalesPackageLine]:
        res = await self._session.execute(
            select(SalesPackageLine)
            .where(SalesPackageLine.package_id == package_id)
            .order_by(SalesPackageLine.line_no),
        )
        return list(res.scalars().all())

    async def to_read(self, header: SalesPackage) -> SalesPackageRead:
        data = SalesPackageRead.model_validate(header).model_dump()
        data["lines"] = [
            SalesPackageLineRead.model_validate(x).model_dump() for x in await self._lines_for(header.id)
        ]
        return SalesPackageRead.model_validate(data)

    async def list_packages(
        self,
        *,
        q: str | None = None,
        status: str | None = None,
        valid_on: date | None = None,
        skip: int = 0,
        limit: int = 200,
    ) -> list[SalesPackageListItem]:
        count_sub = (
            select(
                SalesPackageLine.package_id.label("pid"),
                func.count().label("line_count"),
            )
            .group_by(SalesPackageLine.package_id)
            .subquery()
        )
        stmt = select(
            SalesPackage,
            func.coalesce(count_sub.c.line_count, 0).label("line_count"),
        ).outerjoin(count_sub, count_sub.c.pid == SalesPackage.id)

        if q:
            like = f"%{q.strip().lower()}%"
            stmt = stmt.where(
                func.lower(SalesPackage.name).like(like)
                | func.lower(SalesPackage.package_no).like(like),
            )
        if status:
            stmt = stmt.where(SalesPackage.status == status.strip().lower())
        if valid_on is not None:
            stmt = stmt.where(
                (SalesPackage.valid_from.is_(None)) | (SalesPackage.valid_from <= valid_on),
            ).where(
                (SalesPackage.valid_to.is_(None)) | (SalesPackage.valid_to >= valid_on),
            )

        stmt = stmt.order_by(SalesPackage.package_no.desc()).offset(skip).limit(limit)
        res = await self._session.execute(stmt)
        items: list[SalesPackageListItem] = []
        for header, line_count in res.all():
            items.append(
                SalesPackageListItem(
                    id=header.id,
                    package_no=header.package_no,
                    name=header.name,
                    status=header.status,
                    line_count=int(line_count or 0),
                    currency_code=header.currency_code,
                    base_price=header.base_price,
                    valid_from=header.valid_from,
                    valid_to=header.valid_to,
                    updated_at=header.updated_at,
                ),
            )
        return items

    # ------------------------------ yazma ------------------------------

    @staticmethod
    def _check_line_numbers(lines: Sequence[SalesPackageLineCreate]) -> None:
        seen: set[int] = set()
        for li in lines:
            if li.line_no in seen:
                raise ERPException(status_code=400, detail=f"Tekrarlanan satır numarası: {li.line_no}")
            seen.add(li.line_no)

    def _add_lines(self, package_id: uuid.UUID, lines: Sequence[SalesPackageLineCreate]) -> None:
        for li in lines:
            self._session.add(
                SalesPackageLine(
                    package_id=package_id,
                    line_no=li.line_no,
                    material_id=li.material_id,
                    quantity=li.quantity,
                    uom_id=li.uom_id,
                    unit_price=li.unit_price,
                    discount_percent=li.discount_percent,
                    is_mandatory=li.is_mandatory,
                ),
            )

    async def create_package(
        self,
        data: SalesPackageCreate,
        *,
        user_id: uuid.UUID | None = None,
    ) -> SalesPackage:
        self._check_line_numbers(data.lines)
        name = data.name.strip()
        if data.name_auto_generated:
            name = await self.build_auto_name_from_lines(data.lines)
        if not name:
            raise ERPException(status_code=400, detail="Paket adı zorunludur.")

        pkg = SalesPackage(
            package_no=await self.generate_package_number(),
            name=name,
            name_auto_generated=data.name_auto_generated,
            name_template=data.name_template,
            description=data.description,
            status=data.status,
            currency_code=data.currency_code,
            base_price=data.base_price,
            valid_from=data.valid_from,
            valid_to=data.valid_to,
            created_by=user_id,
            updated_by=user_id,
        )
        self._session.add(pkg)
        await self._session.flush()
        self._add_lines(pkg.id, data.lines)
        await self._session.flush()
        return pkg

    async def update_package(
        self,
        package_id: uuid.UUID,
        data: SalesPackageUpdate,
        *,
        user_id: uuid.UUID | None = None,
    ) -> SalesPackage:
        pkg = await self.get_package(package_id)
        if not pkg:
            raise ERPException(status_code=404, detail="Paket bulunamadı.")

        fields = data.model_fields_set
        if "lines" in fields and data.lines is not None:
            self._check_line_numbers(data.lines)
            await self._session.execute(
                delete(SalesPackageLine).where(SalesPackageLine.package_id == package_id),
            )
            self._add_lines(package_id, data.lines)

        for attr in (
            "name_template",
            "description",
            "status",
            "currency_code",
            "base_price",
            "valid_from",
            "valid_to",
            "name_auto_generated",
        ):
            if attr in fields:
                setattr(pkg, attr, getattr(data, attr))

        # İsim: explicit verildiyse onu kullan; otomatik işaretliyse satırlardan türet.
        effective_auto = data.name_auto_generated if "name_auto_generated" in fields else pkg.name_auto_generated
        if effective_auto:
            lines_for_name = (
                data.lines
                if ("lines" in fields and data.lines is not None)
                else clone_line_inputs(await self._lines_for(package_id))
            )
            pkg.name = await self.build_auto_name_from_lines(lines_for_name)
        elif "name" in fields and data.name is not None:
            new_name = data.name.strip()
            if not new_name:
                raise ERPException(status_code=400, detail="Paket adı boş olamaz.")
            pkg.name = new_name

        pkg.updated_by = user_id
        await self._session.flush()
        return pkg

    async def set_status(self, package_id: uuid.UUID, status: str) -> SalesPackage:
        pkg = await self.get_package(package_id)
        if not pkg:
            raise ERPException(status_code=404, detail="Paket bulunamadı.")
        pkg.status = status
        await self._session.flush()
        return pkg

    async def soft_delete(self, package_id: uuid.UUID) -> SalesPackage:
        """Silme yerine pasifleştir (geçmiş belge snapshot'ları korunur)."""
        return await self.set_status(package_id, "passive")

    async def clone_package(
        self,
        package_id: uuid.UUID,
        *,
        user_id: uuid.UUID | None = None,
    ) -> SalesPackage:
        src = await self.get_package(package_id)
        if not src:
            raise ERPException(status_code=404, detail="Paket bulunamadı.")
        src_lines = await self._lines_for(package_id)

        clone = SalesPackage(
            package_no=await self.generate_package_number(),
            name=f"{src.name} (Kopya)",
            name_auto_generated=src.name_auto_generated,
            name_template=src.name_template,
            description=src.description,
            status="draft",
            currency_code=src.currency_code,
            base_price=src.base_price,
            valid_from=src.valid_from,
            valid_to=src.valid_to,
            created_by=user_id,
            updated_by=user_id,
        )
        self._session.add(clone)
        await self._session.flush()
        self._add_lines(clone.id, clone_line_inputs(src_lines))
        await self._session.flush()
        return clone
