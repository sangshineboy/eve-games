@echo off
chcp 65001 >nul
title EVE Games Hub Local Launcher
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 未检测到 Node.js，请先安装 Node.js 后再运行。
  pause
  exit /b 1
)

echo 正在启动星海漫游笔记 · EVE 小游戏合集，请稍候...

node "scripts\serve-dist.mjs" %*
if errorlevel 1 (
  echo.
  echo [错误] 启动失败，请检查上方输出。
  pause
  exit /b 1
)
