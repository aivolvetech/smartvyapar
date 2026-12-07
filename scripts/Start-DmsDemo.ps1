param(
  [string] $Executable = (Join-Path $PSScriptRoot '..\dist-package\distributor-demo\win-unpacked\Smart Vyapar Distributor Demo.exe'),
  [ValidatePattern('^[a-zA-Z0-9_-]{1,48}$')]
  [string] $Profile
)

$ErrorActionPreference = 'Stop'
$app = (Resolve-Path -LiteralPath $Executable).Path
$launchArguments = @('--dms-demo')
if ($Profile) {
  $launchArguments += "--dms-demo-profile=$Profile"
}

$originalNodeMode = $env:ELECTRON_RUN_AS_NODE
$originalTestMode = $env:SMART_VYAPAR_TEST
$originalSmokeMode = $env:SMART_VYAPAR_ELECTRON_SMOKE
try {
  $env:ELECTRON_RUN_AS_NODE = $null
  $env:SMART_VYAPAR_TEST = $null
  $env:SMART_VYAPAR_ELECTRON_SMOKE = $null
  Start-Process -FilePath $app -ArgumentList $launchArguments
} finally {
  $env:ELECTRON_RUN_AS_NODE = $originalNodeMode
  $env:SMART_VYAPAR_TEST = $originalTestMode
  $env:SMART_VYAPAR_ELECTRON_SMOKE = $originalSmokeMode
}
