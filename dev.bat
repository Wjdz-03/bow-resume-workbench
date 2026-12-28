@echo off
chcp 65001 >nul
setlocal
set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"
cd /d "%ROOT_DIR%"

where node >nul 2>&1
if errorlevel 1 (
    echo [错误] 未检测到 Node.js，请先安装 Node.js 18+：https://nodejs.org/
    pause
    exit /b 1
)

where npm >nul 2>&1
if errorlevel 1 (
    echo [错误] 未检测到 npm，请确认 Node.js 安装完整。
    pause
    exit /b 1
)

if not exist "backend\.venv\Scripts\python.exe" (
    where uv >nul 2>&1
    if errorlevel 1 (
        echo [错误] 未检测到后端虚拟环境，且未找到 uv 命令。
        echo 请先安装 uv：https://docs.astral.sh/uv/getting-started/installation/
        pause
        exit /b 1
    )
    echo [信息] 正在初始化后端虚拟环境（uv sync --project backend）...
    uv sync --project backend
    if errorlevel 1 (
        echo [错误] 后端依赖安装失败，请检查网络或 uv 配置。
        pause
        exit /b 1
    )
)

if not exist "frontend\node_modules" (
    echo [信息] 正在安装前端依赖（npm --prefix frontend install）...
    call npm --prefix frontend install
    if errorlevel 1 (
        echo [错误] 前端依赖安装失败。
        pause
        exit /b 1
    )
)

echo [信息] 正在启动开发模式：
echo   - 后端服务（热重载）：http://127.0.0.1:8765
echo   - 前端服务（Vite 代理 /api）：http://127.0.0.1:5173

start "Resume Workbench Backend (8765)" /D "%ROOT_DIR%" cmd /k "chcp 65001 >nul & backend\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8765 --reload"
start "Resume Workbench Frontend (5173)" /D "%ROOT_DIR%" cmd /k "chcp 65001 >nul & npm --prefix frontend run dev -- --host 127.0.0.1"

start "" powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command "$url = 'http://127.0.0.1:5173'; $deadline = (Get-Date).AddSeconds(20); while ((Get-Date) -lt $deadline) { try { $r = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 2; if ($r.StatusCode -eq 200) { Start-Process $url; exit 0 } } catch {} Start-Sleep -Milliseconds 500 }"
endlocal
