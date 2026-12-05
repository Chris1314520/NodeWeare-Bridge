@echo off
chcp 65001 >nul
cd /d "%~dp0"

rem First run: install dependencies and build the desktop renderer.
if not exist "web-dist\index.html" goto setup
if not exist "node_modules\.bin\electron.cmd" goto setup
goto run

:setup
echo 第一次启动，正在安装依赖并构建界面（只需一次，约 1-2 分钟）...
call npm run setup
if errorlevel 1 (
  echo 安装失败，请把上面的报错发给 Claude。
  pause
  exit /b 1
)

:run
echo 正在启动 NodeWeare（仅本机，默认不开放局域网或公网）...
call npm start
if errorlevel 1 pause
