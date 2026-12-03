@echo off
REM ============================================================
REM Production restart: kill the listener on 55002, then start
REM start-node.cmd in the same folder. Run as Administrator.
REM Self-locating: uses %~dp0.
REM
REM *** ENCODING WARNING (Windows Server 2012 R2): save as ANSI (not UTF-16) ***
REM ============================================================
setlocal
cd /d "%~dp0"

echo.
echo [1/4] stop listener on 55002
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ids = @(); foreach ($line in (netstat -ano | Select-String ':55002' | Select-String 'LISTENING')) { $p = ($line.ToString().Trim() -split '\s+')[-1]; if ($p -match '^\d+$') { $ids += $p } }; foreach ($p in ($ids | Select-Object -Unique)) { Stop-Process -Id $p -Force -ErrorAction SilentlyContinue; Write-Host ('  killed PID ' + $p) }; if ($ids.Count -eq 0) { Write-Host '  no listener found' }"
timeout /t 2 /nobreak >nul

echo.
echo [2/4] start-node.cmd
if not exist "%~dp0start-node.cmd" (
  echo   start-node.cmd NOT FOUND - run setup-prod.ps1 first.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '%~dp0start-node.cmd' -WindowStyle Hidden; Write-Host '  started'"
timeout /t 12 /nobreak >nul

echo.
echo [3/4] backend 127.0.0.1:55002
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:55002/api/session/status' -UseBasicParsing -TimeoutSec 20; Write-Host ('  HTTP ' + $r.StatusCode) } catch { Write-Host ('  ERR: ' + $_.Exception.Message) }"

echo.
echo [4/4] node.log tail
powershell -NoProfile -ExecutionPolicy Bypass -Command "if (Test-Path '%~dp0node.log') { Get-Content '%~dp0node.log' -Tail 25 } else { Write-Host '  node.log not found' }"

echo.
pause
