/**
 * 全页面冒烟测试：启动无头 Chrome，逐个打开主要页面，
 * 检查是否有控制台错误、未捕获异常、页面空白。
 *
 * 用法（需先启动服务并在登录后访问 127.0.0.1:8787）：
 *   node tests/ui/smoke.cjs
 */
/**
 * 全页面冒烟：逐个路由加载，抓 console.error 与页面异常
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9495;
const BASE = 'http://127.0.0.1:8787';
const profile = path.join(os.tmpdir(), `cdp-smoke-${Date.now()}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ROUTES = [
  ['/bookkeeping/ledger', '财务台账'],
  ['/bookkeeping/invoices', '发票与归组'],
  ['/bookkeeping/bank', '银行对账'],
  ['/bookkeeping/opening', '期初余额'],
  ['/bookkeeping/accounts', '科目表'],
  ['/bookkeeping/closing', '结转结账'],
  ['/bookkeeping/reports', '账簿报表'],
  ['/bookkeeping/clients', '客户总览'],
  ['/bookkeeping/import', '数据导入'],
  ['/bookkeeping/reconcile', '对账报告'],
  ['/bookkeeping/migrate', '导入外部账套'],
  ['/bookkeeping/enterprise', '新建客户'],
  ['/bookkeeping/templates', '凭证模板'],
  ['/bookkeeping/data', '数据管理'],
  ['/bookkeeping/audit', '操作日志'],
];

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    this.ready = new Promise((res, rej) => {
      this.ws.addEventListener('open', res);
      this.ws.addEventListener('error', rej);
    });
    this.ws.addEventListener('message', (e) => {
      let m;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      if (m.id && this.pending.has(m.id)) {
        const { resolve, reject } = this.pending.get(m.id);
        this.pending.delete(m.id);
        m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
      } else if (m.method) {
        this.events.push(m);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 200));
    return r.result?.value;
  }
}

async function waitFor(fn, timeout = 25000, interval = 400) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      const v = await fn();
      if (v) return v;
    } catch {}
    await sleep(interval);
  }
  return null;
}

(async () => {
  const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--window-size=1500,1100', '--lang=zh-CN'], { stdio: 'ignore' });
  try {
    await waitFor(async () => (await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok, 20000, 300);
    const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(BASE + '/login')}`, { method: 'PUT' })).json();
    const cdp = new Cdp(t.webSocketDebuggerUrl);
    await cdp.ready;
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 1100, deviceScaleFactor: 1, mobile: false });
    await sleep(5000);
    await cdp.evaluate("(() => { const b = [...document.querySelectorAll('button')].find(x => (x.textContent||'').trim() === '登录'); if (b) b.click(); })()");
    await waitFor(async () => (await cdp.evaluate('location.href')).includes('/bookkeeping'), 20000);
    await sleep(3000);
    await cdp.evaluate("(() => { const raw = localStorage.getItem('voucherledger:store:v1'); if (!raw) return; const s = JSON.parse(raw); s.enterpriseId = 'kd-9400001143556'; s.scope = 'enterprise'; localStorage.setItem('voucherledger:store:v1', JSON.stringify(s)); })()");

    let failed = 0;
    for (const [route, label] of ROUTES) {
      cdp.events.length = 0;
      await cdp.evaluate(`location.href = ${JSON.stringify(BASE + route)}`);
      await sleep(6000);
      const text = await cdp.evaluate("(document.body.innerText||'').replace(/\\s+/g,' ')");
      const errors = cdp.events
        .filter((m) => m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
        .map((m) => (m.params.args || []).map((a) => a.value || (a.preview && a.preview.properties ? 'obj' : a.description) || '').join(' ').slice(0, 160));
      const exceptions = cdp.events
        .filter((m) => m.method === 'Runtime.exceptionThrown')
        .map((m) => (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text || '').slice(0, 200));
      const blank = text.length < 40;
      const ok = !errors.length && !exceptions.length && !blank;
      if (!ok) failed += 1;
      console.log(`${ok ? '✅' : '❌'} ${label.padEnd(8)} ${route}${blank ? ' [页面空白]' : ''}`);
      if (errors.length) errors.slice(0, 2).forEach((e) => console.log('     error:', e));
      if (exceptions.length) exceptions.slice(0, 2).forEach((e) => console.log('     exception:', e.replace(/\n/g, ' ')));
    }
    console.log(`\n共 ${ROUTES.length} 个页面，失败 ${failed} 个`);
  } catch (e) {
    console.error('失败:', e.message);
  } finally {
    chrome.kill();
    await sleep(400);
    fs.rmSync(profile, { recursive: true, force: true });
    process.exit(0);
  }
})();
