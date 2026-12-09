import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
page.on('console', (message) => { if (message.type() === 'error' && !message.text().includes('lf1-xgcdn')) errors.push(message.text()); });
page.on('pageerror', (error) => errors.push(error.message));
await page.goto('http://127.0.0.1:5174/login', { waitUntil: 'networkidle', timeout: 60000 });
await page.getByRole('button', { name: '登录', exact: true }).click();
await page.waitForTimeout(12000);
const ledgerVisible = await page.getByText('财务台账', { exact: true }).last().isVisible();
await page.screenshot({ path: 'bookkeeping-ledger.png', fullPage: true });

await page.getByText('账簿报表', { exact: true }).click();
await page.waitForTimeout(1500);
const reportVisible = await page.getByText('资产负债表', { exact: true }).isVisible();
await page.screenshot({ path: 'bookkeeping-reports.png', fullPage: true });

await page.getByText('凭证模板', { exact: true }).click();
await page.waitForTimeout(1500);
const templateVisible = await page.getByText('机构模板空间', { exact: true }).isVisible();
await page.getByRole('button', { name: /新建模板/ }).click();
await page.waitForTimeout(300);
const modalVisible = await page.getByText('新建凭证模板', { exact: true }).isVisible();
await page.screenshot({ path: 'bookkeeping-templates.png', fullPage: true });
await page.getByRole('button', { name: '取消', exact: true }).click();

await page.getByText('财务台账', { exact: true }).click();
await page.waitForTimeout(1000);
const select = page.locator('.arco-select-view').first();
await select.click();
await page.waitForTimeout(300);
await page.getByText('杭州木白文化创意有限公司', { exact: true }).last().click();
await page.waitForTimeout(1000);
const switchedText = await page.getByText('杭州木白文化创意有限公司').first().isVisible();

console.log(JSON.stringify({ ledgerVisible, reportVisible, templateVisible, modalVisible, switchedText, errors }, null, 2));
await browser.close();
