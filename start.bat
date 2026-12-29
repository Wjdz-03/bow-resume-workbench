@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
    echo [错误] 未检测到 Node.js，请先安装 Node.js 18+：https://nodejs.org/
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

if not exist "frontend\dist\index.html" (
    where npm >nul 2>&1
    if errorlevel 1 (
        echo [错误] 未检测到 npm，请确认 Node.js 安装完整。
        pause
        exit /b 1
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
    echo [信息] 正在构建前端静态产物（npm --prefix frontend run build）...
    call npm --prefix frontend run build
    if errorlevel 1 (
        echo [错误] 前端构建失败。
        pause
        exit /b 1
    )
)

if not defined PORT set "PORT=8765"
set "RW_URL=http://127.0.0.1:%PORT%"

echo [信息] 正在启动Bow简历工作台：%RW_URL%
echo [提示] 浏览器将在服务就绪后自动打开，按 Ctrl+C 可停止服务。

start "" /b powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command "$url = $env:RW_URL; $health = $url + '/api/health'; $deadline = (Get-Date).AddSeconds(30); while ((Get-Date) -lt $deadline) { try { $r = Invoke-WebRequest -UseBasicParsing -Uri $health -TimeoutSec 2; if ($r.StatusCode -eq 200) { Start-Process $url; exit 0 } } catch {} Start-Sleep -Milliseconds 500 }"

"backend\.venv\Scripts\python.exe" -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port %PORT%
endlocal
