# IMPRINT brand discovery

A hosted interview Ava runs with a client: a brand status check, then up to 20 discovery questions. Answers save as the client goes. Imprint reads them at `/admin`.

The studio key is the `IMPRINT_ADMIN_KEY` environment variable. It is not stored in this repository. On the published app, copy it from the Secrets card in this chat, or from Apps → App Secrets. To change it, replace that secret and republish is not required: the next request uses the new value.

Optional language models: Gemini is primary (`IMPRINT_GEMINI_API_KEY`, falling back to the existing `IMPRINT_LLM_API_KEY`) using `gemini-2.5-flash` then `gemini-2.0-flash`. OpenRouter is the backup (`IMPRINT_OPENROUTER_API_KEY` from https://openrouter.ai/keys) using `google/gemini-2.5-flash` then `openai/gpt-4o-mini`. Override the Gemini base and first model with `IMPRINT_LLM_BASE_URL` and `IMPRINT_LLM_MODEL`. If every call fails, Ava still adapts with the built-in rules.

Naming research uses `FIRECRAWL_API_KEY` when it is set, and waits out Firecrawl 429 windows instead of switching search providers. Naming model calls stay on OpenRouter (`IMPRINT_AVA_CLIENT_KEY`) and fall back to the direct OpenAI API when `OPENAI_API_KEY` is set. Optional `IMPRINT_OPENAI_NAMING_MODEL` overrides the OpenAI model id.

```bash
npm test
npm run dev
```

For a local admin desk, start the server with `IMPRINT_ADMIN_KEY` set in the environment. Do not commit that value.

## V151 direct source patch (not deployed)

- Existing Heart MP3s and manifest preserved byte-for-byte. Playback waits for `ended`, retries interrupted prerecorded clips once, then tries an explicit voice fallback. Failed playback stops the sequence and displays replay/typing options. The user may explicitly skip audio. Microphone capture waits for final recognition results, avoids parallel restart handlers, and uses the complete temporary recording when live captions have gaps. There is no automatic audio upload in V151; older stored recordings are not removed automatically.
- Migration `004_answer_history.sql` adds answer revision history, transcript provenance, historical follow-ups and review drafts. Existing answers are imported as a legacy baseline; earlier overwritten data cannot be recovered. Backup database before migration. New exports use `imprint.discovery.v2` with session-specific IDs and separate raw evidence and unapproved draft.
- The review screen supports manual wording confirmation, restore, flagged core gaps, persistence and exports. This is **not** the complete AI refinement, contradiction-resolution, final approval, PDF/Word or research module. Do not treat draft confirmation as official client approval.

Deployment: use a staging copy of the existing app and its approved secrets configuration (do not copy secrets into source). Install dependencies (`npm ci`), run `npm test`, `npx tsc --noEmit`, then `npm run build` with a backed-up staging database. Existing build script applies migrations to the configured database. Do not point this build at production until staging passes. Verify real playback/microphone on Chrome/Edge and Safari/iOS, including pauses, final words, permission denial, replay, skip, mode switch, reconnect, export, review stale-data behavior and two separate sessions. Verify migrations and old/new sessions before deploying. Update hosted source only after these checks. No hosted deployment was changed by this patch.
