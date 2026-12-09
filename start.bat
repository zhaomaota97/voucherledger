@echo off
title Voucher Ledger
cd /d "%~dp0"

echo ============================================
echo   账页 · 代账工作台
echo ============================================
echo.

where python >nul 2>nul
if errorlevel 1 (
  echo [错误] 没有找到 python，请先安装 Python 3 并加入 PATH
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo 首次运行，正在安装依赖（可能需要几分钟）...
  call npm install --legacy-peer-deps
  if errorlevel 1 (
    echo [错误] 依赖安装失败
    pause
    exit /b 1
  )
)

if not exist "dist\index.html" (
  echo 正在构建前端...
  call npm run build
  if errorlevel 1 (
    echo [错误] 构建失败
    pause
    exit /b 1
  )
)

echo 正在启动本地服务...
start "账页服务" cmd /c "python server\server.py"
timeout /t 2 /nobreak >nul

echo 打开浏览器: http://127.0.0.1:8787
start "" http://127.0.0.1:8787

echo.
echo --------------------------------------------
echo 服务运行在「账页服务」窗口里。
echo 关闭那个窗口 = 停止服务，数据在 data 目录。
echo 本窗口可以关掉了。
echo --------------------------------------------
echo.
pause