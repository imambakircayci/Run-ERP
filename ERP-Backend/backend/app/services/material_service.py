import re
import uuid
from decimal import Decimal

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import DuplicateRecordError, ERPException
from app.core.inventory_constants import MaterialType
from app.models.finance.branch import Branch
from app.models.inventory.material_branch import MaterialBranch
from app.models.inventory.material_master import MaterialMaster
from app.models.inventory.warehouse import Warehouse
from app.repositories.material_group_repository import MaterialGroupRepository
from app.repositories.material_repository import MaterialRepository
from app.repositories.unit_of_measure_repository import UnitOfMeasureRepository
from app.schemas.material import MaterialCreate, MaterialPatch
from app.services.accounting_setup_service import AccountingSetupService

# Kategori → önek (malzeme türü + paket türleri)
_MATERIAL_NUMBER_CATEGORY_PREFIX: dict[str, str] = {
    "raw_material": "HM",
    "semi_finished": "YM",
    "finished_good": "M",
    "trading_good": "TM",
    "service": "H",
    "static_package": "SP",
    "dynamic_package": "DP",
}


def _material_number_any_prefix_pattern() -> re.Pattern[str]:
    allowed_prefixes = sorted({v.strip().upper() for v in _MATERIAL_NUMBER_CATEGORY_PREFIX.values()})
    prefix_union = "|".join(re.escape(p) for p in allowed_prefixes)
    return re.compile(rf"^(?:{prefix_union})-(\d+)$", re.IGNORECASE)


