# 一盞燈・聖誕卡

- `index.html`：互動卡片，需經由網頁伺服器開啟（例如 `python3 -m http.server`）。喚醒星星 → 點亮村莊 → 佈置聖誕樹 → 祝福。
- `christmas.mp4`：52 秒影片版（1920×1080）。
- `film.js`：所有畫面；`card.js`：互動；`music.py`：《平安夜》編曲與音效合成。

改了 `film.js` 的畫面後，重新產生素材（需要 Playwright、NumPy、ffmpeg）：

```sh
node bake.js                 # 圖層 → art/，亮燈時間 → events.json
python3 music.py out         # out/film.wav、out/loop.wav
ffmpeg -ss 0.25 -t 46.8 -i out/loop.wav -af afade=t=out:st=45.4:d=1.4,volume=2dB,alimiter=limit=0.95 -b:a 128k music.mp3
(printf 'window.MUSIC = "'; base64 -w0 music.mp3; printf '";\n') > music.js
node render.js frames        # 影片逐格
ffmpeg -framerate 30 -i frames/f_%05d.jpg -i out/film.wav -vf hqdn3d=1.5:1.5:4:4,format=yuv420p -c:v libx264 -crf 23 -maxrate 4M -bufsize 8M -c:a aac -b:a 192k christmas.mp4
```

字體皆為 SIL Open Font License 1.1，只保留用到的字：Imperial Script（Robert Leuschke）、辰宇落雁體（Copyright (c) 2022, Wang, Li-Yu & Liu, Wei-Chen；`text.woff2` 為改名後的子集）、Noto Serif TC。授權全文：https://openfontlicense.org
