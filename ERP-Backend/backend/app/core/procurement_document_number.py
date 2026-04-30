"""Satınalma belgeleri: SAT- / SAS- / MAK- / SAF- serileri (YYYY + sabit genişlikte sıra)."""

from __future__ import annotations

import re

# 4 hane (0001) yerine 6 hane (000001); ihtiyaç halinde 7'ye çıkarılabilir.
PROCUREMENT_DOC_SEQ_WIDTH: int = 6


def procurement_doc_number(prefix: str, year: int, seq: int) -> str:
    """``PREFIX-YYYY-SSSSSS`` (sıra SSSSSS genişliğinde, sıfırla doldurulmuş)."""
    w = PROCUREMENT_DOC_SEQ_WIDTH
    if seq < 0 or seq >= 10**w:
        msg = f"Belge sıra aralığı dışında: {seq}"
        raise ValueError(msg)
    p = (prefix or "").strip().upper()
    return f"{p}-{int(year)}-{int(seq):0{w}d}"


def max_numeric_suffix(docs: list[str | None], full_prefix: str) -> int:
    """Aynı yılda ``PREFIX-YYYY-`` ile başlayan mevcut numaraların en büyük son soneki."""
    n = 0
    fp = full_prefix
    for doc in docs:
        s = (doc or "").strip()
        if not s.startswith(fp):
            continue
        rest = s[len(fp) :]
        m = re.match(r"^(\d+)\s*$", rest)
        if m:
            try:
                n = max(n, int(m.group(1)))
            except ValueError:
                pass
    return n