class MaterialService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = MaterialRepository(session)
        self._uom_repo = UnitOfMeasureRepository(session)
        self._group_repo = MaterialGroupRepository(session)

    async def material_branch_ids_map(self, material_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[uuid.UUID]]:
        if not material_ids:
            return {}
        stmt = select(MaterialBranch.material_id, MaterialBranch.branch_id).where(
            MaterialBranch.material_id.in_(material_ids),
        )
        r = await self._session.execute(stmt)
        out: dict[uuid.UUID, list[uuid.UUID]] = {}
        for mid, bid in r.all():
            out.setdefault(mid, []).append(bid)
        return out

    async def _resolve_branch_id_list(self, all_branches: bool, branch_ids: list[uuid.UUID]) -> list[uuid.UUID]:
        if all_branches:
            r = await self._session.execute(select(Branch.id).where(Branch.is_active.is_(True)))
            return list(dict.fromkeys(row[0] for row in r.all()))
        ids = list(dict.fromkeys(branch_ids))
        if ids:
            return ids
        def_br = await AccountingSetupService(self._session).get_default_branch()
        return [def_br.id] if def_br else []

    async def _validate_default_warehouse(
        self,
        warehouse_id: uuid.UUID | None,
        *,
        allowed_branch_ids: list[uuid.UUID],
    ) -> None:
        if warehouse_id is None:
            return
        wh = await self._session.get(Warehouse, warehouse_id)
        if not wh or not wh.is_active:
            raise ERPException(status_code=400, detail="Depo bulunamadı veya pasif.")
        if not allowed_branch_ids:
            raise ERPException(status_code=400, detail="Şube kapsamı tanımlı değil; varsayılan depo atanamaz.")
        if wh.branch_id not in allowed_branch_ids:
            raise ERPException(status_code=400, detail="Seçilen depo, malzemenin şube kapsamında değil.")

    async def _apply_material_branches(
        self,
        material_id: uuid.UUID,
        *,
        all_branches: bool,
        branch_ids: list[uuid.UUID],
    ) -> None:
        await self._session.execute(delete(MaterialBranch).where(MaterialBranch.material_id == material_id))
        if all_branches:
            return
        ids = list(dict.fromkeys(branch_ids))
        if not ids:
            def_br = await AccountingSetupService(self._session).get_default_branch()
            if not def_br:
                raise ERPException(status_code=400, detail="Şube tanımı yok; varsayılan şube atanamadı.")
            ids = [def_br.id]
        for bid in ids:
            br = await self._session.get(Branch, bid)
            if not br or not br.is_active:
                raise ERPException(status_code=400, detail="Geçersiz veya pasif şube seçildi.")
            self._session.add(MaterialBranch(material_id=material_id, branch_id=bid))
        await self._session.flush()

    async def create(self, data: MaterialCreate, *, user_id: uuid.UUID | None = None) -> MaterialMaster:
        number = data.material_number.strip()
        if await self._repo.get_by_material_number(number):
            raise DuplicateRecordError("Bu malzeme numarası zaten kullanılıyor.")

        if data.material_group_id is not None:
            grp = await self._group_repo.get_by_id(data.material_group_id)
            if not grp:
                raise ERPException(status_code=400, detail="Malzeme grubu bulunamadı.")

        base = await self._uom_repo.get_by_id(data.base_unit_of_measure_id)
        if not base:
            raise ERPException(status_code=400, detail="Temel ölçü birimi bulunamadı.")

        for label, uid in [
            ("Satış birimi", data.sales_unit_of_measure_id),
            ("Alış birimi", data.purchase_unit_of_measure_id),
            ("Stok birimi", data.stock_unit_of_measure_id),
        ]:
            if uid is not None:
                u = await self._uom_repo.get_by_id(uid)
                if not u:
                    raise ERPException(status_code=400, detail=f"{label} geçersiz.")

        stock_enabled = data.stock_management_enabled
        batch_on = data.batch_tracking_enabled
        serial_on = data.serial_tracking_enabled
        allow_neg = data.allow_negative_stock

        if data.material_type == MaterialType.SERVICE:
            stock_enabled = False
            batch_on = False
            serial_on = False
            allow_neg = False

        resolved_branches = await self._resolve_branch_id_list(data.all_branches, data.branch_ids)
        default_wh = None if data.material_type == MaterialType.SERVICE else data.default_warehouse_id
        await self._validate_default_warehouse(default_wh, allowed_branch_ids=resolved_branches)

        entity = MaterialMaster(
            material_number=number,
            name=data.name.strip(),
            short_name=data.short_name.strip() if data.short_name else None,
            description=data.description,
            material_type=data.material_type,
            material_group_id=data.material_group_id,
            procurement_type=data.procurement_type,
            base_unit_of_measure_id=data.base_unit_of_measure_id,
            purchase_unit_of_measure_id=data.purchase_unit_of_measure_id,
            sales_unit_of_measure_id=data.sales_unit_of_measure_id,
            stock_unit_of_measure_id=data.stock_unit_of_measure_id,
            purchase_price=_float(data.purchase_price),
            sales_price=_float(data.sales_price),
            currency=data.currency.strip().upper(),
            brand=data.brand.strip() if data.brand else None,
            vat_rate=_float(data.sales_vat_rate if data.sales_vat_rate is not None else data.vat_rate),
            purchase_vat_rate=_float(data.purchase_vat_rate) if data.purchase_vat_rate is not None else None,
            sales_vat_rate=_float(data.sales_vat_rate) if data.sales_vat_rate is not None else None,
            special_consumption_tax_rate=_float(data.special_consumption_tax_rate),
            withholding_tax_code=data.withholding_tax_code,
            stock_management_enabled=stock_enabled,
            batch_tracking_enabled=batch_on,
            serial_tracking_enabled=serial_on,
            allow_negative_stock=allow_neg,
            min_stock_level=_float(data.min_stock_level),
            max_stock_level=_float(data.max_stock_level),
            critical_stock_level=_float(data.critical_stock_level),
            reorder_quantity=_float(data.reorder_quantity) if data.reorder_quantity is not None else None,
            lead_time_days=data.lead_time_days,
            gtin=data.gtin,
            gl_account_code=data.gl_account_code,
            is_active=data.is_active,
            default_warehouse_id=default_wh,
            bundle_type=data.bundle_type,
            legacy_material_number=data.legacy_material_number,
            source_system=data.source_system,
            migration_notes=data.migration_notes,
            all_branches=data.all_branches,
            created_by=user_id,
            updated_by=user_id,
        )
        created = await self._repo.create(entity)
        await self._apply_material_branches(
            created.id,
            all_branches=data.all_branches,
            branch_ids=data.branch_ids,
        )
        await self._session.refresh(created)
        return created

    async def get(self, material_id: uuid.UUID) -> MaterialMaster | None:
        return await self._repo.get_by_id(material_id)

    async def get_movement_quantity_analytics(self, material_id: uuid.UUID) -> dict:
        return await self._repo.get_movement_quantity_analytics(material_id)

    async def list_materials(
        self,
        *,
        skip: int = 0,
        limit: int = 200,
        bundle_type: str | None = None,
        bundles_only: bool = False,
    ) -> list[MaterialMaster]:
        return await self._repo.list_ordered(
            skip=skip, limit=limit, bundle_type=bundle_type, bundles_only=bundles_only
        )

    async def next_suggested_material_number(self, category: str | None = None) -> str:
        """Sıradaki numara: kategoriye göre önek (HM-, YM-, M-, … SP-, DP-)."""
        cat = (category or "finished_good").strip().lower().replace("-", "_")
        prefix_letters = _MATERIAL_NUMBER_CATEGORY_PREFIX.get(cat)
        if not prefix_letters:
            raise ERPException(
                status_code=400,
                detail="Geçersiz kategori. İzin verilenler: raw_material, semi_finished, finished_good, "
                "trading_good, service, static_package, dynamic_package.",
            )
        prefix_key = f"{prefix_letters}-"
        numbers = await self._repo.list_material_numbers()
        pat = _material_number_any_prefix_pattern()
        max_seq = 0
        for raw in numbers:
            num = (raw or "").strip()
            match = pat.match(num)
            if match:
                max_seq = max(max_seq, int(match.group(1)))
        return f"{prefix_key}{max_seq + 1:06d}"

    async def patch(
        self,
        material_id: uuid.UUID,
        data: MaterialPatch,
        *,
        user_id: uuid.UUID | None = None,
    ) -> MaterialMaster | None:
        entity = await self._repo.get_by_id(material_id)
        if not entity:
            return None

        if data.material_group_id is not None:
            grp = await self._group_repo.get_by_id(data.material_group_id)
            if not grp:
                raise ERPException(status_code=400, detail="Malzeme grubu bulunamadı.")

        for label, uid in [
            ("Satış birimi", data.sales_unit_of_measure_id),
            ("Alış birimi", data.purchase_unit_of_measure_id),
            ("Stok birimi", data.stock_unit_of_measure_id),
        ]:
            if uid is not None:
                u = await self._uom_repo.get_by_id(uid)
                if not u:
                    raise ERPException(status_code=400, detail=f"{label} geçersiz.")

        payload: dict = {}
        string_fields = (
            ("name", data.name),
            ("short_name", data.short_name),
            ("description", data.description),
            ("brand", data.brand),
            ("withholding_tax_code", data.withholding_tax_code),
            ("gtin", data.gtin),
            ("gl_account_code", data.gl_account_code),
            ("legacy_material_number", data.legacy_material_number),
            ("source_system", data.source_system),
            ("migration_notes", data.migration_notes),
        )
        for key, val in string_fields:
            if val is not None:
                payload[key] = val.strip() if isinstance(val, str) else val

        if data.material_group_id is not None:
            payload["material_group_id"] = data.material_group_id
        if data.procurement_type is not None:
            payload["procurement_type"] = data.procurement_type
        if data.purchase_unit_of_measure_id is not None:
            payload["purchase_unit_of_measure_id"] = data.purchase_unit_of_measure_id
        if data.sales_unit_of_measure_id is not None:
            payload["sales_unit_of_measure_id"] = data.sales_unit_of_measure_id
        if data.stock_unit_of_measure_id is not None:
            payload["stock_unit_of_measure_id"] = data.stock_unit_of_measure_id

        # Geriye dönük uyum: sales_vat_rate set edilmişse vat_rate'i de güncelle
        if data.sales_vat_rate is not None:
            payload["vat_rate"] = _float(data.sales_vat_rate)
        elif data.vat_rate is not None:
            payload["vat_rate"] = _float(data.vat_rate)

        dec_fields = (
            ("purchase_price", data.purchase_price),
            ("sales_price", data.sales_price),
            ("purchase_vat_rate", data.purchase_vat_rate),
            ("sales_vat_rate", data.sales_vat_rate),
            ("special_consumption_tax_rate", data.special_consumption_tax_rate),
            ("min_stock_level", data.min_stock_level),
            ("max_stock_level", data.max_stock_level),
            ("critical_stock_level", data.critical_stock_level),
            ("reorder_quantity", data.reorder_quantity),
        )
        for key, val in dec_fields:
            if val is not None:
                payload[key] = _float(val)

        if data.currency is not None:
            payload["currency"] = data.currency.strip().upper()
        bool_fields = (
            "stock_management_enabled",
            "batch_tracking_enabled",
            "serial_tracking_enabled",
            "allow_negative_stock",
            "is_active",
        )
        for bf in bool_fields:
            val = getattr(data, bf)
            if val is not None:
                payload[bf] = val

        if data.lead_time_days is not None:
            payload["lead_time_days"] = data.lead_time_days

        if "bundle_type" in data.model_fields_set:
            payload["bundle_type"] = data.bundle_type

        if "all_branches" in data.model_fields_set and data.all_branches is not None:
            payload["all_branches"] = data.all_branches
        if "branch_ids" in data.model_fields_set and "all_branches" not in data.model_fields_set:
            payload["all_branches"] = False

        if entity.material_type == MaterialType.SERVICE:
            payload["stock_management_enabled"] = False
            payload["batch_tracking_enabled"] = False
            payload["serial_tracking_enabled"] = False
            payload["allow_negative_stock"] = False
            payload["default_warehouse_id"] = None

        if "default_warehouse_id" in data.model_fields_set and entity.material_type != MaterialType.SERVICE:
            ab = data.all_branches if data.all_branches is not None else entity.all_branches
            if data.branch_ids is not None:
                bids = list(data.branch_ids)
            elif ab:
                bids = []
            else:
                r = await self._session.execute(
                    select(MaterialBranch.branch_id).where(MaterialBranch.material_id == entity.id),
                )
                bids = list(r.scalars().all())
            resolved = await self._resolve_branch_id_list(ab, bids)
            await self._validate_default_warehouse(data.default_warehouse_id, allowed_branch_ids=resolved)
            payload["default_warehouse_id"] = data.default_warehouse_id

        if user_id is not None:
            payload["updated_by"] = user_id

        if (
            not payload
            and "all_branches" not in data.model_fields_set
            and "branch_ids" not in data.model_fields_set
            and "default_warehouse_id" not in data.model_fields_set
        ):
            return entity
        out = await self._repo.update(entity, payload) if payload else entity
        if "all_branches" in data.model_fields_set or "branch_ids" in data.model_fields_set:
            ab = out.all_branches
            bids = list(data.branch_ids) if "branch_ids" in data.model_fields_set and data.branch_ids is not None else []
            await self._apply_material_branches(out.id, all_branches=ab, branch_ids=bids)
            await self._session.refresh(out)
        return out


def _float(v: Decimal) -> float:
    return float(v)