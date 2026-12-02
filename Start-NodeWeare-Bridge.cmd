@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Starting NodeWeare Bridge (E2EE Relay + HTTPS Tunnel + QR Pairing)...
node .\bin\nw-bridge.mjs up --tunnel
pause
