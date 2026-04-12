import re
import uuid
from decimal import Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import DuplicateRecordError, ERPException
from app.core.inventory_constants import MaterialType
from app.models.inventory.material_master import MaterialMaster
from app.repositories.material_group_repository import MaterialGroupRepository
from app.repositories.material_repository import MaterialRepository
from app.repositories.unit_of_measure_repository import UnitOfMeasureRepository
from app.schemas.material import MaterialCreate, MaterialPatch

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


def _material_number_suffix_pattern(prefix_letters: str) -> re.Pattern[str]:
    p = prefix_letters.strip().upper()
    return re.compile(rf"^{re.escape(p)}-(\d+)$", re.IGNORECASE)


class MaterialService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = MaterialRepository(session)
        self._uom_repo = UnitOfMeasureRepository(session)
        self._group_repo = MaterialGroupRepository(session)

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
            bundle_type=data.bundle_type,
            legacy_material_number=data.legacy_material_number,
            source_system=data.source_system,
            migration_notes=data.migration_notes,
            created_by=user_id,
            updated_by=user_id,
        )
        return await self._repo.create(entity)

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
        pat = _material_number_suffix_pattern(prefix_key)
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

        if entity.material_type == MaterialType.SERVICE:
            payload["stock_management_enabled"] = False
            payload["batch_tracking_enabled"] = False
            payload["serial_tracking_enabled"] = False
            payload["allow_negative_stock"] = False

        if user_id is not None:
            payload["updated_by"] = user_id

        if not payload:
            return entity
        return await self._repo.update(entity, payload)


def _float(v: Decimal) -> float:
    return float(v)
