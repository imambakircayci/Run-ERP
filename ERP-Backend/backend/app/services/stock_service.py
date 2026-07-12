import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.core.movement_types import MOVEMENT_TYPE_CATALOG, get_movement_def
from app.core.procurement_constants import MAK_ORDERLESS_RECEIPT_MOVEMENT_LABEL_TR, PURCHASE_RECEIPT_LINE_REF
from app.models.inventory.material_branch import MaterialBranch
from app.models.inventory.material_master import MaterialMaster
from app.models.inventory.stock_balance import StockBalance
from app.models.inventory.stock_movement import StockMovement
from app.models.tenant import Tenant
from app.repositories.material_repository import MaterialRepository
from app.repositories.purchase_receipt_repository import PurchaseReceiptLineRepository
from app.repositories.stock_balance_repository import StockBalanceRepository
from app.repositories.stock_movement_repository import StockMovementRepository
from app.repositories.unit_of_measure_repository import UnitOfMeasureRepository
from app.repositories.user_repository import UserRepository
from app.repositories.warehouse_repository import WarehouseRepository
from app.schemas.stock import StockBalanceResponse, StockMovementCreate, StockMovementResponse


# İptal hareket kodu -> terslenecek orijinal hareket türü
_REVERSAL_EXPECTS_ORIGINAL: dict[str, str] = {}
for _d in MOVEMENT_TYPE_CATALOG:
    if _d.reversal_code:
        _REVERSAL_EXPECTS_ORIGINAL[_d.reversal_code] = _d.code

_WH_TRANSFER_REF = "DEPO_TRANSFERI"


