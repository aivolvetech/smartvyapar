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
const fiveRoles = process.argv.includes('--five-roles');
const workspaceSmoke = fiveRoles || process.argv.includes('--custom-workspace');
const seedOnly = process.argv.includes('--seed-only');
const upgradeFixture = process.argv.find(arg => arg.startsWith('--upgrade-fixture='))?.slice('--upgrade-fixture='.length);
if (upgradeFixture) {
  const fixture = path.resolve(upgradeFixture);
  for (const folder of ['data', 'security']) {
    fs.cpSync(path.join(fixture, folder), path.join(userData, folder), { recursive: true, errorOnExist: true });
  }
}

const env = { ...process.env, SMART_VYAPAR_ELECTRON_SMOKE: 'true', SMART_VYAPAR_ELECTRON_SMOKE_USER_DATA: userData };
delete env.ELECTRON_RUN_AS_NODE;
delete env.SMART_VYAPAR_TEST;
function launch() {
  const log = fs.openSync(path.join(run, 'electron.txt'), 'a');
  const child = spawn(executable, ['--remote-debugging-port=0', '--disable-gpu', ...(workspaceSmoke || seedOnly || process.argv.includes('--demo') ? ['--dms-demo'] : [])], {
    cwd: root,
    env,
    stdio: ['ignore', log, log],
    windowsHide: true,
  });
  fs.closeSync(log);
  return child;
}
let app = launch();

const results = [];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function poll(work, message) {
  const end = Date.now() + 45_000;
  while (Date.now() < end) {
    if (app.exitCode !== null) throw new Error(`Electron exited with ${app.exitCode}. See ${run}.`);
    try { if (await work()) return; } catch {}
    await sleep(200);
  }
  const screen=await evaluate('document.body.innerText.slice(0,650)').catch(()=>'');
  throw new Error(message+' '+screen);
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

async function button(label, selector = 'button') {
  await poll(() => evaluate(`(() => {
    const button = Array.from(document.querySelectorAll(${JSON.stringify(selector)})).find(button =>
      button.textContent.trim() === ${JSON.stringify(label)} || button.firstElementChild?.textContent.trim() === ${JSON.stringify(label)});
    if (!button || button.disabled || !button.getClientRects().length) return false;
    button.click();
    return true;
  })()`), `Button not available: ${label}`);
}

async function navigate(group, label) {
  const expanded = await evaluate(`Array.from(document.querySelectorAll('.sv-nav-group-btn')).some(
    button => button.textContent.trim() === ${JSON.stringify(group)} && button.getAttribute('aria-expanded') === 'true')`);
  if (!expanded) await button(group, '.sv-nav-group-btn');
  await button(label, '.sv-nav-child');
}

async function screenshot(name) {
  const layouts = [[1366, 768, 1, '1366x768'], [1920, 1080, 1, '1920x1080']];
  if (workspaceSmoke || ['01-admin-dashboard', '06-sales-invoices'].includes(name)) {
    layouts.push([800, 600, 1, '800x600'], [1093, 614, 1.25, '125pct-emulated']);
  }
  for (const [width, height, deviceScaleFactor, tag] of layouts) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false });
    await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
    const overflow = await evaluate('document.documentElement.scrollWidth > window.innerWidth + 1');
    assert.equal(overflow, false, `Horizontal document overflow: ${name} at ${tag}`);
    const result = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(path.join(evidence, `${name}-${tag}.png`), Buffer.from(result.data, 'base64'));
  }
  await send('Emulation.clearDeviceMetricsOverride');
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
  await waitText(`Map Columns — ${fileName}`);
  await button('Validate & Preview');
  await waitText('Total Records');
}

async function connectRenderer() {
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
    if(response.method==='Page.javascriptDialogOpening' && response.params.type==='confirm' &&
        response.params.message.startsWith('Discard unsaved sales order changes')) {
      void send('Page.handleJavaScriptDialog',{accept:true});
    }
    const complete = pending.get(response.id);
    if (complete) { pending.delete(response.id); complete(response); }
  });
  await send('Page.enable');
  await waitText('Sign in');
}

