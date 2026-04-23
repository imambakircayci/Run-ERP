"""Splice Diğer sekme fragment into MaterialForm.tsx (replace physical..customers block)."""
from __future__ import annotations

from pathlib import Path


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    material_path = root / "src" / "features" / "materials" / "MaterialForm.tsx"
    fragment_path = root / "src" / "features" / "materials" / "other_fragment.txt"

    text = material_path.read_text(encoding="utf-8")
    start_marker = "          {tab === 'physical' && ("
    end_marker = "          {tab === 'stock' && ("
    if start_marker not in text:
        raise SystemExit("start marker not found")
    if end_marker not in text:
        raise SystemExit("end marker not found")

    start = text.index(start_marker)
    end = text.index(end_marker)
    insert = fragment_path.read_text(encoding="utf-8")
    if not insert.endswith("\n"):
        insert += "\n"

    material_path.write_text(text[:start] + insert + text[end:], encoding="utf-8")
    print("OK", material_path, "insert bytes", len(insert.encode("utf-8")))


if __name__ == "__main__":
    main()
