const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const smokeRoot = path.join(root, 'test-data', 'ui-polish-smoke');
fs.mkdirSync(smokeRoot, { recursive: true });
const run = fs.mkdtempSync(path.join(smokeRoot, 'run-'));
const userData = path.join(run, 'user-data');
const evidence = path.join(root, 'docs', 'dms', 'evidence', 'ui-polish');
fs.mkdirSync(evidence, { recursive: true });
fs.mkdirSync(userData, { recursive: true });

const executable = path.join(root, 'dist-package', 'distributor-demo', 'win-unpacked', 'Smart Vyapar Distributor Demo.exe');
const log = fs.openSync(path.join(run, 'electron.txt'), 'w');
const env = { ...process.env, SMART_VYAPAR_ELECTRON_SMOKE: 'true', SMART_VYAPAR_ELECTRON_SMOKE_USER_DATA: userData };
delete env.ELECTRON_RUN_AS_NODE;
delete env.SMART_VYAPAR_TEST;

const app = spawn(executable, ['--remote-debugging-port=0', '--disable-gpu'], {
  cwd: root,
  env,
  stdio: ['ignore', log, log],
  windowsHide: true,
});
fs.closeSync(log);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function poll(work, message) {
  const end = Date.now() + 45_000;
  while (Date.now() < end) {
    if (app.exitCode !== null) throw new Error(`Electron exited with ${app.exitCode}. See ${run}.`);
    try {
      if (await work()) return;
    } catch {}
    await sleep(200);
  }
  throw new Error(message);
}

let socket;
let messageId = 0;
const pending = new Map();
function send(method, params = {}) {
  const id = ++messageId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Timed out: ${method}`));
    }, 15_000);
    pending.set(id, (data) => {
      clearTimeout(timer);
      if (data.error) reject(new Error(data.error.message));
      else resolve(data.result);
    });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  }
  return result.result.value;
}

async function clickButton(label) {
  assert(
    await evaluate(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === ${JSON.stringify(label)});
      if (!btn || btn.disabled) return false;
      btn.click();
      return true;
    })()`),
    `Button not available: ${label}`,
  );
}

async function ensureGroupExpanded(groupLabel) {
  await evaluate(`(() => {
    const btn = Array.from(document.querySelectorAll('.sv-nav-group-btn')).find(b => b.textContent.trim().includes(${JSON.stringify(groupLabel)}));
    if (btn && btn.getAttribute('aria-expanded') !== 'true') btn.click();
  })()`);
}
async function waitText(value) {
  await poll(
    () => evaluate(`document.body.innerText.includes(${JSON.stringify(value)})`),
    `Page did not show "${value}"`,
  );
}

async function capture(name, include1920 = false, include125 = false) {
  const layouts = [[1366, 768, 1, '1366x768']];
  if (include1920) layouts.push([1920, 1080, 1, '1920x1080']);
  if (include125) layouts.push([1093, 614, 1.25, '125pct']);

  for (const [width, height, deviceScaleFactor, tag] of layouts) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false });
    await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
    const overflow = await evaluate('document.documentElement.scrollWidth > window.innerWidth + 1');
    assert.equal(overflow, false, `Horizontal overflow on ${name} at ${tag}`);
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(path.join(evidence, `${name}-${tag}.png`), Buffer.from(shot.data, 'base64'));
  }
  await send('Emulation.clearDeviceMetricsOverride');
}

