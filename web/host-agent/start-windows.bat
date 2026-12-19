@echo off
rem RetroShelf for Windows. Double-click this file to connect this computer to RetroShelf.
rem Close this window (or press Ctrl+C) to disconnect it.
setlocal
title RetroShelf
cd /d "%~dp0"

if not exist "retroshelf.mjs" goto :unzip
if not exist "retroshelf.json" goto :unzip

set "NODE="
where node >nul 2>nul
if errorlevel 1 goto :nosystemnode
for /f "usebackq" %%v in (`node -p "process.versions.node.split('.')[0]"`) do if %%v GEQ 18 set "NODE=node"
:nosystemnode
if not defined NODE if exist "node\node.exe" set "NODE=node\node.exe"
if defined NODE goto :run

echo RetroShelf runs on Node. Getting it from nodejs.org (about 30 MB, one time only)...
powershell -NoProfile -ExecutionPolicy Bypass -File "get-node.ps1"
if errorlevel 1 (
  echo Could not get Node. Check your internet connection, then double-click Start again.
  goto :done
)
set "NODE=node\node.exe"
echo Node is ready.
echo.

:run
"%NODE%" retroshelf.mjs
goto :done

:unzip
echo Some of the RetroShelf files are missing. This usually means it is running from inside the zip.
echo Right-click the zip, choose Extract All, then double-click Start RetroShelf in the new folder.

:done
echo.
pause
