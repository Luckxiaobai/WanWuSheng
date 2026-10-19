@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Starting WanWuSheng demo (about 2 minutes)...
echo.
call run.bat demo
echo.
echo ========================================
echo Demo finished. Press any key to close.
echo ========================================
pause >nul
