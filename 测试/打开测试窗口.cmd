@echo off
chcp 65001 >nul
cd /d "%~dp0.."
node scripts/test-window.mjs
if errorlevel 1 pause
