param([switch]$Restart)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$pythonPath = (Get-Command python).Source
$logRoot = Join-Path $projectRoot '.run-logs'
New-Item -ItemType Directory -Force $logRoot | Out-Null
foreach ($service in @(
    @{Port=8765; Arguments=@('scripts/serve-copilot-backend.py'); Name='copilot-backend'; Match='serve-copilot-backend.py|uvicorn kernelbench.api:app'},
    @{Port=4174; Arguments=@('server.py','--port','4174'); Name='copilot-frontend'; Match='server.py --port 4174'}
)) {
    $listener = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalAddress -eq '127.0.0.1' -and $_.LocalPort -eq $service.Port } | Select-Object -First 1
    if ($listener -and $Restart) {
        $existing = Get-CimInstance Win32_Process -Filter "ProcessId = $($listener.OwningProcess)"
        if ($existing.CommandLine -notmatch $service.Match) { throw "Port $($service.Port) belongs to another service; it was left running." }
        Stop-Process -Id $listener.OwningProcess
        $listener = $null
    }
    if (-not $listener) {
        Start-Process -FilePath $pythonPath -ArgumentList $service.Arguments -WorkingDirectory $projectRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $logRoot ($service.Name+'.out.log')) -RedirectStandardError (Join-Path $logRoot ($service.Name+'.err.log'))
    }
}
Write-Output 'KernelBench and its corner copilot: http://127.0.0.1:4174/workbench/'
