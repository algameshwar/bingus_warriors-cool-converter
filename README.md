# bingus_warriors cool converter

**Still** converts sound, video, pictures, documents, PDFs and ZIP files, many at once, without uploading them.

- **Website:** https://algameshwar.github.io/bingus_warriors-cool-converter/
- **Windows:** [Still-Toolbox-Windows.zip](https://github.com/algameshwar/bingus_warriors-cool-converter/releases/latest/download/Still-Toolbox-Windows.zip). Extract it and open **Start Still.vbs**.
- **Android:** [Still-Android.apk](https://github.com/algameshwar/bingus_warriors-cool-converter/releases/latest/download/Still-Android.apk). Open it on the phone.

YouTube to MP3 needs one of the two apps, because YouTube does not let websites fetch its videos.

## What the website does

| Tool | Formats |
|---|---|
| Audio | MP3, M4A, WAV, FLAC, OGG, also out of a video. Trim, even out the volume. |
| Video | MP4, WebM, MKV, GIF. Trim, make smaller, remove the sound. |
| Shrink video | Makes a video fit under a size you pick. |
| Pictures | JPG, PNG, WebP or one PDF. Resize. |
| Documents | Word, PowerPoint, PDF, web pages and text to PDF, Word or text; Excel and CSV; both to JSON. |
| PDF | Merge, split, keep some pages, turn, make smaller, take out the text. |
| ZIP and data | Pack and unpack ZIP, JSON and CSV, checksums, Base64. |

Files are read and converted inside the page. There is no account, no statistics and no conversion server. Sound and video use FFmpeg, about 32 MB, which is downloaded the first time from jsDelivr or unpkg and only runs if it is exactly the expected file.

## Limits

- Sound and video: 256 MB each. Everything else: 100 MB each. A phone may run out of memory sooner. The apps take much larger files and are much faster with video.
- Documents keep their words, not their layout or pictures. PDFs made from text hold Western European letters only, and the page says so instead of writing wrong ones. The Windows app has neither limit.
- Scanned pages have no text to take out, and PDFs with a password need an app.
- Excel files give the first sheet, with the results that were saved in it.
- ZIP: up to 200 files and 200 MB when opened.

## Working on it

Needs Node.js 20.19 or 22.12 and newer.

    npm ci
    npm run dev
    npm run build

`npm run build` writes the site to `docs/`, which GitHub Pages serves from `main`. Commit both.

`src/app.js` and `src/styles.css` are copies of the apps' own page. `src/browser.js` answers in place of the app, and the other files in `src/` do the converting.

`test/site.mjs` drives the built site in Microsoft Edge (or Chrome, with `CHANNEL=chrome`) and opens every result with other software. It needs the Windows app for its test files and tools:

    set STILL_APP=C:\path\to\Still-Toolbox
    %STILL_APP%\bin\python\python.exe %STILL_APP%\test\fixtures.py fixtures %STILL_APP%\bin\ffmpeg.exe
    node test\site.mjs fixtures

## Licence

GPL-3.0-or-later, see LICENSE. Everything else included keeps its own licence, see public/THIRD-PARTY-NOTICES.txt.

Do not commit personal media, conversion history, application data, credentials, Android signing keys or build caches.
