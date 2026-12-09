import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
await page.goto('http://127.0.0.1:5174/login', { waitUntil: 'networkidle', timeout: 60000 });
await page.getByRole('button', { name: 'login' }).click();
await page.waitForTimeout(15000);
console.log((await page.locator('body').innerText()).slice(0, 2400));
await page.screenshot({ path: 'arco-dashboard2.png', fullPage: true });
await browser.close();
