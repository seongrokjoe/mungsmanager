@echo off
setlocal
cd /d "%~dp0"
if not exist ".tools\node\npm.cmd" goto setup
if exist ".tools\dotnet\dotnet.exe" goto ready
:setup
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "scripts\setup.ps1"
if errorlevel 1 goto failed
:ready
set "PATH=%CD%\.tools\node;%CD%\.tools\dotnet;%PATH%"
set "DOTNET_ROOT=%CD%\.tools\dotnet"
set "DOTNET_CLI_TELEMETRY_OPTOUT=1"
if exist "web\node_modules\.bin\vite.cmd" goto build
call npm.cmd --prefix web ci
if errorlevel 1 goto failed
:build
call npm.cmd --prefix web run build
if errorlevel 1 goto failed
dotnet build server -c Release --nologo
if errorlevel 1 goto failed
node scripts\serve.mjs %*
exit /b %errorlevel%
:failed
echo Build failed. See the error above.
pause
exit /b 1
