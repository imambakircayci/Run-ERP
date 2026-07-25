const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  
  page.on('console', msg => console.log('BROWSER CONSOLE:', msg.type(), msg.text()));
  page.on('pageerror', error => console.log('PAGE ERROR:', error.message));

  await page.goto('http://localhost:8080/login');
  await page.screenshot({ path: 'login_screenshot.png' });
  console.log('Screenshot saved to login_screenshot.png');
  
  await browser.close();
})();
