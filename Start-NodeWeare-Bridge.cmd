@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Starting NodeWeare v2.0 Desktop + E2EE Relay + HTTPS Tunnel...
start "" /b cmd /c "timeout /t 2 /nobreak >nul && start http://127.0.0.1:8780/"
node .\bin\nw-bridge.mjs up --tunnel
pause
