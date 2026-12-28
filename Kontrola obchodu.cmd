@echo off
rem Opens the app where submissions are approved. The first start installs it, that takes a minute.
cd /d "%~dp0review"
where node >nul 2>nul || (echo Chybi Node.js, nainstaluj ho z https://nodejs.org & pause & exit /b 1)
set "ready=1"
if not exist "node_modules\electron\package.json" set "ready="
if not exist "node_modules\imapflow\package.json" set "ready="
if not defined ready (echo Pripravuju aplikaci, chvilku to potrva... & call npm ci || (pause & exit /b 1))
if not exist "node_modules\electron\dist\electron.exe" (echo Stahuju okno aplikace... & node node_modules\electron\install.js || (pause & exit /b 1))
start "" "node_modules\electron\dist\electron.exe" .
