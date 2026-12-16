import assert from 'node:assert/strict';
import {parseCenterScope,EXPORT_GROUPS} from '../shared/models/export-center';
assert.deepEqual(parseCenterScope('CENTER:XLSX:SALES,FINANCE'),{kind:'center',format:'XLSX',groups:['SALES','FINANCE']});
assert.equal(parseCenterScope('CENTER:JSON:'+EXPORT_GROUPS.map(x=>x[0]).join(','))?.kind,'center');
assert.deepEqual(parseCenterScope('GST:2026-11'),{kind:'gst',format:'XLSX',month:'2026-11'});
for(const value of ['CENTER:XLSX:DmsUser','CENTER:XLSX:','CENTER:XLSX:SALES,SALES','CENTER:CSV:SALES','GST:2026-13','GST:2026-00','GST:2026-01;DROP TABLE'])assert.throws(()=>parseCenterScope(value));
assert.equal(parseCenterScope('FULL'),null);
console.log('PASS: export request allowlist and GST period validation.');
