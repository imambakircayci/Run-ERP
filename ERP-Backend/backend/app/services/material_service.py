import re
import uuid
from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import DuplicateRecordError, ERPException
from app.core.inventory_constants import MaterialType
from app.models.finance.branch import Branch
from app.models.inventory.material_branch import MaterialBranch
from app.models.inventory.material_master import MaterialMaster
from app.models.inventory.material_warehouse import MaterialWarehouse
from app.models.inventory.warehouse import Warehouse
from app.repositories.material_group_repository import MaterialGroupRepository
from app.repositories.material_repository import MaterialRepository
from app.repositories.unit_of_measure_repository import UnitOfMeasureRepository
from app.schemas.material import (
    MaterialBulkImportRequest,
    MaterialBulkImportResponse,
    MaterialBulkImportResultItem,
    MaterialBulkQueueItem,
    MaterialCreate,
    MaterialPatch,
)
from app.schemas.stock import StockMovementCreate
from app.services.accounting_setup_service import AccountingSetupService
from app.services.material_price_history_writer import record_material_card_price_change
from app.services.stock_service import StockService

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

    async def material_warehouse_ids_map(
        self, material_ids: list[uuid.UUID],
    ) -> dict[uuid.UUID, list[uuid.UUID]]:
        if not material_ids:
            return {}
        stmt = select(MaterialWarehouse.material_id, MaterialWarehouse.warehouse_id).where(
            MaterialWarehouse.material_id.in_(material_ids),
        )
        r = await self._session.execute(stmt)
        out: dict[uuid.UUID, list[uuid.UUID]] = {}
        for mid, wid in r.all():
            out.setdefault(mid, []).append(wid)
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

    async def _apply_material_warehouses(
        self,
        material_id: uuid.UUID,
        *,
        warehouse_ids: list[uuid.UUID],
        allowed_branch_ids: list[uuid.UUID],
    ) -> None:
        """material_warehouses tablosunu verilen depo listesiyle yeniden yazar."""
        ids = list(dict.fromkeys(warehouse_ids))
        if ids and not allowed_branch_ids:
            raise ERPException(
                status_code=400, detail="Şube kapsamı tanımlı değil; depo atanamaz.",
            )
        for wid in ids:
            wh = await self._session.get(Warehouse, wid)
            if not wh or not wh.is_active:
                raise ERPException(status_code=400, detail="Depo bulunamadı veya pasif.")
            if wh.branch_id not in allowed_branch_ids:
                raise ERPException(
                    status_code=400, detail="Seçilen depo, malzemenin şube kapsamında değil.",
                )
        await self._session.execute(
            delete(MaterialWarehouse).where(MaterialWarehouse.material_id == material_id),
        )
        for wid in ids:
            self._session.add(MaterialWarehouse(material_id=material_id, warehouse_id=wid))
        await self._session.flush()

    async def create(self, data: MaterialCreate, *, user_id: uuid.UUID | None = None) -> MaterialMaster:
        number = data.material_number.strip()
        # Boş numara: sunucu sıradaki numarayı atar (toplu içe aktarmada satır bazlı sıralı atama).
        if not number:
            number = await self.next_suggested_material_number(data.material_type)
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
            special_consumption_tax_code=data.special_consumption_tax_code,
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
            sales_discount_rate=_float(data.sales_discount_rate),
            assembly_duration=data.assembly_duration,
            assembly_duration_unit=data.assembly_duration_unit,
            internal_note=data.internal_note,
            legacy_material_number=data.legacy_material_number,
            source_system=data.source_system,
            migration_notes=data.migration_notes,
            all_branches=data.all_branches,
            created_by=user_id,
            updated_by=user_id,
            weight_net=_float(data.weight_net) if data.weight_net is not None else None,
            weight_gross=_float(data.weight_gross) if data.weight_gross is not None else None,
            volume=_float(data.volume) if data.volume is not None else None,
            length=_float(data.length) if data.length is not None else None,
            width=_float(data.width) if data.width is not None else None,
            height=_float(data.height) if data.height is not None else None,
            package_type=data.package_type,
            units_per_package=data.units_per_package,
            customs_tariff_number=data.customs_tariff_number,
            country_of_origin=data.country_of_origin,
            import_duty_rate=_float(data.import_duty_rate) if data.import_duty_rate is not None else None,
            shelf_life_days=data.shelf_life_days,
            expiry_tracking_enabled=data.expiry_tracking_enabled,
            min_remaining_shelf_life_pct=_float(data.min_remaining_shelf_life_pct)
            if data.min_remaining_shelf_life_pct is not None
            else None,
            storage_temperature_min=_float(data.storage_temperature_min)
            if data.storage_temperature_min is not None
            else None,
            storage_temperature_max=_float(data.storage_temperature_max)
            if data.storage_temperature_max is not None
            else None,
            humidity_min=_float(data.humidity_min) if data.humidity_min is not None else None,
            humidity_max=_float(data.humidity_max) if data.humidity_max is not None else None,
            storage_conditions=data.storage_conditions,
            hazardous_material=data.hazardous_material,
            hazardous_class=data.hazardous_class,
            quality_inspection_required=data.quality_inspection_required,
            inspection_type=data.inspection_type,
            certificate_required=data.certificate_required,
            tolerance_plus=_float(data.tolerance_plus) if data.tolerance_plus is not None else None,
            tolerance_minus=_float(data.tolerance_minus) if data.tolerance_minus is not None else None,
            purchase_blocked=data.purchase_blocked,
            sales_blocked=data.sales_blocked,
            production_blocked=data.production_blocked,
            discontinuation_date=data.discontinuation_date,
            abc_class=data.abc_class,
            xyz_class=data.xyz_class,
            image_url=data.image_url,
            thumbnail_url=data.thumbnail_url,
            document_urls=data.document_urls,
            gl_accounts=data.gl_accounts,
        )
        created = await self._repo.create(entity)
        await self._apply_material_branches(
            created.id,
            all_branches=data.all_branches,
            branch_ids=data.branch_ids,
        )
        if data.material_type == MaterialType.SERVICE:
            wh_ids: list[uuid.UUID] = []
        else:
            wh_ids = list(dict.fromkeys(data.warehouse_ids))
            if default_wh is not None and default_wh not in wh_ids:
                wh_ids.append(default_wh)
        await self._apply_material_warehouses(
            created.id,
            warehouse_ids=wh_ids,
            allowed_branch_ids=resolved_branches,
        )
        eff_default = default_wh if default_wh in wh_ids else (wh_ids[0] if wh_ids else None)
        if eff_default != created.default_warehouse_id:
            created.default_warehouse_id = eff_default
            await self._session.flush()
        await self._session.refresh(created)
        return created

    async def bulk_create(
        self,
        req: MaterialBulkImportRequest,
        *,
        user_id: uuid.UUID | None = None,
    ) -> MaterialBulkImportResponse:
        """Toplu malzeme oluşturma: all_or_nothing veya satır bazlı savepoint (skip_errors)."""
        total = len(req.items)
        results: list[MaterialBulkImportResultItem] = []

        if req.mode == "all_or_nothing":
            fail_idx = 0
            try:
                for idx, item in enumerate(req.items):
                    fail_idx = idx
                    row = await self.create(item, user_id=user_id)
                    results.append(
                        MaterialBulkImportResultItem(
                            row_index=idx,
                            ok=True,
                            material_id=row.id,
                            material_number=row.material_number,
                            error=None,
                            field=None,
                        ),
                    )
            except Exception as exc:  # noqa: BLE001 — DuplicateRecordError / ERPException / DB vb.
                await self._session.rollback()
                detail = getattr(exc, "detail", None) if isinstance(exc, ERPException) else str(exc)
                results = []
                for i in range(total):
                    if i < fail_idx:
                        err = "Toplu kayıt iptal edildi (all_or_nothing); bu satır veritabanına yazılmadı."
                    elif i == fail_idx:
                        err = detail
                    else:
                        err = "İşlenmedi (all_or_nothing)."
                    results.append(
                        MaterialBulkImportResultItem(
                            row_index=i,
                            ok=False,
                            material_id=None,
                            material_number=None,
                            error=err,
                            field=None,
                        ),
                    )
                return MaterialBulkImportResponse(
                    total=total,
                    success=0,
                    failed=total,
                    items=results,
                )

            return MaterialBulkImportResponse(
                total=total,
                success=total,
                failed=0,
                items=results,
            )

        # skip_errors: her satır ayrı savepoint
        success = 0
        for idx, item in enumerate(req.items):
            try:
                async with self._session.begin_nested():
                    created = await self.create(item, user_id=user_id)
            except (DuplicateRecordError, ERPException) as exc:
                detail = exc.detail if isinstance(exc, ERPException) else str(exc)
                results.append(
                    MaterialBulkImportResultItem(
                        row_index=idx,
                        ok=False,
                        material_id=None,
                        material_number=item.material_number.strip() if item.material_number else None,
                        error=detail,
                        field=None,
                    ),
                )
                continue
            except Exception as exc:  # noqa: BLE001 — beklenmeyen hata; satırı atla
                results.append(
                    MaterialBulkImportResultItem(
                        row_index=idx,
                        ok=False,
                        material_id=None,
                        material_number=item.material_number.strip() if item.material_number else None,
                        error=str(exc),
                        field=None,
                    ),
                )
                continue

            results.append(
                MaterialBulkImportResultItem(
                    row_index=idx,
                    ok=True,
                    material_id=created.id,
                    material_number=created.material_number,
                    error=None,
                    field=None,
                ),
            )
            success += 1

        return MaterialBulkImportResponse(
            total=total,
            success=success,
            failed=total - success,
            items=results,
        )

    async def bulk_create_with_openings(
        self,
        items: list[MaterialBulkQueueItem],
        mode: str,
        *,
        user_id: uuid.UUID | None,
        tenant_id: uuid.UUID,
    ) -> MaterialBulkImportResponse:
        """Toplu oluşturma + satır başı açılış stoğu (561). Boş malzeme numarası sunucuda atanır."""

        async def _queue_to_create(q: MaterialBulkQueueItem) -> MaterialCreate:
            raw = q.model_dump(exclude={"opening_quantity"}, mode="python")
            # Boş numara create() içinde sıralı atanır; eski numara devralma satır bazlı doldurulur.
            raw["material_number"] = (raw.get("material_number") or "").strip()
            return MaterialCreate.model_validate(raw)

        async def _post_opening(
            stock: StockService,
            created: MaterialMaster,
            body: MaterialCreate,
            oq: Decimal | None,
        ) -> None:
            if oq is None or oq == 0:
                return
            if body.material_type == MaterialType.SERVICE:
                return
            wh_id = created.default_warehouse_id
            if wh_id is None:
                raise ERPException(status_code=400, detail="Açılış stoğu için varsayılan depo yok.")
            await stock.post_movement(
                StockMovementCreate(
                    movement_type="561" if oq > 0 else "562",
                    material_id=created.id,
                    quantity=abs(oq),
                    unit_of_measure_id=body.base_unit_of_measure_id,
                    warehouse_id=wh_id,
                    note="Toplu içe aktarma — açılış stoğu",
                ),
                user_id=user_id,
            )

        stock = StockService(self._session, tenant_id=tenant_id)
        total = len(items)
        results: list[MaterialBulkImportResultItem] = []

        if mode == "all_or_nothing":
            fail_idx = 0
            try:
                for idx, q in enumerate(items):
                    fail_idx = idx
                    body = await _queue_to_create(q)
                    row = await self.create(body, user_id=user_id)
                    await _post_opening(stock, row, body, q.opening_quantity)
                    results.append(
                        MaterialBulkImportResultItem(
                            row_index=idx,
                            ok=True,
                            material_id=row.id,
                            material_number=row.material_number,
                            error=None,
                            field=None,
                        ),
                    )
            except Exception as exc:  # noqa: BLE001
                await self._session.rollback()
                detail = getattr(exc, "detail", None) if isinstance(exc, ERPException) else str(exc)
                results = []
                for i in range(total):
                    if i < fail_idx:
                        err = "Toplu kayıt iptal edildi (all_or_nothing); bu satır veritabanına yazılmadı."
                    elif i == fail_idx:
                        err = detail
                    else:
                        err = "İşlenmedi (all_or_nothing)."
                    results.append(
                        MaterialBulkImportResultItem(
                            row_index=i,
                            ok=False,
                            material_id=None,
                            material_number=None,
                            error=err,
                            field=None,
                        ),
                    )
                return MaterialBulkImportResponse(
                    total=total,
                    success=0,
                    failed=total,
                    items=results,
                )

            return MaterialBulkImportResponse(
                total=total,
                success=total,
                failed=0,
                items=results,
            )

        success = 0
        for idx, q in enumerate(items):
            created_id: uuid.UUID | None = None
            created_mnum: str | None = None
            try:
                async with self._session.begin_nested():
                    body = await _queue_to_create(q)
                    created = await self.create(body, user_id=user_id)
                    await _post_opening(stock, created, body, q.opening_quantity)
                    created_id = created.id
                    created_mnum = created.material_number
            except (DuplicateRecordError, ERPException) as exc:
                detail = exc.detail if isinstance(exc, ERPException) else str(exc)
                results.append(
                    MaterialBulkImportResultItem(
                        row_index=idx,
                        ok=False,
                        material_id=None,
                        material_number=(q.material_number or "").strip() or None,
                        error=detail,
                        field=None,
                    ),
                )
                continue
            except Exception as exc:  # noqa: BLE001
                results.append(
                    MaterialBulkImportResultItem(
                        row_index=idx,
                        ok=False,
                        material_id=None,
                        material_number=(q.material_number or "").strip() or None,
                        error=str(exc),
                        field=None,
                    ),
                )
                continue

            results.append(
                MaterialBulkImportResultItem(
                    row_index=idx,
                    ok=True,
                    material_id=created_id,
                    material_number=created_mnum,
                    error=None,
                    field=None,
                ),
            )
            success += 1

        return MaterialBulkImportResponse(
            total=total,
            success=success,
            failed=total - success,
            items=results,
        )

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
        procurement_types: list[str] | None = None,
        usable_only: bool = False,
    ) -> list[MaterialMaster]:
        return await self._repo.list_ordered(
            skip=skip,
            limit=limit,
            bundle_type=bundle_type,
            bundles_only=bundles_only,
            procurement_types=procurement_types,
            usable_only=usable_only,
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

        snap_purchase = Decimal(str(entity.purchase_price))
        snap_sales = Decimal(str(entity.sales_price))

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
            ("special_consumption_tax_code", data.special_consumption_tax_code),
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

        if "sales_discount_rate" in data.model_fields_set:
            payload["sales_discount_rate"] = (
                _float(data.sales_discount_rate) if data.sales_discount_rate is not None else 0.0
            )
        if "assembly_duration" in data.model_fields_set:
            payload["assembly_duration"] = (
                _float(data.assembly_duration) if data.assembly_duration is not None else None
            )
        if "assembly_duration_unit" in data.model_fields_set:
            payload["assembly_duration_unit"] = data.assembly_duration_unit
        if "internal_note" in data.model_fields_set:
            inn = data.internal_note
            if inn is None:
                payload["internal_note"] = None
            elif isinstance(inn, str):
                stripped = inn.strip()
                payload["internal_note"] = stripped if stripped else None
            else:
                payload["internal_note"] = inn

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

        # ÖTV oranı > 0 ⇒ GİB kodu zorunlu (patch) — efektif (mevcut + patch) değer üzerinden.
        # MaterialCreate'teki validate_otv_rate_requires_code_create'in patch karşılığı: düzenleme
        # yolunda da "oran var ama kod yok" durumunu engeller (aksi halde bu malzemeyle üretilen
        # faturalar POST olur ama e-Fatura üretiminde 400 verir → kalıcı gönderilemez fatura tuzağı).
        _eff_otv_rate = payload.get(
            "special_consumption_tax_rate", float(entity.special_consumption_tax_rate or 0),
        )
        _eff_otv_code = (
            payload["special_consumption_tax_code"]
            if "special_consumption_tax_code" in payload
            else entity.special_consumption_tax_code
        )
        if _eff_otv_rate and _eff_otv_rate > 0 and not _eff_otv_code:
            raise ERPException(
                status_code=400,
                detail="ÖTV oranı girildiğinde ÖTV vergi türü kodu (GİB) da seçilmelidir.",
            )

        ext_touched = _extended_material_patch_fields_touched(data)

        if (
            not payload
            and not ext_touched
            and "all_branches" not in data.model_fields_set
            and "branch_ids" not in data.model_fields_set
            and "default_warehouse_id" not in data.model_fields_set
            and "warehouse_ids" not in data.model_fields_set
        ):
            return entity
        out = await self._repo.update(entity, payload) if payload else entity
        if ext_touched:
            _apply_extended_material_patch(out, data)
            await self._session.flush()
            await self._session.refresh(out)
        if "all_branches" in data.model_fields_set or "branch_ids" in data.model_fields_set:
            ab = out.all_branches
            bids = list(data.branch_ids) if "branch_ids" in data.model_fields_set and data.branch_ids is not None else []
            await self._apply_material_branches(out.id, all_branches=ab, branch_ids=bids)
            await self._session.refresh(out)
        wh_touched = (
            "warehouse_ids" in data.model_fields_set
            or "default_warehouse_id" in data.model_fields_set
        )
        if wh_touched and out.material_type != MaterialType.SERVICE:
            r = await self._session.execute(
                select(MaterialBranch.branch_id).where(MaterialBranch.material_id == out.id),
            )
            resolved = await self._resolve_branch_id_list(out.all_branches, list(r.scalars().all()))
            if data.warehouse_ids is not None:
                wh_ids = list(dict.fromkeys(data.warehouse_ids))
            else:
                rw = await self._session.execute(
                    select(MaterialWarehouse.warehouse_id).where(
                        MaterialWarehouse.material_id == out.id,
                    ),
                )
                wh_ids = list(dict.fromkeys(rw.scalars().all()))
            cur_default = out.default_warehouse_id
            if (
                "default_warehouse_id" in data.model_fields_set
                and cur_default is not None
                and cur_default not in wh_ids
            ):
                wh_ids.append(cur_default)
            await self._apply_material_warehouses(
                out.id, warehouse_ids=wh_ids, allowed_branch_ids=resolved,
            )
            eff_default = (
                cur_default
                if cur_default is not None and cur_default in wh_ids
                else (wh_ids[0] if wh_ids else None)
            )
            if eff_default != out.default_warehouse_id:
                await self._repo.update(out, {"default_warehouse_id": eff_default})
            await self._session.refresh(out)
        if payload and ("purchase_price" in payload or "sales_price" in payload):
            eff = datetime.now(timezone.utc).date()
            cur = (out.currency or "TRY").strip().upper()
            if "purchase_price" in payload:
                new_pp = Decimal(str(payload["purchase_price"]))
                if new_pp != snap_purchase:
                    await record_material_card_price_change(
                        self._session,
                        material_id=material_id,
                        effective_date=eff,
                        unit_price=new_pp,
                        currency=cur,
                        price_kind="purchase",
                        created_by=user_id,
                    )
            if "sales_price" in payload:
                new_sp = Decimal(str(payload["sales_price"]))
                if new_sp != snap_sales:
                    await record_material_card_price_change(
                        self._session,
                        material_id=material_id,
                        effective_date=eff,
                        unit_price=new_sp,
                        currency=cur,
                        price_kind="sales",
                        created_by=user_id,
                    )
        return out


def _float(v: Decimal) -> float:
    return float(v)


_EXTENDED_PATCH_KEYS: frozenset[str] = frozenset(
    {
        "weight_net",
        "weight_gross",
        "volume",
        "length",
        "width",
        "height",
        "package_type",
        "units_per_package",
        "customs_tariff_number",
        "country_of_origin",
        "import_duty_rate",
        "shelf_life_days",
        "expiry_tracking_enabled",
        "min_remaining_shelf_life_pct",
        "storage_temperature_min",
        "storage_temperature_max",
        "humidity_min",
        "humidity_max",
        "storage_conditions",
        "hazardous_material",
        "hazardous_class",
        "quality_inspection_required",
        "inspection_type",
        "certificate_required",
        "tolerance_plus",
        "tolerance_minus",
        "purchase_blocked",
        "sales_blocked",
        "production_blocked",
        "discontinuation_date",
        "abc_class",
        "xyz_class",
        "image_url",
        "thumbnail_url",
        "document_urls",
        "gl_accounts",
    },
)


def _extended_material_patch_fields_touched(data: MaterialPatch) -> bool:
    return bool(data.model_fields_set.intersection(_EXTENDED_PATCH_KEYS))


def _apply_extended_material_patch(entity: MaterialMaster, data: MaterialPatch) -> None:
    """BaseRepository.update None atlamadığı için genişletilmiş alanları doğrudan uygular."""
    for key in _EXTENDED_PATCH_KEYS:
        if key not in data.model_fields_set:
            continue
        val = getattr(data, key)
        if key in {"document_urls", "gl_accounts"}:
            setattr(entity, key, val)
        elif key == "discontinuation_date":
            setattr(entity, key, val)
        elif key == "units_per_package":
            setattr(entity, key, val)
        elif key == "shelf_life_days":
            setattr(entity, key, val)
        elif key in {
            "expiry_tracking_enabled",
            "hazardous_material",
            "quality_inspection_required",
            "certificate_required",
            "purchase_blocked",
            "sales_blocked",
            "production_blocked",
        }:
            setattr(entity, key, val)
        elif key in {
            "package_type",
            "customs_tariff_number",
            "country_of_origin",
            "storage_conditions",
            "hazardous_class",
            "inspection_type",
            "abc_class",
            "xyz_class",
            "image_url",
            "thumbnail_url",
        }:
            if isinstance(val, str):
                stripped = val.strip()
                setattr(entity, key, stripped if stripped else None)
            else:
                setattr(entity, key, val)
        elif isinstance(val, Decimal):
            setattr(entity, key, _float(val))
        elif val is None:
            setattr(entity, key, None)
        else:
            setattr(entity, key, val)