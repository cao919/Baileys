# ============================================================
#  One-shot production setup for aiwhatsappmg (Server 2012 R2)
#  Run from an ELEVATED PowerShell, from the deploy folder.
#  Usage:  powershell -ExecutionPolicy Bypass -File setup-prod.ps1
#  Keep this file ASCII-only. In Notepad on Server 2012 R2,
#  save as ANSI (not UTF-16) or PowerShell cannot read it.
# ============================================================
$ErrorActionPreference = 'Stop'

# keep the console window open on normal finish or on an abort
function Pause-Here {
    Write-Host ''
    Read-Host -Prompt 'Press Enter to exit'
}

# ============================================================
#  EDIT THESE BEFORE DEPLOYING (values from the main system)
#  Leave both empty to verify scan+send only (no main-system callback).
#  Fill BOTH to enable callback to {baseUrl}/api/whatsapp/ingest.
# ============================================================
$ingestUrlProd    = ''   # prod callback base URL, e.g. https://quantaraint.com/
$ingestSecretProd = ''   # prod HMAC shared secret (must match the main system)

# self-locating: this script must sit next to dist\, .next\ and package.json
$deployRoot = $PSScriptRoot
Write-Host "Deploy root: $deployRoot"

# locate Node: prefer the versioned folder, fall back to the plain install
$nodeHome = 'D:\nodejs\node-v20.19.0-win-x64'
if (-not (Test-Path "$nodeHome\node.exe")) { $nodeHome = 'D:\nodejs' }
if (-not (Test-Path "$nodeHome\node.exe")) { Write-Host 'node.exe NOT FOUND'; Pause-Here; exit 1 }

# 1) permanent env + current session
Write-Host '[1/6] configure system env'
[Environment]::SetEnvironmentVariable('NODE_SKIP_PLATFORM_CHECK','1','Machine')
$cur = [Environment]::GetEnvironmentVariable('Path','Machine')
$parts = @($cur -split ';' | Where-Object { $_ -ne '' })
if ($parts -notcontains $nodeHome) {
  [Environment]::SetEnvironmentVariable('Path', (@($parts) + $nodeHome) -join ';', 'Machine')
}
$env:NODE_SKIP_PLATFORM_CHECK = '1'
$env:Path = "$nodeHome;$env:Path"

# 2) rewrite start-node.cmd (production, no proxy, self-locating)
Write-Host '[2/6] rewrite start-node.cmd'
$startCmd = @"
@echo off
set "NODE_HOME=D:\nodejs\node-v20.19.0-win-x64"
if not exist "%NODE_HOME%\node.exe" set "NODE_HOME=D:\nodejs"
set "NODE_SKIP_PLATFORM_CHECK=1"
set "PATH=%NODE_HOME%;%PATH%"
set "COZE_PROJECT_ENV=PROD"
set "PORT=55002"

REM ---- no proxy on the Singapore server (direct web.whatsapp.com access) ----
set "WA_PROXY_URL="
set "HTTP_PROXY="
set "HTTPS_PROXY="
set "ALL_PROXY="

REM ---- main-system ingest (empty prod URL or secret disables callback) ----
set "WA_ENV=prod"
set "WA_INGEST_URLS={"dev":"http://localhost:5300","staging":"https://markingtest.quantaraint.com","prod":"$ingestUrlProd"}"
set "WA_INGEST_SECRETS={"dev":"change-me-dev","staging":"change-me-staging","prod":"$ingestSecretProd"}"

cd /d "%~dp0"
node dist\server.js >> "%~dp0node.log" 2>&1
"@
[IO.File]::WriteAllText((Join-Path $deployRoot 'start-node.cmd'), $startCmd, (New-Object System.Text.ASCIIEncoding))
if ($ingestUrlProd -eq '' -or $ingestSecretProd -eq '') {
  Write-Host '  INFO: prod ingest is DISABLED (empty URL or secret)'
} else {
  Write-Host "  INFO: prod ingest -> $ingestUrlProd"
}

