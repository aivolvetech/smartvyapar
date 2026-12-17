const { spawnSync } = require('node:child_process');
const path = require('node:path');
const electron = require('electron');
const root = path.resolve(__dirname, '..');
const register = require.resolve('ts-node/register');
const options = JSON.stringify({ module: 'CommonJS', moduleResolution: 'Node',
  esModuleInterop: true, allowSyntheticDefaultImports: true });
const tests = [
  ['test-order-fulfillment-migration', true],
  ['test-order-fulfillment', false],
  ['test-export-center-request', false],
  ['test-standard-role-migration', false],
  ['test-role-access-template', false],
  ['test-standard-role-policy', true],
  ['test-standard-role-cutover', false],
  ['test-owner-account-authorization', false],
  ['test-standard-role-session-identity', false],
  ['test-standard-role-assignment-migration', true],
  ['test-company-policy-session-invalidation', false],
  ['test-standard-role-assignment-lifecycle', true],
  ['test-standard-operational-authorization', false],
  ['test-live-access', true],
  ['test-migration-role-options', false],
  ['test-demo-owner-recovery', false],
];
let passed = 0;
for (const [name, native] of tests) {
  console.log('\nRunning ' + name + ' (' + (native ? 'Electron Node runtime' : 'Node') + ')');
  const env = { ...process.env, TS_NODE_COMPILER_OPTIONS: options, SMART_VYAPAR_TEST: 'true' };
  delete env.ELECTRON_RUN_AS_NODE;
  if (name === 'test-live-access') env.TS_NODE_PROJECT = path.join(root, 'tsconfig.electron.json');
  if (native) env.ELECTRON_RUN_AS_NODE = '1';
  const result = spawnSync(native ? electron : process.execPath,
    ['-r', register, path.join(__dirname, name + '.ts')], { cwd: root, env, stdio: 'inherit' });
  if (result.status === 0 && !result.error) {
    passed++;
    console.log('PASS: ' + name);
  } else {
    console.error('FAIL: ' + name, result.error || result.signal || 'exit ' + result.status);
  }
}
console.log('\nRBAC test summary: ' + passed + '/' + tests.length + ' passed');
process.exitCode = passed === tests.length ? 0 : 1;
