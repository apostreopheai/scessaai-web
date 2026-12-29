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