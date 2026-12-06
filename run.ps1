$ErrorActionPreference = 'Stop'
if (-not (Get-Command py -ErrorAction SilentlyContinue)) { throw 'Python 3.12 is required. Install Python 3.12 and reopen PowerShell.' }
if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) { throw 'Node.js and npm are required. Install Node.js 20+ and reopen PowerShell.' }
if (-not (Test-Path '.venv312\Scripts\python.exe')) { py -3.12 -m venv .venv312 }
& .\.venv312\Scripts\python.exe -m pip install -r backend\requirements.txt
New-Item -ItemType Directory -Force -Path 'logs' | Out-Null
try { $backendReady = (Invoke-WebRequest -Uri 'http://127.0.0.1:8001/api/status' -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200 } catch { $backendReady = $false }
if (-not $backendReady) {
    $backend = Start-Process -FilePath '.\.venv312\Scripts\python.exe' -ArgumentList '-m','uvicorn','crowdshield.main:app','--app-dir','backend','--host','127.0.0.1','--port','8001' -WindowStyle Hidden -PassThru -RedirectStandardOutput 'logs\backend.out.log' -RedirectStandardError 'logs\backend.err.log'
} else {
    Write-Host 'Using the backend already running on port 8001. Restart it to load Python code changes.'
}
for ($i = 0; $i -lt 45; $i++) {
    try { Invoke-RestMethod -Uri 'http://127.0.0.1:8001/api/status' -TimeoutSec 2 | Out-Null; break } catch { Start-Sleep -Seconds 1 }
}
try { Invoke-RestMethod -Uri 'http://127.0.0.1:8001/api/status' -TimeoutSec 2 | Out-Null } catch {
    Get-Content 'logs\backend.err.log' -ErrorAction SilentlyContinue
    throw 'CrowdShield API did not start. See logs\backend.err.log.'
}
npm.cmd install
try { $frontendReady = (Invoke-WebRequest -Uri 'http://127.0.0.1:5174/' -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200 } catch { $frontendReady = $false }
if ($frontendReady) {
    Write-Host 'CrowdGuard is already available at http://localhost:5174'
    exit 0
}
npm.cmd run dev -- --port 5174 --strictPort
