'use client';

import { useRef } from 'react';
import { Printer } from 'lucide-react';
import { KASA_DEFTERI_GUN_SONU_CSS } from '@/components/finance/kasaDefteriGunSonuCiktiStyles';

export type KasaDefteriCiktiSatir = {
  siraGoster: string;
  tarih: string;
  saat: string;
  fisNo: string;
  tur: 'devir' | 'tahsilat' | 'odeme' | 'taslak';
  aciklama: string;
  giris: number | null;
  cikis: number | null;
  bakiye: number;
};

export type KasaDefteriGunSonuData = {
  firmaAdi: string;
  firmaDetayHtml: string;
  kasaEtiket: string;
  paraBirimi: string;
  kurSembolu: string;
  raporTarihUzun: string;
  raporTarihKisa: string;
  donemEtiket: string;
  belgeNo: string;
  olusturmaStr: string;
  sorumluAd: string;
  acilis: number;
  toplamGiris: number;
  toplamCikis: number;
  kapanis: number;
  tahsilatAdet: number;
  odemeAdet: number;
  listeFisSayisi: number;
  onayDisiNot: string | null;
  satirlar: KasaDefteriCiktiSatir[];
};

function fmtTr(n: number): string {
  return n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function ParaCell({
  v,
  sinif,
  dim,
}: {
  v: number | null;
  sinif?: string;
  dim?: boolean;
}) {
  if (v == null) return <td className={`kdgsc-sag kdgsc-tut-hucre ${dim ? 'kdgsc-dim' : ''}`}>—</td>;
  return <td className={`kdgsc-sag kdgsc-tut-hucre ${sinif ?? ''}`}>{fmtTr(v)}</td>;
}

export function KasaDefteriGunSonuCikti({
  open,
  onClose,
  data,
  ledgerKind = 'kasa',
}: {
  open: boolean;
  onClose: () => void;
  data: KasaDefteriGunSonuData | null;
  /** Varsayılan kasa defteri; `banka` ise başlık ve meta etiketleri banka hesabına göre düzenlenir. */
  ledgerKind?: 'kasa' | 'banka';
}) {
  const sayfaRef = useRef<HTMLDivElement>(null);

  if (!open || !data) return null;

  const sy = data.kurSembolu === '₺' ? '₺' : `${data.kurSembolu} `;
  const lk = ledgerKind === 'banka' ? 'banka' : 'kasa';
  const hesapEtiket = lk === 'banka' ? 'Banka hesabı' : 'Kasa';

  const yazdirTikla = () => {
    sayfaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    window.setTimeout(() => window.print(), 320);
  };

  return (
    <div
      className="kdgsc-root fixed inset-0 z-[200] overflow-y-auto"
      style={{ background: '#e8e4df' }}
      role="dialog"
      aria-labelledby="kdgsc-dialog-title"
      aria-modal="true"
    >
      <style dangerouslySetInnerHTML={{ __html: KASA_DEFTERI_GUN_SONU_CSS }} />
      <div className="kdgsc-print-host" style={{ minHeight: '100%' }}>
        <div className="kdgsc-screen-bar">
          <div className="kdgsc-sb-left">
            <div className="kdgsc-sb-dot" />
            <div>
              <div id="kdgsc-dialog-title" className="kdgsc-sb-title">
                {lk === 'banka' ? 'Banka Defteri Çıktısı' : 'Kasa Defteri Çıktısı'}
              </div>
              <div className="kdgsc-sb-sub">Gün sonu · {data.raporTarihKisa}</div>
            </div>
          </div>
          <div className="kdgsc-sb-right">
            <button type="button" className="kdgsc-btn-close" onClick={onClose}>
              Kapat
            </button>
            <button type="button" className="kdgsc-btn-yazdir" onClick={yazdirTikla}>
              <Printer className="h-3.5 w-3.5" aria-hidden />
              Yazdır
            </button>
            <button type="button" className="kdgsc-btn-pdf" onClick={yazdirTikla} title="Tarayıcıdan PDF olarak kaydedin">
              PDF olarak kaydet
            </button>
          </div>
        </div>

        <div ref={sayfaRef} className="kdgsc-sayfa">
          <div className="kdgsc-sayfa-ust">
          <div className="kdgsc-firma-baslik">
            <div>
              <div className="kdgsc-firma-adi">{data.firmaAdi}</div>
              <div
                className="kdgsc-firma-detay"
                dangerouslySetInnerHTML={{ __html: data.firmaDetayHtml }}
              />
            </div>
            <div className="kdgsc-belge-baslik">
              <div className="kdgsc-belge-adi">{lk === 'banka' ? 'Banka Defteri' : 'Kasa Defteri'}</div>
              <div className="kdgsc-belge-alt">Gün Sonu Raporu</div>
            </div>
          </div>

          <div className="kdgsc-meta-satir">
            <div className="kdgsc-meta-item">
              <span className="kdgsc-meta-etiket">Tarih</span>
              <span className="kdgsc-meta-deger">{data.raporTarihUzun}</span>
            </div>
            <div className="kdgsc-meta-item">
              <span className="kdgsc-meta-etiket">{hesapEtiket}</span>
              <span className="kdgsc-meta-deger">{data.kasaEtiket}</span>
            </div>
            <div className="kdgsc-meta-item">
              <span className="kdgsc-meta-etiket">Dönem</span>
              <span className="kdgsc-meta-deger">{data.donemEtiket}</span>
            </div>
            <div className="kdgsc-meta-item">
              <span className="kdgsc-meta-etiket">Belge No</span>
              <span className="kdgsc-meta-deger">{data.belgeNo}</span>
            </div>
            <div className="kdgsc-meta-item">
              <span className="kdgsc-meta-etiket">Oluşturulma</span>
              <span className="kdgsc-meta-deger">{data.olusturmaStr}</span>
            </div>
            <div className="kdgsc-meta-item">
              <span className="kdgsc-meta-etiket">Sorumlu</span>
              <span className="kdgsc-meta-deger">{data.sorumluAd}</span>
            </div>
          </div>

          {data.onayDisiNot ? (
            <p className="mb-3 text-[11px] text-amber-800">{data.onayDisiNot}</p>
          ) : null}

          <div className="kdgsc-ozet-satir">
            <div className="kdgsc-ozet-hucre">
              <div className="kdgsc-oh-etiket">Açılış Bakiyesi</div>
              <div className="kdgsc-oh-deger">{fmtTr(data.acilis)}</div>
              <div className="kdgsc-oh-alt">Rapor günü öncesi · {data.paraBirimi}</div>
            </div>
            <div className="kdgsc-ozet-hucre">
              <div className="kdgsc-oh-etiket">Toplam Giriş</div>
              <div className="kdgsc-oh-deger kdgsc-yesil">{fmtTr(data.toplamGiris)}</div>
              <div className="kdgsc-oh-alt">
                {data.tahsilatAdet} adet tahsilat
              </div>
            </div>
            <div className="kdgsc-ozet-hucre">
              <div className="kdgsc-oh-etiket">Toplam Çıkış</div>
              <div className="kdgsc-oh-deger kdgsc-kirmizi">{fmtTr(data.toplamCikis)}</div>
              <div className="kdgsc-oh-alt">{data.odemeAdet} adet ödeme</div>
            </div>
            <div className="kdgsc-ozet-hucre">
              <div className="kdgsc-oh-etiket">Kapanış Bakiyesi</div>
              <div className="kdgsc-oh-deger kdgsc-mor">{fmtTr(data.kapanis)}</div>
              <div className="kdgsc-oh-alt">Hesaplanan · {data.paraBirimi}</div>
            </div>
          </div>

          <div className="kdgsc-bolum-baslik">{lk === 'banka' ? 'Banka Hareketleri' : 'Kasa Hareketleri'}</div>
          <div className="kdgsc-kasa-tablo-wrap">
          <table className="kdgsc-kasa-tablo">
            <colgroup>
              <col className="kdgsc-col-sno" />
              <col className="kdgsc-col-tarih" />
              <col className="kdgsc-col-saat" />
              <col className="kdgsc-col-fis" />
              <col className="kdgsc-col-tur" />
              <col className="kdgsc-col-acik" />
              <col className="kdgsc-col-tut" />
              <col className="kdgsc-col-tut" />
              <col className="kdgsc-col-tut" />
            </colgroup>
            <thead>
              <tr>
                <th className="kdgsc-orta">S.No</th>
                <th className="kdgsc-orta">Tarih</th>
                <th className="kdgsc-orta">Saat</th>
                <th>Fiş No</th>
                <th className="kdgsc-orta">Tür</th>
                <th>Açıklama</th>
                <th className="kdgsc-sag kdgsc-tut-hucre">
                  Giriş ({sy.trim()})
                </th>
                <th className="kdgsc-sag kdgsc-tut-hucre">
                  Çıkış ({sy.trim()})
                </th>
                <th className="kdgsc-sag kdgsc-tut-hucre">
                  Bakiye ({sy.trim()})
                </th>
              </tr>
            </thead>
            <tbody>
              {data.satirlar.map((r, idx) => {
                const isDevir = r.tur === 'devir';
                const isTaslak = r.tur === 'taslak';
                return (
                  <tr
                    key={`${r.fisNo}-${r.siraGoster}-${idx}`}
                    className={isDevir ? 'kdgsc-acilis' : ''}
                  >
                    <td className={`kdgsc-orta kdgsc-td-sno ${isDevir || isTaslak ? 'kdgsc-dim' : ''}`}>{r.siraGoster}</td>
                    <td className="kdgsc-orta kdgsc-td-tarih">{r.tarih}</td>
                    <td className="kdgsc-orta kdgsc-dim kdgsc-td-saat">{r.saat}</td>
                    <td className="kdgsc-mono kdgsc-td-fis">{r.fisNo}</td>
                    <td className="kdgsc-tur-hucre">
                      {isDevir ? (
                        <span className="kdgsc-tur-etiket kdgsc-tur-acilis">Devir</span>
                      ) : isTaslak ? (
                        <span className="kdgsc-tur-etiket kdgsc-tur-ust">Taslak</span>
                      ) : r.tur === 'tahsilat' ? (
                        <span className="kdgsc-tur-etiket kdgsc-tur-giris">Tahsilat</span>
                      ) : (
                        <span className="kdgsc-tur-etiket kdgsc-tur-cikis">Ödeme</span>
                      )}
                    </td>
                    <td className={`kdgsc-td-acik ${isDevir ? 'kdgsc-acik-devir' : ''}`}>{r.aciklama}</td>
                    <ParaCell v={r.giris} sinif="kdgsc-giris" dim={r.giris == null} />
                    <ParaCell v={r.cikis} sinif="kdgsc-cikis" dim={r.cikis == null} />
                    <td className="kdgsc-sag kdgsc-tut-hucre kdgsc-bakiye">{fmtTr(r.bakiye)}</td>
                  </tr>
                );
              })}
              <tr className="kdgsc-alt-toplam">
                <td colSpan={6} className="kdgsc-alt-toplam-metin">
                  TOPLAM
                </td>
                <td className="kdgsc-sag kdgsc-tut-hucre kdgsc-giris">{fmtTr(data.toplamGiris)}</td>
                <td className="kdgsc-sag kdgsc-tut-hucre kdgsc-cikis">{fmtTr(data.toplamCikis)}</td>
                <td className="kdgsc-sag kdgsc-tut-hucre kdgsc-bakiye">{fmtTr(data.kapanis)}</td>
              </tr>
            </tbody>
          </table>
          </div>

          <div className="kdgsc-kapanis-kutu">
            <div className="kdgsc-kapanis-hucre">
              <div className="kdgsc-kh-etiket">Gün Başı Bakiyesi</div>
              <div className="kdgsc-kh-deger">
                {fmtTr(data.acilis)} {sy}
              </div>
              <div className="kdgsc-kh-alt">Açılış (devir)</div>
            </div>
            <div className="kdgsc-kapanis-hucre">
              <div className="kdgsc-kh-etiket">Toplam Tahsilat (+)</div>
              <div className="kdgsc-kh-deger kdgsc-yesil">
                {fmtTr(data.toplamGiris)} {sy}
              </div>
              <div className="kdgsc-kh-alt">
                {data.listeFisSayisi} fiş · {data.tahsilatAdet} tahsilat
              </div>
            </div>
            <div className="kdgsc-kapanis-hucre">
              <div className="kdgsc-kh-etiket">Toplam Ödeme (−)</div>
              <div className="kdgsc-kh-deger kdgsc-kirmizi">
                {fmtTr(data.toplamCikis)} {sy}
              </div>
              <div className="kdgsc-kh-alt">{data.odemeAdet} ödeme</div>
            </div>
            <div className="kdgsc-kapanis-hucre" style={{ borderRight: 'none' }}>
              <div className="kdgsc-kh-etiket">
                {lk === 'banka' ? 'Gün Sonu Banka Bakiyesi' : 'Gün Sonu Kasa Bakiyesi'}
              </div>
              <div className="kdgsc-kh-deger kdgsc-mor">
                {fmtTr(data.kapanis)} {sy}
              </div>
              <div className="kdgsc-kh-alt">Rapor günü sonu</div>
            </div>
          </div>
          </div>

          <div className="kdgsc-sayfa-alt">
          <div className="kdgsc-bolum-baslik">Onay ve İmzalar</div>
          <div className="kdgsc-imza-satir">
            {['Muhasebe Sorumlusu', 'Yönetici Onayı'].map((t) => (
              <div key={t} className="kdgsc-imza-kutu">
                <div className="kdgsc-imza-unvan">{t}</div>
                <div className="kdgsc-imza-cizgi">Ad Soyad / İmza / Tarih</div>
              </div>
            ))}
          </div>

          <div className="kdgsc-belge-alt-bilgi">
            <span className="kdgsc-bab-metin">
              {data.firmaAdi} · {data.kasaEtiket} · {data.belgeNo}
            </span>
            <span className="kdgsc-bab-metin">
              Oluşturulma: {data.olusturmaStr} · Sayfa 1 / 1
            </span>
          </div>
          </div>
        </div>
      </div>
    </div>
  );
}
