$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$backendRoot = $PSScriptRoot
$bundleRoot = Join-Path $backendRoot 'phase45-update'

if (-not (Test-Path -LiteralPath $bundleRoot -PathType Container)) {
    throw "Bundle folder not found: $bundleRoot. Extract the complete ZIP into the backend root first."
}

$fileMap = @(
    @{ Bundle = 'src/routes/webhook-endpoints.js'; Target = 'src/routes/webhook-endpoints.js' },
    @{ Bundle = 'src/workers/ecosystem-worker.js'; Target = 'src/workers/ecosystem-worker.js' },
    @{ Bundle = 'src/workers/ecosystem-worker.test.source'; Target = 'src/workers/ecosystem-worker.test.js' },
    @{ Bundle = 'src/workers/job-handlers.js'; Target = 'src/workers/job-handlers.js' },
    @{ Bundle = 'src/workers/job-queue.js'; Target = 'src/workers/job-queue.js' },
    @{ Bundle = 'src/workers/job-queue.test.source'; Target = 'src/workers/job-queue.test.js' },
    @{ Bundle = 'src/workers/phase45.test.source'; Target = 'src/workers/phase45.test.js' },
    @{ Bundle = 'src/workers/phase45-smoke.js'; Target = 'src/workers/phase45-smoke.js' }
)

foreach ($entry in $fileMap) {
    $sourcePath = Join-Path $bundleRoot $entry.Bundle
    if (-not (Test-Path -LiteralPath $sourcePath -PathType Leaf)) {
        throw "Required Phase 45 file is missing: $sourcePath"
    }
}

$timestamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backupRoot = Join-Path $backendRoot (Join-Path 'backups' "phase45-$timestamp")
New-Item -ItemType Directory -Path $backupRoot -Force | Out-Null

$backupTargets = @(
    'src/server.js',
    'package.json'
) + @($fileMap | ForEach-Object { $_.Target })

foreach ($relativePath in ($backupTargets | Select-Object -Unique)) {
    $sourcePath = Join-Path $backendRoot $relativePath
    if (Test-Path -LiteralPath $sourcePath -PathType Leaf) {
        $destinationPath = Join-Path $backupRoot $relativePath
        $destinationDirectory = Split-Path -Parent $destinationPath
        New-Item -ItemType Directory -Path $destinationDirectory -Force | Out-Null
        Copy-Item -LiteralPath $sourcePath -Destination $destinationPath -Force
    }
}

foreach ($entry in $fileMap) {
    $sourcePath = Join-Path $bundleRoot $entry.Bundle
    $destinationPath = Join-Path $backendRoot $entry.Target
    $destinationDirectory = Split-Path -Parent $destinationPath
    New-Item -ItemType Directory -Path $destinationDirectory -Force | Out-Null
    Copy-Item -LiteralPath $sourcePath -Destination $destinationPath -Force
}

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

# Enforce self-service permission. Cross-account webhooks.manage is not used by these routes.
$routePath = Join-Path $backendRoot 'src/routes/webhook-endpoints.js'
$routeText = [System.IO.File]::ReadAllText($routePath)
$routeText = [regex]::Replace(
    $routeText,
    'requireProductPermission\(\s*["'']webhooks\.manage["'']\s*\)',
    'requireProductPermission("webhooks.manage_self")'
)
if (-not $routeText.Contains('webhooks.manage_self')) {
    throw 'Webhook route does not contain the required webhooks.manage_self permission.'
}
[System.IO.File]::WriteAllText($routePath, $routeText, $utf8NoBom)

# Merge the router into the existing Express server without replacing server.js.
$serverPath = Join-Path $backendRoot 'src/server.js'
if (-not (Test-Path -LiteralPath $serverPath -PathType Leaf)) {
    throw "Backend entry point not found: $serverPath"
}
$serverText = [System.IO.File]::ReadAllText($serverPath)
$requireLine = 'const { createWebhookEndpointsRouter } = require("./routes/webhook-endpoints");'

if (-not $serverText.Contains('const { createWebhookEndpointsRouter }')) {
    $appMarker = 'const app = express();'
    if (-not $serverText.Contains($appMarker)) {
        throw 'Could not find the Express app marker in src/server.js; no server rewrite was attempted.'
    }
    $serverText = $serverText.Replace($appMarker, "$requireLine`r`n`r`n$appMarker")
}

if (-not [regex]::IsMatch($serverText, 'app\.use\(\s*createWebhookEndpointsRouter\(')) {
    $routeMount = @'
// Phase 45: authenticated, per-user webhook endpoint management.
app.use(
  createWebhookEndpointsRouter({
    getSupabase,
    requireFirebaseUser,
    requireSupabaseUser,
    requireProductPermission,
    productId: SCESSAAI_PRODUCT_ID,
  })
);

'@
    $notFoundMarker = '// 404 handler'
    $markerIndex = $serverText.IndexOf($notFoundMarker, [System.StringComparison]::Ordinal)
    if ($markerIndex -lt 0) {
        throw 'Could not find the 404 handler marker in src/server.js; no route mount was inserted.'
    }
    $serverText = $serverText.Insert($markerIndex, $routeMount)
}
[System.IO.File]::WriteAllText($serverPath, $serverText, $utf8NoBom)

# Preserve every existing package script and add the Phase 45 commands.
$packagePath = Join-Path $backendRoot 'package.json'
$package = Get-Content -LiteralPath $packagePath -Raw -Encoding UTF8 | ConvertFrom-Json
if (-not $package.scripts) {
    $package | Add-Member -NotePropertyName scripts -NotePropertyValue ([pscustomobject]@{})
}
$package.scripts | Add-Member -NotePropertyName 'worker' -NotePropertyValue 'node src/workers/ecosystem-worker.js' -Force
$package.scripts | Add-Member -NotePropertyName 'worker:smoke' -NotePropertyValue 'node src/workers/phase45-smoke.js' -Force
$packageJson = $package | ConvertTo-Json -Depth 30
[System.IO.File]::WriteAllText($packagePath, $packageJson + [Environment]::NewLine, $utf8NoBom)

$checks = @(
    'src/server.js',
    'src/routes/webhook-endpoints.js',
    'src/workers/ecosystem-worker.js',
    'src/workers/ecosystem-worker.test.js',
    'src/workers/job-handlers.js',
    'src/workers/job-queue.js',
    'src/workers/job-queue.test.js',
    'src/workers/phase45.test.js',
    'src/workers/phase45-smoke.js'
)
foreach ($relativePath in $checks) {
    & node --check (Join-Path $backendRoot $relativePath)
    if ($LASTEXITCODE -ne 0) {
        throw "Syntax check failed: $relativePath. Backup: $backupRoot"
    }
}

Write-Host ''
Write-Host 'Phase 45 files integrated and syntax checks passed.' -ForegroundColor Green
Write-Host "Backup created at: $backupRoot"
Write-Host 'Next: run npm test, then npm run worker:smoke while the queues are idle.'
