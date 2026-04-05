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
from app.schemas.stock import StockBalanceResponse, StockMovementCreate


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

    @staticmethod
    def list_movement_types() -> list[dict]:
        return [
            {
                "code": d.code,
                "label_tr": d.label_tr,
                "stock_effect": d.stock_effect,
                "reversal_code": d.reversal_code,
            }
            for d in MOVEMENT_TYPE_CATALOG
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
    ) -> list[StockMovement]:
        return await self._mov_repo.list_filtered(
            material_id=material_id,
            movement_type=movement_type,
            skip=skip,
            limit=limit,
            date_from=date_from,
            date_to=date_to,
        )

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
