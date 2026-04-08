import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.core.movement_types import MOVEMENT_TYPE_CATALOG, get_movement_def
from app.models.inventory.material_master import MaterialMaster
from app.models.inventory.stock_balance import StockBalance
from app.models.inventory.stock_movement import StockMovement
from app.repositories.material_repository import MaterialRepository
from app.repositories.stock_balance_repository import StockBalanceRepository
from app.repositories.stock_movement_repository import StockMovementRepository
from app.repositories.unit_of_measure_repository import UnitOfMeasureRepository
from app.repositories.user_repository import UserRepository
from app.schemas.stock import StockBalanceResponse, StockMovementCreate, StockMovementResponse


# İptal hareket kodu -> terslenecek orijinal hareket türü
_REVERSAL_EXPECTS_ORIGINAL: dict[str, str] = {}
for _d in MOVEMENT_TYPE_CATALOG:
    if _d.reversal_code:
        _REVERSAL_EXPECTS_ORIGINAL[_d.reversal_code] = _d.code


class StockService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._bal_repo = StockBalanceRepository(session)
        self._mov_repo = StockMovementRepository(session)
        self._mat_repo = MaterialRepository(session)
        self._uom_repo = UnitOfMeasureRepository(session)
        self._user_repo = UserRepository(session)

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
            on_hand_quantity=b.on_hand_quantity,
            reserved_quantity=b.reserved_quantity,
            available_quantity=avail,
            unit_of_measure_id=b.unit_of_measure_id,
            last_movement_at=b.last_movement_at,
            updated_at=b.updated_at,
        )

    async def list_balances(self, *, skip: int = 0, limit: int = 500) -> list[StockBalanceResponse]:
        rows = await self._bal_repo.list_all(skip=skip, limit=limit)
        return [self.balance_to_response(r) for r in rows]

    async def get_balance(self, material_id: uuid.UUID) -> StockBalanceResponse | None:
        row = await self._bal_repo.get_by_material(material_id)
        if not row:
            return None
        return self.balance_to_response(row)

    async def _resolve_stock_unit(self, mat: MaterialMaster) -> uuid.UUID:
        uid = mat.stock_unit_of_measure_id or mat.base_unit_of_measure_id
        u = await self._uom_repo.get_by_id(uid)
        if not u:
            raise ERPException(status_code=400, detail="Malzeme birimi geçersiz.")
        return uid

    async def _get_or_create_balance(self, mat: MaterialMaster) -> StockBalance:
        existing = await self._bal_repo.get_by_material(mat.id)
        if existing:
            return existing
        uid = await self._resolve_stock_unit(mat)
        b = StockBalance(
            material_id=mat.id,
            on_hand_quantity=Decimal("0"),
            reserved_quantity=Decimal("0"),
            unit_of_measure_id=uid,
        )
        return await self._bal_repo.create(b)

    def movement_to_response(
        self,
        m: StockMovement,
        *,
        created_by_display: str | None = None,
    ) -> StockMovementResponse:
        md = get_movement_def(m.movement_type)
        return StockMovementResponse(
            id=m.id,
            material_id=m.material_id,
            movement_type=m.movement_type,
            movement_type_label_tr=md.label_tr if md else None,
            quantity=m.quantity,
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
        mdef = get_movement_def(code)
        if not mdef:
            raise ERPException(status_code=400, detail=f"Geçersiz hareket türü: {code}")

        if code in ("301", "302"):
            raise ERPException(
                status_code=400,
                detail="Tek depo modunda depolar arası transfer (301/302) kullanılamaz.",
            )

        mat = await self._mat_repo.get_by_id(body.material_id)
        if not mat:
            raise ERPException(status_code=404, detail="Malzeme bulunamadı.")

        u = await self._uom_repo.get_by_id(body.unit_of_measure_id)
        if not u:
            raise ERPException(status_code=400, detail="Ölçü birimi geçersiz.")

        qty = body.quantity
        if qty <= 0:
            raise ERPException(status_code=400, detail="Miktar pozitif olmalıdır.")

        if code in _REVERSAL_EXPECTS_ORIGINAL:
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

        balance = await self._get_or_create_balance(mat)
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

    async def list_movements(
        self,
        *,
        material_id: uuid.UUID | None = None,
        movement_type: str | None = None,
        skip: int = 0,
        limit: int = 200,
        date_from: datetime | None = None,
        date_to: datetime | None = None,
    ) -> list[StockMovementResponse]:
        rows = await self._mov_repo.list_filtered(
            material_id=material_id,
            movement_type=movement_type,
            skip=skip,
            limit=limit,
            date_from=date_from,
            date_to=date_to,
        )
        uid_list = list({r.created_by for r in rows if r.created_by is not None})
        user_map = await self._user_repo.map_display_by_ids(uid_list)
        return [
            self.movement_to_response(
                r,
                created_by_display=user_map.get(r.created_by) if r.created_by else None,
            )
            for r in rows
        ]

    async def apply_internal_movements(
        self,
        rows: list[tuple[str, uuid.UUID, Decimal, uuid.UUID, uuid.UUID | None, str | None]],
        *,
        user_id: uuid.UUID | None = None,
    ) -> list[StockMovement]:
        """(movement_type, material_id, qty, uom_id, bom_header_id, reference_type) — atomik üretim vb."""
        out: list[StockMovement] = []
        for movement_type, mid, qty, uom_id, bom_id, ref_type in rows:
            m = await self._post_movement_raw(
                movement_type=movement_type,
                material_id=mid,
                quantity=qty,
                unit_of_measure_id=uom_id,
                bom_header_id=bom_id,
                reference_type=ref_type,
                user_id=user_id,
            )
            out.append(m)
        return out

    async def reset_balance(
        self,
        material_id: uuid.UUID,
        note: str | None = None,
        *,
        user_id: uuid.UUID | None = None,
    ) -> StockMovement | None:
        """Mevcut stok bakiyesini sıfırlar (tip 562 ile)."""
        balance = await self._bal_repo.get_by_material(material_id)
        if not balance or balance.on_hand_quantity <= 0:
            return None

        mat = await self._mat_repo.get_by_id(material_id)
        if not mat:
            raise ERPException(status_code=404, detail="Malzeme bulunamadı.")

        body = StockMovementCreate(
            movement_type="562",
            material_id=material_id,
            quantity=balance.on_hand_quantity,
            unit_of_measure_id=balance.unit_of_measure_id,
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
        user_id: uuid.UUID | None = None,
    ) -> tuple[StockMovement, StockMovement]:
        """İki malzeme arasında stok transferi (711 çıkış + 712 giriş)."""
        if source_material_id == target_material_id:
            raise ERPException(status_code=400, detail="Kaynak ve hedef malzeme aynı olamaz.")

        src_mat = await self._mat_repo.get_by_id(source_material_id)
        if not src_mat:
            raise ERPException(status_code=404, detail="Kaynak malzeme bulunamadı.")

        tgt_mat = await self._mat_repo.get_by_id(target_material_id)
        if not tgt_mat:
            raise ERPException(status_code=404, detail="Hedef malzeme bulunamadı.")

        src_balance = await self._get_or_create_balance(src_mat)
        tgt_balance = await self._get_or_create_balance(tgt_mat)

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
            reference_type="MALZEME_TRANSFERI",
            reference_id=transfer_ref,
            bom_header_id=None,
            reversed_movement_id=None,
            note=note,
        )

        src_mov = await self.post_movement(src_body, user_id=user_id)
        tgt_mov = await self.post_movement(tgt_body, user_id=user_id)
        return src_mov, tgt_mov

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
        user_id: uuid.UUID | None = None,
    ) -> StockMovement:
        body = StockMovementCreate(
            movement_type=movement_type,
            material_id=material_id,
            quantity=quantity,
            unit_of_measure_id=unit_of_measure_id,
            reference_type=reference_type,
            reference_id=reference_id,
            bom_header_id=bom_header_id,
            reversed_movement_id=None,
            note=None,
        )
        return await self.post_movement(body, user_id=user_id)
