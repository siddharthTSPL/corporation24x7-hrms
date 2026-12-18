# Run in an elevated PowerShell on the IIS server (ARR + URL Rewrite must be installed).
$appcmd = "$env:windir\system32\inetsrv\appcmd.exe"

# 1. proxy: no response buffering, 5 minute timeout (SSE streams stay open while the model answers)
& $appcmd set config -section:system.webServer/proxy /enabled:"True" /responseBufferLimit:0 /timeout:"00:05:00" /commit:apphost

# 2. never compress the event stream at IIS (compression buffers it)
& $appcmd set config -section:system.webServer/httpCompression /+"dynamicTypes.[mimeType='text/event-stream',enabled='False']" /commit:apphost

# 3. allow the rewrite rule to be defined in web.config
& $appcmd unlock config -section:system.webServer/rewrite/allowedServerVariables

Write-Host "Done. Run: iisreset"
