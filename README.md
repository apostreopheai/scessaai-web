ScessaAI Plugins frontend update

File to replace:
  src/components/PluginsInterface.tsx

Included changes:
- Imports the existing authenticated backendRequest helper.
- Loads the signed-in user's installed plugin records from GET /api/plugins/installed.
- Persists Add/Remove via PUT /api/plugins/installed/:pluginId.
- Updates UI state only after the backend confirms the operation.
- Displays pending states and prevents duplicate clicks while requests are running.
- Keeps local-only custom entries from being falsely marked as installed.

Before replacing:
1. Make a backup of your current PluginsInterface.tsx.
2. Confirm src/lib/backend-api.ts exports the named function `backendRequest`.
3. Confirm NEXT_PUBLIC_BACKEND_URL points to the backend origin (the current backend defaults to http://localhost:4000).
4. Do not place provider OAuth tokens or API secrets in browser localStorage.

Important scope note:
This update implements persisted installation status only. It does NOT implement provider OAuth, account authorization, MCP server connection, MCP tool discovery, or tool execution. Those remain separate development milestones.

Validation performed here:
- TypeScript/TSX transpilation syntax check passed with zero syntax diagnostics.
- A full project typecheck, ESLint run, browser test, and live Firestore integration test were not run because the complete project workspace and its installed dependencies were not supplied.