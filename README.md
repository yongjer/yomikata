# Yomikata

繁體中文 | [English](README.en.md)

反白英文或日文，就能聽到讀音，並看到音標、假名和重音。使用你自己的 Gemini API key。

適合和 [FluentRead](https://github.com/FluentRead/FluentRead) 一起用：網頁翻譯、字幕和生詞本交給它，Yomikata 負責發音。圖片翻譯還在規劃中。

## 安裝

需要 Node.js 22.12 以上（偶數版本）和 Chrome 120 以上。沒有上架 Chrome 線上應用程式商店。

```bash
git clone https://github.com/yongjer/yomikata.git
cd yomikata
npm install
npm run build
```

1. 打開 `chrome://extensions`，開啟右上角的「開發人員模式」。
2. 按「載入未封裝項目」，選 `.output/chrome-mv3` 資料夾（`.output` 是隱藏資料夾，Linux 按 Ctrl+H、Mac 按 Command+Shift+句點顯示）。
3. 在自動打開的設定頁填入 [Gemini API key](https://aistudio.google.com/api-keys) 和每月花費上限。

## 使用

反白文字後按 `Alt+Shift+Y`（Mac 是 `Option+Shift+Y`），或按右鍵選「用 Yomikata 發音」。

- 單字和整句都能播放，也可以放慢。
- 有多種讀音的字，會依整句判斷，並標出這一句用的是哪一個。
- 聽過的內容存在你的電腦，重播不花錢。

## 費用與額度

- 只有一種讀音的單字，一個不到 0.001 美元（2026 年 12 月實測；2027 年起 Google 的單價加倍後仍是）。多音字和整句會貴一些。
- 達到你設定的上限就停止呼叫。金額是估算，以 Google 帳單為準。
- 剛付費的帳號（Tier 1）每天只能用主要語音 100 次，用完會自動改用備援語音並標示。

## 隱私

你按下發音時，反白的文字和所在句子會送到 Google 的 Gemini API。API key 只存在你的電腦，網頁讀不到。沒有其他伺服器，Yomikata 也不收集資料。如果用的是 Google 的免費額度，Google 可能會用送出的內容改進產品，見 [Gemini API 條款](https://ai.google.dev/gemini-api/terms)。

## 開發

`npm run check` 會跑型別檢查、單元測試、建置和 Chromium 端對端測試。第一次要先執行 `npx playwright install chromium`。

## 授權

程式碼採 GPL-3.0。字典資料另有授權，見 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
