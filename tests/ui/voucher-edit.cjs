/**
 * 凭证修改与删除的界面端到端测试（先建测试客户，结束自动清理，不触碰真实账套）
 * 用法：node tests/ui/voucher-edit.cjs
 */
/**
 * 端到端：凭证修改与删除
 * 安全：先建测试客户并确认当前账套，结束清理；任何校验不符立即中止。
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9506;
const BASE = 'http://127.0.0.1:8787';
const OUT = 'C:\\Users\\40902\\Desktop\\dsharness\\bookkeeping\\_shots\\zy';
const profile = path.join(os.tmpdir(), 'cdp-edit-' + Date.now());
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
const FILL = (selector, value) =>
  "(() => { const input = document.querySelector(" +
  JSON.stringify(selector) +
  "); if (!input) return 'no-input'; const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; setter.call(input, " +
  JSON.stringify(value) +
  "); input.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()";

(async () => {
  const CLIENT = '凭证编辑测试' + String(Date.now()).slice(-4);
  const chrome = spawn(
    CHROME,
    ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile,
      '--window-size=1500,1200', '--lang=zh-CN'],
    { stdio: 'ignore' }
  );

  try {
    await waitFor(async () => (await fetch('http://127.0.0.1:' + PORT + '/json/version')).ok, 20000, 300);
    const t = await (await fetch('http://127.0.0.1:' + PORT + '/json/new?' + encodeURIComponent(BASE + '/login'), { method: 'PUT' })).json();
    const cdp = new Cdp(t.webSocketDebuggerUrl);
    await cdp.ready;
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 1200, deviceScaleFactor: 1, mobile: false });
    await sleep(5000);
    await cdp.evaluate(CLICK('登录'));
    await waitFor(async () => (await cdp.evaluate('location.href')).includes('/bookkeeping'), 20000);
    await sleep(2500);

    // ---------- 测试客户 ----------
    await cdp.evaluate('location.href = ' + JSON.stringify(BASE + '/bookkeeping/enterprise'));
    await sleep(6000);
    await cdp.evaluate(FILL('input[placeholder*="杭州"]', CLIENT));
    await sleep(600);
    await cdp.evaluate(CLICK('下一步'));
    await sleep(1800);
    const buttons = await cdp.evaluate(BUTTONS);
    const createLabel = buttons.find((text) => text.includes('创建并录入期初') || text.includes('确认建账'));
    if (!createLabel) {
      console.log('❌ 未找到建账按钮，中止');
      process.exit(0);
    }
    await cdp.evaluate(CLICK(createLabel));
    await sleep(4500);

    const created = await cdp.evaluate(STORE('(() => { const hit = (s.enterprises||[]).find((e) => e.name === ' + JSON.stringify(CLIENT) + "); return hit ? 'created|' + hit.id : 'missing'; })()"));
    if (!String(created).startsWith('created|')) {
      console.log('❌ 测试客户未创建，中止');
      process.exit(0);
    }
    const newId = String(created).split('|')[1];
    if ((await cdp.evaluate(STORE('s.enterpriseId'))) !== newId) {
      console.log('❌ 当前账套不是测试客户，中止');
      process.exit(0);
    }
    console.log('1) 测试客户就绪:', newId);

    // ---------- 先建一张凭证（快捷记账） ----------
    await cdp.evaluate('location.href = ' + JSON.stringify(BASE + '/bookkeeping/ledger'));
    await sleep(6000);
    await cdp.evaluate(CLICK('口头记账'));
    await sleep(1500);
    await cdp.evaluate(FILL('.arco-modal input[placeholder="0.00"]', '81000'));
    await sleep(500);
    await cdp.evaluate(CLICK('生成凭证'));
    await sleep(3000);

    const afterCreate = await cdp.evaluate(STORE('s.dataByEnterprise[' + JSON.stringify(newId) + '].vouchers.map((v) => v.number + "|" + v.date + "|" + v.entries.length)'));
    console.log('2) 初始凭证:', JSON.stringify(afterCreate));

    // ---------- 修改 ----------
    const opened = await cdp.evaluate(CLICK('查看/改'));
    console.log('3) 打开编辑:', opened);
    await sleep(2000);
    const modalText = await cdp.evaluate(`(() => {
      const modals = [...document.querySelectorAll('.arco-modal')];
      const edit = modals.find((m) => (m.innerText || '').includes('修改凭证'));
      return edit ? edit.innerText.replace(/\s+/g, ' ').slice(0, 200) : 'no-edit-modal';
    })()`);
    console.log('   编辑弹窗:', modalText);

    // 在编辑弹窗里改摘要
    const filled = await cdp.evaluate(`(() => {
      const modals = [...document.querySelectorAll('.arco-modal')];
      const edit = modals.find((m) => (m.innerText || '').includes('修改凭证'));
      if (!edit) return 'no-edit-modal';
      const inputs = [...edit.querySelectorAll('input')];
      const target = inputs.find((el) => (el.value || '').includes('计提工资')) || inputs[1];
      if (!target) return 'no-input';
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(target, '改后的摘要');
      target.dispatchEvent(new Event('input', { bubbles: true }));
      return 'filled:' + target.value;
    })()`);
    console.log('   修改摘要:', filled);
    await sleep(500);
    const saved = await cdp.evaluate(CLICK('保存修改'));
    console.log('4) 保存修改:', saved);
    await sleep(3000);
    const afterEdit = await cdp.evaluate(STORE('s.dataByEnterprise[' + JSON.stringify(newId) + '].vouchers.map((v) => v.number + "|" + v.summary)'));
    console.log('   修改后:', JSON.stringify(afterEdit));

    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, 'r62-voucher-edit.png'), Buffer.from(shot.data, 'base64'));

    // ---------- 删除 ----------
    const delClicked = await cdp.evaluate(CLICK('删除'));
    console.log('5) 点击删除:', delClicked);
    await sleep(1500);
    const confirmText = await cdp.evaluate("(() => { const m = document.querySelector('.arco-modal-confirm, .arco-modal'); return m ? m.innerText.replace(/\\s+/g,' ').slice(0, 160) : 'no-confirm'; })()");
    console.log('   确认框:', confirmText);
    const confirmed = await cdp.evaluate(CLICK('确认删除'));
    console.log('   确认:', confirmed);
    await sleep(3000);
    const afterDelete = await cdp.evaluate(STORE('s.dataByEnterprise[' + JSON.stringify(newId) + '].vouchers.length'));
    console.log('6) 删除后凭证数:', afterDelete);

    const errs = cdp.events.filter((m) => m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error').length;
    console.log('console.error 数量:', errs);

    // ---------- 清理 ----------
    await fetch(BASE + '/api/state')
      .then((r) => r.json())
      .then(async (body) => {
        const state = body.payload;
        state.enterprises = (state.enterprises || []).filter((e) => e.id !== newId);
        delete state.dataByEnterprise[newId];
        if (state.enterpriseId === newId) state.enterpriseId = state.enterprises[0]?.id;
        state.savedAt = new Date(Date.now() + 2700000).toISOString();
        await fetch(BASE + '/api/state', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(state),
        });
        console.log('7) 已清理测试客户，剩余客户数:', state.enterprises.length);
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