# 3) install runtime deps (skip dev/scripts; may take a few minutes)
Write-Host '[3/6] install dependencies'
Set-Location $deployRoot
if (-not (Test-Path 'package.json')) { Write-Host 'package.json NOT FOUND'; Pause-Here; exit 1 }
npm config set registry https://registry.npmmirror.com
npm install --omit=dev --ignore-scripts --registry=https://registry.npmmirror.com
if ($LASTEXITCODE -ne 0) { Write-Host 'npm install FAILED'; Pause-Here; exit 1 }

# next.config.ts is loaded at runtime and needs typescript. It is a devDependency,
# so --omit=dev skips it. Install it separately WITHOUT --omit=dev.
npm install --no-save --ignore-scripts --registry=https://registry.npmmirror.com typescript
if ($LASTEXITCODE -ne 0) { Write-Host 'typescript install FAILED'; Pause-Here; exit 1 }
# Fallback: Next auto-installs missing deps via pnpm (packageManager in package.json).
npm install -g pnpm@9 --registry=https://registry.npmmirror.com
if ($LASTEXITCODE -ne 0) { Write-Host 'WARN: pnpm global install failed' }

# 4) rebuild baileys junction (Next output-tracing link points at the build machine)
Write-Host '[4/6] rebuild baileys junction'
$target = Join-Path $deployRoot 'node_modules\baileys'
$knownLink = Join-Path $deployRoot '.next\node_modules\baileys-2e7e8e8eff65846f'
$link = $null
if (Test-Path -LiteralPath $knownLink) {
  $link = $knownLink
} else {
  $nextModules = Join-Path $deployRoot '.next\node_modules'
  if (Test-Path -LiteralPath $nextModules) {
    $candidates = @(Get-ChildItem -LiteralPath $nextModules -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -like 'baileys-*' })
    if ($candidates.Count -gt 0) { $link = $candidates[0].FullName }
  }
}
if (-not $link) {
  Write-Host 'WARN: no baileys link found under .next\node_modules'
} else {
  New-Item -ItemType Directory -Force -Path (Split-Path $link) | Out-Null
  if (Test-Path -LiteralPath $link) {
    $item = Get-Item -LiteralPath $link -Force
    if ($item.LinkType) { cmd /c rmdir "$link" | Out-Null }
    else { Rename-Item -LiteralPath $link -NewName ("baileys-old-" + [guid]::NewGuid().ToString('N')) }
  }
  if (Test-Path -LiteralPath $target) {
    New-Item -ItemType Junction -Path $link -Target $target | Out-Null
    Write-Host "JUNCTION_OK -> $target"
  } else {
    Write-Host 'WARN: baileys target missing (npm install may have failed)'
  }
}

# 5) restart node (kill listener on 55002 via netstat)
Write-Host '[5/6] restart node'
$pids = @()
foreach ($line in (netstat -ano | Select-String ':55002' | Select-String 'LISTENING')) {
  $p = ($line.ToString().Trim() -split '\s+')[-1]
  if ($p -match '^\d+$') { $pids += $p }
}
foreach ($p in ($pids | Select-Object -Unique)) { Stop-Process -Id $p -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 2
Start-Process -FilePath (Join-Path $deployRoot 'start-node.cmd') -WindowStyle Hidden
Start-Sleep -Seconds 12

# 6) verify
Write-Host '[6/6] verify'
$ok = $false
try {
  $r = Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:55002/api/session/status' -TimeoutSec 20
  Write-Host ("STATUS " + $r.StatusCode)
  Write-Host $r.Content
  $ok = ($r.StatusCode -eq 200)
} catch {
  Write-Host ("ERR " + $_.Exception.Message)
}
if ($ok) { Write-Host 'VERIFY OK' } else { Write-Host 'VERIFY FAILED - check node.log below' }
Get-Content (Join-Path $deployRoot 'node.log') -Tail 40 -ErrorAction SilentlyContinue

Pause-Here
