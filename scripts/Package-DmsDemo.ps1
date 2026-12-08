param(
  [switch] $UseInstalledNativeBinaries
)

$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
  if (-not $UseInstalledNativeBinaries) {
    npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw 'Smart Vyapar build failed.' }
  } else {
    npm.cmd run typecheck
    if ($LASTEXITCODE -ne 0) { throw 'TypeScript checks failed.' }
    & '.\node_modules\.bin\vite.cmd' build
    if ($LASTEXITCODE -ne 0) { throw 'Renderer build failed.' }
    npm.cmd run build:electron
    if ($LASTEXITCODE -ne 0) { throw 'Electron build failed.' }
    Set-Content -LiteralPath 'dist/package.json' -Value '{}' -Encoding Ascii
  }
  $manifest = Get-Content -Raw -LiteralPath 'package.json' | ConvertFrom-Json
  $config = $manifest.build
  $config.appId = 'com.smartvyapar.distributor-demo'
  $config.productName = 'Smart Vyapar Distributor Demo'
  $config.directories.output = 'dist-package/distributor-demo'
  $config.nsis | Add-Member -NotePropertyName shortcutName -NotePropertyValue $config.productName
  $config.extraResources += @{ from = 'scripts/dms-demo.profile'; to = 'dms-demo.profile' }
  $config | Add-Member -NotePropertyName artifactName -NotePropertyValue "SmartVyapar-DMS-Demo-$($manifest.version).exe"
  $config | Add-Member -NotePropertyName npmRebuild -NotePropertyValue $false
  $config | Add-Member -NotePropertyName compression -NotePropertyValue 'normal'
  New-Item -ItemType Directory -Path 'dist-test' -Force | Out-Null
  $config | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath 'dist-test/distributor-demo-builder.json' -Encoding Ascii
  & '.\node_modules\.bin\electron-builder.cmd' --win --config dist-test/distributor-demo-builder.json
  if ($LASTEXITCODE -ne 0) { throw 'Distributor demo installer build failed.' }

  $outputDir = (Resolve-Path -LiteralPath $config.directories.output).Path
  $appPath = Join-Path (Join-Path $outputDir 'win-unpacked') "$($config.productName).exe"
  if (-not (Test-Path -LiteralPath $appPath -PathType Leaf)) { throw 'Packaged demo application was not found.' }
  $shortcutPath = Join-Path $outputDir "$($config.productName).lnk"
  $shell = New-Object -ComObject WScript.Shell
  $shortcut = $shell.CreateShortcut($shortcutPath)
  $shortcut.TargetPath = $appPath
  $shortcut.WorkingDirectory = Split-Path -Parent $appPath
  $shortcut.IconLocation = "$appPath,0"
  $shortcut.Description = $config.productName
  $shortcut.Save()
  Write-Output "Demo shortcut created at $shortcutPath"
} finally {
  Pop-Location
}
