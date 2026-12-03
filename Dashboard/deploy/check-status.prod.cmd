@echo off
REM ============================================================
REM Production diagnostics: node / port / backend / IIS / log
REM Run as Administrator. Self-locating: uses %~dp0.
REM
REM *** ENCODING WARNING (Windows Server 2012 R2): save as ANSI (not UTF-16) ***
REM ============================================================
setlocal
cd /d "%~dp0"

set "NODE_HOME=D:\nodejs\node-v20.19.0-win-x64"
if not exist "%NODE_HOME%\node.exe" set "NODE_HOME=D:\nodejs"
set "PATH=%NODE_HOME%;%PATH%"

echo.
echo [1/6] Node version
node -v

echo.
echo [2/6] Port 55002 listener
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-NetTCPConnection -LocalPort 55002 -State Listen -ErrorAction SilentlyContinue | Select-Object State,LocalAddress,LocalPort,OwningProcess"

echo.
echo [3/6] Backend direct 127.0.0.1:55002
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:55002/api/session/status' -UseBasicParsing -TimeoutSec 10; Write-Host ('HTTP ' + $r.StatusCode) } catch { Write-Host ('ERR: ' + $_.Exception.Message) }"

echo.
echo [4/6] IIS 55001
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $r = Invoke-WebRequest -Uri 'http://localhost:55001/api/session/status' -UseBasicParsing -TimeoutSec 10; Write-Host ('HTTP ' + $r.StatusCode) } catch { Write-Host ('ERR: ' + $_.Exception.Message) }"

echo.
echo [5/6] IIS app pool aiwhatsappmg (optional)
powershell -NoProfile -ExecutionPolicy Bypass -Command "Import-Module WebAdministration -ErrorAction SilentlyContinue; $p = Get-WebAppPoolState -Name 'aiwhatsappmg' -ErrorAction SilentlyContinue; if ($p) { Write-Host ('POOL=' + $p.Value) } else { Write-Host 'POOL not found' }"

echo.
echo [6/6] node.log tail
powershell -NoProfile -ExecutionPolicy Bypass -Command "if (Test-Path '%~dp0node.log') { Get-Content '%~dp0node.log' -Tail 30 } else { Write-Host 'node.log not found' }"

echo.
pause
