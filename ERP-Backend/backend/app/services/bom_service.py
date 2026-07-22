import uuid
from collections import defaultdict
from decimal import Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import DuplicateRecordError, ERPException
from app.services.material_usage_guard import assert_material_usable, assert_uom_for_material
from app.models.inventory.bom_header import BomHeader
from app.models.inventory.bom_line import BomLine
from app.models.inventory.bom_revision_log import BomRevisionLog
from app.repositories.bom_header_repository import BomHeaderRepository
from app.repositories.bom_line_repository import BomLineRepository
from app.repositories.bom_revision_log_repository import BomRevisionLogRepository
from app.repositories.material_repository import MaterialRepository
from app.repositories.unit_of_measure_repository import UnitOfMeasureRepository
from app.schemas.bom import (
    BomHeaderCreate,
    BomHeaderPatch,
    BomHeaderResponse,
    BomLineInput,
    BomLineResponse,
    BomStockCheckLine,
    BomTreeNode,
)
from app.services.stock_service import StockService


class BomService:
    def __init__(self, session: AsyncSession, *, tenant_id: uuid.UUID) -> None:
        self._session = session
        self._header_repo = BomHeaderRepository(session)
        self._line_repo = BomLineRepository(session)
        self._revision_repo = BomRevisionLogRepository(session)
        self._material_repo = MaterialRepository(session)
        self._uom_repo = UnitOfMeasureRepository(session)
        self._stock = StockService(session, tenant_id=tenant_id)

    @staticmethod
    def _line_entity_to_input(line: BomLine) -> BomLineInput:
        return BomLineInput(
            line_number=line.line_number,
            component_material_id=line.component_material_id,
            quantity=line.quantity,
            unit_of_measure_id=line.unit_of_measure_id,
            scrap_rate=line.scrap_rate,
            is_critical=line.is_critical,
            note=line.note,
            unit_price_snapshot=line.unit_price_snapshot,
        )

    async def _lines_to_response(self, bom_id: uuid.UUID) -> list[BomLineResponse]:
        lines = await self._line_repo.list_by_bom(bom_id)
        return [BomLineResponse.model_validate(x) for x in lines]

    async def to_response(self, header: BomHeader, *, with_lines: bool = True) -> BomHeaderResponse:
        data = BomHeaderResponse.model_validate(header).model_dump()
        if with_lines:
            data["lines"] = [x.model_dump() for x in await self._lines_to_response(header.id)]
        else:
            data["lines"] = []
        return BomHeaderResponse.model_validate(data)

    async def get(self, bom_id: uuid.UUID) -> BomHeader | None:
        return await self._header_repo.get_by_id(bom_id)

    async def list_all(self, *, skip: int = 0, limit: int = 200) -> list[BomHeader]:
        return await self._header_repo.list_ordered(skip=skip, limit=limit)

    async def list_by_material(self, material_id: uuid.UUID) -> list[BomHeader]:
        return await self._header_repo.list_by_material(material_id)

    async def _validate_uom(self, uid: uuid.UUID) -> None:
        if not await self._uom_repo.get_by_id(uid):
            raise ERPException(status_code=400, detail="Ölçü birimi geçersiz.")

    async def _would_create_cycle(self, finished_material_id: uuid.UUID, component_id: uuid.UUID) -> bool:
        if component_id == finished_material_id:
            return True
        return await self._component_reaches_material(component_id, finished_material_id, visited=set())

    async def _component_reaches_material(
        self,
        start_component: uuid.UUID,
        target: uuid.UUID,
        *,
        visited: set[uuid.UUID],
    ) -> bool:
        if start_component in visited:
            return False
        visited.add(start_component)
        bom = await self._header_repo.get_active_for_material(start_component)
        if not bom:
            return False
        lines = await self._line_repo.list_by_bom(bom.id)
        for line in lines:
            if line.component_material_id == target:
                return True
            if await self._component_reaches_material(line.component_material_id, target, visited=visited.copy()):
                return True
        return False

    async def _validate_lines(self, finished_id: uuid.UUID, lines: list[BomLineInput]) -> None:
        seen_lines: set[int] = set()
        for li in lines:
            if li.line_number in seen_lines:
                raise ERPException(status_code=400, detail=f"Tekrarlanan satır numarası: {li.line_number}")
            seen_lines.add(li.line_number)
            if li.component_material_id == finished_id:
                raise ERPException(status_code=400, detail="Bileşen mamul ile aynı olamaz.")
            comp = await self._material_repo.get_by_id(li.component_material_id)
            if not comp:
                raise ERPException(status_code=400, detail="Bileşen malzeme bulunamadı.")
            await self._validate_uom(li.unit_of_measure_id)
            assert_uom_for_material(comp, li.unit_of_measure_id, line_label=f"Satır {li.line_number}")
            if await self._would_create_cycle(finished_id, li.component_material_id):
                raise ERPException(status_code=400, detail="Ürün ağacında döngü oluşur; kayıt reddedildi.")

    async def create(self, data: BomHeaderCreate, *, user_id: uuid.UUID | None = None) -> BomHeader:
        if await self._header_repo.get_by_code(data.bom_code.strip()):
            raise DuplicateRecordError("Bu BOM kodu zaten kullanılıyor.")
        mat = await self._material_repo.get_by_id(data.material_id)
        if not mat:
            raise ERPException(status_code=404, detail="Mamul malzeme bulunamadı.")
        assert_material_usable(mat, "production")
        await self._validate_uom(data.base_unit_id)
        await self._validate_lines(data.material_id, data.lines)

        header = BomHeader(
            material_id=data.material_id,
            bom_code=data.bom_code.strip(),
            name=data.name.strip(),
            description=data.description,
            revision_note=data.revision_note,
            valid_from=data.valid_from,
            valid_to=data.valid_to,
            version=data.version,
            status=data.status,
            base_quantity=data.base_quantity,
            base_unit_id=data.base_unit_id,
            is_active=True,
            created_by=user_id,
            updated_by=user_id,
        )
        header = await self._header_repo.create(header)
        for li in sorted(data.lines, key=lambda x: x.line_number):
            line = BomLine(
                bom_header_id=header.id,
                line_number=li.line_number,
                component_material_id=li.component_material_id,
                quantity=li.quantity,
                unit_of_measure_id=li.unit_of_measure_id,
                scrap_rate=li.scrap_rate,
                is_critical=li.is_critical,
                note=li.note,
                unit_price_snapshot=li.unit_price_snapshot,
            )
            await self._line_repo.create(line)
        await self._session.flush()
        await self._revision_repo.create(
            BomRevisionLog(
                bom_header_id=header.id,
                version=header.version,
                note=data.revision_note or "İlk kayıt",
                created_by=user_id,
            ),
        )
        await self._session.flush()
        return header

    async def patch(
        self,
        bom_id: uuid.UUID,
        data: BomHeaderPatch,
        *,
        user_id: uuid.UUID | None = None,
    ) -> BomHeader | None:
        header = await self._header_repo.get_by_id(bom_id)
        if not header:
            return None

        ud = data.model_dump(exclude_unset=True, mode="python")
        target_material_id = ud.get("material_id", header.material_id)

        if ud.get("material_id") is not None:
            mat = await self._material_repo.get_by_id(ud["material_id"])
            if not mat:
                raise ERPException(status_code=404, detail="Mamul malzeme bulunamadı.")

        if "lines" in ud and ud["lines"] is not None:
            line_inputs = [BomLineInput.model_validate(x) for x in ud["lines"]]
            await self._validate_lines(target_material_id, line_inputs)
        elif "material_id" in ud and ud["material_id"] != header.material_id:
            existing = await self._line_repo.list_by_bom(header.id)
            reinputs = [self._line_entity_to_input(x) for x in existing]
            await self._validate_lines(ud["material_id"], reinputs)

        log_keys = {"lines", "material_id", "version", "revision_note", "valid_from", "valid_to", "name"}
        should_log = bool(log_keys & set(ud.keys()))

        payload: dict = {}
        if "name" in ud:
            payload["name"] = ud["name"].strip()
        if "description" in ud:
            payload["description"] = ud["description"]
        if "version" in ud:
            payload["version"] = ud["version"]
        if "status" in ud:
            payload["status"] = ud["status"]
        if "base_quantity" in ud:
            payload["base_quantity"] = ud["base_quantity"]
        if "base_unit_id" in ud:
            await self._validate_uom(ud["base_unit_id"])
            payload["base_unit_id"] = ud["base_unit_id"]
        if "is_active" in ud:
            payload["is_active"] = ud["is_active"]
        if "material_id" in ud:
            payload["material_id"] = ud["material_id"]
        if user_id is not None:
            payload["updated_by"] = user_id

        if payload:
            await self._header_repo.update(header, payload)
        for k in ("revision_note", "valid_from", "valid_to"):
            if k in ud:
                setattr(header, k, ud[k])
        if "revision_note" in ud or "valid_from" in ud or "valid_to" in ud:
            await self._session.flush()

        if "lines" in ud and ud["lines"] is not None:
            line_inputs = [BomLineInput.model_validate(x) for x in ud["lines"]]
            await self._line_repo.delete_all_for_bom(header.id)
            for li in sorted(line_inputs, key=lambda x: x.line_number):
                line = BomLine(
                    bom_header_id=header.id,
                    line_number=li.line_number,
                    component_material_id=li.component_material_id,
                    quantity=li.quantity,
                    unit_of_measure_id=li.unit_of_measure_id,
                    scrap_rate=li.scrap_rate,
                    is_critical=li.is_critical,
                    note=li.note,
                    unit_price_snapshot=li.unit_price_snapshot,
                )
                await self._line_repo.create(line)
            await self._session.flush()

        await self._session.refresh(header)

        if should_log:
            note = header.revision_note or "BOM güncellendi"
            await self._revision_repo.create(
                BomRevisionLog(
                    bom_header_id=header.id,
                    version=header.version,
                    note=note,
                    created_by=user_id,
                ),
            )
            await self._session.flush()

        return header

    async def activate(self, bom_id: uuid.UUID, *, user_id: uuid.UUID | None = None) -> BomHeader | None:
        header = await self._header_repo.get_by_id(bom_id)
        if not header:
            return None
        lines = await self._line_repo.list_by_bom(header.id)
        if not lines:
            raise ERPException(status_code=400, detail="Satırsız BOM etkinleştirilemez.")
        header.status = "ACTIVE"
        header.is_active = True
        if user_id:
            header.updated_by = user_id
        await self._header_repo.deactivate_others_for_material(header.material_id, header.id)
        await self._session.flush()
        await self._session.refresh(header)
        return header

    async def deactivate(self, bom_id: uuid.UUID, *, user_id: uuid.UUID | None = None) -> BomHeader | None:
        header = await self._header_repo.get_by_id(bom_id)
        if not header:
            return None
        header.status = "PASSIVE"
        header.is_active = False
        if user_id:
            header.updated_by = user_id
        await self._session.flush()
        await self._session.refresh(header)
        return header

    async def build_tree(self, bom_id: uuid.UUID) -> BomTreeNode | None:
        header = await self._header_repo.get_by_id(bom_id)
        if not header:
            return None
        mat = await self._material_repo.get_by_id(header.material_id)
        lines = await self._line_repo.list_by_bom(bom_id)
        children: list[BomTreeNode] = []
        for line in lines:
            cm = await self._material_repo.get_by_id(line.component_material_id)
            sub_bom = await self._header_repo.get_active_for_material(line.component_material_id)
            sub_children: list[BomTreeNode] = []
            if sub_bom:
                sub_tree = await self.build_tree(sub_bom.id)
                if sub_tree:
                    sub_children = sub_tree.children
            children.append(
                BomTreeNode(
                    material_id=line.component_material_id,
                    material_number=cm.material_number if cm else None,
                    material_name=cm.name if cm else None,
                    quantity=line.quantity,
                    unit_of_measure_id=line.unit_of_measure_id,
                    scrap_rate=line.scrap_rate,
                    line_number=line.line_number,
                    is_critical=line.is_critical,
                    unit_price_snapshot=line.unit_price_snapshot,
                    children=sub_children,
                ),
            )
        return BomTreeNode(
            material_id=header.material_id,
            material_number=mat.material_number if mat else None,
            material_name=mat.name if mat else None,
            quantity=header.base_quantity,
            unit_of_measure_id=header.base_unit_id,
            scrap_rate=Decimal("0"),
            line_number=0,
            is_critical=False,
            unit_price_snapshot=None,
            children=children,
        )

    async def list_revisions(self, bom_id: uuid.UUID) -> list[BomRevisionLog]:
        return await self._revision_repo.list_by_bom(bom_id)

    async def leaf_requirements_for_output(
        self,
        header: BomHeader,
        lines: list[BomLine],
        output_quantity: Decimal,
    ) -> dict[uuid.UUID, Decimal]:
        if header.base_quantity == 0:
            raise ERPException(status_code=400, detail="BOM baz miktarı sıfır olamaz.")
        factor = output_quantity / header.base_quantity
        acc: dict[uuid.UUID, Decimal] = defaultdict(lambda: Decimal("0"))
        for line in lines:
            comp_need = factor * line.quantity * (Decimal("1") + line.scrap_rate / Decimal("100"))
            sub = await self._explode_leaf_needs(
                line.component_material_id,
                comp_need,
                frozenset({header.material_id}),
            )
            for k, v in sub.items():
                acc[k] += v
        return dict(acc)

    async def stock_check(
        self,
        bom_id: uuid.UUID,
        output_quantity: Decimal,
    ) -> list[BomStockCheckLine] | None:
        header = await self._header_repo.get_by_id(bom_id)
        if not header:
            return None
        lines = await self._line_repo.list_by_bom(header.id)
        if not lines:
            return []
        acc = await self.leaf_requirements_for_output(header, lines, output_quantity)
        out: list[BomStockCheckLine] = []
        for leaf_id, need in acc.items():
            if need <= 0:
                continue
            leaf_mat = await self._material_repo.get_by_id(leaf_id)
            if not leaf_mat:
                continue
            leaf_uom = leaf_mat.stock_unit_of_measure_id or leaf_mat.base_unit_of_measure_id
            if not leaf_mat.stock_management_enabled:
                out.append(
                    BomStockCheckLine(
                        material_id=leaf_id,
                        material_number=leaf_mat.material_number,
                        material_name=leaf_mat.name,
                        quantity_needed=need,
                        available_quantity=Decimal("0"),
                        sufficient=True,
                        unit_of_measure_id=leaf_uom,
                    ),
                )
                continue
            bal = await self._stock.fetch_balance_entity(leaf_id)
            on_hand = bal.on_hand_quantity if bal else Decimal("0")
            reserved = bal.reserved_quantity if bal else Decimal("0")
            available = on_hand - reserved
            sufficient = bool(available >= need or leaf_mat.allow_negative_stock)
            out.append(
                BomStockCheckLine(
                    material_id=leaf_id,
                    material_number=leaf_mat.material_number,
                    material_name=leaf_mat.name,
                    quantity_needed=need,
                    available_quantity=available,
                    sufficient=sufficient,
                    unit_of_measure_id=leaf_uom,
                ),
            )
        return out

    async def _explode_leaf_needs(
        self,
        material_id: uuid.UUID,
        quantity: Decimal,
        visiting: frozenset[uuid.UUID],
    ) -> dict[uuid.UUID, Decimal]:
        if material_id in visiting:
            raise ERPException(status_code=400, detail="Ürün ağacında döngü tespit edildi.")
        active = await self._header_repo.get_active_for_material(material_id)
        if not active:
            return {material_id: quantity}
        new_visiting = visiting | {material_id}
        lines = await self._line_repo.list_by_bom(active.id)
        acc: dict[uuid.UUID, Decimal] = defaultdict(lambda: Decimal("0"))
        if active.base_quantity == 0:
            raise ERPException(status_code=400, detail="BOM baz miktarı sıfır olamaz.")
        fac = quantity / active.base_quantity
        for line in lines:
            cn = fac * line.quantity * (Decimal("1") + line.scrap_rate / Decimal("100"))
            sub = await self._explode_leaf_needs(line.component_material_id, cn, new_visiting)
            for k, v in sub.items():
                acc[k] += v
        return dict(acc)

    async def produce(
        self,
        bom_id: uuid.UUID,
        output_quantity: Decimal,
        *,
        user_id: uuid.UUID | None = None,
    ) -> list:
        header = await self._header_repo.get_by_id(bom_id)
        if not header:
            raise ERPException(status_code=404, detail="BOM bulunamadı.")
        if header.status != "ACTIVE" or not header.is_active:
            raise ERPException(status_code=400, detail="Yalnızca etkin (ACTIVE) BOM ile üretim yapılabilir.")
        if output_quantity <= 0:
            raise ERPException(status_code=400, detail="Üretim miktarı pozitif olmalıdır.")

        lines = await self._line_repo.list_by_bom(header.id)
        if not lines:
            raise ERPException(status_code=400, detail="BOM satırı yok.")

        acc = await self.leaf_requirements_for_output(header, lines, output_quantity)

        finished = await self._material_repo.get_by_id(header.material_id)
        if not finished:
            raise ERPException(status_code=400, detail="Mamul malzeme bulunamadı.")
        if getattr(finished, "bundle_type", None) == "DYNAMIC":
            raise ERPException(
                status_code=400,
                detail="Dinamik paket malzemeleri için Montaj/Üretim (produce) kullanılamaz; bileşenler satışta explode ile düşer.",
            )

        finished_uom = finished.stock_unit_of_measure_id or finished.base_unit_of_measure_id

        movements_spec: list[
            tuple[str, uuid.UUID, Decimal, uuid.UUID, uuid.UUID | None, str | None, uuid.UUID | None],
        ] = []

        for leaf_id, need in acc.items():
            if need <= 0:
                continue
            leaf_mat = await self._material_repo.get_by_id(leaf_id)
            if not leaf_mat:
                continue
            if not leaf_mat.stock_management_enabled:
                continue
            leaf_uom = leaf_mat.stock_unit_of_measure_id or leaf_mat.base_unit_of_measure_id
            bal = await self._stock.fetch_balance_entity(leaf_id)
            on_hand = bal.on_hand_quantity if bal else Decimal("0")
            reserved = bal.reserved_quantity if bal else Decimal("0")
            available = on_hand - reserved
            if available < need and not leaf_mat.allow_negative_stock:
                raise ERPException(
                    status_code=409,
                    detail=f"Yetersiz stok: malzeme {leaf_mat.material_number} için gerekli {need}, kullanılabilir {available}.",
                )
            movements_spec.append(
                ("261", leaf_id, need, leaf_uom, header.id, "BOM_PRODUCTION", None),
            )

        if finished.stock_management_enabled:
            movements_spec.append(
                ("131", header.material_id, output_quantity, finished_uom, header.id, "BOM_PRODUCTION", None),
            )

        return await self._stock.apply_internal_movements(movements_spec, user_id=user_id)

    async def explode_bundle_for_sale(
        self,
        bom_id: uuid.UUID,
        quantity: Decimal,
        *,
        user_id: uuid.UUID | None = None,
    ) -> list:
        """Dinamik paket satışında bileşenleri stoktan düşer.

        Paketin kendi stoğu TUTULMAZ; dolayısıyla mamule 131 (üretimden giriş)
        yapılmaz. Yalnızca bileşenler için 261 (malzeme çıkışı) hareketi oluşturulur.
        """
        header = await self._header_repo.get_by_id(bom_id)
        if not header:
            raise ERPException(status_code=404, detail="BOM bulunamadı.")
        if header.status != "ACTIVE" or not header.is_active:
            raise ERPException(status_code=400, detail="Yalnızca etkin (ACTIVE) BOM ile işlem yapılabilir.")
        if quantity <= 0:
            raise ERPException(status_code=400, detail="Miktar pozitif olmalıdır.")

        # Malzemenin dinamik paket olduğunu doğrula
        finished = await self._material_repo.get_by_id(header.material_id)
        if not finished:
            raise ERPException(status_code=404, detail="Mamul malzeme bulunamadı.")
        if getattr(finished, "bundle_type", None) != "DYNAMIC":
            raise ERPException(
                status_code=400,
                detail="Bu endpoint yalnızca Dinamik Paket (DYNAMIC) malzemeler için kullanılabilir.",
            )

        lines = await self._line_repo.list_by_bom(header.id)
        if not lines:
            raise ERPException(status_code=400, detail="BOM satırı yok.")

        if header.base_quantity == 0:
            raise ERPException(status_code=400, detail="BOM baz miktarı sıfır olamaz.")
        factor = quantity / header.base_quantity

        acc: dict[uuid.UUID, Decimal] = defaultdict(lambda: Decimal("0"))
        for line in lines:
            comp_need = factor * line.quantity * (Decimal("1") + line.scrap_rate / Decimal("100"))
            sub = await self._explode_leaf_needs(
                line.component_material_id,
                comp_need,
                frozenset({header.material_id}),
            )
            for k, v in sub.items():
                acc[k] += v

        movements_spec: list[
            tuple[str, uuid.UUID, Decimal, uuid.UUID, uuid.UUID | None, str | None, uuid.UUID | None],
        ] = []

        for leaf_id, need in acc.items():
            if need <= 0:
                continue
            leaf_mat = await self._material_repo.get_by_id(leaf_id)
            if not leaf_mat:
                continue
            if not leaf_mat.stock_management_enabled:
                continue
            leaf_uom = leaf_mat.stock_unit_of_measure_id or leaf_mat.base_unit_of_measure_id
            bal = await self._stock.fetch_balance_entity(leaf_id)
            on_hand = bal.on_hand_quantity if bal else Decimal("0")
            reserved = bal.reserved_quantity if bal else Decimal("0")
            available = on_hand - reserved
            if available < need and not leaf_mat.allow_negative_stock:
                raise ERPException(
                    status_code=409,
                    detail=f"Yetersiz stok: malzeme {leaf_mat.material_number} için gerekli {need}, kullanılabilir {available}.",
                )
            movements_spec.append(
                ("261", leaf_id, need, leaf_uom, header.id, "BUNDLE_SALE", None),
            )

        return await self._stock.apply_internal_movements(movements_spec, user_id=user_id)

    async def compute_dynamic_bundle_leaf_needs(
        self,
        *,
        material_id: uuid.UUID,
        quantity: Decimal,
    ) -> tuple[uuid.UUID, dict[uuid.UUID, Decimal]]:
        """Dinamik paket için BOM yaprak ihtiyaçlarını stok hareketi oluşturmadan hesaplar.

        Returns:
            (bom_header_id, {leaf_material_id: qty})
        """
        if quantity <= 0:
            raise ERPException(status_code=400, detail="Miktar pozitif olmalıdır.")

        finished = await self._material_repo.get_by_id(material_id)
        if not finished:
            raise ERPException(status_code=404, detail="Malzeme bulunamadı.")
        if getattr(finished, "bundle_type", None) != "DYNAMIC":
            raise ERPException(
                status_code=400,
                detail="Bu malzeme dinamik paket değil.",
            )

        header = await self._header_repo.get_active_for_material(material_id)
        if not header:
            raise ERPException(status_code=404, detail="Etkin BOM bulunamadı.")
        if header.status != "ACTIVE" or not header.is_active:
            raise ERPException(status_code=400, detail="Yalnızca etkin (ACTIVE) BOM ile işlem yapılabilir.")

        lines = await self._line_repo.list_by_bom(header.id)
        if not lines:
            raise ERPException(status_code=400, detail="BOM satırı yok.")

        if header.base_quantity == 0:
            raise ERPException(status_code=400, detail="BOM baz miktarı sıfır olamaz.")
        factor = quantity / header.base_quantity

        acc: dict[uuid.UUID, Decimal] = defaultdict(lambda: Decimal("0"))
        for line in lines:
            comp_need = factor * line.quantity * (Decimal("1") + line.scrap_rate / Decimal("100"))
            sub = await self._explode_leaf_needs(
                line.component_material_id,
                comp_need,
                frozenset({header.material_id}),
            )
            for k, v in sub.items():
                acc[k] += v

        return header.id, dict(acc)