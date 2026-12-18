# Run in an elevated PowerShell. Edit the three variables first.
$NssmExe   = "C:\tools\nssm\nssm.exe"
$OllamaExe = "C:\Program Files\Ollama\ollama.exe"
$ModelsDir = "D:\ollama\models"

New-Item -ItemType Directory -Force -Path $ModelsDir | Out-Null
New-Item -ItemType Directory -Force -Path "C:\torchx\logs" | Out-Null

# stop the per-user tray app so it does not hold port 11434
Get-Process "ollama app" -ErrorAction SilentlyContinue | Stop-Process -Force
Get-Process ollama -ErrorAction SilentlyContinue | Stop-Process -Force

& $NssmExe install OllamaService $OllamaExe serve
& $NssmExe set OllamaService AppDirectory (Split-Path $OllamaExe)
& $NssmExe set OllamaService Start SERVICE_AUTO_START
& $NssmExe set OllamaService AppEnvironmentExtra `
  "OLLAMA_HOST=127.0.0.1:11434" `
  "OLLAMA_MODELS=$ModelsDir" `
  "OLLAMA_KEEP_ALIVE=24h" `
  "OLLAMA_MAX_LOADED_MODELS=3" `
  "OLLAMA_NUM_PARALLEL=2" `
  "OLLAMA_ORIGINS=http://127.0.0.1"
& $NssmExe set OllamaService AppStdout "C:\torchx\logs\ollama.out.log"
& $NssmExe set OllamaService AppStderr "C:\torchx\logs\ollama.err.log"
& $NssmExe set OllamaService AppRotateFiles 1
& $NssmExe set OllamaService AppRotateBytes 10485760
& $NssmExe set OllamaService AppExit Default Restart
& $NssmExe set OllamaService AppRestartDelay 5000

# block outside access to the Ollama port (it is also bound to 127.0.0.1 only)
if (-not (Get-NetFirewallRule -DisplayName "Block Ollama inbound" -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName "Block Ollama inbound" -Direction Inbound -Protocol TCP -LocalPort 11434 -Action Block | Out-Null
}

Start-Service OllamaService
Start-Sleep -Seconds 5
Invoke-RestMethod http://127.0.0.1:11434/api/tags | ConvertTo-Json -Depth 3
