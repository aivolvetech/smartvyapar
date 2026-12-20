$ErrorActionPreference='Stop'
$env:SMART_VYAPAR_TEST='true'
$root=(Get-Location).Path
$dir=Join-Path $env:TEMP ("sv-business-"+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path "$dir\prisma" | Out-Null
Copy-Item -Recurse -LiteralPath prisma\migrations -Destination "$dir\prisma\migrations"
Write-Output $dir
$env:ELECTRON_RUN_AS_NODE='1'
$env:TS_NODE_PROJECT="$root\tsconfig.electron.json"
$env:TS_NODE_COMPILER_OPTIONS='{"module":"CommonJS","moduleResolution":"Node"}'
$env:TS_NODE_TRANSPILE_ONLY='true'
$failed=@()
foreach ($test in @('customer-foundation-integration','product-integration','sales-draft-integration','inventory-integration','supplier-purchase-integration','import-integration','phase64-pos-price-integration','phase65-sales-posting','phase66-sales-history','phase66-sales-lifecycle','phase661-multi-uom','phase662-data-export-import','sales-order-weight-discount','quick-sales-csv','custom-workspace','permission-matrix','dms-p0-foundation','multi-branch-dms','stock-transfer-e2e','stock-location-management','branch-inventory','purchase-branch-ownership','purchase-branch-scope','sales-branch-ownership')) {
 $log=Join-Path $dir "$test.log"
 $p=Start-Process -FilePath '.\node_modules\electron\dist\electron.exe' -WorkingDirectory $dir -ArgumentList "-r `"$root\node_modules\ts-node\register\transpile-only.js`" `"$root\scripts\test-$test.ts`"" -NoNewWindow -Wait -PassThru -RedirectStandardOutput $log -RedirectStandardError "$log.err"
 if ($p.ExitCode -ne 0) {
  Write-Output "FAILED $test (exit $($p.ExitCode))"
  Get-Content -LiteralPath $log, "$log.err" -Tail 25 -ErrorAction SilentlyContinue
  $failed+=$test
  continue
 }
 Write-Output "PASS $test"
}
if($failed.Count){throw ($failed -join ",")}