class StockService:
    def __init__(self, session: AsyncSession, *, tenant_id: uuid.UUID) -> None:
        self._session = session
        self._tenant_id = tenant_id
        self._bal_repo = StockBalanceRepository(session)
        self._mov_repo = StockMovementRepository(session)
        self._mat_repo = MaterialRepository(session)
        self._uom_repo = UnitOfMeasureRepository(session)
        self._user_repo = UserRepository(session)
        self._wh_repo = WarehouseRepository(session)
        self._pr_line_repo = PurchaseReceiptLineRepository(session)
        self._multi_wh: bool | None = None
        self._default_wh_id: uuid.UUID | None = None

    async def _multi_warehouse_enabled(self) -> bool:
        if self._multi_wh is not None:
            return self._multi_wh
        t = await self._session.get(Tenant, self._tenant_id)
        self._multi_wh = bool(t and getattr(t, "stock_multi_warehouse_enabled", False))
        return self._multi_wh

    async def _get_default_warehouse_id(self) -> uuid.UUID:
        if self._default_wh_id is not None:
            return self._default_wh_id
        w = await self._wh_repo.get_default()
        if not w:
            raise ERPException(status_code=500, detail="Varsayılan depo tanımlı değil. Yönetici ile iletişime geçin.")
        self._default_wh_id = w.id
        return w.id

    async def get_default_warehouse_id(self) -> uuid.UUID:
        """Varsayılan depo kimliği (çoklu depo kapalıyken stok işlemleri için)."""
        return await self._get_default_warehouse_id()

    async def _validate_warehouse(self, warehouse_id: uuid.UUID) -> None:
        wh = await self._wh_repo.get_by_id(warehouse_id)
        if not wh or not wh.is_active:
            raise ERPException(status_code=400, detail="Geçersiz veya pasif depo.")

    async def _assert_material_allowed_in_warehouse(
        self,
        mat: MaterialMaster,
        warehouse_id: uuid.UUID,
        *,
        po_delivery_warehouse_id: uuid.UUID | None = None,
    ) -> None:
        if getattr(mat, "all_branches", False):
            return
        wh = await self._wh_repo.get_by_id(warehouse_id)
        if not wh:
            return
        stmt = (
            select(MaterialBranch.id)
            .where(
                MaterialBranch.material_id == mat.id,
                MaterialBranch.branch_id == wh.branch_id,
            )
            .limit(1)
        )
        r = await self._session.execute(stmt)
        if r.scalar_one_or_none() is not None:
            return

        # Kartta şube satırı eksik olsa bile varsayılan depo tanımı aynı şubede stoka izin verir.
        dw_id = getattr(mat, "default_warehouse_id", None)
        if dw_id is not None:
            if dw_id == warehouse_id:
                return
            def_wh = await self._wh_repo.get_by_id(dw_id)
            if def_wh and def_wh.branch_id == wh.branch_id:
                return

        # SAS teslimat deposu mal kabul deposu ile aynı şubede ise stok girişine izin ver (aynı depo veya şube içi farklı depo).
        if po_delivery_warehouse_id is not None:
            if po_delivery_warehouse_id == warehouse_id:
                return
            po_wh = await self._wh_repo.get_by_id(po_delivery_warehouse_id)
            if po_wh and po_wh.branch_id == wh.branch_id:
                return

        raise ERPException(
            status_code=400,
            detail="Bu malzeme seçilen deponun şubesinde tanımlı değil.",
        )

    async def _resolve_warehouse_id(self, body: StockMovementCreate, *, for_reversal_orig: StockMovement | None) -> uuid.UUID:
        if for_reversal_orig is not None:
            return for_reversal_orig.warehouse_id

        # Açık warehouse_id varsa (mal kabul 101, serbest hareket vb.) her zaman bunu kullan;
        # çoklu depo kapalıyken eskiden varsayılan depoya düşülüyordu ve şube doğrulaması yanlış depoda yapılıyordu.
        if body.warehouse_id is not None:
            await self._validate_warehouse(body.warehouse_id)
            return body.warehouse_id

        return await self._get_default_warehouse_id()

    @staticmethod
    def list_movement_types(*, manual_only: bool = False) -> list[dict]:
        catalog = MOVEMENT_TYPE_CATALOG
        if manual_only:
            catalog = tuple(d for d in catalog if d.is_manual)
        return [
            {
                "code": d.code,
                "label_tr": d.label_tr,
                "stock_effect": d.stock_effect,
                "reversal_code": d.reversal_code,
                "is_manual": d.is_manual,
            }
            for d in catalog
        ]

    def balance_to_response(self, b: StockBalance) -> StockBalanceResponse:
        avail = b.on_hand_quantity - b.reserved_quantity
        return StockBalanceResponse(
            id=b.id,
            material_id=b.material_id,
            warehouse_id=b.warehouse_id,
            on_hand_quantity=b.on_hand_quantity,
            reserved_quantity=b.reserved_quantity,
            available_quantity=avail,
            unit_of_measure_id=b.unit_of_measure_id,
            last_movement_at=b.last_movement_at,
            updated_at=b.updated_at,
        )

    async def list_balances(
        self,
        *,
        skip: int = 0,
        limit: int = 500,
        warehouse_id: uuid.UUID | None = None,
        material_id: uuid.UUID | None = None,
    ) -> list[StockBalanceResponse]:
        rows = await self._bal_repo.list_all(
            skip=skip,
            limit=limit,
            warehouse_id=warehouse_id,
            material_id=material_id,
        )
        return [self.balance_to_response(r) for r in rows]

    async def list_balances_for_material(self, material_id: uuid.UUID) -> list[StockBalanceResponse]:
        rows = await self._bal_repo.list_by_material(material_id)
        return [self.balance_to_response(r) for r in rows]

    async def fetch_balance_entity(
        self,
        material_id: uuid.UUID,
        *,
        warehouse_id: uuid.UUID | None = None,
    ) -> StockBalance | None:
        wh_id = warehouse_id or await self._get_default_warehouse_id()
        return await self._bal_repo.get_by_material_and_warehouse(material_id, wh_id)

    async def get_balance(
        self,
        material_id: uuid.UUID,
        *,
        warehouse_id: uuid.UUID | None = None,
    ) -> StockBalanceResponse | None:
        wh_id = warehouse_id or await self._get_default_warehouse_id()
        row = await self.fetch_balance_entity(material_id, warehouse_id=wh_id)
        if not row:
            return None
        return self.balance_to_response(row)

    async def _resolve_stock_unit(self, mat: MaterialMaster) -> uuid.UUID:
        uid = mat.stock_unit_of_measure_id or mat.base_unit_of_measure_id
        u = await self._uom_repo.get_by_id(uid)
        if not u:
            raise ERPException(status_code=400, detail="Malzeme birimi geçersiz.")
        return uid

    async def _get_or_create_balance(self, mat: MaterialMaster, warehouse_id: uuid.UUID) -> StockBalance:
        existing = await self._bal_repo.get_by_material_and_warehouse(mat.id, warehouse_id)
        if existing:
            return existing
        uid = await self._resolve_stock_unit(mat)
        b = StockBalance(
            material_id=mat.id,
            warehouse_id=warehouse_id,
            on_hand_quantity=Decimal("0"),
            reserved_quantity=Decimal("0"),
            unit_of_measure_id=uid,
        )
        return await self._bal_repo.create(b)

    async def get_or_create_balance_for_material(self, mat: MaterialMaster, *, warehouse_id: uuid.UUID | None = None) -> StockBalance:
        wh_id = warehouse_id if warehouse_id is not None else await self._get_default_warehouse_id()
        return await self._get_or_create_balance(mat, wh_id)

    def movement_to_response(
        self,
        m: StockMovement,
        *,
        created_by_display: str | None = None,
        movement_type_label_tr_override: str | None = None,
    ) -> StockMovementResponse:
        md = get_movement_def(m.movement_type)
        label_tr = movement_type_label_tr_override if movement_type_label_tr_override is not None else (
            md.label_tr if md else None
        )
        # DB alanı daima pozitif; yanıtta stok yönü: giriş +, çıkış -
        signed_qty = m.quantity * Decimal(md.stock_effect) if md else m.quantity
        return StockMovementResponse(
            id=m.id,
            material_id=m.material_id,
            warehouse_id=m.warehouse_id,
            movement_type=m.movement_type,
            movement_type_label_tr=label_tr,
            quantity=signed_qty,
            unit_of_measure_id=m.unit_of_measure_id,
            reference_type=m.reference_type,
            reference_id=m.reference_id,
            bom_header_id=m.bom_header_id,
            reversed_movement_id=m.reversed_movement_id,
            note=m.note,
            movement_date=m.movement_date,
            created_at=m.created_at,
            created_by=m.created_by,
            created_by_display=created_by_display,
        )

    async def post_movement(
        self,
        body: StockMovementCreate,
        *,
        user_id: uuid.UUID | None = None,
    ) -> StockMovement:
        code = body.movement_type.strip()
        if code in ("101", "102"):
            raise ERPException(
                status_code=400,
                detail="Satınalma mal girişi (101) ve iptali (102) yalnızca mal kabul belgesi üzerinden yapılır.",
            )
        if code in ("301", "302", "303", "304"):
            raise ERPException(
                status_code=400,
                detail="Depolar arası hareketler için /stock/warehouse-transfer veya sistem akışını kullanın.",
            )
        return await self._post_movement_internal(body, user_id=user_id)

    async def post_goods_receipt_movement(
        self,
        *,
        material_id: uuid.UUID,
        quantity: Decimal,
        unit_of_measure_id: uuid.UUID,
        reference_id: uuid.UUID,
        reference_type: str,
        user_id: uuid.UUID | None = None,
        movement_type: str = "101",
        warehouse_id: uuid.UUID | None = None,
        po_delivery_warehouse_id: uuid.UUID | None = None,
    ) -> StockMovement:
        """Mal kabul (101) stok artışı — yalnızca PurchaseReceiptService tarafından çağrılmalıdır."""
        # Çoklu depo kapalı olsa bile MAK başlığında seçilen depo hedeftir; yok sayılırsa stok ve
        # «şubede tanımlı mı» kontrolü yanlış depoya göre yapılır.
        wh_id: uuid.UUID
        if warehouse_id is not None:
            await self._validate_warehouse(warehouse_id)
            wh_id = warehouse_id
        else:
            wh_id = await self._get_default_warehouse_id()

        body = StockMovementCreate(
            movement_type=movement_type,
            material_id=material_id,
            quantity=quantity,
            unit_of_measure_id=unit_of_measure_id,
            warehouse_id=wh_id,
            reference_type=reference_type,
            reference_id=reference_id,
            bom_header_id=None,
            reversed_movement_id=None,
            note=None,
        )
        return await self._post_movement_internal(
            body,
            user_id=user_id,
            po_delivery_warehouse_id=po_delivery_warehouse_id,
        )

    async def reverse_goods_receipt_101(
        self,
        *,
        original_movement_101_id: uuid.UUID,
        user_id: uuid.UUID | None = None,
    ) -> StockMovement:
        """101 mal giriş hareketini 102 ile iptal eder — yalnızca PurchaseReceiptService (mal kabul iptali)."""
        orig = await self._mov_repo.get_by_id(original_movement_101_id)
        if not orig:
            raise ERPException(status_code=404, detail="Stok hareketi (101) bulunamadı.")
        if orig.movement_type != "101":
            raise ERPException(status_code=400, detail="Yalnızca 101 türü satınalma giriş hareketi tersine çevrilebilir.")
        dup = await self._mov_repo.find_102_reversing(original_movement_101_id)
        if dup is not None:
            raise ERPException(
                status_code=409,
                detail="Bu mal girişi için ters (102) hareket zaten mevcut.",
            )
        body = StockMovementCreate(
            movement_type="102",
            material_id=orig.material_id,
            quantity=orig.quantity,
            unit_of_measure_id=orig.unit_of_measure_id,
            warehouse_id=orig.warehouse_id,
            reference_type=orig.reference_type,
            reference_id=orig.reference_id,
            bom_header_id=None,
            reversed_movement_id=orig.id,
            note=None,
        )
        return await self._post_movement_internal(body, user_id=user_id)

    async def reverse_production_movements(
        self,
        *,
        reference_id: uuid.UUID,
        user_id: uuid.UUID | None = None,
    ) -> list[StockMovement]:
        """Bir üretim emrinin tüm ters çevrilmemiş 261/131 hareketlerini 262/132 ile geri alır
        (ÜR-5 teyit storno). 132 mamul çıkışı eldeki stoğu kontrol eder; mamul zaten
        satıldı/teslim edildiyse 409 ile durur (sevk edilmiş üretim geri alınamaz)."""
        stmt = (
            select(StockMovement)
            .where(
                StockMovement.reference_id == reference_id,
                StockMovement.reference_type == "PRODUCTION_ORDER",
                StockMovement.movement_type.in_(["261", "131"]),
            )
            .order_by(StockMovement.created_at.asc())
        )
        origs = list((await self._session.execute(stmt)).scalars().all())
        reverse_code = {"261": "262", "131": "132"}
        out: list[StockMovement] = []
        for orig in origs:
            # Zaten ters çevrilmişse (bağlı 262/132 varsa) atla.
            dup = (
                await self._session.execute(
                    select(StockMovement.id).where(StockMovement.reversed_movement_id == orig.id),
                )
            ).first()
            if dup is not None:
                continue
            body = StockMovementCreate(
                movement_type=reverse_code[orig.movement_type],
                material_id=orig.material_id,
                quantity=orig.quantity,
                unit_of_measure_id=orig.unit_of_measure_id,
                warehouse_id=orig.warehouse_id,
                reference_type=orig.reference_type,
                reference_id=orig.reference_id,
                bom_header_id=getattr(orig, "bom_header_id", None),
                reversed_movement_id=orig.id,
                note=None,
            )
            out.append(await self._post_movement_internal(body, user_id=user_id))
        return out

    async def post_purchase_return_122(
        self,
        *,
        material_id: uuid.UUID,
        quantity: Decimal,
        unit_of_measure_id: uuid.UUID,
        warehouse_id: uuid.UUID,
        reference_id: uuid.UUID,
        reference_type: str,
        user_id: uuid.UUID | None = None,
    ) -> StockMovement:
        """Satınalma iadesi: 122 stok çıkışı (kısmi/tam iade).

        102 (101 iptali) miktar ve birebir orijinal hareket eşleşmesi gerektirdiği için
        kısmi iadeyi karşılayamaz; 122 ayrı bir kanal olarak çalışır ve cap kontrolü
        PurchaseReceiptService tarafında kaynak satıra göre yapılır.

        Çoklu depo kapalı olsa bile kaynak SAF satırının deposu kullanılmalıdır; aksi halde
        stok yanlış depodan düşülür veya bakiye yetersiz görünür.
        """
        if quantity <= 0:
            raise ERPException(status_code=400, detail="İade miktarı pozitif olmalıdır.")
        await self._validate_warehouse(warehouse_id)
        body = StockMovementCreate(
            movement_type="122",
            material_id=material_id,
            quantity=quantity,
            unit_of_measure_id=unit_of_measure_id,
            warehouse_id=warehouse_id,
            reference_type=reference_type,
            reference_id=reference_id,
            bom_header_id=None,
            reversed_movement_id=None,
            note=None,
        )
        return await self._post_movement_internal(body, user_id=user_id)

    async def reverse_purchase_return_122(
        self,
        *,
        original_movement_122_id: uuid.UUID,
        user_id: uuid.UUID | None = None,
    ) -> StockMovement:
        """İade silindiğinde: ilgili 122 hareketini 123 (122 iptali) ile dengeler."""
        orig = await self._mov_repo.get_by_id(original_movement_122_id)
        if not orig:
            raise ERPException(status_code=404, detail="Stok hareketi (122) bulunamadı.")
        if orig.movement_type != "122":
            raise ERPException(
                status_code=400,
                detail="Yalnızca 122 türü iade hareketi geri alınabilir.",
            )
        body = StockMovementCreate(
            movement_type="123",
            material_id=orig.material_id,
            quantity=orig.quantity,
            unit_of_measure_id=orig.unit_of_measure_id,
            warehouse_id=orig.warehouse_id,
            reference_type=orig.reference_type,
            reference_id=orig.reference_id,
            bom_header_id=None,
            reversed_movement_id=orig.id,
            note=None,
        )
        return await self._post_movement_internal(body, user_id=user_id)

    async def post_warehouse_transfer(
        self,
        *,
        from_warehouse_id: uuid.UUID,
        to_warehouse_id: uuid.UUID,
        material_id: uuid.UUID,
        quantity: Decimal,
        note: str | None = None,
        user_id: uuid.UUID | None = None,
    ) -> tuple[StockMovement, StockMovement]:
        if not await self._multi_warehouse_enabled():
            raise ERPException(status_code=400, detail="Çoklu depo modu kapalı.")
        if from_warehouse_id == to_warehouse_id:
            raise ERPException(status_code=400, detail="Kaynak ve hedef depo aynı olamaz.")
        await self._validate_warehouse(from_warehouse_id)
        await self._validate_warehouse(to_warehouse_id)

        mat = await self._mat_repo.get_by_id(material_id)
        if not mat:
            raise ERPException(status_code=404, detail="Malzeme bulunamadı.")
        if getattr(mat, "bundle_type", None) == "DYNAMIC":
            raise ERPException(
                status_code=400,
                detail="Dinamik paket malzemesi için depolar arası transfer yapılamaz.",
            )

        await self._assert_material_allowed_in_warehouse(mat, from_warehouse_id)
        await self._assert_material_allowed_in_warehouse(mat, to_warehouse_id)

        balance = await self._get_or_create_balance(mat, from_warehouse_id)
        available = balance.on_hand_quantity - balance.reserved_quantity
        if quantity > available and not mat.allow_negative_stock:
            raise ERPException(status_code=409, detail="Kaynak depoda yeterli kullanılabilir stok yok.")

        transfer_ref = uuid.uuid4()

        out301 = await self._post_movement_internal(
            StockMovementCreate(
                movement_type="301",
                material_id=material_id,
                quantity=quantity,
                unit_of_measure_id=balance.unit_of_measure_id,
                warehouse_id=from_warehouse_id,
                reference_type=_WH_TRANSFER_REF,
                reference_id=transfer_ref,
                bom_header_id=None,
                reversed_movement_id=None,
                note=note,
            ),
            user_id=user_id,
        )
        out303 = await self._post_movement_internal(
            StockMovementCreate(
                movement_type="303",
                material_id=material_id,
                quantity=quantity,
                unit_of_measure_id=balance.unit_of_measure_id,
                warehouse_id=to_warehouse_id,
                reference_type=_WH_TRANSFER_REF,
                reference_id=transfer_ref,
                bom_header_id=None,
                reversed_movement_id=None,
                note=note,
            ),
            user_id=user_id,
        )
        return out301, out303

    async def _post_movement_internal(
        self,
        body: StockMovementCreate,
        *,
        user_id: uuid.UUID | None = None,
        po_delivery_warehouse_id: uuid.UUID | None = None,
    ) -> StockMovement:
        """101/102 dahil tüm geçerli hareket tipleri (iç servis)."""
        code = body.movement_type.strip()
        mdef = get_movement_def(code)
        if not mdef:
            raise ERPException(status_code=400, detail=f"Geçersiz hareket türü: {code}")

        mw = await self._multi_warehouse_enabled()
        if code in ("301", "302", "303", "304") and not mw:
            raise ERPException(status_code=400, detail="Depolar arası hareketler yalnızca çoklu depo modunda kullanılabilir.")

        if code in ("301", "303") and body.warehouse_id is None:
            raise ERPException(status_code=400, detail=f"{code} hareketi için warehouse_id zorunludur.")

        mat = await self._mat_repo.get_by_id(body.material_id)
        if not mat:
            raise ERPException(status_code=404, detail="Malzeme bulunamadı.")

        if getattr(mat, "bundle_type", None) == "DYNAMIC" and mdef.stock_effect != 0:
            raise ERPException(
                status_code=400,
                detail="Dinamik paket malzemelerinde stok hareketi tutulmaz; mal girişi veya manuel stok "
                "işlemi bu kalem için kullanılamaz.",
            )

        u = await self._uom_repo.get_by_id(body.unit_of_measure_id)
        if not u:
            raise ERPException(status_code=400, detail="Ölçü birimi geçersiz.")

        qty = body.quantity
        if qty <= 0:
            raise ERPException(status_code=400, detail="Miktar pozitif olmalıdır.")

        orig_for_reversal: StockMovement | None = None
        # 562, orijinal 561 olmadan da girilebilir: «sayım düzeltme / açılış stoğu (-)».
        expects_original = code in _REVERSAL_EXPECTS_ORIGINAL and not (
            code == "562" and body.reversed_movement_id is None
        )
        if expects_original:
            if body.reversed_movement_id is None:
                raise ERPException(
                    status_code=400,
                    detail=f"{code} hareketi için reversed_movement_id zorunludur.",
                )
            orig = await self._mov_repo.get_by_id(body.reversed_movement_id)
            if not orig:
                raise ERPException(status_code=404, detail="Terslenecek hareket bulunamadı.")
            expected_orig_type = _REVERSAL_EXPECTS_ORIGINAL[code]
            if orig.movement_type != expected_orig_type:
                raise ERPException(
                    status_code=400,
                    detail=f"Bu iptal hareketi yalnızca {expected_orig_type} tipindeki hareket için kullanılabilir.",
                )
            if orig.material_id != body.material_id:
                raise ERPException(status_code=400, detail="İptal hareketi farklı malzeme için oluşturulamaz.")
            if orig.quantity != qty:
                raise ERPException(status_code=400, detail="İptal miktarı orijinal hareket miktarı ile aynı olmalıdır.")
            orig_for_reversal = orig

        wh_id = await self._resolve_warehouse_id(body, for_reversal_orig=orig_for_reversal)

        await self._assert_material_allowed_in_warehouse(
            mat,
            wh_id,
            po_delivery_warehouse_id=po_delivery_warehouse_id,
        )

        balance = await self._get_or_create_balance(mat, wh_id)
        if balance.unit_of_measure_id != body.unit_of_measure_id:
            raise ERPException(
                status_code=400,
                detail="Hareket birimi stok bakiyesi birimi ile aynı olmalıdır.",
            )

        delta = qty * Decimal(mdef.stock_effect)
        new_on_hand = balance.on_hand_quantity + delta
        if new_on_hand < 0 and not mat.allow_negative_stock:
            raise ERPException(
                status_code=409,
                detail="Yetersiz stok; negatif stok bu malzeme için kapalı.",
            )

        movement = StockMovement(
            material_id=body.material_id,
            warehouse_id=wh_id,
            movement_type=code,
            quantity=qty,
            unit_of_measure_id=body.unit_of_measure_id,
            reference_type=body.reference_type,
            reference_id=body.reference_id,
            bom_header_id=body.bom_header_id,
            reversed_movement_id=body.reversed_movement_id,
            note=body.note,
            movement_date=datetime.now().astimezone(),
            created_by=user_id,
        )
        await self._mov_repo.create(movement)

        balance.on_hand_quantity = new_on_hand
        balance.last_movement_at = movement.movement_date
        await self._session.flush()
        await self._session.refresh(balance)
        await self._session.refresh(movement)
        return movement

    async def _purchase_receipt_101_label_overrides(self, rows: list[StockMovement]) -> dict[uuid.UUID, str]:
        """MAK siparişsiz kalemi → 101 listesinde «Satınalma ile mal girişi» yerine ayrı etiket."""
        ref_ids: list[uuid.UUID] = []
        for r in rows:
            if (
                r.movement_type == "101"
                and r.reference_type == PURCHASE_RECEIPT_LINE_REF
                and r.reference_id is not None
            ):
                ref_ids.append(r.reference_id)
        if not ref_ids:
            return {}
        linked = await self._pr_line_repo.map_po_linked_by_line_ids(ref_ids)
        out: dict[uuid.UUID, str] = {}
        for r in rows:
            if (
                r.movement_type != "101"
                or r.reference_type != PURCHASE_RECEIPT_LINE_REF
                or r.reference_id is None
            ):
                continue
            lid = r.reference_id
            if lid not in linked:
                continue
            if not linked[lid]:
                out[r.id] = MAK_ORDERLESS_RECEIPT_MOVEMENT_LABEL_TR
        return out

    async def list_movements(
        self,
        *,
        material_id: uuid.UUID | None = None,
        warehouse_id: uuid.UUID | None = None,
        movement_type: str | None = None,
        skip: int = 0,
        limit: int = 200,
        date_from: datetime | None = None,
        date_to: datetime | None = None,
    ) -> list[StockMovementResponse]:
        rows = await self._mov_repo.list_filtered(
            material_id=material_id,
            warehouse_id=warehouse_id,
            movement_type=movement_type,
            skip=skip,
            limit=limit,
            date_from=date_from,
            date_to=date_to,
        )
        uid_list = list({r.created_by for r in rows if r.created_by is not None})
        user_map = await self._user_repo.map_display_by_ids(uid_list)
        label_ov = await self._purchase_receipt_101_label_overrides(rows)
        return [
            self.movement_to_response(
                r,
                created_by_display=user_map.get(r.created_by) if r.created_by else None,
                movement_type_label_tr_override=label_ov.get(r.id),
            )
            for r in rows
        ]

    async def apply_internal_movements(
        self,
        rows: list[
            tuple[str, uuid.UUID, Decimal, uuid.UUID, uuid.UUID | None, str | None, uuid.UUID | None],
        ],
        *,
        user_id: uuid.UUID | None = None,
        reference_id: uuid.UUID | None = None,
    ) -> list[StockMovement]:
        """(movement_type, material_id, qty, uom_id, bom_header_id, reference_type, warehouse_id) — atomik üretim vb.

        ``warehouse_id`` son eleman; ``None`` ise varsayılan/çoklu-depo çözümlemesi kullanılır.
        ``reference_id`` tüm satırlara yazılır (üretim emri kimliği gibi).
        """
        out: list[StockMovement] = []
        for movement_type, mid, qty, uom_id, bom_id, ref_type, wh_id in rows:
            m = await self._post_movement_raw(
                movement_type=movement_type,
                material_id=mid,
                quantity=qty,
                unit_of_measure_id=uom_id,
                bom_header_id=bom_id,
                reference_type=ref_type,
                reference_id=reference_id,
                warehouse_id=wh_id,
                user_id=user_id,
            )
            out.append(m)
        return out

    async def reset_balance(
        self,
        material_id: uuid.UUID,
        note: str | None = None,
        *,
        warehouse_id: uuid.UUID | None = None,
        user_id: uuid.UUID | None = None,
    ) -> StockMovement | None:
        """Mevcut stok bakiyesini sıfırlar (tip 562 ile)."""
        wh_id = warehouse_id or await self._get_default_warehouse_id()
        balance = await self._bal_repo.get_by_material_and_warehouse(material_id, wh_id)
        if not balance or balance.on_hand_quantity <= 0:
            return None

        # S3: Açık rezerv (onaylı sipariş) varken stoğu sıfırlamak rezerve>eldeki tutarsızlığı
        # (hayalet rezervasyon) yaratır. Önce siparişler teslim/iptal edilmeli.
        if balance.reserved_quantity and balance.reserved_quantity > 0:
            raise ERPException(
                status_code=409,
                detail=f"Stok sıfırlanamaz: bu malzemede {balance.reserved_quantity} birim açık rezerv "
                       "(onaylı sipariş) var. Önce ilgili siparişleri teslim edin veya iptal edin.",
            )

        mat = await self._mat_repo.get_by_id(material_id)
        if not mat:
            raise ERPException(status_code=404, detail="Malzeme bulunamadı.")

        body = StockMovementCreate(
            movement_type="562",
            material_id=material_id,
            quantity=balance.on_hand_quantity,
            unit_of_measure_id=balance.unit_of_measure_id,
            warehouse_id=wh_id,
            reference_type="STOK_SIFIRLAMA",
            reference_id=None,
            bom_header_id=None,
            reversed_movement_id=None,
            note=note,
        )
        return await self.post_movement(body, user_id=user_id)

    async def transfer_stock(
        self,
        source_material_id: uuid.UUID,
        target_material_id: uuid.UUID,
        quantity: Decimal,
        note: str | None = None,
        *,
        warehouse_id: uuid.UUID | None = None,
        user_id: uuid.UUID | None = None,
    ) -> tuple[StockMovement, StockMovement]:
        """İki malzeme arasında stok transferi (711 çıkış + 712 giriş)."""
        if source_material_id == target_material_id:
            raise ERPException(status_code=400, detail="Kaynak ve hedef malzeme aynı olamaz.")

        wh_id = warehouse_id or await self._get_default_warehouse_id()
        if await self._multi_warehouse_enabled() and warehouse_id is not None:
            await self._validate_warehouse(warehouse_id)

        src_mat = await self._mat_repo.get_by_id(source_material_id)
        if not src_mat:
            raise ERPException(status_code=404, detail="Kaynak malzeme bulunamadı.")

        tgt_mat = await self._mat_repo.get_by_id(target_material_id)
        if not tgt_mat:
            raise ERPException(status_code=404, detail="Hedef malzeme bulunamadı.")

        src_balance = await self._get_or_create_balance(src_mat, wh_id)
        tgt_balance = await self._get_or_create_balance(tgt_mat, wh_id)

        if getattr(src_mat, "bundle_type", None) == "DYNAMIC":
            raise ERPException(
                status_code=400,
                detail="Dinamik paket malzemesinden stok transferi yapılamaz; bu ürünün stoğu tutulmaz.",
            )
        if getattr(tgt_mat, "bundle_type", None) == "DYNAMIC":
            raise ERPException(
                status_code=400,
                detail="Dinamik paket malzemesine stok transferi yapılamaz; bu ürünün stoğu tutulmaz.",
            )

        available = src_balance.on_hand_quantity - src_balance.reserved_quantity
        if quantity > available and not src_mat.allow_negative_stock:
            raise ERPException(
                status_code=409,
                detail="Kaynak malzemede yeterli kullanılabilir stok yok (eldeki − rezerv).",
            )

        transfer_ref = uuid.uuid4()

        src_body = StockMovementCreate(
            movement_type="711",
            material_id=source_material_id,
            quantity=quantity,
            unit_of_measure_id=src_balance.unit_of_measure_id,
            warehouse_id=wh_id,
            reference_type="MALZEME_TRANSFERI",
            reference_id=transfer_ref,
            bom_header_id=None,
            reversed_movement_id=None,
            note=note,
        )
        tgt_body = StockMovementCreate(
            movement_type="712",
            material_id=target_material_id,
            quantity=quantity,
            unit_of_measure_id=tgt_balance.unit_of_measure_id,
            warehouse_id=wh_id,
            reference_type="MALZEME_TRANSFERI",
            reference_id=transfer_ref,
            bom_header_id=None,
            reversed_movement_id=None,
            note=note,
        )

        src_mov = await self.post_movement(src_body, user_id=user_id)
        tgt_mov = await self.post_movement(tgt_body, user_id=user_id)
        return src_mov, tgt_mov

    async def apply_reservation_delta(
        self,
        *,
        material_id: uuid.UUID,
        warehouse_id: uuid.UUID,
        delta: Decimal,
        enforce_available: bool = True,
    ) -> StockBalance:
        """Rezerv miktarını değiştirir (delta>0 rezerv artar, delta<0 azalır). Stok hareketi oluşturmaz."""
        mat = await self._mat_repo.get_by_id(material_id)
        if not mat:
            raise ERPException(status_code=404, detail="Malzeme bulunamadı.")
        if getattr(mat, "bundle_type", None) == "DYNAMIC" and delta != 0:
            raise ERPException(
                status_code=400,
                detail="Dinamik paket malzemesinde doğrudan rezervasyon tutulmaz.",
            )

        await self._validate_warehouse(warehouse_id)
        await self._assert_material_allowed_in_warehouse(mat, warehouse_id)

        balance = await self._get_or_create_balance(mat, warehouse_id)
        if delta == 0:
            return balance

        new_reserved = balance.reserved_quantity + delta
        if new_reserved < 0:
            raise ERPException(status_code=409, detail="Rezerv azaltması mevcut rezervi aşamaz.")

        if delta > 0 and enforce_available:
            available = balance.on_hand_quantity - balance.reserved_quantity
            if delta > available and not mat.allow_negative_stock:
                raise ERPException(
                    status_code=409,
                    detail="Yetersiz kullanılabilir stok (eldeki − rezerv).",
                )

        balance.reserved_quantity = new_reserved
        await self._session.flush()
        await self._session.refresh(balance)
        return balance

    async def post_sales_delivery_601(
        self,
        *,
        material_id: uuid.UUID,
        quantity: Decimal,
        unit_of_measure_id: uuid.UUID,
        warehouse_id: uuid.UUID,
        reference_type: str,
        reference_id: uuid.UUID,
        reservation_release_qty: Decimal,
        user_id: uuid.UUID | None = None,
    ) -> StockMovement:
        """Satış teslimatı: 601 çıkışı ve eşzamanlı rezerv düşümü."""
        if quantity <= 0:
            raise ERPException(status_code=400, detail="Miktar pozitif olmalıdır.")
        if reservation_release_qty < 0 or reservation_release_qty > quantity:
            raise ERPException(status_code=400, detail="Rezerv düşüm miktarı geçersiz.")

        body = StockMovementCreate(
            movement_type="601",
            material_id=material_id,
            quantity=quantity,
            unit_of_measure_id=unit_of_measure_id,
            warehouse_id=warehouse_id,
            reference_type=reference_type,
            reference_id=reference_id,
            bom_header_id=None,
            reversed_movement_id=None,
            note=None,
        )
        mov = await self._post_movement_internal(body, user_id=user_id)
        if reservation_release_qty > 0:
            await self.apply_reservation_delta(
                material_id=material_id,
                warehouse_id=warehouse_id,
                delta=-reservation_release_qty,
            )
        return mov

    async def post_sales_credit_note_603(
        self,
        *,
        material_id: uuid.UUID,
        quantity: Decimal,
        unit_of_measure_id: uuid.UUID,
        warehouse_id: uuid.UUID,
        reference_id: uuid.UUID,
        user_id: uuid.UUID | None = None,
    ) -> StockMovement:
        """Satış iade faturası: 603 stok girişi (kısmi iade; 601/602 ile bağlantı gerekmez)."""
        if quantity <= 0:
            raise ERPException(status_code=400, detail="Miktar pozitif olmalıdır.")
        body = StockMovementCreate(
            movement_type="603",
            material_id=material_id,
            quantity=quantity,
            unit_of_measure_id=unit_of_measure_id,
            warehouse_id=warehouse_id,
            reference_type="SALES_CREDIT_NOTE",
            reference_id=reference_id,
            bom_header_id=None,
            reversed_movement_id=None,
            note=None,
        )
        return await self._post_movement_internal(body, user_id=user_id)

    async def post_return_delivery_603(
        self,
        *,
        material_id: uuid.UUID,
        quantity: Decimal,
        unit_of_measure_id: uuid.UUID,
        warehouse_id: uuid.UUID,
        reference_id: uuid.UUID,
        user_id: uuid.UUID | None = None,
    ) -> StockMovement:
        """İade siparişi teslimatı: 603 stok girişi (SALES_RETURN_DELIVERY referansı)."""
        if quantity <= 0:
            raise ERPException(status_code=400, detail="Miktar pozitif olmalıdır.")
        body = StockMovementCreate(
            movement_type="603",
            material_id=material_id,
            quantity=quantity,
            unit_of_measure_id=unit_of_measure_id,
            warehouse_id=warehouse_id,
            reference_type="SALES_RETURN_DELIVERY",
            reference_id=reference_id,
            bom_header_id=None,
            reversed_movement_id=None,
            note=None,
        )
        return await self._post_movement_internal(body, user_id=user_id)

    async def _post_movement_raw(
        self,
        *,
        movement_type: str,
        material_id: uuid.UUID,
        quantity: Decimal,
        unit_of_measure_id: uuid.UUID,
        bom_header_id: uuid.UUID | None = None,
        reference_type: str | None = None,
        reference_id: uuid.UUID | None = None,
        warehouse_id: uuid.UUID | None = None,
        user_id: uuid.UUID | None = None,
    ) -> StockMovement:
        wh = warehouse_id or await self._get_default_warehouse_id()
        body = StockMovementCreate(
            movement_type=movement_type,
            material_id=material_id,
            quantity=quantity,
            unit_of_measure_id=unit_of_measure_id,
            warehouse_id=wh,
            reference_type=reference_type,
            reference_id=reference_id,
            bom_header_id=bom_header_id,
            reversed_movement_id=None,
            note=None,
        )
        return await self.post_movement(body, user_id=user_id)