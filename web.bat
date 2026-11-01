@echo off
rem ============================================================
rem  WanWuSheng web server launcher
rem
rem  ASCII only on purpose: cmd.exe parses .bat as GBK on this
rem  machine, and UTF-8 Chinese comments break the script.
rem
rem  Usage:
rem    web.bat              start on default port 8000
rem    web.bat 8080         start on port 8080
rem ============================================================

setlocal
cd /d "%~dp0"

if defined DSH_PYTHON (
    set "PY=%DSH_PYTHON%"
    goto :found
)

set "CANDIDATE=%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe"
if exist "%CANDIDATE%" (
    set "PY=%CANDIDATE%"
    goto :found
)

where python >nul 2>nul
if errorlevel 1 goto :nopython
python -c "import numpy" >nul 2>nul
if errorlevel 1 goto :nopython
set "PY=python"
goto :found

:nopython
echo.
echo [ERROR] No usable Python interpreter found.
echo The `python` on PATH is a Microsoft Store stub (exits with 9009).
echo Set DSH_PYTHON to a working python.exe, or install Python 3.10+ with numpy.
echo.
pause
exit /b 1

:found
set "PORT=%~1"
if "%PORT%"=="" set "PORT=8000"

echo.
echo   WanWuSheng web server
echo   Open in browser:  http://localhost:%PORT%
echo   Stop with:        Ctrl+C
echo.

"%PY%" -m wansheng.web_server --port %PORT%
echo.
echo Server stopped.
pause
