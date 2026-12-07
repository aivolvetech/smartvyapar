const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const smokeRoot = path.join(root, 'test-data', 'master-import-ui-smoke');
fs.mkdirSync(smokeRoot, { recursive: true });
const run = fs.mkdtempSync(path.join(smokeRoot, 'run-'));
const userData = path.join(run, 'user-data');
const evidence = path.join(root, 'docs', 'dms', 'evidence', 'master-import-ui');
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
      const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim().includes(${JSON.stringify(label)}));
      if (!btn || btn.disabled) return false;
      btn.click();
      return true;
    })()`),
    `Button not available: ${label}`,
  );
}

async function waitText(value) {
  await poll(
    () => evaluate(`document.body.innerText.includes(${JSON.stringify(value)})`),
    `Page did not show "${value}"`,
  );
}

async function capture(name, include1920 = false) {
  const layouts = [[1366, 768, 1, '1366x768']];
  if (include1920) layouts.push([1920, 1080, 1, '1920x1080']);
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

async function uploadCsvInDropzone(fileName, content) {
  await evaluate(`(() => {
    const input = document.querySelector('input[type="file"]');
    const dt = new DataTransfer();
    dt.items.add(new File([${JSON.stringify(content)}], ${JSON.stringify(fileName)}, { type: 'text/csv' }));
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
}

async function runSmoke() {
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
  await evaluate(`(() => {
    document.querySelector('[name=username]').value = 'admin1';
    document.querySelector('[name=password]').value = 'VyaparDemoAdmin!';
  })()`);
  await clickButton('Sign in');
  await waitText('Distributor Overview');

  // Open Settings -> Import Master Data
  await evaluate(`(() => {
    const btn = Array.from(document.querySelectorAll('.sv-nav-group-btn')).find(b => b.textContent.trim().includes('Settings'));
    if (btn && btn.getAttribute('aria-expanded') !== 'true') btn.click();
  })()`);
  await sleep(120);
  await clickButton('Import Master Data');
  await waitText('Select Import Type');
  await capture('01-landing-page', true);

  // Empty Import History state
  await clickButton('Import History');
  await waitText('No import history found');
  await capture('02-empty-history', false);
  await clickButton('Back to Import Master Data');
  await waitText('Select Import Type');

  // Search & select Units import type
  await evaluate(`(() => {
    const input = document.querySelector('input[aria-label="Search import types"]');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, 'Units');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await sleep(150);
  await clickButton('Units');
  await capture('03-type-selected', false);
  await clickButton('Continue');
  await waitText('Upload Spreadsheet');
  await capture('04-step1-upload', true);

  // Invalid file test
  await uploadCsvInDropzone('bad.txt', 'hello');
  await waitText('Unsupported file format');
  await capture('05-invalid-file-error', false);

  // Valid CSV upload (Units)
  const unitsCsv = 'unitCode,name,decimalAllowed,decimalPlaces\nPKT,Packet,false,0\nDOZ,Dozen,false,0\n';
  await uploadCsvInDropzone('units_demo.csv', unitsCsv);
  await waitText('units_demo.csv');
  await capture('06-step1-file-parsed', false);

  await clickButton('Next: Map Columns');
  await waitText('SmartVyapar Field');
  await capture('07-step2-map-columns', true);

  await clickButton('Next: Validate');
  await waitText('All Records');
  await capture('08-step3-validation', true);

  await clickButton('Next: Preview');
  await waitText('Preview Records to Import');
  await capture('09-step4-preview', true);

  await clickButton('Start Import');
  await waitText('Confirm Master Data Import');
  await evaluate(`document.querySelector('[role="dialog"] button.sv-btn-primary').click()`);
  await waitText('Import Completed');
  await capture('10-step5-result', true);

  await clickButton('Back to Import Master Data');
  await waitText('Import History (1)');
  await clickButton('Import History');
  await waitText('units_demo.csv');
  await capture('11-import-history', true);

  console.log('Master Import UI Smoke PASSED.');
}

runSmoke()
  .catch(async (err) => {
    try {
      const alertText = await evaluate(`document.querySelector('[role="alert"]')?.innerText || document.body.innerText.slice(0, 600)`);
      console.error('SCREEN TEXT AT FAILURE:', alertText);
    } catch {}
    console.error('Master Import UI Smoke FAILED:', err);
    process.exitCode = 1;
  })
  .finally(() => {
    if (socket && socket.readyState === 1) socket.close();
    if (app.exitCode === null) app.kill('SIGKILL');
  });
