@echo off
setlocal
where /q node >nul 2>&1
if not errorlevel 1 goto :use_node
if exist "%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe" goto :use_agy
echo {}
exit /b 0

:use_node
node "%~dp0update_state.mjs"
exit /b 0

:use_agy
set "ELECTRON_RUN_AS_NODE=1"
"%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe" "%~dp0update_state.mjs"
exit /b 0
