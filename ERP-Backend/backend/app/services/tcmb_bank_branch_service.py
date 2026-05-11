"""TCMB EMT (EFT) şube listesi — kaynak: bankaSubeTumListe.xml (kamuya açık)."""

from __future__ import annotations

import re
import time
import xml.etree.ElementTree as ET

import httpx

from app.schemas.general_bank_code import _norm_bank, _norm_bankcode

TCMB_BANK_SUBE_URL = "http://eftemkt.tcmb.gov.tr/bankasubelistesi/bankaSubeTumListe.xml"

_XML_TTL_SEC = 4 * 3600
_xml_cache_mono: float | None = None
_xml_bytes: bytes | None = None

_BRANCH_RE = re.compile(r"^[A-Z0-9]{5}$")


def _local_tag(tag: str) -> str:
    if "}" in tag:
        return tag.rsplit("}", 1)[-1]
    return tag


def _strip_ns_tree(elem: ET.Element) -> None:
    elem.tag = _local_tag(elem.tag)
    for ch in elem:
        _strip_ns_tree(ch)


def _direct_child_text(parent: ET.Element, local_name: str) -> str:
    for ch in parent:
        if _local_tag(ch.tag) == local_name:
            return (ch.text or "").strip()
    return ""


def _norm_branch_code(raw: str) -> str | None:
    t = str(raw or "").strip().upper()
    if not t:
        return None
    if t.isdigit():
        return t.zfill(5)[-5:]
    if _BRANCH_RE.fullmatch(t):
        return t
    return None


def _append_sube_rows(
    subes: list[ET.Element],
    bc: str,
    *,
    trust_group: bool,
    seen: set[str],
    out: list[dict[str, str]],
) -> None:
    for sube in subes:
        if not trust_group:
            bkd_sube = _direct_child_text(sube, "bKd").upper()
            if bkd_sube != bc:
                continue
        skd = _norm_branch_code(_direct_child_text(sube, "sKd"))
        if not skd or skd in seen:
            continue
        sad = _direct_child_text(sube, "sAd")
        il = _direct_child_text(sube, "sIlAd")
        ilc = _direct_child_text(sube, "sIlcAd")
        seen.add(skd)
        loc = ", ".join(x for x in (ilc, il) if x)
        label = f"{skd} — {sad}" + (f" ({loc})" if loc else "")
        out.append({"branch": skd, "display_label": label})


def _parse_branches_from_xml(xml_bytes: bytes, bankcode: str) -> list[dict[str, str]]:
    root = ET.fromstring(xml_bytes)
    _strip_ns_tree(root)
    bc = bankcode.strip().upper()
    seen: set[str] = set()
    out: list[dict[str, str]] = []

    for group in root.iter():
        if _local_tag(group.tag) != "bankaSubeleri":
            continue
        bank_el: ET.Element | None = None
        subes: list[ET.Element] = []
        for ch in group:
            ln = _local_tag(ch.tag)
            if ln == "banka":
                bank_el = ch
            elif ln == "sube":
                subes.append(ch)
        bkd_bank = _direct_child_text(bank_el, "bKd") if bank_el is not None else ""
        if bank_el is None or not bkd_bank:
            _append_sube_rows(subes, bc, trust_group=False, seen=seen, out=out)
            continue
        if bkd_bank.upper() != bc:
            continue
        _append_sube_rows(subes, bc, trust_group=True, seen=seen, out=out)

    if not out:
        for sube in root.iter():
            if _local_tag(sube.tag) != "sube":
                continue
            _append_sube_rows([sube], bc, trust_group=False, seen=seen, out=out)

    out.sort(key=lambda r: r["branch"])
    return out


async def _load_xml_bytes() -> bytes | None:
    global _xml_cache_mono, _xml_bytes
    now = time.monotonic()
    if _xml_bytes is not None and _xml_cache_mono is not None and (now - _xml_cache_mono) < _XML_TTL_SEC:
        return _xml_bytes
    timeout = httpx.Timeout(35.0)
    try:
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=True) as client:
            resp = await client.get(TCMB_BANK_SUBE_URL)
            resp.raise_for_status()
            data = resp.content
    except Exception:
        if _xml_bytes is not None:
            return _xml_bytes
        return None
    _xml_bytes = data
    _xml_cache_mono = now
    return data


async def list_public_branches_for_bank(bankcode: str, bank: str) -> list[dict[str, str]]:
    """Şube kodları TCMB XML listesinden; `bank` yalnızca istek doğrulaması (şema uyumu)."""
    try:
        bc = _norm_bankcode(bankcode)
        _norm_bank(bank)
    except ValueError:
        return []
    xml_bytes = await _load_xml_bytes()
    if not xml_bytes:
        return []
    return _parse_branches_from_xml(xml_bytes, bc)
