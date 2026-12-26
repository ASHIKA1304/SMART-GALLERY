$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$PythonExe = Join-Path $Root ".venv\Scripts\python.exe"
$FrontendDir = Join-Path $Root "frontend"

Write-Host "Starting SMART GALLERY AI Backend (http://127.0.0.1:8000)..." -ForegroundColor Cyan
$BackendProc = Start-Process -FilePath $PythonExe -ArgumentList "-m uvicorn backend.main:app --host 127.0.0.1 --port 8000" -WorkingDirectory $Root -PassThru

Write-Host "Starting SMART GALLERY AI Frontend (http://localhost:5173)..." -ForegroundColor Magenta
$FrontendProc = Start-Process -FilePath "npm.cmd" -ArgumentList "run dev" -WorkingDirectory $FrontendDir -PassThru

Write-Host "Both servers started!" -ForegroundColor Green
Write-Host "Open http://localhost:5173 in your browser."
Write-Host "Press Enter to stop both servers..."
Read-Host | Out-Null

Stop-Process -Id $BackendProc.Id -ErrorAction SilentlyContinue
Stop-Process -Id $FrontendProc.Id -ErrorAction SilentlyContinue
