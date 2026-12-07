@echo off
chcp 65001 >nul
cd /d "%~dp0.."
echo 会清空测试窗口的数据（对话、任务、示例项目），正式版不受影响。
pause
node scripts/test-window.mjs --reset
if errorlevel 1 pause
