# Yomikata

[繁體中文](README.md) | English

Select English or Japanese text on a web page to hear it, and see its IPA, kana and pitch accent. Uses your own Gemini API key.

It is meant to run next to [FluentRead](https://github.com/FluentRead/FluentRead), which handles page translation, subtitles and vocabulary lists. Yomikata handles pronunciation. Image translation is planned.

## Install

You need Node.js 22.12 or later (an even-numbered release) and Chrome 120 or later. Yomikata is not on the Chrome Web Store.

```bash
git clone https://github.com/yongjer/yomikata.git
cd yomikata
npm install
npm run build
```

1. Open `chrome://extensions` and turn on Developer mode at the top right.
2. Click "Load unpacked" and choose the `.output/chrome-mv3` folder. `.output` is hidden: press Ctrl+H on Linux or Command+Shift+Period on a Mac to show it.
3. The settings page opens by itself. Enter a [Gemini API key](https://aistudio.google.com/api-keys) and a monthly spending cap.

## Use

Select some text and press `Alt+Shift+Y` (`Option+Shift+Y` on a Mac), or right-click and choose "Pronounce with Yomikata".

- Play the word or the whole sentence, at normal or slow speed.
- When a word has several readings, the sentence decides, and the one used here is marked.
- Audio you have heard is saved on your computer, so replaying it is free.

## Cost and quota

- A word with one reading costs less than 0.001 USD (measured in December 2026, and still true after Google doubles its prices in 2027). Words with several readings and whole sentences cost more.
- Calls stop when your cap is reached. The amount is an estimate; Google's bill is what counts.
- A new paid account (Tier 1) gets 100 requests a day for the main voice. After that, Yomikata switches to a backup voice and says so.

## Privacy

When you ask for a pronunciation, the selected text and its sentence are sent to Google's Gemini API. The API key stays on your computer, where web pages cannot read it. There is no other server, and Yomikata collects nothing. Google may use text sent on its unpaid quota to improve its products; see the [Gemini API terms](https://ai.google.dev/gemini-api/terms).

## Development

`npm run check` runs type checks, unit tests, the build and end-to-end tests in Chromium. Run `npx playwright install chromium` once first.

## License

The code is GPL-3.0. The dictionary data has its own licenses; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
