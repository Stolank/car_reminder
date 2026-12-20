@echo off
cd /d "%~dp0"
setlocal
set "runtime=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
if not exist "%runtime%" set "runtime=node.exe"
"%runtime%" "%~dp0start-pwa.cjs"
if errorlevel 1 pause
