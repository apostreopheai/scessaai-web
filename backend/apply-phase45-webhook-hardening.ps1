$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$backendRoot = (Resolve-Path -LiteralPath $PSScriptRoot).Path
$stagingRoot = Join-Path $backendRoot 'phase45-hardening'
$targets = @(
    @{ Relative = 'src/routes/webhook-endpoints.js'; Required = 'function isPublicIPv4(address)' },
    @{ Relative = 'src/workers/phase45.test.js'; Required = 'webhook endpoint IPv4 validation blocks special-use and non-routable ranges' }
)

foreach ($target in $targets) {
    $source = Join-Path $stagingRoot $target.Relative
    if (-not (Test-Path -LiteralPath $source -PathType Leaf)) {
        throw "Patch file missing: $source"
    }
    $content = [System.IO.File]::ReadAllText($source)
    if (-not $content.Contains($target.Required)) {
        throw "Patch file failed content validation: $source"
    }
}

$routeTarget = Join-Path $backendRoot 'src/routes/webhook-endpoints.js'
$testTarget = Join-Path $backendRoot 'src/workers/phase45.test.js'
foreach ($target in @($routeTarget, $testTarget)) {
    if (-not (Test-Path -LiteralPath $target -PathType Leaf)) {
        throw "Existing Phase 45 target not found: $target"
    }
}

$routeSource = [System.IO.File]::ReadAllText((Join-Path $stagingRoot 'src/routes/webhook-endpoints.js'))
if (-not $routeSource.Contains('net.isIP(address) -ne 4')) {
    # PowerShell uses -not case-insensitively; this check is only to fail closed if the patch regresses.
    if (-not $routeSource.Contains('net.isIP(address) !== 4')) {
        throw 'Correct IPv4 family validation (net.isIP) is missing from the patch.'
    }
}

# Ensure the staging directory contains only the two expected patch payloads.
# This lets the installer remove the extracted staging copy so it is not run as a duplicate test file.
$stagedFiles = @(Get-ChildItem -LiteralPath $stagingRoot -File -Recurse | ForEach-Object {
    $_.FullName.Substring($stagingRoot.Length).TrimStart([char[]]@('\','/')).Replace('\','/')
} | Sort-Object)
$expectedFiles = @('src/routes/webhook-endpoints.js', 'src/workers/phase45.test.js') | Sort-Object
if (($stagedFiles -join '|') -ne ($expectedFiles -join '|')) {
    throw 'The phase45-hardening staging folder contains unexpected files; it will not be deleted.'
}

$timestamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backupRoot = Join-Path $backendRoot (Join-Path 'backups' "phase45-webhook-hardening-fixed-$timestamp")
New-Item -ItemType Directory -Path $backupRoot -Force | Out-Null
foreach ($relative in @('src/routes/webhook-endpoints.js', 'src/workers/phase45.test.js')) {
    $source = Join-Path $backendRoot $relative
    $destination = Join-Path $backupRoot $relative
    New-Item -ItemType Directory -Path (Split-Path -Parent $destination) -Force | Out-Null
    Copy-Item -LiteralPath $source -Destination $destination -Force
}

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
foreach ($target in $targets) {
    $source = Join-Path $stagingRoot $target.Relative
    $destination = Join-Path $backendRoot $target.Relative
    $content = [System.IO.File]::ReadAllText($source)
    [System.IO.File]::WriteAllText($destination, $content, $utf8NoBom)
}

node --check $routeTarget
if ($LASTEXITCODE -ne 0) { throw 'Webhook router syntax check failed.' }
node --check $testTarget
if ($LASTEXITCODE -ne 0) { throw 'Phase 45 regression test syntax check failed.' }

$installedRoute = [System.IO.File]::ReadAllText($routeTarget)
if (-not $installedRoute.Contains('net.isIP(address) !== 4')) {
    throw 'Installed webhook router does not contain the corrected IPv4 check.'
}
if (-not $installedRoute.Contains('scessaai.account.product_profile.created') -or
    -not $installedRoute.Contains('scessaai.account.product_profile.updated')) {
    throw 'Database product-profile event names were not installed.'
}

Remove-Item -LiteralPath $stagingRoot -Recurse -Force
Write-Host 'Phase 45 webhook hardening applied; syntax checks passed.' -ForegroundColor Green
Write-Host "Backup created at: $backupRoot"
Write-Host 'Removed the staging test copy so it cannot be discovered twice.'
Write-Host 'Next: run npm test. No database or environment changes were made.'
