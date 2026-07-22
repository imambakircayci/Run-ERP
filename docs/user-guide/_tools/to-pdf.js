// _build.html -> RUN-ERP-Kullanici-Rehberi.pdf  (puppeteer-core + sistem Chrome)
const path = require('path');
const puppeteer = require(path.resolve(__dirname, '..', '..', 'qa', 'scripts', '_sstool', 'node_modules', 'puppeteer-core'));

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const ROOT = path.resolve(__dirname, '..');
const IN = 'file:///' + path.join(ROOT, '_build.html').replace(/\\/g, '/');
const OUT = path.join(ROOT, 'RUN-ERP-Kullanici-Rehberi.pdf');

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage();
  await page.goto(IN, { waitUntil: 'networkidle2', timeout: 120000 });
  await new Promise((r) => setTimeout(r, 1500));
  await page.pdf({
    path: OUT,
    format: 'A4',
    printBackground: true,
    margin: { top: '16mm', bottom: '16mm', left: '14mm', right: '14mm' },
    displayHeaderFooter: true,
    headerTemplate: '<div></div>',
    footerTemplate:
      '<div style="width:100%;font-size:8px;color:#94a3b8;padding:0 14mm;display:flex;justify-content:space-between;">' +
      '<span>RUN ERP — Kullanıcı ve Süreç Rehberi</span>' +
      '<span class="pageNumber"></span> / <span class="totalPages"></span></div>',
  });
  await browser.close();
  console.log('PDF yazıldı ->', OUT);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
