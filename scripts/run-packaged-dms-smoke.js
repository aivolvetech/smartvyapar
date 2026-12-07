const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const smokeRoot = path.join(root, 'test-data', 'dms-smoke');
fs.mkdirSync(smokeRoot, { recursive: true });
const run = fs.mkdtempSync(path.join(smokeRoot, 'run-'));
const userData = path.join(run, 'user-data');
const evidence = path.join(run, 'evidence');
fs.mkdirSync(evidence);
const executable = process.argv.slice(2).find(arg => !arg.startsWith('--'))
  || path.join(root, 'dist-package', 'distributor-demo', 'win-unpacked', 'Smart Vyapar Distributor Demo.exe');
const seedOnly = process.argv.includes('--seed-only');
const upgradeFixture = process.argv.find(arg => arg.startsWith('--upgrade-fixture='))?.slice('--upgrade-fixture='.length);
if (upgradeFixture) {
  const fixture = path.resolve(upgradeFixture);
  for (const folder of ['data', 'security']) {
    fs.cpSync(path.join(fixture, folder), path.join(userData, folder), { recursive: true, errorOnExist: true });
  }
}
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

const results = [];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function poll(work, message) {
  const end = Date.now() + 45_000;
  while (Date.now() < end) {
    if (app.exitCode !== null) throw new Error(`Electron exited with ${app.exitCode}. See ${run}.`);
    try { if (await work()) return; } catch {}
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
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Timed out: ${method}`)); }, 15_000);
    pending.set(id, data => {
      clearTimeout(timer);
      if (data.error) reject(new Error(data.error.message));
      else resolve(data.result);
    });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}

async function button(label) {
  assert(await evaluate(`(() => {
    const button = Array.from(document.querySelectorAll('button')).find(button => button.textContent.trim() === ${JSON.stringify(label)});
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`), `Button not available: ${label}`);
}

async function screenshot(name) {
  const result = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(evidence, name + '.png'), Buffer.from(result.data, 'base64'));
}

async function waitText(value) {
  await poll(() => evaluate(`document.body.innerText.includes(${JSON.stringify(value)})`), `Page did not show "${value}"`);
}

async function signIn(username, password, target) {
  await waitText('Sign in');
  await evaluate(`(() => {
    document.querySelector('[name=username]').value = ${JSON.stringify(username)};
    document.querySelector('[name=password]').value = ${JSON.stringify(password)};
  })()`);
  await button('Sign in');
  await waitText(target);
}

async function upload(fileName, text) {
  await evaluate(`(() => {
    const upload = document.querySelector('input[type=file]');
    const transfer = new DataTransfer();
    transfer.items.add(new File([${JSON.stringify(text)}], ${JSON.stringify(fileName)}, { type: 'text/csv' }));
    upload.files = transfer.files;
    upload.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await waitText(`Map columns for ${fileName}`);
  await button('Validate and Preview');
  await waitText('1 rows');
}

async function runSmoke() {
  let target;
  await poll(async () => {
    const portFile = path.join(userData, 'DevToolsActivePort');
    if (!fs.existsSync(portFile)) return false;
    const port = fs.readFileSync(portFile, 'utf8').split('\n')[0].trim();
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    target = targets.find(item => item.type === 'page');
    return !!target?.webSocketDebuggerUrl;
  }, 'Packaged Electron renderer did not start.');
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  socket.addEventListener('message', event => {
    const response = JSON.parse(event.data);
    const complete = pending.get(response.id);
    if (complete) { pending.delete(response.id); complete(response); }
  });
  await waitText('Sign in');
  const unauthorized = await evaluate('window.smartVyapar.getPurchases({})');
  assert.equal(unauthorized.success, false);
  results.push('Unauthenticated purchase IPC denied');
  await signIn('admin1', 'VyaparDemoAdmin!', 'Dashboard');
  await waitText('Distributor Overview');
  const report = await evaluate('window.smartVyapar.distributorReport()');
  assert.equal(report.success, true);
  assert.equal(report.data.activeRetailers, 50);
  assert.ok(report.data.purchases > 0 && report.data.sales > 0 && report.data.collection > 0);
  await screenshot('01-admin-dashboard');
  if (seedOnly) {
    results.push(upgradeFixture ? 'Upgraded an isolated copy of the encrypted demo profile and retained its dashboard records'
      : 'Seeded isolated encrypted demo profile without running transaction scenarios');
    return;
  }
  const userTest = await evaluate(`(async () => {
    const api = window.smartVyapar;
    const username = 'smoke-user';
    const password = 'Demo-Smoke-Password12';
    const created = await api.dmsUsers({action:'create',username,password,role:'ORDER_CREATION'});
    const updated = await api.dmsUsers({action:'update',username,role:'BANKING',isActive:false});
    const disabled = await api.dmsLogin(username,password);
    return {created:created.success, updated:updated.success, denied:!disabled.success};
  })()`);
  assert.deepEqual(userTest, {created:true, updated:true, denied:true});
  results.push('Administrator created and deactivated a user. Deactivated login was denied');
  await button('E-Invoice · Coming Soon');
  await waitText('Online GST E-Invoice Integration');
  results.push('E-Invoice page labels the future integration');
  await evaluate("Array.from(document.querySelectorAll('nav button')).find(button => button.textContent.includes('Purchases')).click()");
  await button('Import Purchase CSV');
  await upload('purchase.csv', 'SupplierCode,SupplierInvoiceNumber,InvoiceDate,ProductCode,UOM,Quantity,PurchaseRate\nSUP-1,SMOKE-P-1,2026-12-07,SKU-1,PCS,2,41');
  await waitText('Import and Post');
  await screenshot('02-purchase-import-preview');
  await button('Import Valid Invoices as Drafts');
  await waitText('1 drafts created');
  await button('Open Draft');
  await waitText('SMOKE-P-1');
  await button('Post');
  await waitText('Cancel Purchase');
  await screenshot('05-posted-purchase');
  results.push('Packaged purchase screen maps, previews, imports and posts a draft');
  const directPost = await evaluate(`(async () => {
    const csv = 'SupplierCode,SupplierInvoiceNumber,InvoiceDate,ProductCode,UOM,Quantity,PurchaseRate,GSTPercent\\nSUP-1,SMOKE-P-2,2026-12-07,SKU-1,PCS,2,41,5';
    const file = await window.smartVyapar.purchaseCsv({csv});
    const mapping = Object.fromEntries(file.data.headers.map(header => [header, header]));
    const request = {csv,mapping,importDrafts:true,postPurchases:true};
    const posted = await window.smartVyapar.purchaseCsv(request);
    const replay = await window.smartVyapar.purchaseCsv(request);
    return {posted:!!posted.data.groups[0].postedId,duplicate:replay.data.groups[0].duplicate};
  })()`);
  assert.deepEqual(directPost, {posted:true,duplicate:true});
  results.push('Administrator imported and posted a purchase in one request. A repeat upload was rejected');
  await button('Sign out');

  await signIn('order01', 'VyaparDemoOrder!', 'Import Sales CSV');
  assert.equal((await evaluate('window.smartVyapar.dmsUsers({action:"list"})')).success, false);
  assert.equal((await evaluate('window.smartVyapar.banking({action:"list"})')).success, false);
  assert.equal((await evaluate('window.smartVyapar.getPurchases({})')).success, false);
  await button('Import Sales CSV');
  await upload('sales.csv', 'ExternalOrderReference,RetailerCode,OrderDate,ProductCode,UOM,Quantity\nSMOKE-S-1,RTL-1,2026-12-07,SKU-1,PCS,1');
  await screenshot('03-sales-import-preview');
  await button('Import Valid Orders as Drafts');
  await waitText('1 drafts created');
  await button('Open Draft');
  await waitText('Order SMOKE-S-1');
  await button('Confirm');
  await waitText('CONFIRMED');
  const denied = await evaluate(`(async () => {
    const list = await window.smartVyapar.salesOrders({action:'list',page:1,search:'SMOKE-S-1',status:''});
    return window.smartVyapar.salesOrders({action:'advance',id:list.data[0].id,status:'INVOICED'});
  })()`);
  assert.equal(denied.success, false);
  results.push('Order user imported and confirmed an order. Main process denied invoicing, purchases and banking');
  await button('Sign out');

  await signIn('banking', 'VyaparDemoBank!', 'Record Manual Payment');
  assert.equal((await evaluate('window.smartVyapar.salesOrders({action:"list",page:1,search:"",status:""})')).success, false);
  await button('Bank Ledger');
  await waitText('DEMO-CASH-1');
  await screenshot('04-banking-ledger');
  const receipt = await evaluate(`(async () => {
    const before = (await window.smartVyapar.banking({action:'list'})).data;
    const invoice = before.invoices[0];
    const account = before.accounts.find(account => account.kind === 'CASH');
    const after = await window.smartVyapar.banking({action:'payment',invoiceId:invoice.id,accountId:account.id,
      mode:'CASH',amount:1,date:new Date().toISOString().slice(0,10),reference:'SMOKE-CASH-1'});
    return {success:after.success,before:invoice.outstandingAmount,
      after:after.data?.invoices.find(item => item.id === invoice.id)?.outstandingAmount};
  })()`);
  assert.equal(receipt.success, true);
  assert.equal(receipt.after, receipt.before - 1);
  results.push('Banking user accesses seeded manual bank ledger and cannot access sales orders');
  results.push('Banking user records and allocates a partial receipt through authenticated IPC');
}

runSmoke().then(async () => {
  fs.writeFileSync(path.join(evidence, 'results.json'), JSON.stringify({ results, userData }, null, 2));
  console.log(`PASS. Evidence: ${evidence}`);
  await send('Browser.close').catch(() => undefined);
}).catch(error => {
  console.error(error);
  console.error(`Evidence and Electron log: ${run}`);
  process.exitCode = 1;
}).finally(() => {
  socket?.close();
  app.kill();
});
