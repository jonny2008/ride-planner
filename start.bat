@echo off
title Ride Planner
cd /d "%~dp0"
if not exist "node\node.exe" (
  echo.
  echo   Unzip the whole folder first: right-click the zip file and choose Extract All.
  echo   Then open the new folder and double-click start.bat there.
  echo.
  pause
  exit /b 1
)
"node\node.exe" --disable-warning=ExperimentalWarning server\index.js --open
echo.
pause
