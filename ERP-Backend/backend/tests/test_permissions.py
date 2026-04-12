"""İzin kataloğu ve normalize_permissions birim testleri."""

from app.core.permissions import (
    BOM_CREATE,
    BOM_VIEW,
    CARI_CREATE,
    CARI_FIS_LIST,
    CARI_VIEW,
    MATERIAL_CREATE,
    MATERIAL_VIEW,
    STOCK_VIEW,
    VOUCHER_ENTRY_VIEW,
    normalize_permissions,
)


def test_normalize_expands_requires_dependency() -> None:
    out = normalize_permissions([CARI_CREATE])
    assert CARI_VIEW in out
    assert CARI_CREATE in out
    # Önce atanmış izin, ardından bağımlılıklar eklenir
    assert out.index(CARI_CREATE) < out.index(CARI_VIEW)


def test_normalize_deduplicates() -> None:
    out = normalize_permissions([CARI_VIEW, CARI_VIEW, CARI_CREATE])
    assert out.count(CARI_VIEW) == 1


def test_normalize_bom_create_includes_chain() -> None:
    out = normalize_permissions([BOM_CREATE])
    assert MATERIAL_VIEW in out
    assert BOM_VIEW in out
    assert MATERIAL_CREATE in out
    assert BOM_CREATE in out


def test_normalize_empty() -> None:
    assert normalize_permissions(None) == []
    assert normalize_permissions([]) == []


def test_normalize_material_view_does_not_implicitly_add_bom_or_stock() -> None:
    """Yalnızca malzeme modülü seçildiğinde BOM/Stok ayrı paket kalemi değilse eklenmez."""
    out = normalize_permissions([MATERIAL_VIEW])
    assert MATERIAL_VIEW in out
    assert BOM_VIEW not in out
    assert STOCK_VIEW not in out


def test_normalize_cari_fis_list_implicit_when_cari_and_voucher() -> None:
    """Eski atamalarda ayrı CARI_FIS_LIST yokken cari + fiş görüntüleme fiş listesini açar."""
    out = normalize_permissions([CARI_VIEW, VOUCHER_ENTRY_VIEW])
    assert CARI_FIS_LIST in out


def test_normalize_stock_view_alone_does_not_add_bom_via_material_bundle() -> None:
    """STOCK_VIEW yalnızca MATERIAL_VIEW gerektirir; açık MATERIAL_VIEW ataması yoksa BOM eklenmez."""
    out = normalize_permissions([STOCK_VIEW])
    assert STOCK_VIEW in out
    assert MATERIAL_VIEW in out
    assert BOM_VIEW not in out
