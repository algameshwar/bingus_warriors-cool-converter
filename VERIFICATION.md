# What was checked

23 December 2026, on one Windows 11 computer with Microsoft Edge and Google Chrome. `test/site.mjs` uses the built site the way a person does and opens every result with FFmpeg, PyMuPDF, Pillow or python-docx. All 38 checks pass in both.

- **Sound and video**: five files in one go, album covers and titles, surround sound, low-rate recordings, upright phone videos, stretched pixels, high dynamic range, sound that ends early, trimming, volume, GIF, hitting a chosen size, cancelling and converting again.
- **Pictures**: sideways photos, see-through pictures, print colours, several pictures into one PDF.
- **PDF**: form answers stay readable after merging and splitting, page order, turning, and plain answers for locked, scanned and damaged files.
- **Documents and data**: accents, older Windows encodings, long numbers, leading zeros, Excel dates, exact JSON numbers, ZIP files with repeated names, unsafe ZIP files, Base64, long emoji names.
- **Privacy**: the page sent nothing during the whole run. It only contacted its own address and jsDelivr, for the video engine.

The page was also looked at 375, 390, 768, 1280 and 1440 pixels wide. Nothing ran off the side.

Not checked: Safari, Firefox, a real phone, and files close to the size limits.

Not explained: in 2 of about 22 full runs the Microsoft Edge tab crashed while a video was being cancelled. It could not be made to happen again in more than 200 cancels in a row, with memory staying under 300 MB, or in six full runs under heavy load. Finished files download by themselves unless that is switched off, so they are safe if it happens.
