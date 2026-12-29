# ScessaAI App Opening Workflow

This package wires the app entry route into the existing ChatScreen and adds the two requested opening paths.

## Included files

- `src/app/page.tsx` — bare root domain (`https://your-domain/`) opens the ScessaAI entry flow.
- `src/app/verification/page.tsx` — browser verification screen at `/verification`.
- `src/app/login/page.tsx` — sign-in screen at `/login`.
- `src/app/profile-setup/page.tsx` — name and username setup at `/profile-setup`.
- `src/app/age-verification/page.tsx` — age step at `/age-verification`.
- `src/app/chat/page.tsx` — ChatScreen at `/chat`.
- `src/components/scessaai-app-page.tsx` — shared entry shell for all stages.
- `src/components/chat-workspace.tsx` — existing ChatScreen workspace, moved without UI changes.
- `src/components/app-opening-flow.tsx` — Cloudflare, returning-session, sign-in, profile and age-skip flow; updates the URL as stages change.
- `src/app/api/turnstile/verify/route.ts` — server-side Cloudflare Turnstile verification.
- `public/icons/scessa-logo.svg` — original logo asset, unchanged.
- `public/icons/scessa-logo-loader.svg` — same original SVG paths; only the outer badge path is animated. Pointer stays still.
- `public/videos/space-login-background.mp4` — generated looping space background video.
- `INSTALLATION/backend-auth-bootstrap-route.js.txt` — required Express route for first-time Firebase-to-Supabase account provisioning.

## Install

Copy the included paths into the ScessaAI Next.js project, preserving the folder structure. Replace the existing `src/app/page.tsx` and `src/app/chat/page.tsx`; add the new route pages, shared components, verification API route, logo assets and video. The root path stays clean (`https://your-domain/`); each flow screen then gets its own route on the same domain.

Do not replace your existing Firebase configuration, Supabase client, global layout, settings interface, or existing email OTP route handlers.

## Opening and onboarding URLs

All screens stay on the existing hostname. Only the path changes:

- App opening: `/`
- Cloudflare verification: `/verification`
- Login: `/login`
- Name and username: `/profile-setup`
- Age verification: `/age-verification`
- ChatScreen: `/chat`

The flow changes these paths in-place without changing the hostname, DNS, nameservers, CNAME records, hosting, or domain configuration. The routes also have page files, so direct visits and browser refreshes resolve correctly. A successful Turnstile check is remembered for up to 30 minutes in the current browser tab.

## Environment

The frontend needs:

```env
NEXT_PUBLIC_BACKEND_URL=https://your-existing-scessaai-backend
NEXT_PUBLIC_CLOUDFLARE_TURNSTILE_SITE_KEY=your-turnstile-site-key
```

The Next.js server needs:

```env
CLOUDFLARE_TURNSTILE_SECRET_KEY=your-turnstile-secret-key
```

Register both localhost and the production hostname in the Cloudflare Turnstile widget configuration. Keep the secret key server-only; never prefix it with `NEXT_PUBLIC_`.

The app's existing Firebase Auth providers (Google, GitHub and Twitter/X) must remain enabled. The existing email OTP API routes must also remain available at `/api/auth/email/send-code` and `/api/auth/email/verify-code`.

## Supabase account provisioning prerequisite

The existing account and settings endpoints require a Firebase UID to resolve to an active `ecosystem_identities` record, an active `ecosystem_users` row, and an active `ecosystem_product_memberships` row. The current backend code exposes `/api/auth/supabase-role`, `/api/account`, and `/api/settings`, but does not expose the new-account bootstrap route.

Add the route in `INSTALLATION/backend-auth-bootstrap-route.js.txt` to the existing `backend/src/server.js`. It calls the existing database RPC `provision_firebase_identity`, then creates the ScessaAI product membership only when one does not already exist. It does not reactivate a suspended or revoked membership. The route uses the existing server-side Supabase service credential; no database secret is sent to the browser.

The frontend calls `/api/auth/bootstrap` before loading `/api/account` and `/api/settings`. For compatibility, an HTTP 404 from an older backend is ignored for existing mapped accounts; a new unmapped user will still be unable to complete profile setup until this backend route is deployed.

## Age verification status

The age step is present and can be skipped. No age-verification provider is connected in this package, so the screen explicitly says that no verification has occurred. Skip is saved as `onboarding.ageVerificationStatus = "skipped"`; it is never stored as `verified`.

## Multiple account sessions and logout

The ChatScreen supports at least two independently persisted Firebase account sessions in the same browser. The first account uses the existing default Firebase Auth instance; each additional account gets its own named Firebase App/Auth instance with browser-local persistence. The profile menu lists saved accounts, lets the user switch between accounts, and provides an Add another account action. Each account's local chat workspace is stored separately by Firebase UID.

Switching accounts uses the already-restored Firebase session and then sends that account's own ID token with backend requests. It does not require an `/api/auth/account/switch` backend endpoint. Logging out signs out only the currently selected Firebase Auth instance; other saved account sessions remain on this device. After logout, the app-level flow returns to `/login` on the same domain without repeating Cloudflare verification in the current tab. Signing in again uses the selected account's Auth instance.

## Loader behaviour

There is no fixed-duration loader timer. The returning-user loader remains visible while Firebase restores its persisted session and while the backend loads the account and settings. The ChatScreen is then mounted under the same logo loader until its own Firebase auth observer is ready.

## Validation limits

TypeScript/JSX transpilation and the generated MP4's codec/dimensions are checked. A full Next.js build and live browser/provider/Cloudflare/Supabase end-to-end test were not possible in this isolated file workspace. Complete local and production validation is required before deployment.