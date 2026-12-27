#requires -Version 7.0
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-Location -LiteralPath $PSScriptRoot
$cache = Join-Path $PSScriptRoot '.cache'
$env:TEMP = $env:TMP = Join-Path $cache 'tmp'
$null = New-Item -ItemType Directory -Force -Path $env:TEMP
$env:npm_config_cache = Join-Path $cache 'npm'
$env:electron_config_cache = $env:ELECTRON_CACHE = Join-Path $cache 'electron'
$env:ELECTRON_BUILDER_CACHE = Join-Path $cache 'builder'
$env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'
$env:npm_config_script_shell = (Get-Command pwsh).Source
$env:npm_config_update_notifier = 'false'

npm ci --ignore-scripts --no-audit --no-fund
node .\node_modules\electron\install.js
npm run dist:win -- --publish never
Get-FileHash -LiteralPath '.\dist\NC-Studio-0.7.0-win-x64-setup.exe' -Algorithm SHA256
