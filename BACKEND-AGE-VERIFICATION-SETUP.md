# ScessaAI Yoti Age Verification Integration

This integration uses Yoti's hosted Age Verification UI. The ScessaAI backend creates a per-user Yoti session and later retrieves the result directly from Yoti. The browser never receives the Yoti API key.

## Files to place

1. `app-opening-flow.tsx` → `src/components/app-opening-flow.tsx`
2. `chat-workspace.tsx` → `src/components/chat-workspace.tsx`
3. `age-verification.js` → `backend/src/routes/age-verification.js`
4. Run `age-verification.sql` once in the Supabase SQL Editor.

## Backend server integration

In `backend/src/server.js`, add this import beside the existing route imports near the top:

```js
const { createAgeVerificationRouter } = require("./routes/age-verification");
```

Then add this router mount after the existing webhook router and before the 404 handler:

```js
app.use(
  createAgeVerificationRouter({
    getSupabase,
    requireFirebaseUser,
    requireSupabaseUser,
    requireProductPermission,
    productId: SCESSAAI_PRODUCT_ID,
  })
);
```

Do not create a second Express app or a second server. Keep the existing `app.listen` unchanged.

## Backend environment variables

Add these to the existing `backend/.env` (and to the backend hosting environment for production):

```env
YOTI_AGE_API_KEY=YOUR_YOTI_AGE_API_KEY
YOTI_AGE_SDK_ID=YOUR_YOTI_CLIENT_SDK_ID
SCESSAAI_MINIMUM_AGE=SET_THE_PRODUCT_MINIMUM_AGE
SCESSAAI_FRONTEND_URL=http://localhost:3000
```

`SCESSAAI_MINIMUM_AGE` must be an integer from 13 to 120. It is intentionally not guessed in code. Set it to the age policy ApostreopheAI has approved for ScessaAI. For production, set `SCESSAAI_FRONTEND_URL` to the existing HTTPS app origin, with no trailing slash. Keep the Yoti API key only in the backend environment. Do not put it in `.env.local`, `NEXT_PUBLIC_*`, frontend code, or Git.

## Yoti service setup

Yoti's documentation says to create a service in Yoti Hub under **Age checks → Age verification**. The service provides a Client SDK ID and API key. The organisation onboarding and provider approval must be completed before live sessions can be created. If the provider account requires a company representative or contractual approval, have an authorised adult/company representative handle that step.

The integration uses Yoti's hosted age estimation method with an `OVER` threshold. The hosted flow retains Yoti's biometric-consent flow (`block_biometric_consent: false`). ScessaAI's database stores only the provider session reference and the final status; it does not persist images, dates of birth, or the raw provider result. Yoti processes the check under its own service and privacy terms.

## Verification and Skip behaviour

- **Verify** opens the Yoti hosted flow. On callback, the backend verifies the result and only `COMPLETE` for the configured `OVER` threshold sets `onboarding.ageVerificationStatus = "verified"`.
- **Skip** leaves onboarding and signs out the current account. It does not mark the user verified and does not open ChatScreen. The age gate remains until provider verification succeeds.

This is deliberate: a Skip action must not become a way to bypass the age check.

## Local validation

1. Run the SQL migration once.
2. Add backend env values (never paste the secrets into chat).
3. Add the router import and mount.
4. Restart the backend.
5. Run `npm run build` in the frontend and test a Yoti session using the provider-enabled credentials.

A code-level syntax/transpilation check has been run on the supplied files. A live Yoti session cannot be tested until valid Yoti Hub credentials and the approved service are configured.