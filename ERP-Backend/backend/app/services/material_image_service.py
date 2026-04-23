from __future__ import annotations

import io
import shutil
import uuid
from dataclasses import dataclass
from pathlib import Path

from fastapi import UploadFile
from PIL import Image, ImageOps, UnidentifiedImageError

from app.core.config import get_settings
from app.core.constants import SCHEMA_NAME_PATTERN
from app.core.exceptions import ERPException

_ALLOWED_IMAGE_MIME_TYPES: frozenset[str] = frozenset(
    {"image/jpeg", "image/png", "image/webp"},
)
_ALLOWED_IMAGE_FORMATS: frozenset[str] = frozenset({"jpeg", "png", "webp"})


@dataclass(slots=True)
class MaterialImageSaveResult:
    image_url: str
    thumbnail_url: str
    size_bytes: int


class MaterialImageService:
    def __init__(self) -> None:
        self._settings = get_settings()
        self._upload_root = Path(self._settings.UPLOAD_DIR)

    def _material_dir(self, schema_name: str, material_id: uuid.UUID) -> Path:
        if not SCHEMA_NAME_PATTERN.match(schema_name):
            raise ERPException(status_code=400, detail="Tenant şema adı geçersiz.")
        return self._upload_root / schema_name / "materials" / str(material_id)

    def _material_file_paths(self, schema_name: str, material_id: uuid.UUID) -> tuple[Path, Path]:
        base_dir = self._material_dir(schema_name, material_id)
        return (base_dir / "original.webp", base_dir / "thumb.webp")

    async def save_upload(
        self,
        *,
        schema_name: str,
        material_id: uuid.UUID,
        upload_file: UploadFile,
    ) -> MaterialImageSaveResult:
        if upload_file.content_type not in _ALLOWED_IMAGE_MIME_TYPES:
            raise ERPException(status_code=400, detail="Sadece JPG, PNG veya WEBP görsel yüklenebilir.")

        max_bytes = self._settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
        payload = await upload_file.read(max_bytes + 1)
        if not payload:
            raise ERPException(status_code=400, detail="Yüklenecek görsel boş olamaz.")
        if len(payload) > max_bytes:
            raise ERPException(status_code=413, detail="Görsel boyutu limitini aşıyor.")

        try:
            with Image.open(io.BytesIO(payload)) as verify_img:
                if (verify_img.format or "").lower() not in _ALLOWED_IMAGE_FORMATS:
                    raise ERPException(status_code=400, detail="Desteklenmeyen görsel formatı.")
                verify_img.verify()
            with Image.open(io.BytesIO(payload)) as source:
                source.load()
                normalized = ImageOps.exif_transpose(source)
                if normalized.mode not in {"RGB", "RGBA"}:
                    normalized = normalized.convert("RGB")
                elif normalized.mode == "RGBA":
                    normalized = normalized.convert("RGB")
                original = normalized.copy()
                original.thumbnail(
                    (self._settings.IMAGE_MAX_DIM, self._settings.IMAGE_MAX_DIM),
                    Image.Resampling.LANCZOS,
                )
                thumb = normalized.copy()
                thumb.thumbnail((self._settings.THUMB_DIM, self._settings.THUMB_DIM), Image.Resampling.LANCZOS)
        except (UnidentifiedImageError, OSError) as exc:
            raise ERPException(status_code=400, detail="Dosya geçerli bir görsel değil.") from exc

        original_path, thumb_path = self._material_file_paths(schema_name, material_id)
        original_path.parent.mkdir(parents=True, exist_ok=True)
        original.save(
            original_path,
            format="WEBP",
            quality=self._settings.IMAGE_QUALITY,
            method=6,
        )
        thumb.save(
            thumb_path,
            format="WEBP",
            quality=self._settings.THUMB_QUALITY,
            method=6,
        )

        return MaterialImageSaveResult(
            image_url=f"/api/v1/materials/{material_id}/image",
            thumbnail_url=f"/api/v1/materials/{material_id}/image/thumb",
            size_bytes=original_path.stat().st_size,
        )

    def resolve_image_path(
        self,
        *,
        schema_name: str,
        material_id: uuid.UUID,
        thumbnail: bool,
    ) -> Path | None:
        original_path, thumb_path = self._material_file_paths(schema_name, material_id)
        selected = thumb_path if thumbnail else original_path
        if not selected.exists():
            return None
        return selected

    def delete_images(self, *, schema_name: str, material_id: uuid.UUID) -> None:
        target_dir = self._material_dir(schema_name, material_id)
        if target_dir.exists():
            shutil.rmtree(target_dir)

    @staticmethod
    def build_etag(path: Path) -> str:
        stat = path.stat()
        return f"W/\"{stat.st_mtime_ns:x}-{stat.st_size:x}\""
