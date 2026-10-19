@echo off
rem ============================================================
rem  WanWuSheng prototype launcher (ASCII only on purpose)
rem
rem  Why this file exists: on this machine `python` is a Microsoft
rem  Store stub that fails with error 9009, and the project needs
rem  numpy. This script locates a working interpreter.
rem
rem  Usage:
rem    run.bat demo        full demo (~2 min)
rem    run.bat selftest    the six acceptance checks (~15 s)
rem    run.bat test        six checks + 37 regressions (~25 s)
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
echo.
echo The `python` on PATH is a Microsoft Store stub (exits with 9009).
echo Install Python 3.10+ and run `pip install numpy`, or point
echo DSH_PYTHON at a working python.exe:
echo.
echo     set DSH_PYTHON=C:\path\to\python.exe
echo.
exit /b 1

:found
if "%~1"=="" goto :usage
if /i "%~1"=="test" (
    "%PY%" -m unittest discover -s tests -v
    exit /b %errorlevel%
)
"%PY%" -m wansheng %*
exit /b %errorlevel%

:usage
echo.
echo   WanWuSheng - stage one prototype
echo.
echo   run.bat demo              build world, run 30 days, verify claims, check save, acceptance
echo   run.bat selftest          the six checks from section 12.1 of the design doc
echo   run.bat test              six checks + 37 regressions (43 total)
echo   run.bat bench             performance benchmark
echo   run.bat claims            show that a claim cannot change world state
echo   run.bat persist           show save roundtrip and no-divergence on resume
echo   run.bat trace --pid 1     trace one person's seven-step action loop
echo   run.bat actions           list all implemented action types
echo.
echo   Interpreter: %PY%
echo.
endlocal
