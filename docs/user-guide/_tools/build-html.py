# -*- coding: utf-8 -*-
"""Kullanıcı rehberi Markdown dosyalarını tek, PDF'e hazır HTML'e birleştirir.
Çıktı: docs/user-guide/_build.html  (görseller base64 data-URI olarak GÖMÜLÜR —
dosya yolundaki boşluk/Türkçe karakter file:// sorunlarını tamamen ortadan kaldırır)."""
import io, os, re, base64
import markdown
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)  # docs/user-guide

ORDER = [
    ("README.md", None),
    ("00-baslangic.md", "00"),
    ("01-cari-yonetimi.md", "01"),
    ("02-malzeme-bom-stok.md", "02"),
    ("03-satinalma.md", "03"),
    ("04-uretim.md", "04"),
    ("05-satis.md", "05"),
    ("06-finans-cek-pos.md", "06"),
    ("07-e-belge.md", "07"),
    ("08-yapilandirma-sistem.md", "08"),
]

CSS = """
@page { size: A4; margin: 18mm 16mm; }
* { box-sizing: border-box; }
body { font-family: 'Segoe UI', system-ui, sans-serif; color: #1e293b; font-size: 12px; line-height: 1.6; margin: 0; }
.doc { page-break-before: always; }
.cover { page-break-after: always; text-align: center; padding-top: 220px; }
.cover h1 { font-size: 40px; color: #0f172a; letter-spacing: 1px; margin: 0 0 12px; }
.cover .sub { font-size: 16px; color: #475569; }
.cover .mark { width: 64px; height: 64px; border-radius: 16px; background: #1560d0; color: #fff; font-weight: 800;
  font-size: 34px; display: inline-flex; align-items: center; justify-content: center; margin-bottom: 24px; }
.cover .meta { margin-top: 40px; font-size: 12px; color: #94a3b8; }
h1 { font-size: 24px; color: #0f172a; border-bottom: 2px solid #1560d0; padding-bottom: 8px; margin: 4px 0 16px; }
h2 { font-size: 17px; color: #0f172a; margin: 26px 0 10px; }
h3 { font-size: 14px; color: #334155; margin: 18px 0 8px; }
p { margin: 8px 0; }
a { color: #1560d0; text-decoration: none; }
table { border-collapse: collapse; width: 100%; margin: 12px 0; font-size: 11px; }
th, td { border: 1px solid #e2e8f0; padding: 6px 9px; text-align: left; vertical-align: top; }
th { background: #f1f5f9; color: #334155; font-weight: 600; }
tr { page-break-inside: avoid; }
code { background: #f1f5f9; padding: 1px 5px; border-radius: 4px; font-family: Consolas, monospace; font-size: 11px; color: #0f172a; }
pre { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; overflow-x: auto; }
pre code { background: none; padding: 0; }
blockquote { margin: 12px 0; padding: 10px 14px; background: #f8fafc; border-left: 4px solid #1560d0; border-radius: 0 8px 8px 0; color: #334155; }
blockquote p { margin: 4px 0; }
img { max-width: 100%; height: auto; display: block; margin: 12px auto; border: 1px solid #e2e8f0; border-radius: 8px;
  box-shadow: 0 1px 4px rgba(15,23,42,0.08); page-break-inside: avoid; }
img[src$=".svg"] { border: none; box-shadow: none; }
ul, ol { margin: 8px 0; padding-left: 22px; }
li { margin: 3px 0; }
hr { border: 0; border-top: 1px solid #e2e8f0; margin: 20px 0; }
"""

_IMG_CACHE = {}

def _data_uri(rel):
    """screenshots/x.png|svg -> base64 data URI (PNG'ler ~1100px genişliğe küçültülüp JPEG'e çevrilir)."""
    if rel in _IMG_CACHE:
        return _IMG_CACHE[rel]
    fpath = os.path.join(ROOT, rel)
    if not os.path.exists(fpath):
        return rel
    if rel.lower().endswith(".svg"):
        raw = io.open(fpath, "rb").read()
        uri = "data:image/svg+xml;base64," + base64.b64encode(raw).decode()
    else:
        im = Image.open(fpath).convert("RGB")
        maxw = 1100
        if im.width > maxw:
            im = im.resize((maxw, round(im.height * maxw / im.width)), Image.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, format="JPEG", quality=80, optimize=True)
        uri = "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()
    _IMG_CACHE[rel] = uri
    return uri

def _embed_images(html):
    return re.sub(
        r'src="(screenshots/[^"]+)"',
        lambda m: 'src="' + _data_uri(m.group(1)) + '"',
        html,
    )

def convert(path):
    text = io.open(os.path.join(ROOT, path), encoding="utf-8").read()
    html = markdown.markdown(
        text,
        extensions=["tables", "fenced_code", "sane_lists", "attr_list", "md_in_html"],
    )
    return _embed_images(html)

def main():
    parts = []
    parts.append(
        '<div class="cover"><div class="mark">R</div>'
        '<h1>RUN ERP</h1>'
        '<div class="sub">Kullanıcı ve Süreç Rehberi</div>'
        '<div class="meta">Gerçek ekran görüntüleriyle · tüm modüller · uçtan uca</div></div>'
    )
    for fname, _ in ORDER:
        if not os.path.exists(os.path.join(ROOT, fname)):
            print("ATLANDI (yok):", fname)
            continue
        parts.append('<div class="doc">' + convert(fname) + "</div>")
    doc = (
        "<!DOCTYPE html><html lang='tr'><head><meta charset='utf-8'>"
        "<title>RUN ERP — Kullanıcı ve Süreç Rehberi</title>"
        "<style>" + CSS + "</style></head><body>" + "".join(parts) + "</body></html>"
    )
    out = os.path.join(ROOT, "_build.html")
    io.open(out, "w", encoding="utf-8").write(doc)
    print("YAZILDI:", out, len(doc), "bytes")

if __name__ == "__main__":
    main()