async function runVisualVerification() {
  let target;
  await poll(async () => {
    const portFile = path.join(userData, 'DevToolsActivePort');
    if (!fs.existsSync(portFile)) return false;
    const port = fs.readFileSync(portFile, 'utf8').split('\n')[0].trim();
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    target = targets.find((item) => item.type === 'page');
    return !!target?.webSocketDebuggerUrl;
  }, 'Packaged Electron renderer did not start.');

  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  socket.addEventListener('message', (event) => {
    const response = JSON.parse(event.data);
    const complete = pending.get(response.id);
    if (complete) {
      pending.delete(response.id);
      complete(response);
    }
  });

  await waitText('Sign in');
  await capture('00-login', true, true);

  await evaluate(`(() => {
    document.querySelector('[name=username]').value = 'admin1';
    document.querySelector('[name=password]').value = 'VyaparDemoAdmin!';
  })()`);
  await clickButton('Sign in');
  await waitText('Distributor Overview');

  // Verify computed design system metrics
  const metrics = await evaluate(`(() => {
    const htmlFs = getComputedStyle(document.documentElement).fontSize;
    const bodyFs = getComputedStyle(document.body).fontSize;
    const sidebar = document.querySelector('.sv-sidebar');
    const sidebarW = sidebar ? sidebar.getBoundingClientRect().width : 0;
    const btn = document.querySelector('.sv-btn');
    const btnH = btn ? btn.getBoundingClientRect().height : 0;
    return { htmlFs, bodyFs, sidebarW, btnH };
  })()`);
  assert.equal(metrics.htmlFs, '16px', `Expected root font-size 16px, got ${metrics.htmlFs}`);
  assert.equal(metrics.bodyFs, '14px', `Expected body font-size 14px, got ${metrics.bodyFs}`);
  assert.ok(metrics.sidebarW >= 240 && metrics.sidebarW <= 252, `Sidebar width out of range: ${metrics.sidebarW}`);
  assert.ok(metrics.btnH >= 36, `Button height too small: ${metrics.btnH}`);

  await capture('01-dashboard', true, true);

  // Capture each sidebar group expanded + key screens
  const groupScreens = [
    ['Purchase', 'All Purchases', '02-sidebar-purchase-list', true],
    ['Sales', 'All Orders', '03-sidebar-sales-orders', true],
    ['Inventory', 'Stock Summary', '04-sidebar-inventory', false],
    ['Banking', 'Receive Payment', '05-sidebar-banking', false],
    ['Accounts', 'Customer Ledger', '06-sidebar-accounts', false],
    ['Masters', 'Customers', '07-sidebar-masters', false],
    ['Reports', 'Sales Report', '08-sidebar-reports', false],
    ['Settings', 'Users & Permissions', '09-sidebar-settings', false],
  ];

  for (const [group, child, shotName, hiRes] of groupScreens) {
    await ensureGroupExpanded(group);
    await sleep(120);
    await clickButton(child);
    await waitText(child);
    await sleep(350);
    await capture(shotName, hiRes, false);
  }

  // New Purchase & Purchase CSV Wizard
  await ensureGroupExpanded('Purchase');
  await sleep(100);
  await clickButton('All Purchases');
  await waitText('All Purchases');
  await clickButton('New Purchase');
  await waitText('New Purchase Bill');
  await sleep(250);
  await capture('10-new-purchase', true, false);
  await clickButton('Back to Purchases');
  await waitText('All Purchases');
  await clickButton('Import CSV');
  await waitText('Import Purchase CSV');
  await sleep(200);
  await capture('11-purchase-csv-wizard', false, false);

  // New Sales Order & Sales CSV Wizard
  await ensureGroupExpanded('Sales');
  await sleep(100);
  await clickButton('All Orders');
  await waitText('Sales Orders');
  await clickButton('New Order');
  await waitText('New Sales Order');
  await sleep(350);
  await capture('12-new-sales-order', true, true);
  await clickButton('Back to Orders');
  await waitText('Sales Orders');
  await clickButton('Import CSV');
  await waitText('Import Sales CSV');
  await sleep(200);
  await capture('13-sales-csv-wizard', false, false);

  // Sales Invoices + Action Dropdown opened (verify row height unchanged)
  await clickButton('Sales Invoices');
  await waitText('Sales Invoices');
  await sleep(400);
  await capture('14-sales-invoices', true, true);
  const dropdownCheck = await evaluate(`(async () => {
    const row = document.querySelector('tbody tr');
    const beforeH = row ? row.getBoundingClientRect().height : 0;
    const actionBtn = row ? row.querySelector('button[aria-haspopup="menu"]') : null;
    if (!actionBtn) return { hasRow: false };
    actionBtn.click();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const afterH = row.getBoundingClientRect().height;
    const menu = document.querySelector('[role="menu"]');
    return { hasRow: true, beforeH, afterH, hasMenu: Boolean(menu) };
  })()`);
  if (dropdownCheck.hasRow) {
    assert.equal(dropdownCheck.hasMenu, true, 'Floating portal dropdown menu did not open');
    assert.ok(Math.abs(dropdownCheck.afterH - dropdownCheck.beforeH) <= 1, 'Row height changed when opening dropdown');
    await capture('15-invoice-dropdown-open', false, false);
  }

  // POS Billing
  await clickButton('POS Billing');
  await sleep(400);
  await capture('16-pos-billing', true, false);

  // Company Profile
  await ensureGroupExpanded('Settings');
  await sleep(100);
  await clickButton('Company Profile');
  await waitText('Distributor Profile');
  await capture('17-company-profile', false, false);

  fs.writeFileSync(
    path.join(evidence, 'verification-metrics.json'),
    JSON.stringify({ metrics, dropdownCheck, verifiedAt: new Date().toISOString() }, null, 2),
  );
  console.log('UI Polish Visual Verification PASSED:', metrics);
}

runVisualVerification()
  .catch((err) => {
    console.error('UI Polish Visual Verification FAILED:', err);
    process.exitCode = 1;
  })
  .finally(() => {
    if (socket && socket.readyState === 1) socket.close();
    if (app.exitCode === null) app.kill('SIGKILL');
  });
