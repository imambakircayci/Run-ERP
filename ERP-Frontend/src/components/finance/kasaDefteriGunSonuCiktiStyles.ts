/** Kasa defteri — gün sonu yazdır/PDF çıktısı (A4) — yalnızca .kdgsc-root altında geçerli */
export const KASA_DEFTERI_GUN_SONU_CSS = `
.kdgsc-root, .kdgsc-root *, .kdgsc-root *::before, .kdgsc-root *::after { box-sizing: border-box; }

.kdgsc-print-host {
  font-family: 'Segoe UI', -apple-system, sans-serif;
  background: #e8e4df;
  color: #111;
  padding: 12px 12px 20px;
  box-sizing: border-box;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.kdgsc-screen-bar {
  max-width: 210mm;
  width: 100%;
  margin: 0 auto 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.kdgsc-sb-left { display: flex; align-items: center; gap: 8px; }
.kdgsc-sb-dot  { width: 9px; height: 9px; border-radius: 50%; background: #3C3489; }
.kdgsc-sb-title { font-size: 13px; font-weight: 500; color: #1a1a1a; }
.kdgsc-sb-sub   { font-size: 11px; color: #6b6b6b; }
.kdgsc-sb-right { display: flex; gap: 8px; flex-wrap: wrap; }
.kdgsc-btn-close {
  background: #fff; color: #333; border: 1px solid #ccc;
  border-radius: 7px; padding: 8px 14px;
  font-size: 12px; font-weight: 500;
  cursor: pointer; font-family: inherit;
}
.kdgsc-btn-close:hover { background: #f5f5f5; }
.kdgsc-btn-yazdir {
  background: #1a1a1a; color: white; border: none;
  border-radius: 7px; padding: 8px 18px;
  font-size: 12px; font-weight: 500;
  cursor: pointer; font-family: inherit;
  display: inline-flex; align-items: center; gap: 6px;
  transition: background .15s;
}
.kdgsc-btn-yazdir:hover { background: #333; }
.kdgsc-btn-pdf {
  background: #534AB7; color: white; border: none;
  border-radius: 7px; padding: 8px 18px;
  font-size: 12px; font-weight: 500;
  cursor: pointer; font-family: inherit;
  transition: opacity .15s;
}
.kdgsc-btn-pdf:hover { opacity: .88; }

.kdgsc-sayfa {
  flex: 1 1 auto;
  width: 210mm;
  max-width: 100%;
  margin: 0 auto;
  background: white;
  border: 0.5px solid rgba(0,0,0,0.15);
  padding: 24px 28px 22px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  min-height: 297mm;
  box-shadow: 0 4px 24px rgba(0,0,0,0.12);
}

.kdgsc-sayfa-ust {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.kdgsc-sayfa-alt {
  flex-shrink: 0;
  margin-top: auto;
  padding-top: 8px;
}

.kdgsc-firma-baslik {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 6px;
  padding-bottom: 10px;
  border-bottom: 2px solid #111;
}
.kdgsc-firma-adi {
  font-size: 16px;
  font-weight: 700;
  letter-spacing: -0.01em;
}
.kdgsc-firma-detay {
  font-size: 10px;
  color: #444;
  margin-top: 4px;
  line-height: 1.7;
}
.kdgsc-belge-baslik { text-align: right; }
.kdgsc-belge-baslik .kdgsc-belge-adi {
  font-size: 15px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}
.kdgsc-belge-baslik .kdgsc-belge-alt {
  font-size: 10px;
  color: #555;
  margin-top: 3px;
}

.kdgsc-meta-satir {
  display: flex;
  gap: 32px;
  margin: 10px 0 20px;
  flex-wrap: wrap;
}
.kdgsc-meta-item { display: flex; flex-direction: column; gap: 1px; }
.kdgsc-meta-etiket {
  font-size: 9px;
  text-transform: uppercase;
  letter-spacing: 0.07em;
  color: #888;
}
.kdgsc-meta-deger { font-size: 12px; font-weight: 600; color: #111; }

.kdgsc-ozet-satir {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  border: 1px solid #111;
  margin-bottom: 20px;
}
.kdgsc-ozet-hucre {
  padding: 10px 14px;
  border-right: 1px solid #111;
}
.kdgsc-ozet-hucre:last-child { border-right: none; }
.kdgsc-oh-etiket {
  font-size: 9px;
  text-transform: uppercase;
  letter-spacing: 0.07em;
  color: #666;
  margin-bottom: 4px;
}
.kdgsc-oh-deger { font-size: 16px; font-weight: 700; }
.kdgsc-oh-deger.kdgsc-yesil { color: #0a5c3c; }
.kdgsc-oh-deger.kdgsc-kirmizi { color: #7a1f0c; }
.kdgsc-oh-deger.kdgsc-mor { color: #3C3489; }
.kdgsc-oh-alt { font-size: 9px; color: #888; margin-top: 1px; }

.kdgsc-bolum-baslik {
  font-size: 9px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: #555;
  margin-bottom: 4px;
  padding-bottom: 4px;
  border-bottom: 1px solid #ddd;
}

.kdgsc-kasa-tablo-wrap {
  width: 100%;
  overflow-x: auto;
  flex: 1 1 auto;
  margin-bottom: 4px;
  min-height: 0;
  -webkit-overflow-scrolling: touch;
}

.kdgsc-kasa-tablo {
  width: 100%;
  table-layout: fixed;
  border-collapse: collapse;
  font-size: 11px;
  margin-bottom: 0;
}
.kdgsc-kasa-tablo col.kdgsc-col-sno   { width: 4%; }
.kdgsc-kasa-tablo col.kdgsc-col-tarih { width: 9%; }
.kdgsc-kasa-tablo col.kdgsc-col-saat  { width: 6%; }
.kdgsc-kasa-tablo col.kdgsc-col-fis   { width: 14%; }
.kdgsc-kasa-tablo col.kdgsc-col-tur   { width: 11%; }
.kdgsc-kasa-tablo col.kdgsc-col-acik  { width: 25%; }
.kdgsc-kasa-tablo col.kdgsc-col-tut   { width: 10%; }
.kdgsc-kasa-tablo thead tr {
  background: #111;
  color: white;
}
.kdgsc-kasa-tablo thead th {
  padding: 8px 6px;
  text-align: left;
  font-size: 9px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.07em;
  white-space: nowrap;
  vertical-align: bottom;
}
.kdgsc-kasa-tablo thead th.kdgsc-orta { text-align: center; }
.kdgsc-kasa-tablo thead th.kdgsc-tut-hucre {
  padding-left: 8px;
  padding-right: 8px;
}
.kdgsc-kasa-tablo tbody tr {
  border-bottom: 1px solid #e8e8e8;
}
.kdgsc-kasa-tablo tbody tr:last-child { border-bottom: none; }
.kdgsc-kasa-tablo tbody tr.kdgsc-acilis {
  background: #f7f7f7;
  font-style: italic;
  color: #666;
}
.kdgsc-kasa-tablo tbody tr:hover { background: #fafafa; }

.kdgsc-kasa-tablo td {
  padding: 6px 6px;
  vertical-align: middle;
  line-height: 1.35;
}
.kdgsc-kasa-tablo td.kdgsc-orta {
  text-align: center;
}
.kdgsc-kasa-tablo td.kdgsc-td-sno,
.kdgsc-kasa-tablo td.kdgsc-td-tarih,
.kdgsc-kasa-tablo td.kdgsc-td-saat {
  white-space: nowrap;
}
.kdgsc-kasa-tablo td.kdgsc-td-fis {
  word-break: break-all;
}
.kdgsc-kasa-tablo td.kdgsc-tur-hucre {
  text-align: center;
  vertical-align: middle;
}
.kdgsc-kasa-tablo td.kdgsc-td-acik {
  text-align: left;
  vertical-align: middle;
  word-wrap: break-word;
  overflow-wrap: anywhere;
}
.kdgsc-kasa-tablo td.kdgsc-acik-devir {
  font-style: italic;
  color: #999;
}
.kdgsc-kasa-tablo td.kdgsc-sag {
  text-align: right;
  font-variant-numeric: tabular-nums;
  font-feature-settings: "tnum";
}
.kdgsc-kasa-tablo td.kdgsc-tut-hucre {
  padding-left: 8px;
  padding-right: 8px;
}
.kdgsc-kasa-tablo td.kdgsc-mono {
  font-size: 10px;
  color: #555;
  font-family: ui-monospace, 'Cascadia Code', 'Courier New', monospace;
}
.kdgsc-kasa-tablo td.kdgsc-dim { color: #999; }
.kdgsc-kasa-tablo td.kdgsc-giris  { color: #0a5c3c; font-weight: 600; }
.kdgsc-kasa-tablo td.kdgsc-cikis  { color: #7a1f0c; font-weight: 600; }
.kdgsc-kasa-tablo td.kdgsc-bakiye { color: #3C3489; font-weight: 600; }

.kdgsc-tur-etiket {
  display: inline-flex; align-items: center; gap: 3px;
  font-size: 9px; font-weight: 700;
  padding: 2px 6px; border-radius: 3px;
}
.kdgsc-tur-giris  { background: #d4ede3; color: #0a5c3c; }
.kdgsc-tur-cikis  { background: #f5ddd5; color: #7a1f0c; }
.kdgsc-tur-acilis { background: #eee; color: #666; }
.kdgsc-tur-ust { background: #fff3e0; color: #b45309; }

.kdgsc-kasa-tablo tr.kdgsc-alt-toplam td {
  background: #f3f3f3;
  font-weight: 700;
  font-size: 11px;
  border-top: 1.5px solid #bbb;
  border-bottom: none;
  padding: 8px 6px;
  vertical-align: middle;
}
.kdgsc-kasa-tablo td.kdgsc-alt-toplam-metin {
  text-align: right;
  font-size: 10px;
  color: #555;
  padding-right: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.kdgsc-kapanis-kutu {
  border: 1.5px solid #111;
  margin-top: 12px;
  margin-bottom: 16px;
  display: grid;
  grid-template-columns: 1fr 1fr 1fr 1fr;
  flex-shrink: 0;
}
.kdgsc-kapanis-hucre {
  padding: 11px 14px;
  border-right: 1px solid #ccc;
}
.kdgsc-kapanis-hucre:last-child { border-right: none; }
.kdgsc-kh-etiket {
  font-size: 9px;
  text-transform: uppercase;
  letter-spacing: 0.07em;
  color: #666;
  margin-bottom: 4px;
}
.kdgsc-kh-deger { font-size: 18px; font-weight: 700; }
.kdgsc-kh-deger.kdgsc-yesil  { color: #0a5c3c; }
.kdgsc-kh-deger.kdgsc-kirmizi { color: #7a1f0c; }
.kdgsc-kh-deger.kdgsc-mor    { color: #3C3489; }
.kdgsc-kh-alt { font-size: 9px; color: #999; margin-top: 2px; }

.kdgsc-imza-satir {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 24px;
  margin-top: 0;
  margin-bottom: 12px;
  max-width: 100%;
  flex-shrink: 0;
}
.kdgsc-imza-kutu {
  border: 1px solid #ccc;
  padding: 12px 14px 10px;
}
.kdgsc-imza-unvan {
  font-size: 9px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.07em;
  color: #666;
  margin-bottom: 32px;
  text-align: center;
}
.kdgsc-imza-cizgi {
  border-top: 1px solid #999;
  padding-top: 5px;
  font-size: 9px;
  color: #999;
  text-align: center;
}

.kdgsc-belge-alt-bilgi {
  margin-top: 0;
  padding-top: 10px;
  border-top: 1px solid #ddd;
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  flex-shrink: 0;
}
.kdgsc-bab-metin { font-size: 9px; color: #aaa; }

@media print {
  html, body {
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
    height: auto;
  }
  .kdgsc-print-host {
    background: white;
    padding: 0;
    margin: 0;
    display: block;
    min-height: 0;
  }
  .kdgsc-screen-bar { display: none !important; }
  .kdgsc-sayfa {
    border: none;
    padding: 4mm 5mm 5mm;
    max-width: 100%;
    width: 100%;
    margin: 0;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    min-height: 287mm;
    box-shadow: none;
  }
  .kdgsc-firma-baslik { margin-bottom: 4px; padding-bottom: 6px; }
  .kdgsc-firma-adi { font-size: 12px; }
  .kdgsc-firma-detay { font-size: 8px; line-height: 1.45; }
  .kdgsc-belge-baslik .kdgsc-belge-adi { font-size: 11px; }
  .kdgsc-belge-baslik .kdgsc-belge-alt { font-size: 9px; }
  .kdgsc-meta-satir { margin: 5px 0 8px; gap: 16px; }
  .kdgsc-meta-deger { font-size: 10px; }
  .kdgsc-ozet-satir { margin-bottom: 10px; }
  .kdgsc-ozet-hucre { padding: 6px 8px; }
  .kdgsc-oh-deger { font-size: 12px; }
  .kdgsc-bolum-baslik { margin-bottom: 2px; padding-bottom: 2px; }
  .kdgsc-kasa-tablo-wrap {
    overflow: visible;
    max-width: 100%;
    flex: 1 1 auto;
    min-height: 0;
  }
  .kdgsc-kasa-tablo { font-size: 8.5px; table-layout: fixed; width: 100%; }
  .kdgsc-kasa-tablo thead { display: table-header-group; }
  .kdgsc-kasa-tablo thead th {
    padding: 4px 3px;
    font-size: 7px;
  }
  .kdgsc-kasa-tablo td {
    padding: 3px 3px;
    line-height: 1.2;
    font-size: 8.5px;
  }
  .kdgsc-kasa-tablo td.kdgsc-mono { font-size: 8px; }
  .kdgsc-tur-etiket { font-size: 8px; padding: 1px 4px; }
  .kdgsc-kasa-tablo tr.kdgsc-alt-toplam td { padding: 5px 3px; font-size: 9px; }
  .kdgsc-kapanis-kutu {
    margin-top: 12px;
    margin-bottom: 10px;
  }
  .kdgsc-kapanis-hucre { padding: 7px 8px; }
  .kdgsc-kh-deger { font-size: 13px; }
  .kdgsc-imza-satir { margin-top: 0; margin-bottom: 10px; gap: 12px; }
  .kdgsc-imza-kutu { padding: 8px 10px; }
  .kdgsc-imza-unvan { margin-bottom: 20px; font-size: 8px; }
  .kdgsc-belge-alt-bilgi { margin-top: 8px; padding-top: 5px; }
  .kdgsc-bab-metin { font-size: 8px; }
  .kdgsc-kasa-tablo tbody tr { page-break-inside: avoid; }
  .kdgsc-kasa-tablo tbody tr:hover { background: transparent; }
  @page { size: A4 portrait; margin: 5mm; }
}@media (max-width: 720px) {
  .kdgsc-ozet-satir { grid-template-columns: 1fr 1fr; }
  .kdgsc-kapanis-kutu { grid-template-columns: 1fr 1fr; }
  .kdgsc-imza-satir { grid-template-columns: 1fr; }
}
`;
