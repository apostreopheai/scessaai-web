# ScessaAI — AI attachment integration patch

This patch connects the existing private Supabase chat-attachment storage to the ScessaAI AI chat endpoint. It assumes the earlier Supabase Storage migration has already been applied and `tus-js-client` is installed.

## Replacement files

Copy these files into the project root, preserving the folder structure:

- `src/app/chat/page.tsx` — keeps the existing chat interface and upload cards, creates short-lived signed URLs for completed attachments, and sends attachment references with the chat request.
- `backend/src/server.js` — validates the Firebase UID, Supabase project, private bucket path, signed URL, file type and size before forwarding supported attachments to OpenRouter.
- `src/lib/supabase.ts` — included unchanged from the preceding storage migration for reference. Keep your current file if it already matches the migration version.

## Required backend environment value

In `backend/.env`, add the Supabase project root URL (not `/rest/v1/`):

```dotenv
SUPABASE_URL=https://pkqdsqmwjzzovpuprgev.supabase.co
```

This is a project URL, not a secret. Do not add a service-role key; this implementation uses the signed-in Firebase user's short-lived Supabase signed URLs and does not require a service-role key.

Keep the frontend `.env.local` value as:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://pkqdsqmwjzzovpuprgev.supabase.co
```

The Firebase third-party Auth integration, `chat-attachments` private bucket, and existing RLS policies must remain enabled.

## Supported AI attachment handling

- Images: JPEG, PNG, GIF, WebP — sent as image inputs.
- Documents: PDF, DOC/DOCX, ODT, RTF, PPT/PPTX, CSV, XLS/XLSX, TXT, Markdown, JSON, HTML, XML and common code/text formats — sent as file inputs.
- Video: MP4, MOV and WebM — sent as video inputs; selected model/provider must support video.
- Audio: MP3, WAV, FLAC, M4A, OGG, WebM and AAC — transcribed with OpenRouter Whisper, then included as transcript text. Audio files are limited to 20 MB for AI transcription; larger audio files can still remain in Storage.

One AI request accepts up to 6 attachments and 50 MB combined. The chat composer continues to enforce the 50 MB per-file upload limit. Upload transfer still uses TUS with the recommended 6 MiB chunks.

Attachments are sent through OpenRouter's Responses API. Text-only messages continue to use the existing Chat Completions API. A selected model/provider may not support every modality; in that case the backend returns a clear model-support error rather than silently dropping the attachment.

The frontend generates signed URLs for 10 minutes only when the user sends a message. The backend checks the URL origin, bucket, object path and Firebase UID before forwarding it. The bucket remains private.

## Apply and test

1. Back up the current files, then replace `src/app/chat/page.tsx` and `backend/src/server.js` with the files in this patch.
2. Add `SUPABASE_URL` to `backend/.env` as shown above.
3. Restart the backend so it reads the new environment value:

   ```powershell
   cd C:\Users\USER\scessaai-web\backend
   npm run dev
   ```

4. In a second terminal, start the frontend:

   ```powershell
   cd C:\Users\USER\scessaai-web
   npm run dev
   ```

5. Test in order: one PNG with a prompt, one PDF, one text/document file, then audio/video with a model that supports that input. Also confirm a normal text-only chat still works.
6. Run the production checks:

   ```powershell
   $env:NODE_OPTIONS="--max-old-space-size=4096"
   npm run build
   ```

7. Retest the earlier 42.2 MB upload separately. This code patch adds AI attachment forwarding; it does not prove that large-file upload performance has been verified on the live project.

## Checks performed for this patch

- `node --check backend/src/server.js` passed.
- TypeScript TSX syntax transpilation passed.
- A full local Next.js type-check/build and live Supabase/OpenRouter request still need to be run in the user's project environment.