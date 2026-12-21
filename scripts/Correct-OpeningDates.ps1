param(
  [Parameter(Mandatory)][ValidateSet('Demo','Regular')][string]$ProfileType,
  [string]$OldDate='2041-09-12',
  [Parameter(Mandatory)][string]$NewDate
)
$ErrorActionPreference='Stop'
$old=[datetime]::ParseExact($OldDate,'yyyy-MM-dd',$null)
$new=[datetime]::ParseExact($NewDate,'yyyy-MM-dd',$null)
if($old -le [datetime]::Today -or $new -gt [datetime]::Today){throw 'Old date must be future and new date must be today or earlier.'}
if($env:VITE_DEV_SERVER_URL -or $env:SMART_VYAPAR_ELECTRON_SMOKE -or $env:SMART_VYAPAR_TEST -or $env:ELECTRON_RUN_AS_NODE){throw 'Use a fresh PowerShell terminal outside test mode.'}
Push-Location (Split-Path $PSScriptRoot)
$jobDir=Join-Path $env:TEMP ('sv-dates-'+[guid]::NewGuid())
function Invoke-OpeningRequest([string]$Action){
  Set-Content "$jobDir\pending" $Action -Encoding ASCII
  Move-Item "$jobDir\pending" "$jobDir\request"
  $deadline=(Get-Date).AddMinutes(3)
  while(!(Test-Path "$jobDir\result")){
    Start-Sleep -Milliseconds 350
    if($proc.HasExited -or (Get-Date) -gt $deadline){throw 'App exited or timeout. Verify stock before retrying.'}
  }
  $reply=Get-Content "$jobDir\result" -Raw -Encoding UTF8 | ConvertFrom-Json
  Remove-Item "$jobDir\result"
  if($reply.error){throw $reply.error}
  return $reply
}
try {
  if(!(Test-Path 'dist\index.html') -or !(Test-Path 'dist-electron\main.js')){throw 'Build renderer and Electron first.'}
  New-Item -ItemType Directory -Path $jobDir | Out-Null
  @{oldDay=$OldDate;newDay=$NewDate}|ConvertTo-Json|Set-Content "$jobDir\job.json" -Encoding UTF8
  $env:SV_DATE_JOB=$jobDir
  $arguments=@('opening-dates-terminal.cjs')
  if($ProfileType -eq 'Demo'){$arguments+='--dms-demo'}
  $proc=Start-Process '.\node_modules\electron\dist\electron.exe' -ArgumentList $arguments -PassThru
  Read-Host 'Sign in as company admin, check company, select branch and warehouse, then press Enter here' | Out-Null
  $preview=Invoke-OpeningRequest preview
  $count=@($preview.rows).Count
  Write-Host "$ProfileType | $($preview.company) | $($preview.branch) | $($preview.warehouse) | $count rows | $OldDate -> $NewDate"
  if(!$count){return}
  $preview.rows|Format-Table code,name,quantity,occurredAt -AutoSize|Out-Host
  if((Read-Host 'Check backup and company. Commits in batches of 500. Type UPDATE to proceed') -cne 'UPDATE'){return}
  $result=Invoke-OpeningRequest update
  Write-Host "Updated $($result.updated). Remaining eligible entries $($result.remaining). Refresh stock."
} finally {
  Remove-Item Env:SV_DATE_JOB -ErrorAction SilentlyContinue
  if(Test-Path $jobDir){Remove-Item -LiteralPath $jobDir -Recurse -Force}
  Pop-Location
}
