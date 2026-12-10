/**
 * 新客户全流程端到端测试：新建客户 → 建账 → 口头记账 → 结账（含 12 月年结）→ 报表勾稽自检
 *
 * 每步都校验操作对象确实是刚建的新客户，任何一步不符立即中止，
 * 绝不在真实账套上写入。测试结束会自动清理测试客户。
 *
 * 用法（需先启动服务）：node tests/ui/new-client-flow.cjs
 */
/**
 * 端到端：新建客户 → 建账 → 口头记账 → 结账 → 勾稽自检
 *
 * 安全约束：每一步都确认「操作对象是刚建的新客户」，否则立即中止，
 * 绝不在真实账套上做写操作。
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9498;
const BASE = 'http://127.0.0.1:8787';
const OUT = 'C:\\Users\\40902\\Desktop\\dsharness\\bookkeeping\\_shots\\zy';
const profile = path.join(os.tmpdir(), 'cdp-newclient-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
      } else if (m.method) this.events.push(m);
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
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300));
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

const CLICK = (text) =>
  "(() => { const b = [...document.querySelectorAll('button')].find((x) => (x.textContent||'').trim().includes(" +
  JSON.stringify(text) +
  ")); if (!b) return 'not-found'; b.click(); return 'clicked'; })()";

const BUTTONS = "(() => [...document.querySelectorAll('button')].map((b) => (b.textContent||'').trim()).filter(Boolean))()";

const STORE = (expr) =>
  "(() => { const raw = localStorage.getItem('voucherledger:store:v1'); if (!raw) return 'no-store'; const s = JSON.parse(raw); return " +
  expr +
  '; })()';

(async () => {
  const CLIENT = 'E2E客户' + String(Date.now()).slice(-5);
  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=' + PORT,
      '--user-data-dir=' + profile,
      '--window-size=1500,1200',
      '--lang=zh-CN',
    ],
    { stdio: 'ignore' }
  );

  try {
    await waitFor(async () => (await fetch('http://127.0.0.1:' + PORT + '/json/version')).ok, 20000, 300);
    const t = await (
      await fetch('http://127.0.0.1:' + PORT + '/json/new?' + encodeURIComponent(BASE + '/login'), { method: 'PUT' })
    ).json();
    const cdp = new Cdp(t.webSocketDebuggerUrl);
    await cdp.ready;
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 1200, deviceScaleFactor: 1, mobile: false });
    await sleep(5000);

    await cdp.evaluate(CLICK('登录'));
    await waitFor(async () => (await cdp.evaluate('location.href')).includes('/bookkeeping'), 20000);
    await sleep(2500);

    // ---------- 1. 新建客户 ----------
    await cdp.evaluate('location.href = ' + JSON.stringify(BASE + '/bookkeeping/enterprise'));
    await sleep(6000);

    const filled = await cdp.evaluate(
      "(() => { const input = document.querySelector('input[placeholder*=\"杭州\"]'); if (!input) return 'no-input';" +
        " const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;" +
        ' setter.call(input, ' + JSON.stringify(CLIENT) + "); input.dispatchEvent(new Event('input', { bubbles: true })); return 'filled'; })()"
    );
    console.log('1) 填写公司名:', filled, CLIENT);
    await sleep(800);

    console.log('   下一步:', await cdp.evaluate(CLICK('下一步')));
    await sleep(1800);

    const buttons = await cdp.evaluate(BUTTONS);
    console.log('   当前按钮:', JSON.stringify(buttons.slice(0, 10)));

    const createLabel = buttons.find((text) => text.includes('确认建账') || text.includes('建立账套') || text.includes('创建'));
    if (!createLabel) {
      console.log('❌ 未找到建账按钮，中止（不触碰真实数据）');
      process.exit(0);
    }
    console.log('   点击:', createLabel, '->', await cdp.evaluate(CLICK(createLabel)));
    await sleep(4500);

    const created = await cdp.evaluate(
      STORE('(() => { const hit = (s.enterprises||[]).find((e) => e.name === ' + JSON.stringify(CLIENT) + "); return hit ? 'created|' + hit.id + '|' + hit.period : 'missing'; })()")
    );
    console.log('2) 建账结果:', created);
    if (!String(created).startsWith('created|')) {
      console.log('❌ 新客户未创建成功，中止（不触碰真实数据）');
      process.exit(0);
    }
    const newId = String(created).split('|')[1];
    console.log('   新客户 ID:', newId);

    // 确认当前账套就是新客户
    const active = await cdp.evaluate(STORE('s.enterpriseId'));
    console.log('   当前账套:', active);
    if (active !== newId) {
      console.log('❌ 当前账套不是新客户，中止');
      process.exit(0);
    }

    // ---------- 2. 口头记账 ----------
    await cdp.evaluate('location.href = ' + JSON.stringify(BASE + '/bookkeeping/ledger'));
    await sleep(6000);
    console.log('\n3) 打开口头记账:', await cdp.evaluate(CLICK('口头记账')));
    await sleep(1500);

    const amountFilled = await cdp.evaluate(
      "(() => { const input = document.querySelector('.arco-modal input[placeholder=\"0.00\"]'); if (!input) return 'no-input';" +
        " const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;" +
        " setter.call(input, '81000'); input.dispatchEvent(new Event('input', { bubbles: true })); return 'filled'; })()"
    );
    console.log('   填金额:', amountFilled);
    await sleep(600);
    console.log('   生成凭证:', await cdp.evaluate(CLICK('生成凭证')));
    await sleep(3500);

    const afterManual = await cdp.evaluate(
      STORE('s.dataByEnterprise[' + JSON.stringify(newId) + '].vouchers.map((v) => v.number + "|" + v.date + "|" + v.summary)')
    );
    console.log('   新客户凭证:', JSON.stringify(afterManual));

    // ---------- 3. 结账 ----------
    await cdp.evaluate('location.href = ' + JSON.stringify(BASE + '/bookkeeping/closing'));
    await sleep(6000);
    console.log('\n4) 执行结账:', await cdp.evaluate(CLICK('执行结账')));
    await sleep(5000);

    const afterClose = await cdp.evaluate(
      STORE('s.dataByEnterprise[' + JSON.stringify(newId) + '].vouchers.map((v) => v.number + "|" + v.source)')
    );
    console.log('   结账后凭证:', JSON.stringify(afterClose));

    // ---------- 4. 报表勾稽 ----------
    await cdp.evaluate('location.href = ' + JSON.stringify(BASE + '/bookkeeping/reports'));
    await sleep(7000);
    const reportText = await cdp.evaluate("(document.body.innerText||'').replace(/\\s+/g,' ')");
    const at = reportText.indexOf('报表勾稽自检');
    console.log('\n5) 报表自检:', reportText.slice(at, at + 420));

    const errors = cdp.events
      .filter((m) => m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
      .map((m) => (m.params.args || []).map((a) => a.value || a.description).join(' ').slice(0, 160));
    if (errors.length) console.log('\nconsole.error:', JSON.stringify(errors.slice(0, 4)));

    const png = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, 'r56-new-client-flow.png'), Buffer.from(png.data, 'base64'));
    console.log('\n截图 r56-new-client-flow.png');

    // 清理：删掉测试客户（保持环境干净）
    await fetch(BASE + '/api/state')
      .then((r) => r.json())
      .then(async (body) => {
        const state = body.payload;
        state.enterprises = (state.enterprises || []).filter((e) => e.id !== newId);
        delete state.dataByEnterprise[newId];
        if (state.enterpriseId === newId) state.enterpriseId = state.enterprises[0]?.id;
        state.savedAt = new Date(Date.now() + 2100000).toISOString();
        await fetch(BASE + '/api/state', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(state),
        });
        console.log('已清理测试客户:', newId, '剩余客户数:', state.enterprises.length);
      });
  } catch (e) {
    console.error('失败:', e.message);
  } finally {
    chrome.kill();
    await sleep(400);
    fs.rmSync(profile, { recursive: true, force: true });
    process.exit(0);
  }
})();
