// OFU Tekstil — gerçek ekran görüntüsü yakalayıcı (puppeteer-core + sistem Chrome).
// Çalışan dev sunucusuna (localhost:3100) test@ofu.com oturumunu enjekte edip kilit ekranları
// docs/qa/screenshots/ altına PNG olarak kaydeder.
const puppeteer = require('puppeteer-core');
const path = require('path');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = 'http://localhost:3100';
const OUT = path.resolve(__dirname, '..', '..', 'screenshots');
const CRED = { email: 'test@ofu.com', password: 'Ofu2026!Demo' };

const SCREENS = [
  ['01-genel-bakis', '/dashboard'],
  ['02-cari-listesi', '/dashboard/cari'],
  ['03-malzemeler', '/dashboard/materials/liste'],
  ['04-recete-bom', '/dashboard/bom/liste'],
  ['05-mal-kabul', '/dashboard/procurement/mal-kabul/liste'],
  ['06-stok-bakiyeleri', '/dashboard/stock/bakiyeler'],
  ['07-stok-hareketleri', '/dashboard/stock/hareketler'],
  ['08-uretim-emirleri', '/dashboard/production'],
  ['09-satis-faturalari', '/dashboard/sales/fatura-listesi'],
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--window-size=1440,900'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });

  // 1) Oturum enjekte et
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
  console.log('oturum enjekte edildi, tenant', tenant.slice(0, 8));

  // 2) Isınma turu: her rotayı bir kez ziyaret et (dev sunucu derlemesini tetikle)
  for (const [, route] of SCREENS) {
    try { await page.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 60000 }); await sleep(800); }
    catch (e) { /* derleme turu */ }
  }

  // 3) Asıl yakalama: derleme bitti, "Compiling" göstergesi kaybolana kadar bekle
  for (const [name, route] of SCREENS) {
    try {
      await page.goto(BASE + route, { waitUntil: 'networkidle2', timeout: 60000 });
      // "Compiling" rozeti kaybolana kadar bekle (en fazla ~12 sn)
      for (let i = 0; i < 24; i++) {
        const compiling = await page.evaluate(() =>
          /Compiling/i.test(document.body ? document.body.innerText : ''));
        if (!compiling) break;
        await sleep(500);
      }
      await sleep(2200); // veri + animasyon otursun
      const file = path.join(OUT, name + '.png');
      await page.screenshot({ path: file, fullPage: false });
      console.log('✓', name, '->', route);
    } catch (e) {
      console.log('✗', name, route, String(e).slice(0, 120));
    }
  }
  await browser.close();
  console.log('bitti ->', OUT);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
