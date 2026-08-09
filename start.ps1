#Requires -Version 5.1
param(
  [switch]$NoNapCat,
  [switch]$BridgeOnly,
  [switch]$Detached
)

$ErrorActionPreference = "Stop"
Set-Location -LiteralPath $PSScriptRoot

$WebUiBase = "http://127.0.0.1:6099"
$WebUiLoginUrl = "$WebUiBase/webui/web_login"
$WebUiConfigPath = Join-Path $PSScriptRoot "data\napcat\config\webui.json"

function Write-Step([string]$Message) {
  Write-Host ""
  Write-Host "==> $Message" -ForegroundColor Cyan
}

function Get-Sha256Hex([string]$Text) {
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($Text)
  $sha = [System.Security.Cryptography.SHA256]::Create()
  try {
    $hash = $sha.ComputeHash($bytes)
  } finally {
    $sha.Dispose()
  }
  return -join ($hash | ForEach-Object { $_.ToString("x2") })
}

function Get-NapCatWebUiToken {
  if (-not (Test-Path -LiteralPath $WebUiConfigPath)) {
    return $null
  }
  try {
    $config = Get-Content -LiteralPath $WebUiConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($config.token -and [string]$config.token -ne "") {
      return [string]$config.token
    }
  } catch {
    return $null
  }
  return $null
}

function Wait-NapCatWebUiReady([int]$TimeoutSec = 45) {
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  while ((Get-Date) -lt $deadline) {
    try {
      $response = Invoke-WebRequest -Uri "$WebUiBase/webui/" -UseBasicParsing -TimeoutSec 3
      if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 500) {
        return $true
      }
    } catch {
      # still starting
    }
    Start-Sleep -Seconds 1
  }
  return $false
}

function Get-NapCatLoginStatus([string]$WebUiToken) {
  $hash = Get-Sha256Hex ($WebUiToken + ".napcat")
  $loginBody = @{ hash = $hash } | ConvertTo-Json -Compress
  $login = Invoke-RestMethod -Method Post -Uri "$WebUiBase/api/auth/login" `
    -ContentType "application/json" -Body $loginBody -TimeoutSec 10

  $credential = $null
  if ($login.data -and $login.data.Credential) {
    $credential = [string]$login.data.Credential
  } elseif ($login.Credential) {
    $credential = [string]$login.Credential
  }
  if (-not $credential) {
    throw "WebUI 登录失败：未返回 Credential。响应：$($login | ConvertTo-Json -Compress)"
  }

  $status = Invoke-RestMethod -Method Post -Uri "$WebUiBase/api/QQLogin/CheckLoginStatus" `
    -Headers @{ Authorization = "Bearer $credential" } `
    -ContentType "application/json" -TimeoutSec 10

  $payload = if ($status.data) { $status.data } else { $status }
  return [pscustomobject]@{
    IsLogin = [bool]$payload.isLogin
    IsOffline = [bool]$payload.isOffline
  }
}

function Show-NapCatLoginHelp([string]$WebUiToken) {
  Write-Host ""
  Write-Host "NapCat 尚未登录或未在线，已打开 WebUI 登录页。" -ForegroundColor Yellow
  Write-Host "登录页: $WebUiLoginUrl" -ForegroundColor Green
  if ($WebUiToken) {
    Write-Host "WebUI Token: $WebUiToken" -ForegroundColor Magenta
  } else {
    Write-Host "未在 data\napcat\config\webui.json 找到 token，请查看 docker compose logs napcat。" -ForegroundColor Yellow
  }
  try {
    Start-Process $WebUiLoginUrl | Out-Null
  } catch {
    Write-Host "无法自动打开浏览器，请手动访问上面的地址。" -ForegroundColor Yellow
  }
}

if (-not (Test-Path -LiteralPath ".env")) {
  Write-Host ".env 不存在。正在从 .env.example 复制..." -ForegroundColor Yellow
  if (-not (Test-Path -LiteralPath ".env.example")) {
    throw "缺少 .env 和 .env.example，无法启动。"
  }
  Copy-Item ".env.example" ".env"
  Write-Host "已创建 .env，请按需修改 Token / 白名单 / AGENT_ADAPTER 后再用。" -ForegroundColor Yellow
}

$startNapCat = -not ($NoNapCat -or $BridgeOnly)
if ($startNapCat) {
  Write-Step "启动 NapCat (docker compose up -d napcat)"
  $napcatStarted = $false
  try {
    docker compose up -d napcat
    if ($LASTEXITCODE -ne 0) {
      Write-Host "NapCat 启动失败（exit=$LASTEXITCODE）。将继续启动 bridge。" -ForegroundColor Yellow
    } else {
      $napcatStarted = $true
      Write-Host "NapCat WebUI: $WebUiBase/webui" -ForegroundColor Green
    }
  } catch {
    Write-Host "Docker 不可用：$($_.Exception.Message)" -ForegroundColor Yellow
    Write-Host "跳过 NapCat，仅启动 bridge。" -ForegroundColor Yellow
  }

  if ($napcatStarted) {
    Write-Step "检查 NapCat 登录状态"
    $webUiToken = Get-NapCatWebUiToken
    if (-not (Wait-NapCatWebUiReady)) {
      Write-Host "等待 WebUI 就绪超时。" -ForegroundColor Yellow
      Show-NapCatLoginHelp $webUiToken
    } elseif (-not $webUiToken) {
      Write-Host "读不到 WebUI token，按未登录处理。" -ForegroundColor Yellow
      Show-NapCatLoginHelp $null
    } else {
      try {
        $loginStatus = Get-NapCatLoginStatus $webUiToken
        if ($loginStatus.IsLogin -and -not $loginStatus.IsOffline) {
          Write-Host "NapCat 已登录且在线。" -ForegroundColor Green
        } else {
          if ($loginStatus.IsOffline) {
            Write-Host "检测到账号已登录但当前离线。" -ForegroundColor Yellow
          }
          Show-NapCatLoginHelp $webUiToken
        }
      } catch {
        Write-Host "登录状态检查失败：$($_.Exception.Message)" -ForegroundColor Yellow
        Show-NapCatLoginHelp $webUiToken
      }
    }
  }
}

if (-not (Test-Path -LiteralPath "node_modules")) {
  Write-Step "安装依赖 (npm.cmd install)"
  npm.cmd install
  if ($LASTEXITCODE -ne 0) {
    throw "npm install 失败。"
  }
}

Write-Step "启动 bridge (npm.cmd run dev)"
Write-Host "日志会显示在本窗口。Ctrl+C 停止 bridge。" -ForegroundColor DarkGray
Write-Host "当前适配器见 .env 的 AGENT_ADAPTER。" -ForegroundColor DarkGray
Write-Host ""

if ($Detached) {
  Start-Process -FilePath "npm.cmd" -ArgumentList "run", "dev" -WorkingDirectory $PSScriptRoot -WindowStyle Normal
  Write-Host "已在新窗口后台启动 bridge。" -ForegroundColor Green
  return
}

npm.cmd run dev
exit $LASTEXITCODE
