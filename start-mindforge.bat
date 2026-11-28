@echo off
setlocal
cd /d "%~dp0"

set "NODE_BIN="

where node >nul 2>&1
if %errorlevel%==0 (
  set "NODE_BIN=node"
)

if not defined NODE_BIN (
  if exist "%ProgramFiles%\nodejs\node.exe" set "NODE_BIN=%ProgramFiles%\nodejs\node.exe"
)
if not defined NODE_BIN (
  if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "NODE_BIN=%ProgramFiles(x86)%\nodejs\node.exe"
)
if not defined NODE_BIN (
  if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODE_BIN=%LOCALAPPDATA%\Programs\nodejs\node.exe"
)
if not defined NODE_BIN (
  for /d %%D in ("%LOCALAPPDATA%\ms-playwright-go\*") do (
    if exist "%%~fD\node.exe" set "NODE_BIN=%%~fD\node.exe"
  )
)

if not defined NODE_BIN (
  echo.
  echo   Node.js was not found on this PC.
  echo   Install Node.js LTS from https://nodejs.org/ and run this file again.
  echo.
  pause
  exit /b 1
)

echo.
echo   Starting MindForge with: "%NODE_BIN%"
echo   Opening http://localhost:3000 in your browser once ready...
echo   Keep this window open while using MindForge. Press Ctrl+C to stop.
echo.

start "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:3000"
"%NODE_BIN%" dev-server.js
pause
