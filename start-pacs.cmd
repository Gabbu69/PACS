@echo off
setlocal EnableExtensions
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo [PACS] Node.js was not found.
  echo Install Node.js 24.15 or newer within major version 24, then reopen this terminal.
  exit /b 1
)

node -e "const [major,minor]=process.versions.node.split('.').map(Number);if(major!==24||minor<15){console.error('[PACS] Unsupported Node.js '+process.versions.node+'. Required: >=24.15 <25.');process.exit(1)}"
if errorlevel 1 exit /b 1

if not exist "node_modules\" (
  echo [PACS] Dependencies are missing.
  echo Run npm ci once while Internet access is available.
  exit /b 1
)

if not exist "dist\server\server\index.js" (
  echo [PACS] Production build is missing. Building locally...
  call npm.cmd run build
  if errorlevel 1 (
    echo [PACS] Build failed. Review the messages above.
    exit /b 1
  )
)

if not exist "data\" mkdir "data"
if not exist "storage\" mkdir "storage"
if not exist "backups\" mkdir "backups"

set "PACS_HOST=127.0.0.1"
set "PACS_PORT=4317"
set "PACS_DATA_DIR=%CD%\data"
set "PACS_STORAGE_DIR=%CD%\storage"
set "PACS_BACKUP_DIR=%CD%\backups"
set "NODE_ENV=production"

echo.
echo [PACS] Starting offline research desk at http://127.0.0.1:4317
echo [PACS] Keep this window open. Press Ctrl+C to stop PACS.
echo.

start "" powershell.exe -NoProfile -WindowStyle Hidden -Command "$pacsDeadline=(Get-Date).AddSeconds(60); do { try { $pacsResponse=Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 'http://127.0.0.1:4317/api/v1/health'; if ($pacsResponse.StatusCode -eq 200) { Start-Process 'http://127.0.0.1:4317'; exit 0 } } catch { }; Start-Sleep -Milliseconds 500 } while ((Get-Date) -lt $pacsDeadline); exit 1"
node "dist\server\server\index.js"
set "PACS_EXIT=%ERRORLEVEL%"

if not "%PACS_EXIT%"=="0" echo [PACS] Server stopped with exit code %PACS_EXIT%.
exit /b %PACS_EXIT%
