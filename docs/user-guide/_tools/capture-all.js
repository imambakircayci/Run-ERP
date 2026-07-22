// RUN ERP — kullanıcı dokümanı için toplu ekran görüntüsü yakalayıcı.
// puppeteer-core + sistem Chrome. Çalışan dev sunucusuna (localhost:3100)
// test@ofu.com oturumunu enjekte eder, tüm kilit ekranları docs/user-guide/screenshots/ altına PNG kaydeder.
//
// Kullanım:  node docs/user-guide/_tools/capture-all.js [sadece-isim-filtre]
// Örn:       node docs/user-guide/_tools/capture-all.js cari     (yalnız adı "cari" içerenler)
const path = require('path');
const puppeteer = require(path.resolve(__dirname, '..', '..', 'qa', 'scripts', '_sstool', 'node_modules', 'puppeteer-core'));

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = 'http://localhost:3100';
const OUT = path.resolve(__dirname, '..', 'screenshots');
const CRED = { email: 'test@ofu.com', password: 'Ofu2026!Demo' };
const FILTER = (process.argv[2] || '').toLowerCase();

// [dosya-adı, rota, oturum-gerekli?]  — oturumsuz olan yalnız /login
const SCREENS = [
  // 0 · Başlangıç
  ['00-login', '/login', false],
  ['01-genel-bakis', '/dashboard', true],

  // 1 · Cari Yönetimi
  ['10-cari-liste', '/dashboard/cari', true],
  ['11-cari-yeni', '/dashboard/cari/yeni', true],
  ['12-cari-fis-yarat', '/dashboard/cari/fis-yarat', true],
  ['13-cari-fis-kayitlari', '/dashboard/cari/fis-kayitlari', true],
  ['14-cari-yaslandirma', '/dashboard/cari/yaslandirma', true],

  // 2 · Malzeme & BOM & Stok
  ['20-malzeme-liste', '/dashboard/materials/liste', true],
  ['21-malzeme-yeni', '/dashboard/materials/yeni', true],
  ['22-malzeme-gruplar', '/dashboard/materials/gruplar', true],
  ['23-malzeme-depolar', '/dashboard/materials/depolar', true],
  ['24-malzeme-paketler', '/dashboard/materials/paketler', true],
  ['25-bom-liste', '/dashboard/bom/liste', true],
  ['26-bom-yeni', '/dashboard/bom/yeni', true],
  ['27-stok-bakiyeler', '/dashboard/stock/bakiyeler', true],
  ['28-stok-hareketler', '/dashboard/stock/hareketler', true],
  ['29-stok-hareket-yeni', '/dashboard/stock/hareket-yeni', true],
  ['2a-stok-depo-transfer', '/dashboard/stock/depo-transfer', true],
  ['2b-stok-sifirlama', '/dashboard/stock/sifirlama', true],

  // 3 · Satınalma
  ['30-sa-surecler', '/dashboard/procurement', true],
  ['31-sa-talepler', '/dashboard/procurement/talepler', true],
  ['32-sa-talep-yeni', '/dashboard/procurement/talep/yeni', true],
  ['33-sa-siparisler', '/dashboard/procurement/siparisler', true],
  ['34-sa-siparis-yeni', '/dashboard/procurement/siparis', true],
  ['35-sa-mal-kabuller', '/dashboard/procurement/mal-kabuller', true],
  ['36-sa-mal-kabul-yeni', '/dashboard/procurement/mal-kabul/yeni', true],
  ['37-sa-faturalar', '/dashboard/procurement/faturalar', true],
  ['38-sa-fatura-yeni', '/dashboard/procurement/fatura/yeni', true],
  ['39-sa-iadeler', '/dashboard/procurement/iadeler', true],
  ['3a-sa-e-fatura-eslestirme', '/dashboard/procurement/e-fatura-eslestirme', true],
  ['3b-sa-raporlar', '/dashboard/procurement/raporlar', true],

  // 4 · Üretim
  ['40-uretim-surecler', '/dashboard/production', true],
  ['41-uretim-yeni', '/dashboard/production/yeni', true],
  ['42-uretim-planlama', '/dashboard/production/uretim-planlama', true],
  ['43-uretim-terminal', '/dashboard/production/terminal', true],
  ['44-uretim-toplu-teyit', '/dashboard/production/toplu-teyit', true],
  ['45-uretim-satis-planli', '/dashboard/production/satis-planli-emirler', true],

  // 5 · Satış
  ['50-satis-kokpit', '/dashboard/sales', true],
  ['51-satis-teklif', '/dashboard/sales/teklif', true],
  ['52-satis-teklif-liste', '/dashboard/sales/teklif-listesi', true],
  ['53-satis-siparis', '/dashboard/sales/siparis', true],
  ['54-satis-siparis-liste', '/dashboard/sales/siparis-listesi', true],
  ['55-satis-teslimat', '/dashboard/sales/teslimat', true],
  ['56-satis-teslimat-liste', '/dashboard/sales/teslimat-listesi', true],
  ['57-satis-fatura', '/dashboard/sales/fatura', true],
  ['58-satis-fatura-liste', '/dashboard/sales/fatura-listesi', true],
  ['59-satis-serbest-fatura', '/dashboard/sales/fatura/serbest', true],
  ['5a-satis-iade', '/dashboard/sales/iade', true],
  ['5b-satis-ihtiyac', '/dashboard/sales/ihtiyac-planlamasi', true],
  ['5c-satis-raporlar', '/dashboard/sales/raporlar', true],

  // 6 · Finans & Çek & POS
  ['60-finans-genel', '/dashboard/finance-management', true],
  ['61-kasa-liste', '/dashboard/finance-management/kasa', true],
  ['62-kasa-defter', '/dashboard/finance-management/kasa/defter', true],
  ['63-kasa-fis-giris', '/dashboard/finance-management/kasa/fis-giris', true],
  ['64-banka-liste', '/dashboard/finance-management/banka', true],
  ['65-banka-fis-giris', '/dashboard/finance-management/banka/fis-giris', true],
  ['66-virman', '/dashboard/finance-management/virman', true],
  ['67-nakit-akis', '/dashboard/finance-management/nakit-akis', true],
  ['68-cek-liste', '/dashboard/cek/liste', true],
  ['69-pos-liste', '/dashboard/finance-management/pos', true],
  ['6a-pos-hareketler', '/dashboard/finance-management/pos/hareketler', true],

  // 7 · e-Belge
  ['70-ebelge-yonetim', '/dashboard/e-belge', true],
  ['71-ebelge-giden', '/dashboard/e-belge/giden', true],
  ['72-ebelge-gelen', '/dashboard/e-belge/gelen', true],
  ['73-ebelge-yeni', '/dashboard/e-belge/yeni', true],
  ['74-ebelge-arsiv', '/dashboard/e-belge/arsiv', true],

  // 8 · Yapılandırma & Sistem
  ['80-subeler', '/dashboard/accounting/subeler', true],
  ['81-ayarlar', '/dashboard/settings', true],
  ['82-kullanicilar', '/dashboard/settings/kullanicilar', true],
  ['83-guvenlik', '/dashboard/security', true],
].filter(([name]) => !FILTER || name.toLowerCase().includes(FILTER));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitStable(page) {
  // "Compiling" göstergesi kaybolana + iskelet/yükleniyor animasyonu bitene kadar bekle
  for (let i = 0; i < 40; i++) {
    const busy = await page.evaluate(() => {
      const t = document.body ? document.body.innerText : '';
      if (/Compiling|Yükleniyor\.\.\.|Loading\.\.\./i.test(t)) return true;
      if (document.querySelector('.animate-pulse, [data-loading="true"]')) return true;
      return false;
    }).catch(() => false);
    if (!busy) break;
    await sleep(500);
  }
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--window-size=1440,1000'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1.25 });

  // Oturumsuz ekran(lar): önce yakala (login), sonra oturum enjekte et
  const noAuth = SCREENS.filter(([, , auth]) => auth === false);
  for (const [name, route] of noAuth) {
    try {
      await page.goto(BASE + route, { waitUntil: 'networkidle2', timeout: 60000 });
      await sleep(1500);
      await page.screenshot({ path: path.join(OUT, name + '.png'), fullPage: false });
      console.log('✓ (login)', name);
    } catch (e) { console.log('✗', name, String(e).slice(0, 100)); }
  }

  // Oturum enjekte et
  await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
  const tenant = await page.evaluate(async (cred) => {
    const r = await fetch('/api/v1/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cred),
    });
    const j = await r.json();
    const d = j.data || j;
    const t = d.access_token;
    const p = JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    localStorage.setItem('token', t);
    localStorage.setItem('refreshToken', d.refresh_token || '');
    localStorage.setItem('tenantId', p.tenant_id);
    localStorage.setItem('mustChangePassword', '0');
    localStorage.setItem('emailVerified', '1');
    return p.tenant_id;
  }, CRED);
  console.log('oturum enjekte edildi, tenant', String(tenant).slice(0, 8));

  const authScreens = SCREENS.filter(([, , auth]) => auth !== false);

  // Isınma turu — her rotayı bir kez ziyaret et (dev derlemesini tetikle)
  for (const [, route] of authScreens) {
    try { await page.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 90000 }); await sleep(400); }
    catch (e) { /* derleme turu */ }
  }

  // Asıl yakalama
  let ok = 0, fail = 0;
  for (const [name, route] of authScreens) {
    try {
      await page.goto(BASE + route, { waitUntil: 'networkidle2', timeout: 90000 });
      await waitStable(page);
      await sleep(2200);
      await page.screenshot({ path: path.join(OUT, name + '.png'), fullPage: false });
      console.log('✓', name, '->', route);
      ok++;
    } catch (e) {
      console.log('✗', name, route, String(e).slice(0, 120));
      fail++;
    }
  }
  await browser.close();
  console.log(`bitti -> ${OUT}  (ok=${ok} fail=${fail})`);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
