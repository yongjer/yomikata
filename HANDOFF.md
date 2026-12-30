# Handoff

Updated 2026-12-30.

## State

M1 (pronunciation) is built and passes `npm run check`: 46 unit tests and 19 end-to-end steps in Chromium with a mock API. Published at https://github.com/yongjer/yomikata.

Also checked by hand against the real API, with the production build and real key presses on a virtual display:

| Check | Result |
|---|---|
| Reading chosen for 24 heteronyms | 24/24, in two separate runs |
| Time to sound, ordinary word | 0.6 to 0.9 s; replay about 0.06 s |
| Time to sound, Japanese heteronym | about 2 to 3 s |
| Japanese whole sentence | usually 3 to 4 s; 1 of 12 took about 6 s, over the 5 s target |

These runs used the fallback voice, because that day's 100 requests for the main voice were spent on experiments. Audio was judged by local recognition models, which disagree on a few clips; nobody has listened yet.

## Real-browser check, 2026-12-30

Installed unpacked in Chrome 159 on Ubuntu 26.04. On Wikipedia, an English word (normal and slow), its sentence, and Japanese 入る (chose はいる) all played, measured on the sound output. について played with the fallback-voice notice. The others showed no notice, which means the main voice according to the code; this was not confirmed separately.

## Not verified

- Whether the pronunciation sounds right to a human ear.
- The PDF viewer and other pages that refuse the panel (code path exists: sound only, red "!" badge on error).
- macOS.

## Known limits

- Double-clicking Japanese text selects whatever Chrome segments. A non-dictionary piece such as について goes through the sentence route: about 4 s to sound.
- Kana input can lose the pitch accent of homophones; the panel says so.
- Selections inside cross-origin iframes work from the right-click menu, not from the shortcut.
- `npm audit` reports `domutils` through WXT. It is a build tool only and has no fixed release.
