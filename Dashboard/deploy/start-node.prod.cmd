@echo off
REM ============================================================
REM Production start script (IIS site aiwhatsappmg, Node port 55002)
REM Self-locating: uses %~dp0 (the folder this .cmd lives in).
REM Put it next to dist\, .next\ and node_modules\ on the server.
REM
REM This is the manual/interactive template (shows the log and pauses).
REM setup-prod.ps1 generates start-node.cmd (no pause) for background use.
REM
REM EDIT THE TWO ingest VALUES BELOW before enabling main-system callback.
REM Leave both empty to verify scan+send only (callback disabled).
REM
REM *** ENCODING WARNING (Windows Server 2012 R2) ***
REM   Notepad saves as UTF-16LE by default, which cmd.exe CANNOT read.
REM   Use "Save As" and set "Encoding: ANSI" (NOT Unicode/UTF-16).
REM ============================================================
setlocal
set "NODE_HOME=D:\nodejs\node-v20.19.0-win-x64"
if not exist "%NODE_HOME%\node.exe" set "NODE_HOME=D:\nodejs"
if not exist "%NODE_HOME%\node.exe" (
  echo node.exe NOT FOUND in %NODE_HOME%
  pause
  exit /b 1
)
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
set "WA_INGEST_URLS={"dev":"http://localhost:5300","staging":"https://markingtest.quantaraint.com","prod":""}"
set "WA_INGEST_SECRETS={"dev":"change-me-dev","staging":"change-me-staging","prod":""}"

REM ---- optional: account id (leave unset to auto-use the logged-in account JID) ----
REM set WA_ACCOUNT_ID=sales-01

REM ---- optional: gateway auth key (send/send-document require X-Gateway-Key) ----
REM set WA_GATEWAY_KEY=change-me

cd /d "%~dp0"
echo Starting node from %CD%
node dist\server.js >> "%~dp0node.log" 2>&1

echo.
echo ============================================
echo Node process exited with code %errorlevel%
echo Log file: %~dp0node.log
echo ============================================
pause
