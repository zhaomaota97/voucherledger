<#
.SYNOPSIS
    打包账账包的部署产物（在本地 Windows 上执行）。

.DESCRIPTION
    构建前端 → 收集 dist/、server/、deploy/、DEPLOY.md → 打成 tar.gz。
    **不包含** data/（真实账套数据）与 node_modules。

.EXAMPLE
    pwsh -File deploy/package.ps1
    # 产出 dist-deploy/voucherledger-deploy.tar.gz
#>

$ErrorActionPreference = 'Stop'

$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $Root

Write-Host '== 1/4 构建前端 ==' -ForegroundColor Cyan
& npx vite build
if ($LASTEXITCODE -ne 0) { throw 'vite build 失败' }

Write-Host '== 2/4 收集文件 ==' -ForegroundColor Cyan
$Stage = Join-Path $Root 'dist-deploy\voucherledger'
if (Test-Path $Stage) { Remove-Item $Stage -Recurse -Force }
New-Item -ItemType Directory -Path $Stage -Force | Out-Null

Copy-Item (Join-Path $Root 'dist') -Destination $Stage -Recurse
Copy-Item (Join-Path $Root 'server') -Destination $Stage -Recurse
Copy-Item (Join-Path $Root 'deploy') -Destination $Stage -Recurse
Copy-Item (Join-Path $Root 'DEPLOY.md') -Destination $Stage
Copy-Item (Join-Path $Root 'package.json') -Destination $Stage

# 明确不打包数据与依赖
$excluded = @('data', 'node_modules', 'tests', '.git')
Write-Host "  跳过: $($excluded -join ', ')" -ForegroundColor DarkGray

Write-Host '== 3/4 生成 checksum ==' -ForegroundColor Cyan
$TarPath = Join-Path $Root 'dist-deploy\voucherledger-deploy.tar.gz'
if (Test-Path $TarPath) { Remove-Item $TarPath -Force }
& tar -czf $TarPath -C (Join-Path $Root 'dist-deploy') voucherledger
if ($LASTEXITCODE -ne 0) { throw 'tar 打包失败（Windows 10+ 自带 tar）' }
$hash = (Get-FileHash $TarPath -Algorithm SHA256).Hash.ToLower()
Set-Content -Path "$TarPath.sha256" -Value "$hash  voucherledger-deploy.tar.gz" -Encoding ascii

Write-Host '== 4/4 完成 ==' -ForegroundColor Green
$mb = [math]::Round((Get-Item $TarPath).Length / 1MB, 2)
Write-Host "  产物: $TarPath ($mb MB)"
Write-Host "  校验: $hash"
Write-Host ''
Write-Host '上传到服务器：' -ForegroundColor Yellow
Write-Host '  workbench upload dist-deploy/voucherledger-deploy.tar.gz /tmp/ --instance-id <实例ID>'
Write-Host '在服务器上安装：' -ForegroundColor Yellow
Write-Host '  mkdir -p /opt/voucherledger && tar -xzf /tmp/voucherledger-deploy.tar.gz -C /opt/voucherledger --strip-components=1'
Write-Host '  cd /opt/voucherledger && bash deploy/install.sh'
