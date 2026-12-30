# Yomikata

Chrome (MV3) extension that adds two things FluentRead lacks: pronunciation (done) and image translation (planned). The agreed behaviour is in `docs/SPEC.md`; read it before changing what the user sees. Current state: `HANDOFF.md`. Next work: `TASK.md`.

## Commands

- `npm run check`: types, unit tests, production build, end-to-end test in Chromium. Must pass before work is called done.
- `npm run dict`: rebuilds `public/dict/` from pinned upstream commits.
- `GEMINI_API_KEY=... node scripts/live-check.mts <dir>`: 24 heteronyms against the real API. Costs a few cents and about 36 of the 100 daily TTS requests; add `TEXT_ONLY=1` to skip audio.

## Layout

| Path | Role |
|---|---|
| `src/entrypoints/background.ts` | Shortcut, menu, analysis, budget, message routing |
| `src/entrypoints/panel.ts` | Panel, injected only when the user asks (activeTab) |
| `src/entrypoints/offscreen/` | TTS requests, playback, audio cache |
| `src/lib/analyze.ts` | Decides the reading and the exact text sent to TTS |
| `src/lib/speech.ts` | Cache, then main voice, then fallback voice |
| `src/lib/pricing.ts` | Models and dated prices |

## Things that are easy to break

- The offscreen page needs a second reason besides `AUDIO_PLAYBACK`; with that alone Chrome closes it after 30 silent seconds and kills a running request.
- Telling the TTS model how to read a word (`style`) does not work reliably. Change the text instead: kana for Japanese, the whole sentence for English.
- `thinking_level: "minimal"` is rejected by gemini-3.8-flash; `low` is the lowest.
- A 429 with `retry-after` over 60 seconds is the daily quota; under that it is the per-minute limit.
- The API key is readable only by extension pages. Never send it to `panel.ts`.
- Every billed call must reach `charge()`, including answers that turn out unusable.
- All user-visible text lives in `public/_locales/` in both languages.