async function runSmoke() {
  await connectRenderer();
  const unauthorized = await evaluate('window.smartVyapar.getPurchases({})');
  assert.equal(unauthorized.success, false);
  results.push('Unauthenticated purchase IPC denied');
  await signIn('admin1', 'VyaparDemoAdmin!', 'Dashboard');
  await waitText('Business Overview');
  const report = await evaluate('window.smartVyapar.distributorReport()');
  assert.equal(report.success, true);
  assert.equal(report.data.activeRetailers, 50);
  assert.ok(report.data.purchases > 0 && report.data.sales > 0 && report.data.collection > 0);
  await screenshot('01-admin-dashboard');
  if (fiveRoles) {
    await navigate('Settings','Users & Permissions');
    await waitText('Save role permissions');
    const setup=await evaluate(`(async()=>{
      const api=window.smartVyapar;
      const check=r=>{if(!r.success) throw Error(r.error); return r.data};
      const branch=check(await api.getBranchContext()).branches[0].id;
      const original=check(await api.dmsUsers({action:'list'})).find(u=>u.username==='order02');
      if (!original.branchIds.includes(branch)) {
        if (!${Boolean(upgradeFixture)}) throw Error('Fresh order02 lacks branch');
        check(await api.dmsUsers({action:'update',username:'order02',role:original.role,isActive:true,
          profile:original.profile,branchIds:[branch],defaultBranchId:branch}));
      }
      let state=check(await api.standardAccess({action:'review'}));
      const grants={
        COMPANY_OWNER:['dashboard.view','inventory.view','inventory.viewValuation','salesOrders.view','salesOrders.viewAll','salesOrders.modifyAll','salesOrders.confirm','salesOrders.post'],
        COMPANY_ADMIN:['dashboard.view'],
        BRANCH_MANAGER_ADMIN:['dashboard.view','inventory.view','inventory.viewValuation','purchase.view','purchase.create','purchase.import','purchase.post','products.view','products.viewPurchasePrice','outstanding.supplierBalance'],
        BRANCH_SALES_USER:['dashboard.view','salesOrders.view','salesOrders.viewAll','salesOrders.confirm','salesOrders.editDraft'],
        BRANCH_ACCOUNTING_USER:['dashboard.view','accounts.view','outstanding.customerBalance','outstanding.supplierBalance','banking.view','banking.viewCashBalance','banking.post','banking.reverse']
      };
      for(const [target,permissions] of Object.entries(grants)) state=check(await api.standardAccess({action:'save',target,permissions,expectedRevision:state.policy.revision}));
      const assignments=Object.fromEntries(state.accounts.map(a=>[a.userId,a.username==='admin1'?'COMPANY_OWNER':a.administrative?'COMPANY_ADMIN':a.username==='banking'?'BRANCH_ACCOUNTING_USER':'BRANCH_SALES_USER']));
      check(await api.standardAccess({action:'activate',expectedRevision:state.policy.revision,review:state.review,assignments}));
      return branch;
    })()`);
    await signIn('admin1','VyaparDemoAdmin!','Company overview');
    await waitText('Active company users');
    await screenshot('owner');
    const changed=await evaluate(`(async()=>{
      const api=window.smartVyapar;
      const get=async request=>{
        const r=await api.salesOrders(request);
        if(!r.success)throw Error(r.error);
        return r.data;
      };
      const drafts=await get({action:'list',status:'DRAFT',search:'SEED-',page:1});
      const id=drafts[0].id;
      await get({action:'advance',id,status:'CONFIRMED'});
      const invoice=await get({action:'advance',id,status:'INVOICED'});
      const forbidden=await api.salesOrders({action:'advance',id,status:'CONFIRMED'});
      return [invoice.status,forbidden.success];
    })()`);
    assert.deepEqual(changed,['INVOICED',false]);
    results.push('Owner Modify All confirmed and invoiced a seeded draft, invalid transition denied');
    await navigate('Settings','Users & Permissions');
    await waitText('Company modules');
    assert.equal(await evaluate("document.querySelector('[aria-label=\"Permission role\"]').options.length"),5);
    const created=await evaluate(`(async()=>{
      const api=window.smartVyapar;
      for(const [i,roleTemplate] of ['COMPANY_OWNER','COMPANY_ADMIN','BRANCH_ADMIN','SALESPERSON','ACCOUNTANT'].entries()){
        const username='cycle'+i, role=i<2?'ADMIN':i===4?'BANKING':'ORDER_CREATION';
        const request={username,role,branchIds:[${JSON.stringify(setup)}],profile:{roleTemplate,salesOrderVisibility:'COMPANY'}};
        const added=await api.dmsUsers({...request,action:'create',password:'Temporary-Fixture-712!'});
        if(!added.success) return added.error;
        for(const isActive of [true,false]){
          const updated=await api.dmsUsers({...request,action:'update',isActive,profile:{...request.profile,fullName:'Changed '+i}});
          if(!updated.success)return updated.error;
          const user=updated.data.find(u=>u.username===username);
          if(user.isActive!==isActive || user.profile.fullName!=='Changed '+i)return 'Edit failed '+i;
        }
      }
      for(const [i,roleTemplate] of ['BRANCH_ADMIN','SALESPERSON','ACCOUNTANT'].entries()){
        const r=await api.dmsUsers({action:'create',username:'verified'+i,password:'Temporary-Fixture-712!',role:i===2?'BANKING':'ORDER_CREATION',
          branchIds:[${JSON.stringify(setup)}],profile:{roleTemplate,salesOrderVisibility:'COMPANY'}});
        if(!r.success) return r.error;
      }
      return true;
    })()`);
    assert.equal(created,true);
    for(const enable of [true,false]){
      const selector='input[aria-label="salesOrders.create"]';
      const input='document.querySelector('+JSON.stringify(selector)+')';
      await poll(()=>evaluate(input+' && !'+input+'.matches(":disabled")'),'Matrix unavailable');
      assert.equal(await evaluate(input+'.checked'),!enable);
      await evaluate(input+'.click()');
      await button('Save role permissions');
      await signIn('order02','VyaparDemoOrder!','New Order');
      const session=await evaluate('(async()=> (await window.smartVyapar.dmsSession()).data)()');
      assert.equal(session.user.standardRole,'BRANCH_SALES_USER');
      assert.equal(session.effectiveCapabilities.includes('salesOrders.create'),enable);
      assert.equal(await evaluate("Array.from(document.querySelectorAll('button')).some(b=>b.textContent.trim()==='New Order' && !b.disabled)"),enable);
      assert.equal(await evaluate("(async()=> (await window.smartVyapar.dmsUsers({action:'list'})).success)()"),false);
      const order=await evaluate(`(async()=>{
        const api=window.smartVyapar;
        const input={retailerCode:'RTL-1',reference:'ORDER02-'+${enable},orderDate:new Date().toISOString().slice(0,10),
          lines:[{productCode:'SKU-1',quantity:1,uom:'PCS'}]};
        const draft=await api.salesOrders({action:'save',input});
        if(!draft.success)return draft;
        return api.salesOrders({action:'advance',id:draft.data.id,status:'CONFIRMED'});
      })()`);
      assert.equal(order.success,enable,order.error);
      if(enable)assert.equal(order.data.status,'CONFIRMED');
      else assert.match(order.error,/access|permission/i);
      await button('Sign out');
      await signIn('admin1','VyaparDemoAdmin!','Company overview');
      await navigate('Settings','Users & Permissions');
      await waitText('Company modules');
      await button('Reload saved permissions');
      await poll(()=>evaluate(input+' && !'+input+'.matches(":disabled") && '+input+'.checked==='+enable),'Matrix did not persist');
    }
    results.push('order02 migrated, matrix saved and reloaded, New Order enabled then revoked');
    await button('Sign out');
    await signIn('admin2','VyaparDemoAdmin!','Administration overview');
    await waitText('Active company users');
    assert.equal(await evaluate('(async()=> (await window.smartVyapar.distributorReport()).success)()'),false);
    await screenshot('admin');
    for(const [i,heading] of ['Branch operations','Sales overview','Accounts overview'].entries()){
      await button('Sign out');
      await signIn('verified'+i,'Temporary-Fixture-712!','Change your temporary password');
      await evaluate(`(() => {
        document.getElementById('current-password').value='Temporary-Fixture-712!';
        document.getElementById('new-password').value='Permanent-Fixture-845!';
        document.getElementById('confirm-password').value='Permanent-Fixture-845!';
      })()`);
      await button('Change password');
      await waitText(heading);
      await waitText(['Low stock items','Sales orders','Receivables'][i]);
      const facts=await evaluate('(async()=> (await window.smartVyapar.standardDashboard()).data)()');
      assert.equal('receivable' in facts,i===2);
      assert.equal('lowStock' in facts,i===0);
      assert.equal('orders' in facts,i===1);
      assert.equal(await evaluate('(async()=> (await window.smartVyapar.dmsUsers({action:"list"})).success)()'),false);
      if(i===0){
        const purchase=await evaluate(`(async()=>{
          const api=window.smartVyapar;
          const csv='SupplierCode,SupplierInvoiceNumber,InvoiceDate,ProductCode,UOM,Quantity,PurchaseRate,GSTPercent\\nSUP-1,RBAC-MGR-1,2026-12-07,SKU-1,PCS,2,41,5';
          const file=await api.purchaseCsv({csv});
          if(!file.success) throw Error(file.error);
          const mapping=Object.fromEntries(file.data.headers.map(h=>[h,h]));
          const request={csv,mapping,importDrafts:true,postPurchases:true};
          const post=await api.purchaseCsv(request);
          const replay=await api.purchaseCsv(request);
          return [!!post.data.groups[0].postedId,replay.data.groups[0].duplicate];
        })()`);
        assert.deepEqual(purchase,[true,true]);
        results.push('Manager imported and submitted purchase, duplicate rejected');
      }
      if(i===1){
        const denied=await evaluate(`(async()=>{
          const api=window.smartVyapar;
          const drafts=await api.salesOrders({action:'list',status:'DRAFT',search:'SEED-',page:1});
          const id=drafts.data[0].id;
          const attempt=await api.salesOrders({action:'advance',id,status:'CONFIRMED'});
          return [attempt.success,(await api.salesOrders({action:'get',id})).data.status];
        })()`);
        assert.deepEqual(denied,[false,'DRAFT']);
        results.push('Sales View All read another draft, missing Modify All blocked confirmation');
      }
      if(i===2){
        const reversal=await evaluate(`(async()=>{
          const bank=async request=>{
            const result=await window.smartVyapar.banking(request);
            if(!result.success)throw Error(result.error);
            return result.data;
          };
          const before=await bank({action:'list'});
          const invoice=before.invoices.find(item=>item.outstandingAmount>1);
          const account=before.accounts.find(a=>a.kind==='CASH');
          const paid=await bank({action:'payment',invoiceId:invoice.id,accountId:account.id,mode:'CASH',
            amount:1,date:new Date().toISOString().slice(0,10),reference:'ROLE-REVERSAL-1'});
          const receipt=paid.movements.find(m=>m.reference==='ROLE-REVERSAL-1');
          const reversed=await bank({action:'reverse',id:receipt.id,reason:'Isolated regression'});
          const outstanding=data=>data.invoices.find(item=>item.id===invoice.id).outstandingAmount;
          return [outstanding(before),outstanding(paid),outstanding(reversed)];
        })()`);
        assert.equal(Math.round((reversal[0]-reversal[1])*100),100);
        assert.equal(reversal[0],reversal[2]);
        results.push('Branch Accounting receipt and reversal restored outstanding');
      }
      await screenshot('branch-'+i);
    }
    const closed = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Packaged app did not exit')), 30000);
      app.once('exit', () => { clearTimeout(timeout); resolve(); });
    });
    await send('Browser.close').catch(() => undefined);
    await closed;
    socket.close();
    app=launch();
    await connectRenderer();
    await signIn('verified1','Permanent-Fixture-845!','Sales overview');
    await waitText('Sales orders');
    results.push('Five dashboards, matrix, password changes, IPC denials, four viewport sizes and restart');
    return;
  }
  if (workspaceSmoke) {
    const roles = [
      ['Billing','SALESPERSON',['salesOrders.view','customers.view','products.view'],'Sales Orders'],
      ['Warehouse','INVENTORY',['stockTransfers.view','inventory.view','inventory.viewValuation'],'Inventory'],
      ['Finance','BANKING',['banking.view','banking.viewCashBalance','accounts.view','outstanding.customerBalance'],'Banking'],
      ['Overview only','READ_ONLY',['dashboard.view'],'Dashboard'],
      ['No modules','READ_ONLY',[],'No Access Assigned'],
      ['Purchasing','PURCHASE',['purchase.view','outstanding.supplierBalance','products.viewPurchasePrice','suppliers.view','products.view','salesOrders.view'],'Purchase'],
    ];
    const fixture = await evaluate(`(async () => {
      const api = window.smartVyapar;
      const branch = (await api.getBranchContext()).data.branches[0].id;
      for (const [i, [name,templateId,permissions]] of ${JSON.stringify(roles)}.entries()) {
        const baseRole = templateId === 'BANKING' ? 'BANKING' : 'ORDER_CREATION';
        const saved = await api.dmsCustomRoles({action:'save', name, templateId, baseRole, permissions, isActive:true});
        if (!saved.success) return saved.error;
        const created = await api.dmsUsers({action:'create', username:'role'+i, password:'Temporary-Fixture-712!',
          role:baseRole, profile:{roleTemplate:templateId,...(baseRole==='BANKING'?{salesOrderVisibility:'COMPANY'}:{})}, customRoleId:saved.data.find(r=>r.name===name).id,
          branchIds:[branch], defaultBranchId:branch});
        if (!created.success) return created.error;
      }
      return true;
    })()`);
    assert.equal(fixture,true);
    for (const [i,[name,,,target]] of roles.entries()) {
      await button('Sign out');
      await signIn('role'+i, 'Temporary-Fixture-712!', 'Change your temporary password');
      assert.equal(await evaluate('(async()=> (await window.smartVyapar.getBranchContext()).success)()'),false);
      await evaluate(`(() => {
        document.getElementById('current-password').value='Temporary-Fixture-712!';
        document.getElementById('new-password').value='Permanent-Fixture-845!';
        document.getElementById('confirm-password').value='Permanent-Fixture-845!';
      })()`);
      await button('Change password');
      await waitText(name);
      await waitText(target);
      const denied = await evaluate(`(async()=>{
        const api=window.smartVyapar;
        return (await Promise.all([api.dmsUsers({action:'list'}),api.distributorReport(),
          api.stockTransfer({action:'confirm',id:'missing',version:1}),api.salesOrders({action:'advance',id:'missing',status:'CONFIRMED'})]))
          .every(r=>!r.success && !r.data);
      })()`);
      assert(denied);
      if (i===0) await waitText('Masters');
      if (i===1) {
        await navigate('Inventory','Stock Transfer');
        await waitText('Stock Transfer Register');
        assert(await evaluate('(async()=> (await window.smartVyapar.stockTransfer({action:"locations"})).success)()'));
      }
      if (i===2) {
        await waitText('Accounts');
        assert(await evaluate('(async()=> (await window.smartVyapar.banking({action:"list"})).success)()'));
      }
      if (i===3) assert(!await evaluate("document.body.innerText.includes('Business Overview')"));
      if (i===5) {
        await waitText('Sales');
        assert(!await evaluate("Array.from(document.querySelectorAll('button')).some(b=>b.textContent.trim()==='Export')"));
      }
      await sleep(450);
      await screenshot('role-'+i);
      if (i === 0) {
        await navigate('Masters', 'Products');
        await waitText('Products');
        await sleep(500);
        assert(!await evaluate("Array.from(document.querySelectorAll('button')).some(b=>b.textContent.trim()==='New Product')"));
        await screenshot('billing-products');
      }
      if (i === 2) {
        await navigate('Accounts', 'Customer Outstanding');
        await waitText('Customer Outstanding');
        await sleep(500);
        assert(!await evaluate("document.body.innerText.includes('Supplier Outstanding')"));
        await screenshot('finance-outstanding');
      }
      results.push(name+' workspace and IPC denials');
    }
    const closed = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Packaged app did not exit')), 30000);
      app.once('exit', () => { clearTimeout(timeout); resolve(); });
    });
    await send('Browser.close').catch(() => undefined);
    await closed;
    socket.close();
    app = launch();
    await connectRenderer();
    await signIn('role0', 'Permanent-Fixture-845!', 'Billing');
    await waitText('Sales Orders');
    await waitText('Masters');
    assert.equal(await evaluate('(async()=> (await window.smartVyapar.dmsUsers({action:"list"})).success)()'), false);
    results.push('Restart retained role, changed password and restricted access');
    return;
  }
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
  await navigate('Sales', 'E-Invoice');
  await waitText('Coming Soon');
  results.push('E-Invoice page labels the future integration');
  await navigate('Sales', 'Sales Invoices');
  await poll(() => evaluate("Boolean(document.querySelector('tbody .sv-doc-link'))"), 'Posted invoices did not render');
  await screenshot('06-sales-invoices');
  await evaluate("document.querySelector('tbody .sv-doc-link').click()");
  await waitText('Invoice Details');
  await screenshot('07-invoice-details');
  await navigate('Sales', 'Sales Invoices');
  const accountCheck = await evaluate(`(async () => {
    const result = await window.smartVyapar.accounts({party:'supplier'});
    const party = result.data.balances.find(row => row.balance > 0);
    const detail = await window.smartVyapar.accounts({party:'supplier',partyId:party.id});
    return { balance:party.balance, latest:detail.data.entries[0].runningBalance };
  })()`);
  assert.equal(accountCheck.latest, accountCheck.balance);
  results.push('Supplier ledger running balance reconciles with outstanding');
  for (const [kind, page] of [['CREDIT', 'Credit Notes'], ['DEBIT', 'Debit Notes']]) {
    const posted = await evaluate(`(async () => {
      const api = window.smartVyapar;
      const accounts = await api.accounts({party:'customer'});
      const customer = accounts.data.balances.find(row => row.balance > 0);
      const kind = ${JSON.stringify(kind)};
      const drafted = await api.commercialNotes({action:'draft',kind,customerId:customer.id,amountPaise:2500,reason:'Smoke commercial adjustment'});
      const result = await api.commercialNotes({action:'post',kind,id:drafted.data[0].id});
      return result.data[0].number;
    })()`);
    assert.ok(posted);
    await navigate('Accounts', page);
    await waitText(posted);
    await screenshot(kind === 'CREDIT' ? '11-credit-notes' : '12-debit-notes');
  }
  results.push('Commercial credit and debit notes post to the ledger and render with numbered documents');
  await navigate('Inventory', 'Stock Summary');
  await button('Stock List');
  await waitText('SKU-1');
  await screenshot('13-stock-summary');
  await button('Adjust In');
  await screenshot('14-add-stock-adjustment');
  await button('Adjust Out');
  await screenshot('15-stock-adjustment-out');
  // The distributor navigation deliberately excludes the POS route.
  assert.equal(await evaluate("Array.from(document.querySelectorAll('.sv-nav-child')).some(b=>b.textContent.trim()==='POS Billing')"),false);
  results.push('Distributor sidebar excludes POS Billing');
  await navigate('Settings', 'Users & Permissions');
  await waitText('New User');
  await screenshot('17-users-permissions');
  await navigate('Purchase', 'All Purchases');
  await waitText('Monthly Purchase Summary');
  const month = new Date().toLocaleString('en-IN',{month:'long'});
  await poll(()=>evaluate(`(()=>{const b=document.querySelector('[aria-label="Open ${month}"]'); if(!b)return false; b.click(); return true;})()`),'Purchase month unavailable');
  await waitText('SEED-');
  await screenshot('18-purchase-list');
  await button('New Purchase');
  await screenshot('19-new-purchase');
  await button('Back to Purchases');
  await button('Import CSV');
  await upload('purchase.csv', 'SupplierCode,SupplierInvoiceNumber,InvoiceDate,ProductCode,UOM,Quantity,PurchaseRate\nSUP-1,SMOKE-P-1,2026-12-07,SKU-1,PCS,2,41');
  await waitText('Import and Submit');
  await screenshot('02-purchase-import-preview');
  await button('Import Valid Invoices as Drafts');
  await waitText('1 drafts created');
  await button('Open Draft');
  await waitText('SMOKE-P-1');
  await button('Submit Purchase');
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

  await signIn('order01', 'VyaparDemoOrder!', 'Sales Orders');
  await screenshot('08-sales-orders');
  await button('New Order');
  await waitText('Save Draft');
  await screenshot('20-new-order');
  assert.equal((await evaluate('window.smartVyapar.accounts({party:"customer"})')).success, false);
  assert.equal((await evaluate('window.smartVyapar.commercialNotes({action:"list",kind:"CREDIT"})')).success, false);
  assert.equal((await evaluate('window.smartVyapar.dmsUsers({action:"list"})')).success, false);
  assert.equal((await evaluate('window.smartVyapar.banking({action:"list"})')).success, false);
  assert.equal((await evaluate('window.smartVyapar.getPurchases({})')).success, false);
  await button('Back to Orders');
  await button('Import CSV');
  await upload('sales.csv', 'ExternalOrderReference,RetailerCode,OrderDate,ProductCode,UOM,Quantity\nSMOKE-S-1,RTL-1,2026-12-07,SKU-1,PCS,1');
  await screenshot('03-sales-import-preview');
  await button('Import Valid Orders as Drafts');
  await waitText('1 drafts created');
  await button('Open Draft');
  await waitText('Sales Order SMOKE-S-1');
  const confirmed = await evaluate(`(async () => {
    const api = window.smartVyapar;
    const list = await api.salesOrders({action:'list',page:1,search:'SMOKE-S-1',status:''});
    return api.salesOrders({action:'advance',id:list.data[0].id,status:'CONFIRMED'});
  })()`);
  assert.equal(confirmed.success, true);
  assert.equal(confirmed.data.status, 'CONFIRMED');
  const denied = await evaluate(`(async () => {
    const list = await window.smartVyapar.salesOrders({action:'list',page:1,search:'SMOKE-S-1',status:''});
    return window.smartVyapar.salesOrders({action:'advance',id:list.data[0].id,status:'INVOICED'});
  })()`);
  assert.equal(denied.success, false);
  results.push('Order user imported and confirmed an order. Main process denied invoicing, purchases and banking');
  await button('Sign out');

  await signIn('banking', 'VyaparDemoBank!', 'Record Manual Payment');
  await screenshot('21-receive-payment');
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
  await button('Accounts');
  await poll(()=>evaluate("!!document.querySelector('table tbody td button')"),'Account balances unavailable');
  assert.equal(await evaluate("document.body.innerText.includes('Export Outstanding')"),false);
  await screenshot('09-customer-outstanding');
  await evaluate("document.querySelector('table tbody td button').click()");
  await waitText('Debits increase customer outstanding.');
  await screenshot('22-customer-ledger');
  await button('Supplier Accounts');
  await poll(()=>evaluate("!!document.querySelector('table tbody td button')"),'Account balances unavailable');
  assert.equal(await evaluate("document.body.innerText.includes('Export Outstanding')"),false);
  await screenshot('10-supplier-outstanding');
  await evaluate("document.querySelector('table tbody td button').click()");
  await waitText('Credits increase supplier outstanding.');
  await screenshot('23-supplier-ledger');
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
