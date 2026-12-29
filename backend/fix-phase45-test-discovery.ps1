param(
    [string]$BackendRoot = (Get-Location).Path
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$BackendRoot = [System.IO.Path]::GetFullPath($BackendRoot)
$packagePath = Join-Path $BackendRoot 'package.json'
if (-not (Test-Path -LiteralPath $packagePath -PathType Leaf)) {
    throw "package.json was not found in backend root: $BackendRoot"
}

$runnerRelativePath = 'scripts/run-tests.js'
$runnerPath = Join-Path $BackendRoot $runnerRelativePath
$runnerDirectory = Split-Path -Parent $runnerPath
New-Item -ItemType Directory -Path $runnerDirectory -Force | Out-Null

$timestamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backupRoot = Join-Path $BackendRoot (Join-Path 'backups' "phase45-test-discovery-$timestamp")
New-Item -ItemType Directory -Path $backupRoot -Force | Out-Null
Copy-Item -LiteralPath $packagePath -Destination (Join-Path $backupRoot 'package.json') -Force
if (Test-Path -LiteralPath $runnerPath -PathType Leaf) {
    Copy-Item -LiteralPath $runnerPath -Destination (Join-Path $backupRoot 'run-tests.js') -Force
}

$runnerSource = @'
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..");
const SKIP_DIRECTORIES = new Set([
  ".git",
  ".next",
  ".cache",
  "node_modules",
  "backups",
  "build",
  "coverage",
  "dist",
  "phase45-update",
]);
const TEST_FILE_PATTERN = /\.(?:test|spec)\.(?:cjs|mjs|js)$/i;

function collectTestFiles(directory, output = []) {
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRECTORIES.has(entry.name)) {
        collectTestFiles(fullPath, output);
      }
      continue;
    }
    if (entry.isFile() && TEST_FILE_PATTERN.test(entry.name)) {
      output.push(path.relative(ROOT, fullPath));
    }
  }
  return output;
}

const testFiles = collectTestFiles(ROOT).sort();
if (testFiles.length === 0) {
  process.stderr.write("No .test/.spec JavaScript files were found.\n");
  process.exit(1);
}

process.stdout.write(
  `Running ${testFiles.length} test file(s); excluding backups and generated folders.\n`
);
const result = spawnSync(process.execPath, ["--test", ...testFiles], {
  cwd: ROOT,
  stdio: "inherit",
});

if (result.error) {
  process.stderr.write(`${result.error.message}\n`);
  process.exit(1);
}
process.exit(typeof result.status === "number" ? result.status : 1);
'@

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($runnerPath, $runnerSource, $utf8NoBom)

$package = Get-Content -LiteralPath $packagePath -Raw -Encoding UTF8 | ConvertFrom-Json
if (-not $package.scripts) {
    $package | Add-Member -NotePropertyName 'scripts' -NotePropertyValue ([pscustomobject]@{})
}
$package.scripts | Add-Member -NotePropertyName 'test' -NotePropertyValue 'node scripts/run-tests.js' -Force
$packageJson = $package | ConvertTo-Json -Depth 50
[System.IO.File]::WriteAllText($packagePath, $packageJson + [Environment]::NewLine, $utf8NoBom)

& node --check $runnerPath
if ($LASTEXITCODE -ne 0) {
    throw "Syntax check failed for $runnerRelativePath. Backup: $backupRoot"
}

$updatedPackage = Get-Content -LiteralPath $packagePath -Raw -Encoding UTF8 | ConvertFrom-Json
if ($updatedPackage.scripts.test -ne 'node scripts/run-tests.js') {
    throw 'package.json test script was not updated as expected.'
}

Write-Host ''
Write-Host 'Test discovery updated successfully.' -ForegroundColor Green
Write-Host 'All existing test directories remain discoverable; backups are excluded.'
Write-Host "Backup created at: $backupRoot"
Write-Host 'Next: run npm test.'
