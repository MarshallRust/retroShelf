@echo off
rem RetroShelf for Windows. Double-click to start. The first time, it installs
rem Python if it's missing and sets up RetroShelf's own copy of it (.venv).
rem Every time, it checks the computer this came from for a newer RetroShelf.
rem Paths are only used outside ( ) blocks, so folders like "RetroShelf (1)" work.
setlocal
title RetroShelf
cd /d "%~dp0launcher"
echo Starting RetroShelf. Keep this window open while you use it.
echo.

if exist ".venv\Scripts\python.exe" goto ready

call :findpython
if defined BASEPY goto makevenv
echo Python isn't on this computer yet. Installing it now. Windows may ask you to allow it.
where winget >nul 2>nul
if errorlevel 1 goto nopython
winget install -e --id Python.Python.3.12 --accept-package-agreements --accept-source-agreements
call :findpython
if not defined BASEPY goto nopython

:makevenv
echo Setting up RetroShelf's own copy of Python. This only happens once.
"%BASEPY%" -m venv .venv
if errorlevel 1 goto failed

:ready
".venv\Scripts\python.exe" update.py
echo Getting what RetroShelf needs. The first time takes a minute or two.
".venv\Scripts\python.exe" -m pip install --disable-pip-version-check -q -r requirements-core.txt
if errorlevel 1 goto failed
".venv\Scripts\python.exe" dev_server.py --open
echo.
echo RetroShelf stopped.
pause
exit /b 0

:findpython
set "BASEPY="
for /f "delims=" %%i in ('py -3 -c "import sys; print(sys.executable if sys.version_info >= (3, 10) else str())" 2^>nul') do set "BASEPY=%%i"
if defined BASEPY exit /b 0
for /f "delims=" %%i in ('python -c "import sys; print(sys.executable if sys.version_info >= (3, 10) else str())" 2^>nul') do set "BASEPY=%%i"
if defined BASEPY exit /b 0
for %%v in (314 313 312 311 310) do if exist "%LOCALAPPDATA%\Programs\Python\Python%%v\python.exe" set "BASEPY=%LOCALAPPDATA%\Programs\Python\Python%%v\python.exe"
exit /b 0

:nopython
echo.
echo RetroShelf needs Python 3.10 or newer, and couldn't install it by itself.
echo Opening python.org. Install Python, then open Start RetroShelf again.
start "" https://www.python.org/downloads/windows/
pause
exit /b 1

:failed
echo.
echo Something went wrong setting up RetroShelf. Check your internet connection and try again.
echo If it keeps happening, delete the .venv folder inside launcher and start again.
pause
exit /b 1
