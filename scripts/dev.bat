@echo off
REM UniSync — Start Dev Servers
REM Opens two new CMD windows: one for API, one for Web.

echo Starting UniSync dev servers...

start "UniSync API (port 4000)" cmd /k "cd /d "%~dp0..\apps\api" && npx tsx watch src/server.ts"
start "UniSync Web (port 3000)" cmd /k "cd /d "%~dp0..\apps\web" && npx next dev"

echo.
echo API starting at http://localhost:4000
echo Web starting at http://localhost:3000
echo API health:    http://localhost:4000/health
echo.
echo Press any key to close this window (servers keep running).
pause > nul
