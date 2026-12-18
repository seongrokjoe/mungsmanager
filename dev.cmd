@echo off
cd /d "%~dp0"
set "DOTNET_ROOT=%CD%\.tools\dotnet"
set "PATH=%CD%\.tools\node;%DOTNET_ROOT%;%PATH%"
where git.exe >nul 2>nul
if errorlevel 1 if exist "%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\native\git\cmd\git.exe" set "PATH=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\native\git\cmd;%PATH%"
echo MungSot local toolchain
dotnet --version
node -v
git --version
