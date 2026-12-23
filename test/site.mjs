// Drives the built site in a real browser, converts awkward files and opens every result with other software.
//   STILL_APP=<folder of Still for Windows> node test/site.mjs <fixtures> [part of a check's name]
// The fixtures come from test/fixtures.py in that folder. SITE=<address> checks a published copy instead of docs/.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const app = process.env.STILL_APP, fixtures = path.resolve(process.argv[2]), only = process.argv[3] || '';
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'still-site-')), docs = path.resolve(import.meta.dirname, '../docs');
const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', woff2: 'font/woff2', txt: 'text/plain' };
const server = http.createServer((q, r) => {
  const file = path.join(docs, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!file.startsWith(docs) || !fs.existsSync(file)) return r.writeHead(404).end();
  r.writeHead(200, { 'Content-Type': types[file.split('.').pop()] || 'application/octet-stream' }).end(fs.readFileSync(file));
});
await new Promise(ready => server.listen(0, '127.0.0.1', ready));
const site = process.env.SITE || `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ channel: process.env.CHANNEL || 'msedge' }), page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const wrong = [], hosts = new Set();
page.on('request', q => { if (q.method() !== 'GET') wrong.push(`${q.method()} ${q.url()}`); if (/^http/.test(q.url())) hosts.add(new URL(q.url()).host); });
page.on('pageerror', e => wrong.push(e.message));
page.on('response', r => { if (r.status() >= 400) wrong.push(`${r.status()} ${r.url()}`); });
await page.goto(site); await page.waitForSelector('#convert:enabled');

const jobsNow = () => page.evaluate(() => StillBrowser.api('/api/jobs'));
async function until(ready, limit = 300000) {
  for (const end = Date.now() + limit; Date.now() < end; await new Promise(done => setTimeout(done, 200))) { const jobs = await jobsNow(); if (ready(jobs)) return jobs; }
  throw new Error('still running after the time limit');
}
/** Uses the page the way a person does, and returns the finished files. */
async function convert(names, tool, options = {}, as) {
  const files = [names].flat().map(n => as ? { name: as, mimeType: '', buffer: fs.readFileSync(path.join(fixtures, n)) } : path.join(fixtures, n));
  await page.click(`#tools [data-tool=${tool}]`); if (tool !== 'files') await page.setInputFiles('#file-input', files);
  if (await page.isVisible('#error')) throw new Error(await page.textContent('#error'));
  for (const [name, value] of Object.entries(options)) {
    await page.$$eval('#settings details', all => all.forEach(d => { d.open = true; }));
    if (typeof value === 'boolean') await page.setChecked(`[name=${name}]`, value);
    else if (await page.$(`[name=${name}][type=radio]`)) await page.check(`[name=${name}][value="${value}"]`);
    else await page.fill(`[name=${name}]`, String(value));
  }
  if (tool === 'files') await page.setInputFiles('#file-input', files);
  const before = (await jobsNow()).length, more = tool === 'images' && options.format === 'pdf' || ['merge', 'zip', 'hash'].includes(options.action) ? 1 : files.length;
  await page.click('#convert');
  if (await page.isVisible('#error')) throw new Error(await page.textContent('#error'));
  const jobs = (await until(all => all.length >= before + more && all.every(j => ['complete', 'failed', 'cancelled'].includes(j.status)))).slice(before);
  const bad = jobs.find(j => j.status !== 'complete'); if (bad) throw new Error(bad.message);
  const made = await page.evaluate(async n => {
    const all = await StillBrowser.api('/api/library'), fresh = all.slice(0, all.length - n);
    return Promise.all(fresh.map(async f => ({ ...f, bytes: await fetch(StillBrowser.address(f)).then(r => r.blob()).then(b => new Promise(done => { const reader = new FileReader(); reader.onload = () => done(reader.result.split(',')[1]); reader.readAsDataURL(b); })) })));
  }, convert.kept || 0);
  convert.kept = (convert.kept || 0) + made.length;
  return made.map((f, i) => { const file = path.join(out, `${convert.kept}-${i}-${f.filename.slice(-40)}`); fs.writeFileSync(file, Buffer.from(f.bytes, 'base64')); return { ...f, path: file }; });
}
const one = async (...args) => (await convert(...args))[0];
const refused = async (words, ...args) => { let said = ''; try { await convert(...args); } catch (e) { said = e.message; } has(said, words); };
const python = (code, ...args) => execFileSync(path.join(app, 'bin/python/python.exe'), ['-X', 'utf8', '-c', code, ...args], { encoding: 'utf8' }).trim();
const probe = file => JSON.parse(execFileSync(path.join(app, 'bin/ffprobe.exe'), ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', file], { encoding: 'utf8' }));
const plays = file => { const said = execFileSync(path.join(app, 'bin/ffmpeg.exe'), ['-v', 'error', '-i', file, '-f', 'null', '-'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); same(said, ''); };
const video = file => { plays(file); const v = probe(file).streams.find(s => s.codec_type === 'video'), turned = v.side_data_list?.some(d => Math.abs(d.rotation) % 180 === 90); return turned ? { ...v, width: v.height, height: v.width } : v; };
const audio = file => { plays(file); return probe(file).streams.find(s => s.codec_type === 'audio'); };
const text = file => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
const same = (got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`); };
const has = (value, ...wanted) => { for (const w of wanted) if (!value.includes(w)) throw new Error(`missing ${JSON.stringify(w)} in ${JSON.stringify(value.slice(0, 200))}`); };
const words = file => python('import sys,docx;print("\\n".join(p.text for p in docx.Document(sys.argv[1]).paragraphs))', file);
const pdf = (file, code) => python(`import sys,pymupdf;d=pymupdf.open(sys.argv[1]);print(${code})`, file);
const pixel = (file, x, y) => JSON.parse(python('import sys,json;from PIL import Image;im=Image.open(sys.argv[1]).convert("RGB");print(json.dumps(im.getpixel((int(sys.argv[2]),int(sys.argv[3])))))', file, String(x), String(y)));

const checks = {
  async 'five songs convert in one go'() { const made = await convert(['album.flac', 'tagged.ogg', 'voice.wav', 'small.mov', 'film.mkv'], 'audio', { format: 'mp3', quality: '192' }); same(made.length, 5); for (const f of made) same(audio(f.path).codec_name, 'mp3'); },
  async 'one bad file does not stop the others'() { let said; try { await convert(['voice.wav', 'notes.json'], 'audio'); } catch (e) { said = e.message; } has(said, 'Left out notes.json'); await page.click('#chosen button'); },
  async 'album cover and title survive FLAC to MP3'() { const f = probe((await one('album.flac', 'audio', { format: 'mp3' })).path); same([f.streams.length, f.format.tags?.title, f.streams.find(s => s.codec_type === 'audio').sample_rate], [2, 'With cover', '44100']); },
  async 'title survives OGG to M4A'() { same(probe((await one('tagged.ogg', 'audio', { format: 'm4a' })).path).format.tags?.title, 'Tagged song'); },
  async 'low-rate recording to every sound format'() { for (const format of ['mp3', 'm4a', 'wav', 'flac', 'ogg']) audio((await one('voice.wav', 'audio', { format })).path); },
  async 'surround film to MP3 is stereo'() { same(audio((await one('film.mkv', 'audio', { format: 'mp3' })).path).channels, 2); },
  async 'trim and even out the volume'() { const f = await one('album.flac', 'audio', { format: 'ogg', start: '0:01', end: '3', normalize: true }); same(Math.round(Number(probe(f.path).format.duration)), 2); },
  async 'upright phone video keeps its full size'() { const v = video((await one('portrait.mp4', 'video', { format: 'mp4', height: '0' })).path); same([v.width, v.height], [720, 1280]); },
  async 'upright phone video shrinks by its short side'() { const v = video((await one('portrait.mp4', 'video', { format: 'mp4', height: '480', end: '1' })).path); same([v.width, v.height], [480, 854]); },
  async 'stretched pixels keep their shape'() { const v = video((await one('stretched.mp4', 'video', { format: 'webm', height: '0', end: '2' })).path); same([v.width, v.height], [720, 360]); },
  async 'surround film to MP4 and MKV'() { for (const format of ['mp4', 'mkv']) { const v = video((await one('film.mkv', 'video', { format, height: '0' })).path); same([v.width, v.height], [640, 360]); } },
  async 'high dynamic range video becomes ordinary colour'() { const v = video((await one('hdr.mp4', 'video', { format: 'mp4' })).path); same([v.color_transfer, v.pix_fmt], ['bt709', 'yuv420p']); },
  async 'video whose sound ends early converts'() { video((await one('short-sound.mp4', 'video', { format: 'mp4' })).path); },
  async 'GIF'() { video((await one('small.mov', 'video', { format: 'gif', end: '2' })).path); },
  async 'compress hits a small target'() { const f = await one('landscape.mp4', 'compress', { preset: '', targetMB: '1', end: '4' }); if (f.size > 1e6) throw new Error(String(f.size)); video(f.path); },
  async 'sideways photo is turned upright once'() { same(python('import sys;from PIL import Image;im=Image.open(sys.argv[1]);print(im.size,im.getexif().get(0x112,1))', (await one('photo.jpg', 'images', { format: 'webp' })).path), '(600, 900) 1'); },
  async 'see-through picture goes white in JPG'() { for (const n of ['clear.png', 'palette.png']) if (Math.min(...pixel((await one(n, 'images', { format: 'jpg' })).path, 5, 5)) < 243) throw new Error('not white'); },
  async 'pictures become one PDF in order'() { const f = await one(['photo.jpg', 'clear.png', 'print-red.jpg'], 'images', { format: 'pdf' }); const [a, b, c] = JSON.parse(pdf(f.path, '[[round(p.rect.width),round(p.rect.height)] for p in d]')); same([a, b, c], [[288, 432], [96, 96], [144, 96]]); },
  async 'print (CMYK) picture keeps its colour in a PDF'() { const [r, g, b] = JSON.parse(pdf((await one('print-red.jpg', 'images', { format: 'pdf' })).path, 'list(d[0].get_pixmap().pixel(40,40))')); if (r < 180 || g > 90 || b > 90) throw new Error(`${r},${g},${b}`); },
  async 'merged, kept and split PDFs keep form answers'() {
    has(pdf((await one(['form.pdf', 'scan.pdf'], 'pdf', { action: 'merge' })).path, 'd[0].get_text()'), 'Filled in');
    same(pdf((await one('form.pdf', 'pdf', { action: 'extract', pages: '3,1' })).path, '[p.get_text().split()[2] for p in d]'), "['3', '1']");
    const f = await one('form.pdf', 'pdf', { action: 'split' }); has(python('import sys,zipfile;print(zipfile.ZipFile(sys.argv[1]).namelist())', f.path), 'form page 001.pdf', 'form page 003.pdf');
  },
  async 'turning a PDF keeps its form and chapters'() { same(pdf((await one('form.pdf', 'pdf', { action: 'rotate', degrees: '90' })).path, '[w.field_value for w in d[0].widgets()],len(d.get_toc()),d.metadata["title"],d[0].rotation'), "['Filled in'] 2 Form with chapters 90"); },
  async 'locked and scanned PDFs get a plain answer'() { await refused('password', 'locked.pdf', 'pdf', { action: 'compress' }); await refused('password', 'locked.pdf', 'documents', { format: 'txt' }); await refused('pictures of its pages', 'scan.pdf', 'documents', { format: 'txt' }); },
  async 'accents survive text to Word'() { has(words((await one('accents.txt', 'documents', { format: 'docx' })).path), 'José', '“hello”', 'नमस्ते'); has(words((await one('windows.txt', 'documents', { format: 'docx' })).path), 'café', '€5'); },
  async 'accents survive text to PDF, or it says so'() { has(pdf((await one('windows.txt', 'documents', { format: 'pdf' })).path, 'd[0].get_text()'), 'café', '€5'); await refused('letters a browser cannot', 'accents.txt', 'documents', { format: 'pdf' }); },
  async 'Word to text keeps every block'() { has(text((await one('letter.docx', 'documents', { format: 'txt' })).path), 'Still heading', 'Inside a content control', 'Plain paragraph é', 'left\tright'); },
  async 'web page and PDF to text'() { has(text((await one('page.html', 'documents', { format: 'txt' })).path), 'Heading é', 'Body text'); has(text((await one('form.pdf', 'documents', { format: 'txt' })).path), '3'); },
  async 'CSV to Excel keeps long numbers, zeros and accents'() {
    const cells = f => python(`import sys,zipfile\nfrom lxml import etree\nn='{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'\nprint([[(c.get('t'),''.join(c.itertext())) for c in r.iter(n+'c')] for r in etree.fromstring(zipfile.ZipFile(sys.argv[1]).read('xl/worksheets/sheet1.xml')).iter(n+'row')])`, f);
    has(cells((await one('accents.csv', 'documents', { format: 'xlsx' })).path), 'José नमस्ते', 'Müller, Zoë', "('inlineStr', '9876543210123456789')", "('inlineStr', '00123')", "('inlineStr', '1-2')"); has(cells((await one('windows.csv', 'documents', { format: 'xlsx' })).path), 'café', '€5');
  },
  async 'Excel dates stay dates in CSV'() { const got = text((await one('dates.xlsx', 'documents', { format: 'csv' })).path); has(got, '2024', '12.5'); if (/\b45\d{3}\b/.test(got)) throw new Error(got); },
  async 'JSON keeps long numbers and exact decimals'() { for (const action of ['json-minify', 'json-pretty']) has(text((await one('numbers.json', 'files', { action })).path), '12345678901234567890', '1.10', '[]'); },
  async 'JSON to CSV writes empty cells and nested JSON'() { has(text((await one('notes.json', 'files', { action: 'json-csv' })).path), 'a,b,c\r\n1,,"{""d"":2}"\r\nx,,'); },
  async 'Windows-encoded CSV to JSON'() { has(text((await one('windows.csv', 'files', { action: 'csv-json' })).path), 'café', '€5'); },
  async 'ZIP: two files with one name, and back out'() { const f = await one(['accents.txt', 'windows.txt', 'photo.jpg'], 'files', { action: 'zip' }, 'same.txt'); fs.copyFileSync(f.path, path.join(fixtures, 'made.zip')); same((await convert('made.zip', 'files', { action: 'unzip' })).length, 3); fs.rmSync(path.join(fixtures, 'made.zip')); },
  async 'damaged files get a plain answer'() { await refused('damaged', 'accents.txt', 'documents', { format: 'txt' }, 'broken.docx'); await refused('damaged', 'accents.txt', 'pdf', { action: 'compress' }, 'broken.pdf'); await refused('damaged', 'accents.txt', 'audio', {}, 'broken.mp3'); await refused('cannot open that picture', 'accents.txt', 'images', { format: 'png' }, 'broken.png'); },
  async 'unsafe ZIP is refused'() { await refused('outside its own folder', 'unsafe.zip', 'files', { action: 'unzip' }); },
  async 'Base64 there and back'() { const a = await one('photo.jpg', 'files', { action: 'base64-encode' }); fs.copyFileSync(a.path, path.join(fixtures, 'made.txt')); const b = await one('made.txt', 'files', { action: 'base64-decode' }); fs.rmSync(path.join(fixtures, 'made.txt')); same(fs.readFileSync(b.path).equals(fs.readFileSync(path.join(fixtures, 'photo.jpg'))), true); },
  async 'long emoji name stays whole'() { const f = await one('accents.txt', 'files', { action: 'json-pretty' }, 'a' + '🎵'.repeat(130) + '.json').catch(e => { has(e.message, 'mistake'); return one('numbers.json', 'files', { action: 'json-pretty' }, 'a' + '🎵'.repeat(130) + '.json'); }); same(f.filename.isWellFormed(), true); },
  async 'cancelling a video, then converting again'() {
    await page.click('#tools [data-tool=video]'); await page.setInputFiles('#file-input', path.join(fixtures, 'landscape.mp4')); await page.check('[name=format][value=webm]'); await page.click('#convert');
    await until(all => all.at(-1).message.startsWith('Converting')); await page.click('#queue-list li:not(.failed):has-text("landscape") button');
    await until(all => all.at(-1).status === 'cancelled'); audio((await one('voice.wav', 'audio', { format: 'mp3' })).path);
  },
  async 'finished files are listed, saved and removable'() {
    const made = await page.evaluate(async () => (await StillBrowser.api('/api/library')).length); await page.waitForFunction(n => document.querySelectorAll('#files li').length === n, made, { timeout: 5000 });
    await page.click('#tools [data-tool=files]'); await page.setChecked('#save-ready', true); await page.setInputFiles('#file-input', path.join(fixtures, 'numbers.json')); await page.check('[name=action][value=json-minify]');
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#convert')]); convert.kept++; same(download.suggestedFilename(), 'numbers.json');
  },
};
let failed = 0;
for (const [name, run] of Object.entries(checks)) {
  if (!name.includes(only)) continue;
  const start = Date.now();
  try { await run(); console.log(`PASS ${name} (${((Date.now() - start) / 1000).toFixed(1)} s)`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.message.split('\n').slice(0, 2).join(' ').slice(0, 400)}`); }
}
// Files must never leave the browser: only page loads, and only from the site and the two engine hosts.
if (wrong.length) { failed++; console.log('FAIL page trouble or something was sent:', wrong.slice(0, 5)); }
console.log('hosts contacted:', [...hosts].join(', ')); await browser.close(); server.close(); fs.rmSync(out, { recursive: true, force: true });
console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
