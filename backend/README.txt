ScessaAI Phase 45 Webhook Hardening — Corrected Patch

This supersedes the earlier webhook-hardening patch.

Fixes:
1. Removes a duplicate IPv4 validator that was overriding the newer CIDR-based validator. The duplicate used net.isIPv4() !== 4 even though Node's net.isIPv4() returns a boolean; this rejected every IPv4 address, including valid public endpoints. The remaining validator uses net.isIP(address) !== 4 and CIDR checks.
2. Retains exact product-profile event names emitted by the database trigger: scessaai.account.product_profile.created / updated.
3. Adds regression checks that there is exactly one authoritative IPv4 validator and that public IPv4 addresses pass while special-use/non-routable addresses fail.
4. Installer backs up the two destination files, syntax-checks them, then removes the known phase45-hardening staging folder after verifying it contains exactly the two expected patch files. This prevents the nested staged test from being discovered and run a second time (and failing its relative job-handlers import).

Install from the backend root:
  Expand-Archive -LiteralPath .\scessaai-phase45-webhook-hardening-fixed.zip -DestinationPath . -Force
  powershell -NoProfile -ExecutionPolicy Bypass -File .\apply-phase45-webhook-hardening.ps1
  npm test

Expected test count: 30 (28 existing tests plus two hardening regression tests).

No SQL migration, database data change, or .env change is performed.
