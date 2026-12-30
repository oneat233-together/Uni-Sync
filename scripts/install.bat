@echo off
REM UniSync — Clean Install Script
REM Run this by double-clicking or from a fresh CMD terminal.
REM Requires Node 20 LTS (not Node 24 — npm 11 has a semver bug with fastify 5).

echo.
echo ======================================================
echo  UniSync — Dependency Installer
echo  Node version: %temp_node_ver%
echo ======================================================
echo.

node --version > nul 2>&1
if errorlevel 1 (
  echo ERROR: Node.js not found. Install Node 20 LTS from https://nodejs.org
  pause
  exit /b 1
)

echo Checking Node version...
node -e "const v=process.versions.node.split('.')[0]; if(parseInt(v)>20){console.log('WARNING: Node '+v+' detected. npm 11 has a semver bug. Recommend Node 20 LTS.');}"

echo.
echo Installing API dependencies...
cd /d "%~dp0..\apps\api"
call npm install --legacy-peer-deps --no-audit --no-fund
if errorlevel 1 (
  echo ERROR: API install failed. Check npm output above.
  pause
  exit /b 1
)
echo API: OK

echo.
echo Installing Web dependencies...
cd /d "%~dp0..\apps\web"
call npm install --legacy-peer-deps --no-audit --no-fund
if errorlevel 1 (
  echo ERROR: Web install failed. Check npm output above.
  pause
  exit /b 1
)
echo Web: OK

echo.
echo ======================================================
echo  Install complete!
echo  Start dev servers:
echo    cd apps\api  ^&^&  npx tsx watch src/server.ts
echo    cd apps\web  ^&^&  npx next dev
echo ======================================================
pause
