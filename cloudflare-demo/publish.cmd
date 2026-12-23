@echo off
setlocal
cd /d "%~dp0"
where npm.cmd >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24 LTS from https://nodejs.org/ and then open this launcher again.
  pause
  exit /b 1
)
call npm.cmd install --no-audit --no-fund
if errorlevel 1 goto failed
call npm.cmd run deploy
if errorlevel 1 goto failed
pause
exit /b 0
:failed
echo Publishing stopped. Review the message above. You can rerun this launcher after resolving it.
pause
exit /b 1
