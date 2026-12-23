const $ = id => document.getElementById(id);
const phone = window.StillAndroid;
// The website runs this same page. There, converting happens in the browser instead of in the app.
const browser = window.StillBrowser;
let android = Boolean(phone);

// Name in the list, heading, one line of help, button, icon.
const tools = {
  youtube: ['YouTube', 'YouTube to MP3', 'Paste as many links as you like. They convert side by side.', 'Convert', 'M4 6h16v12H4zM10 9.5v5l4.5-2.5z'],
  audio: ['Audio', 'Convert audio', 'Change the format, or take the sound out of a video.', 'Convert', 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm11-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0z'],
  video: ['Video', 'Convert video', 'Change the format, trim a clip or remove its sound.', 'Convert', 'M3 6h12v12H3zM15 10.5 21 7v10l-6-3.5z'],
  compress: ['Shrink video', 'Shrink a video', 'Pick a size and the video is made to fit under it.', 'Shrink', 'M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5'],
  images: ['Pictures', 'Convert pictures', 'Change the format, resize, or put pictures into one PDF.', 'Convert', 'M4 4h16v16H4zM4 16l5-5 5 5 2-2 4 4M15 8.5h.01'],
  documents: ['Documents', 'Convert documents', 'Word, Excel, PowerPoint, PDF, web pages and plain text.', 'Convert', 'M6 3h8l4 4v14H6zM9 12h6M9 16h6'],
  pdf: ['PDF', 'Work with PDFs', 'Merge, split, turn, shrink, lock or unlock.', 'Start', 'M8 3h8l4 4v10H8zM4 7v14h12'],
  files: ['ZIP and data', 'ZIP and data files', 'Pack and unpack ZIP files, and change data formats.', 'Start', 'M4 7h16v13H4zM4 7l2-3h12l2 3M12 7v6M10 13h4'],
};
// The converter sends its own lists when it answers; these hold until then.
let accepts = { video: ['mp4', 'mkv', 'mov', 'webm'], audio: ['mp3', 'm4a', 'wav', 'flac'], images: ['jpg', 'jpeg', 'png', 'webp'], documents: ['docx', 'xlsx', 'txt', 'pdf'], pdf: ['pdf'] };
let outputs = {};
const finished = ['complete', 'failed', 'cancelled'];
const picked = Object.fromEntries(Object.keys(tools).map(name => [name, []]));
let tool, token = '', ready = false, connected = false, polling = false, sending = false, timer;
let jobs = [], mine = [], seen = null, shownFiles = '';
const again = new Map(), rows = new Map(), fresh = new Set(), pageTitle = document.title;
const hidden = new Set((() => { try { return JSON.parse(sessionStorage.getItem('still-hidden')) || []; } catch { return []; } })());

/* Settings are remembered for each tool. Passwords, pages and times are not. */
let prefs = { tools: {} };
try {
  const saved = JSON.parse(phone?.loadSettings?.() || localStorage.getItem('still-settings-v3') || '{}');
  prefs = { ...saved, tools: { ...saved.tools } };
} catch { /* Unreadable settings: start with the usual ones. */ }
function savePrefs() {
  const kept = options(); for (const name of ['password', 'newPassword', 'pages', 'start', 'end', 'preset']) delete kept[name];
  prefs.tools[tool] = { ...prefs.tools[tool], ...kept }; prefs.tool = tool; prefs.saveReady = $('save-ready').checked;
  const text = JSON.stringify(prefs);
  try { phone?.saveSettings ? phone.saveSettings(text) : localStorage.setItem('still-settings-v3', text); } catch { /* Private window: they last until it closes. */ }
}

/* Small helpers */
function make(tag, props = {}, ...children) { const e = Object.assign(document.createElement(tag), props); e.append(...children.filter(Boolean)); return e; }
function icon(d) { const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), path = document.createElementNS(ns, 'path'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); path.setAttribute('d', d); svg.append(path); return svg; }
function action(text, about, onclick, className = '') { const b = make('button', { type: 'button', textContent: text, className, onclick }); b.setAttribute('aria-label', `${text}: ${about}`); return b; }
const size = n => n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`;
const time = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`; };
const count = (n, thing) => `${n} ${thing}${n === 1 ? '' : 's'}`;
const extension = name => name.includes('.') ? name.split('.').pop().toLowerCase() : '';
const pause = ms => new Promise(done => setTimeout(done, ms));
function error(message = '') { $('error').textContent = message; $('error').hidden = !message; }
function toast(message) { clearTimeout(toast.timer); $('toast').textContent = message; toast.timer = setTimeout(() => { $('toast').textContent = ''; }, 6000); }
async function api(url, body) {
  if (browser) return browser.api(url, body);
  const response = await fetch(url, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-still-token': token }, body: JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Please try again.');
  return data;
}
// Accepts 83, 1:23 and 1:02:03.
function seconds(text) {
  text = text.trim(); if (!text) return '';
  if (!/^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(text)) throw new Error('Write times like 1:23, or as a number of seconds.');
  return text.split(':').reduce((total, part) => total * 60 + Number(part), 0);
}

/* Links */
function videoId(text) {
  let url; try { url = new URL(/^https?:/i.test(text) ? text : `https://${text}`); } catch { return null; }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  const id = host === 'youtu.be' ? url.pathname.split('/')[1] : ['youtube.com', 'youtube-nocookie.com'].includes(host) ? url.searchParams.get('v') || /^\/(?:shorts|live|embed|v)\/([^/]+)/.exec(url.pathname)?.[1] : '';
  return /^[\w-]{11}$/.test(id || '') ? id : null;
}
function findLinks(text) {
  const words = text.match(/(?:https?:\/\/|(?:www\.|m\.|music\.)?youtu(?:be(?:-nocookie)?\.com|\.be)\/)[^\s<>"',]+/gi) || [], ids = words.map(videoId);
  return { ids: [...new Set(ids.filter(Boolean))], wrong: ids.filter(id => !id).length, playlist: words.some(w => !videoId(w) && /[?&]list=/.test(w)) };
}
function linksChanged() {
  const { ids, wrong, playlist } = findLinks($('links').value);
  $('links-status').textContent = [ids.length && `${count(ids.length, 'video')} ready`, playlist ? 'Playlist links do not work, so paste each video' : wrong && `${count(wrong, 'link')} left out, not a YouTube video`].filter(Boolean).join('. ');
  button();
}
function addLinks(text) {
  const have = findLinks($('links').value).ids, { ids } = findLinks(text), extra = ids.filter(id => !have.includes(id));
  if (extra.length) $('links').value = `${[$('links').value.trimEnd(), ...extra.map(id => `https://youtu.be/${id}`)].filter(Boolean).join('\n')}\n`;
  linksChanged(); return ids.length;
}

/* Settings for the chosen tool */
function options() {
  const result = {};
  for (const e of $('settings').querySelectorAll('input')) if (e.type !== 'radio' || e.checked) result[e.name] = e.type === 'checkbox' ? e.checked : e.value;
  return result;
}
// Every choice is on screen as a radio button; only rare ones wait behind "More choices".
function chips(parent, label, name, choices, value, shown = choices.length) {
  const list = choices.map(c => Array.isArray(c) ? c : [c, c.toUpperCase()]), chosen = list.some(([v]) => v === String(value)) ? String(value) : list[0][0];
  const group = items => make('div', { className: 'chips' }, ...items.map(([v, text]) => make('label', {}, make('input', { type: 'radio', name, value: v, checked: v === chosen }), text)));
  const set = make('fieldset', {}, make('legend', { textContent: label }), group(list.slice(0, shown)));
  if (list.length > shown) set.append(make('details', { open: list.slice(shown).some(([v]) => v === chosen) }, make('summary', { textContent: 'More choices' }), group(list.slice(shown))));
  parent.append(set); return chosen;
}
function input(parent, label, name, value, props = {}) { parent.append(make('div', { className: 'field' }, make('label', { htmlFor: name, textContent: label }), make('input', { id: name, name, type: 'text', autocomplete: 'off', value: value ?? '', ...props }))); }
function check(parent, label, name, value) { parent.append(make('label', { className: 'check' }, make('input', { type: 'checkbox', name, checked: String(value) === 'true' }), label)); }
function more(parent, label) { const inside = make('div'); parent.append(make('details', {}, make('summary', { textContent: label }), inside)); return inside; }
function pair(parent) { const p = make('div', { className: 'pair' }); parent.append(p); return p; }
const quality = [['128', 'Small'], ['192', 'Balanced'], ['320', 'Best']], videos = ['mp4', 'webm', 'mkv'];
const documentNames = { pdf: 'PDF', docx: 'Word', txt: 'Plain text', odt: 'OpenDocument text', rtf: 'Rich text', xlsx: 'Excel', csv: 'CSV', json: 'JSON', ods: 'OpenDocument sheet', pptx: 'PowerPoint', odp: 'OpenDocument slides' };
const available = (kind, list) => list.filter(f => !outputs[kind] || outputs[kind].includes([f].flat()[0]));
function documentFormats(ext) {
  if (browser) return browser.documentFormats(ext);
  const sheet = ['xls', 'xlsx', 'ods', 'csv'].includes(ext), slides = ['ppt', 'pptx', 'odp'].includes(ext);
  return available('documents', sheet ? ['pdf', 'xlsx', 'csv', 'ods'] : slides ? (android ? ['pdf', 'txt', 'docx'] : ['pdf', 'pptx', 'odp']) : ext === 'pdf' ? ['docx', 'txt'] : ['pdf', 'docx', 'txt', 'odt', 'rtf']);
}
function settings(reset) {
  const old = reset ? {} : { ...prefs.tools[tool], ...options() }, parent = $('settings'); parent.replaceChildren();
  if (tool === 'youtube') {
    const format = chips(parent, 'Save as', 'format', ['mp3', 'm4a', ['mp4', 'MP4 video'], 'opus', 'ogg', 'flac', 'wav', ['webm', 'WebM video'], ['mkv', 'MKV video']], old.format, 3);
    if (videos.includes(format)) chips(parent, 'Picture quality', 'height', [['480', '480p'], ['720', '720p'], ['1080', '1080p'], ['1440', '1440p'], ['2160', '4K']], old.height ?? 1080);
    else if (!['flac', 'wav'].includes(format)) chips(parent, 'Sound quality', 'quality', quality, old.quality ?? 192);
  }
  if (tool === 'audio') {
    const format = chips(parent, 'Save as', 'format', available('audio', ['mp3', 'm4a', 'wav', 'flac', 'ogg', 'opus']), old.format);
    if (!['flac', 'wav'].includes(format)) chips(parent, 'Sound quality', 'quality', quality, old.quality ?? 192);
  }
  if (tool === 'video') { chips(parent, 'Save as', 'format', ['mp4', 'gif', ['webm', 'WebM'], 'mkv'], old.format); chips(parent, 'Largest picture', 'height', [['0', 'Same as now'], ['1080', '1080p'], ['720', '720p'], ['480', '480p']], old.height); }
  if (tool === 'compress') {
    const target = String(old.targetMB ?? 25), sizes = ['10', '25', '50', '100'];
    chips(parent, 'Make it fit under', 'preset', [...sizes.map(s => [s, `${s} MB`]), ['', 'Another size']], sizes.includes(target) ? target : '');
    input(parent, 'Size in MB', 'targetMB', target, { inputMode: 'decimal' }); preset();
  }
  if (['audio', 'video', 'compress'].includes(tool)) {
    const extra = more(parent, tool === 'audio' ? 'Trim and volume' : 'Trim and sound'), times = pair(extra);
    input(times, 'Start at', 'start', old.start, { placeholder: '0:00' }); input(times, 'End at', 'end', old.end, { placeholder: 'the end' });
    if (tool === 'audio') check(extra, 'Even out the volume', 'normalize', old.normalize); else check(extra, 'Remove the sound', 'mute', old.mute);
  }
  if (tool === 'images') {
    chips(parent, 'Save as', 'format', available('images', ['jpg', 'png', ['webp', 'WebP'], ['pdf', 'One PDF'], 'avif', 'bmp', 'tiff', 'ico', 'gif']), old.format, 4);
    const extra = more(parent, 'Resize and quality'), box = pair(extra);
    input(box, 'Widest, in pixels', 'width', old.width, { inputMode: 'numeric', placeholder: 'same as now' }); input(box, 'Tallest, in pixels', 'height', old.height, { inputMode: 'numeric', placeholder: 'same as now' });
    chips(extra, 'Picture quality', 'quality', [['60', 'Small'], ['85', 'Balanced'], ['95', 'Best']], old.quality ?? 85);
  }
  if (tool === 'documents') {
    const kinds = [...new Set(picked.documents.map(f => extension(f.name)))];
    const possible = kinds.length ? kinds.map(documentFormats).reduce((a, b) => a.filter(f => b.includes(f))).filter(f => kinds.length > 1 || f !== kinds[0]) : ['pdf', 'docx', 'txt'];
    if (possible.length) chips(parent, 'Save as', 'format', possible.map(f => [f, documentNames[f]]), old.format);
    if (kinds.includes('pdf') && !browser) input(parent, 'PDF password, if it has one', 'password', old.password, { type: 'password' });
  }
  if (tool === 'pdf') {
    const what = chips(parent, 'What to do', 'action', available('pdfActions', [['merge', 'Merge into one'], ['split', 'Split every page'], ['extract', 'Keep some pages'], ['rotate', 'Turn pages'], ['compress', 'Make smaller'], ['jpg', 'To JPG pictures'], ['png', 'To PNG pictures'], ['text', 'To plain text'], ['protect', 'Add a password'], ['unlock', 'Remove the password']]), old.action);
    if (!['merge', 'compress', 'protect', 'unlock'].includes(what)) input(parent, 'Pages, such as 1-3, 5', 'pages', old.pages, { placeholder: what === 'extract' ? '' : 'all pages', required: what === 'extract' });
    if (what === 'rotate') chips(parent, 'Turn to the right by', 'degrees', [['90', '90°'], ['180', '180°'], ['270', '270°']], old.degrees);
    if (['png', 'jpg'].includes(what)) chips(parent, 'Picture quality', 'dpi', [['72', 'Small'], ['150', 'Balanced'], ['300', 'Best']], old.dpi ?? 150);
    if (what === 'protect') input(parent, 'New password', 'newPassword', old.newPassword, { type: 'password', autocomplete: 'new-password', required: true });
    if (!browser) input(what === 'unlock' ? parent : more(parent, 'Already has a password?'), 'Current password', 'password', old.password, { type: 'password' });
  }
  if (tool === 'files') chips(parent, 'What to do', 'action', [['zip', 'Make a ZIP'], ['unzip', 'Open a ZIP'], ['json-csv', 'JSON to CSV'], ['csv-json', 'CSV to JSON'], ['json-pretty', 'Tidy up JSON'], ['json-minify', 'Pack JSON tightly'], ['hash', 'Get checksums'], ['base64-encode', 'To Base64'], ['base64-decode', 'From Base64']], old.action, 4);
}
function preset() { const chosen = document.querySelector('[name=preset]:checked').value; if (chosen) $('targetMB').value = chosen; $('targetMB').parentElement.hidden = Boolean(chosen); }
const together = () => { const o = options(); return tool === 'pdf' && o.action === 'merge' || tool === 'images' && o.format === 'pdf' || tool === 'files' && ['zip', 'hash'].includes(o.action); };
function allowed(name) {
  if (name === 'files') return { unzip: ['zip'], 'json-csv': ['json'], 'json-pretty': ['json'], 'json-minify': ['json'], 'csv-json': ['csv'] }[options().action];
  return name === 'compress' ? accepts.video : name === 'audio' ? [...accepts.audio, ...accepts.video] : accepts[name];
}
function describe() {
  if (tool !== 'youtube') {
    const o = options(), media = ['video', 'audio', 'compress'].includes(tool), large = browser ? browser.limit(tool) : media ? '4 GB' : tool === 'files' ? '1 GB' : '200 MB';
    $('file-input').accept = [{ video: 'video/*', compress: 'video/*', audio: 'audio/*,video/*', images: 'image/*' }[tool], ...(allowed(tool) || []).map(e => `.${e}`)].filter(Boolean).join(',');
    $('file-label').textContent = picked[tool].length ? 'Add more files' : android ? 'Choose files' : 'Choose files, or drop them anywhere';
    $('file-hint').textContent = `${together() ? 'They become one file, in the order you choose.' : 'Each one becomes its own file.'} Up to ${large} each.`;
    $('tool-note').textContent = browser?.note(tool, o) || (tool === 'documents' && android ? 'The phone keeps words, tables and basic layout. For exact Word or PowerPoint layout, use Still on your computer.'
      : tool === 'documents' && o.format === 'csv' ? 'A CSV holds the first sheet only, without formatting.'
      : tool === 'documents' && picked.documents.some(f => extension(f.name) === 'pdf') ? 'Scanned pages stay pictures. Their words cannot be read out.'
      : tool === 'video' && o.format === 'gif' ? 'A GIF can last up to 60 seconds. Trim longer videos first.' : '');
  }
  button();
}
function button() {
  const n = tool === 'youtube' ? findLinks($('links').value).ids.length : picked[tool].length, to = tool === 'youtube' ? ` to ${options().format.toUpperCase()}` : '';
  $('convert').textContent = `${tools[tool][3]}${n > 1 && !together() ? ` ${n} ${tool === 'youtube' ? 'videos' : 'files'}` : ''}${to}`; $('convert').disabled = !ready;
}
function show(next) {
  if (tool) savePrefs(); tool = next; error(); $('settings').replaceChildren(); $('tool-note').textContent = '';
  for (const b of $('tools').children) b.setAttribute('aria-pressed', String(b.dataset.tool === tool));
  $('tool-title').textContent = tools[tool][1]; $('tool-description').textContent = browser?.about[tool] || tools[tool][2];
  $('convert').parentElement.hidden = Boolean(browser) && tool === 'youtube';
  $('settings').hidden = $('tool-description').hidden = $('convert').parentElement.hidden;
  $('youtube-area').hidden = tool !== 'youtube'; $('upload-area').hidden = tool === 'youtube';
  settings(); showPicked(); savePrefs();
}

/* Choosing files */
function choose(list) {
  const files = [...list]; if (!files.length) return;
  const fits = f => tool !== 'youtube' && (!allowed(tool) || allowed(tool).includes(extension(f.name)));
  if (!fits(files[0])) {
    const ext = extension(files[0].name); show(['video', 'audio', 'images', 'pdf', 'documents'].find(name => accepts[name].includes(ext)) || 'files');
    if (tool === 'files') document.querySelector(`[value=${{ zip: 'unzip', json: 'json-csv' }[ext] || 'zip'}]`).click();
  }
  const same = f => `${f.name}|${f.size}|${f.lastModified}`, have = new Set(picked[tool].map(same)), left = files.filter(f => !fits(f));
  picked[tool].push(...files.filter(f => fits(f) && !have.has(same(f))));
  if (tool === 'documents') settings(); showPicked();
  error(left.length ? `Left out ${left.slice(0, 3).map(f => f.name).join(', ')}${left.length > 3 ? ` and ${left.length - 3} more` : ''}. This tool cannot open that type.` : '');
}
function showPicked() {
  const files = picked[tool], order = together() && files.length > 1;
  const act = (label, d, onclick, props) => { const b = make('button', { type: 'button', title: label, onclick, ...props }, icon(d)); b.setAttribute('aria-label', label); return b; };
  const move = (i, by, side) => { [files[i], files[i + by]] = [files[i + by], files[i]]; showPicked(); const row = $('chosen').children[i + by]; (row.querySelector(`.${side}:enabled`) || row.querySelector('button:enabled')).focus(); };
  $('chosen').replaceChildren(...files.map((f, i) => make('li', {}, make('span', {}, `${f.name} `, make('small', { className: 'quiet', textContent: size(f.size) })),
    order && act(`Move ${f.name} up`, 'M12 19V5m-6 6 6-6 6 6', () => move(i, -1, 'up'), { disabled: !i, className: 'up' }),
    order && act(`Move ${f.name} down`, 'M12 5v14m-6-6 6 6 6-6', () => move(i, 1, 'down'), { disabled: i === files.length - 1, className: 'down' }),
    act(`Remove ${f.name}`, 'm6 6 12 12M6 18 18 6', () => { files.splice(i, 1); if (tool === 'documents') settings(); showPicked(); $('file-input').focus(); }))));
  describe();
}

/* Converting. Files are handed over one by one, so the first is done while the last still waits. */
const fail = (message, at) => { at?.focus(); throw new Error(message); };
$('converter').onsubmit = event => {
  event.preventDefault(); error();
  try {
    const o = options(); delete o.preset;
    if (tool === 'youtube') {
      const { ids } = findLinks($('links').value); if (!ids.length) fail('Paste a YouTube video link first.', $('links'));
      savePrefs(); convertLinks(ids); $('links').value = ''; linksChanged();
    } else {
      const files = picked[tool]; if (!files.length) fail('Choose a file first.', $('file-input'));
      if (together() && files.length > 50) fail('Up to 50 files can go into one.');
      const empty = [...$('settings').querySelectorAll('[required]')].find(box => !box.value.trim());
      if (empty) fail(empty.name === 'pages' ? 'Write which pages to keep.' : 'Write the new password first.', empty);
      if (tool === 'documents' && !o.format) fail('These files have no format in common. Convert them in separate groups.');
      if ('start' in o) { o.start = seconds(o.start); o.end = seconds(o.end); if (o.end !== '' && o.end <= Number(o.start)) fail('The end has to come after the start.', $('end')); }
      const format = tool === 'compress' ? 'mp4' : tool === 'pdf' ? { split: 'zip', png: 'zip', jpg: 'zip', text: 'txt' }[o.action] || 'pdf'
        : tool === 'files' ? { zip: 'zip', unzip: 'folder', hash: 'txt', 'json-csv': 'csv', 'base64-encode': 'txt', 'base64-decode': 'bin' }[o.action] || 'json' : o.format;
      for (const group of together() ? [files] : files.map(f => [f])) queue({ files: group, tool, format, options: o });
      savePrefs(); picked[tool] = []; if (tool === 'documents') settings(); showPicked();
    }
    phone?.ensureNotifications?.(); $('queue').scrollIntoView({ block: 'nearest' });
  } catch (e) { error(e.message); }
};
function convertLinks(ids) {
  const o = { format: 'mp3', quality: 192, height: 1080, ...prefs.tools.youtube };
  for (const id of ids) queue({ link: { url: `https://youtu.be/${id}`, format: o.format, quality: Number(o.quality), height: Number(o.height) } });
}
let made = 0;
function queue(work) {
  mine.push({ id: `mine-${++made}`, work, title: work.link ? work.link.url.slice(8) : work.files.length > 1 ? count(work.files.length, 'file') : work.files[0].name, status: 'waiting', message: 'Waiting…' });
  render(); send();
}
async function send() {
  if (sending) return; sending = true;
  for (let item; (item = mine.find(x => x.status === 'waiting'));) {
    // Only a few go ahead at a time, because every waiting file takes up disk space.
    if (!ready || jobs.filter(j => !finished.includes(j.status)).length >= (item.work.link ? 90 : 12)) { await pause(500); continue; }
    item.status = 'sending'; item.message = item.work.link ? 'Starting…' : 'Opening…'; render();
    try {
      let job;
      if (item.work.link) job = await api('/api/jobs', item.work.link);
      else {
        const total = item.work.files.reduce((n, f) => n + f.size, 0), inputs = []; let before = 0;
        for (const file of item.work.files) { inputs.push((await upload(item, file, before, total)).id); before += file.size; }
        job = await api('/api/tool-jobs', { tool: item.work.tool, format: item.work.format, options: item.work.options, inputs });
      }
      again.set(job.id, item.work); mine = mine.filter(x => x !== item); jobs.push(job);
      if (item.status === 'cancelled') await cancel(job.id);
    } catch (e) {
      if (item.status === 'cancelled') mine = mine.filter(x => x !== item);
      else if (e instanceof TypeError) { ready = false; item.status = 'waiting'; item.message = 'Waiting for Still to come back…'; }
      else { item.status = 'failed'; item.message = e.message; toast(`${item.title}: ${e.message}`); }
    }
    render(); wake();
  }
  sending = false;
}
function upload(item, file, before, total) {
  if (browser) return browser.upload(file, item.work.tool);
  return new Promise((resolve, reject) => {
    const r = item.request = new XMLHttpRequest(), headers = { 'x-still-token': token, 'x-still-kind': item.work.tool === 'compress' ? 'video' : item.work.tool, 'x-still-filename': encodeURIComponent(file.name) };
    r.open('POST', '/api/tool-uploads'); for (const name in headers) r.setRequestHeader(name, headers[name]);
    r.upload.onprogress = e => { item.progress = (before + e.loaded) / (total || 1) * 100; render(); };
    r.onload = () => { try { const data = JSON.parse(r.responseText); if (r.status < 300) resolve(data); else reject(new Error(data.error)); } catch { reject(new Error('This file could not be opened. Try again.')); } };
    r.onerror = () => reject(new Error('This file could not be opened. Check that it is still there, then try again.')); r.onabort = () => reject(new Error('Cancelled.')); r.send(file);
  });
}
async function cancel(id) {
  const item = mine.find(x => x.id === id);
  if (item) { if (item.status === 'sending') { item.status = 'cancelled'; item.request?.abort(); } else mine = mine.filter(x => x !== item); return render(); }
  try { const job = await api(`/api/jobs/${id}/cancel`, {}); jobs = jobs.map(j => j.id === id ? job : j); render(); } catch (e) { toast(e.message); }
}
$('cancel-all').onclick = async () => { mine = mine.filter(x => x.status !== 'waiting'); for (const j of [...mine, ...jobs].filter(j => !finished.includes(j.status)).reverse()) await cancel(j.id); $('converter').focus(); };
function dismiss(id) { mine = mine.filter(x => x.id !== id); hidden.add(id); try { sessionStorage.setItem('still-hidden', JSON.stringify([...hidden].slice(-300))); } catch { /* Shown again after a reload. */ } render(); }

// Moving a row that has not changed place would take the keyboard focus away from it.
const place = (list, i, row) => { if (list.children[i] !== row) list.insertBefore(row, list.children[i] || null); };
function render() {
  const list = [...jobs, ...mine].filter(j => !hidden.has(j.id) && !['complete', 'cancelled'].includes(j.status)), live = list.filter(j => j.status !== 'failed').length, failed = list.length - live;
  const heading = [live && `Converting ${live}`, failed && `${failed} did not work`].filter(Boolean).join(', ');
  $('queue').hidden = !list.length; $('cancel-all').hidden = live < 2; $('queue-heading').textContent = heading;
  document.documentElement.classList.toggle('working', live > 0); document.title = live ? `(${live}) Still` : pageTitle;
  for (const [id, row] of rows) if (!list.some(j => j.id === id)) { row.element.remove(); rows.delete(id); }
  list.forEach((job, i) => {
    let row = rows.get(job.id); const bad = job.status === 'failed';
    if (!row) { row = { name: make('p', { className: 'name' }), message: make('p'), bar: make('progress', { max: 100 }), buttons: make('div', { className: 'row' }) }; row.element = make('li', {}, make('div', {}, row.name, row.message), row.buttons, row.bar); rows.set(job.id, row); }
    row.name.textContent = job.title; row.message.textContent = job.message + (!bad && job.progress > 0 ? ` ${Math.round(job.progress)}%` : '');
    row.bar.hidden = bad || ['queued', 'waiting'].includes(job.status); row.bar.setAttribute('aria-label', `Progress of ${job.title}`); if (job.progress == null) row.bar.removeAttribute('value'); else row.bar.value = job.progress;
    if (row.bad !== bad) {
      row.bad = bad; row.element.classList.toggle('failed', bad);
      const work = job.work || again.get(job.id) || job.url && { link: { url: job.url, format: job.format, quality: job.quality || 192, height: job.height || 1080 } };
      row.buttons.replaceChildren(...[bad && work && action('Try again', job.title, () => { dismiss(job.id); queue(work); }, 'plain'), bad ? action('Dismiss', job.title, () => dismiss(job.id), 'plain') : action('Cancel', job.title, () => cancel(job.id), 'plain')].filter(Boolean));
    }
    place($('queue-list'), i, row.element);
  });
}

/* Finished files */
const address = f => browser ? browser.address(f) : `/api/${f.toolbox ? 'tool-files' : 'files'}/${f.id}`;
function save(f) {
  if (phone) return phone.saveResult(f.id);
  if (f.format === 'folder') return api('/api/tool-folder', { id: f.id }).catch(e => toast(e.message));
  browser?.saved(f.id);
  const link = make('a', { href: browser ? address(f) : `${address(f)}?download=1`, download: f.filename }); document.body.append(link); link.click(); link.remove();
}
function fileRow(f) {
  const actions = make('div', { className: 'actions' }), folder = f.format === 'folder', video = ['mp4', 'webm'].includes(f.format), plays = video || ['mp3', 'm4a', 'wav', 'flac', 'ogg', 'opus'].includes(f.format);
  const about = f.available === false ? 'This file was moved or deleted outside Still.' : [folder ? 'Folder' : f.format.toUpperCase(), f.duration ? time(f.duration) : '', f.size ? size(f.size) : '', f.saved ? 'saved in Downloads' : '', f.uploader].filter(Boolean).join(', ') + (f.note ? `. ${f.note}` : '');
  const row = make('li', { className: fresh.has(f.id) ? 'new' : '' }, make('p', { className: 'name', textContent: f.title }), make('p', { className: 'meta', textContent: about }), actions);
  row.dataset.search = `${f.title} ${f.format} ${f.uploader || ''}`.toLowerCase();
  if (f.available !== false) {
    if (['jpg', 'png', 'gif', 'webp', 'avif'].includes(f.format)) actions.before(make('img', { src: address(f), alt: '', loading: 'lazy' }));
    if (plays) actions.append(action('Play', f.title, e => {
      const player = make(video ? 'video' : 'audio', { controls: true, src: address(f), onplay: () => { for (const other of document.querySelectorAll('audio,video')) if (other !== player) other.pause(); } });
      player.setAttribute('aria-label', f.title); e.target.remove(); actions.before(player); player.play().catch(() => {}); player.focus();
    }));
    else if (phone && !folder) actions.append(action('Open', f.title, () => phone.openResult(f.id)));
    else if (f.format === 'pdf') { const a = make('a', { className: 'button', href: address(f), target: '_blank', rel: 'noopener', textContent: 'Open' }); a.setAttribute('aria-label', `Open: ${f.title}`); actions.append(a); }
    actions.append(action(phone ? 'Save' : folder ? 'Open folder' : 'Download', f.title, () => save(f)));
    if (phone && !folder) actions.append(action('Share', f.title, () => phone.shareResult(f.id)));
  }
  const remove = action('Delete', f.title, () => {
    const before = [...actions.children], keep = action('Keep', f.title, () => { actions.replaceChildren(...before); remove.focus(); });
    actions.replaceChildren(make('span', { textContent: f.saved ? 'Delete it here? The copy in Downloads stays.' : 'Delete this file for good?' }), action('Delete', f.title, async () => { try { await api(`/api/files/${f.id}/delete`, {}); await library(); toast(`${f.title} was deleted.`); $('save-ready').focus(); } catch (e) { toast(e.message); } }), keep); keep.focus();
  }, 'plain');
  actions.append(remove); return row;
}
const fileRows = new Map();
async function library() {
  const files = await api('/api/library'), text = JSON.stringify(files); if (text === shownFiles) return; shownFiles = text;
  for (const [id, row] of fileRows) if (!files.some(f => f.id === id)) { row.element.remove(); fileRows.delete(id); }
  // Rows that did not change stay as they are, so a song that is playing keeps playing.
  files.forEach((f, i) => { const same = JSON.stringify(f); let row = fileRows.get(f.id); if (row?.same !== same) { row?.element.remove(); fileRows.set(f.id, row = { same, element: fileRow(f) }); } place($('files'), i, row.element); });
  $('empty').hidden = files.length > 0; $('search').hidden = files.length < 6; filter();
}
function filter() { const words = $('search').hidden ? '' : $('file-search').value.trim().toLowerCase(); let left = 0; for (const row of $('files').children) { row.hidden = !row.dataset.search.includes(words); if (!row.hidden) left++; } $('no-matches').hidden = left > 0 || !$('files').children.length; }

/* Keeping up with the converter: often while something runs, rarely when nothing does. */
function wake() { clearTimeout(timer); timer = setTimeout(poll, 150); }
async function poll() {
  if (polling) return; polling = true; clearTimeout(timer);
  try {
    if (!ready) {
      const health = await api('/api/health'); token = health.token; android = android || health.platform === 'android';
      $('connection').textContent = health.initializing ? 'Getting ready. The first time takes a minute…' : health.ready ? '' : health.error || 'Parts of Still are missing. Extract the whole app folder again.';
      if (!connected) { outputs = health.formats || {}; accepts = { ...accepts, ...health.accepts }; $('android-apk').hidden = android || !health.apkAvailable; $('save-ready').parentElement.hidden = health.downloads === false; settings(); showPicked(); connected = true; }
      ready = health.ready; button(); if (ready) shared();
    }
    jobs = await api('/api/jobs');
    const ended = jobs.filter(j => ['complete', 'failed'].includes(j.status)), news = seen ? ended.filter(j => !seen.has(j.id)) : [], done = news.filter(j => j.status === 'complete'), bad = news.filter(j => j.status === 'failed');
    render();
    // The files are read after the jobs, so nothing that finishes in between is missed.
    if (done.length || !seen) { for (const j of done) fresh.add(j.file?.id || j.id); await library(); }
    seen = new Set(ended.map(j => j.id));
    if (news.length) toast([done.length === 1 ? `${done[0].file?.title || done[0].title} is ready.` : done.length && `${done.length} files are ready.`, bad.length === 1 ? `${bad[0].title} did not work. ${bad[0].message}` : bad.length && `${bad.length} did not work.`].filter(Boolean).join(' '));
    if ($('save-ready').checked && !phone) for (const j of done) if (j.file && j.file.format !== 'folder') { save(j.file); await pause(300); }
  } catch {
    ready = false; button(); $('connection').textContent = android ? 'Still stopped responding. Close the app and open it again.' : 'Still is not running. Open “Start Still” and this page carries on by itself.';
  }
  polling = false; clearTimeout(timer);
  timer = setTimeout(poll, !ready ? 1500 : jobs.some(j => !finished.includes(j.status)) ? 600 : document.hidden ? 30000 : 4000);
}
// A link shared from the YouTube app starts by itself.
function shared() { const text = phone?.takeShared?.(); if (!text) return; const { ids } = findLinks(text); if (!ids.length) return toast('That was not a YouTube video link.'); convertLinks(ids); toast(`Converting to ${(prefs.tools.youtube?.format || 'mp3').toUpperCase()}…`); }

for (const name in tools) { const b = make('button', { type: 'button', onclick: () => show(name) }, icon(tools[name][4]), tools[name][0]); b.dataset.tool = name; $('tools').append(b); }
$('links').oninput = linksChanged;
$('paste').onclick = async () => {
  let text; try { text = phone?.clipboard ? phone.clipboard() : await navigator.clipboard.readText(); } catch { $('links').focus(); $('links-status').textContent = 'The browser blocked that button. Press Ctrl and V instead.'; return; }
  if (addLinks(text)) $('convert').focus(); else $('links-status').textContent = 'No YouTube link was copied yet.';
};
$('settings').addEventListener('change', ({ target }) => {
  if (target.name === 'preset') { preset(); if (!target.value) $('targetMB').select(); }
  else if (target.type === 'radio' && ['format', 'action'].includes(target.name)) { settings(); showPicked(); $('settings').querySelector(`[name=${target.name}]:checked`).focus(); }
  savePrefs(); describe();
});
$('file-input').onchange = e => { choose(e.target.files); e.target.value = ''; };
$('reset-settings').onclick = () => { delete prefs.tools[tool]; settings(true); showPicked(); savePrefs(); toast('Settings are back to normal.'); };
$('save-ready').onchange = savePrefs; $('file-search').oninput = filter;
$('open-folder').onclick = () => api('/api/tool-folder', {}).catch(e => toast(e.message)); $('open-audio').onclick = () => api('/api/open-folder', {}).catch(e => toast(e.message));

/* Paste or drop anywhere on the page. */
function take(event, data) {
  const text = data.getData('text'); if (!data.files.length && !findLinks(text).ids.length) return;
  event.preventDefault(); if (data.files.length) return choose(data.files);
  if (tool !== 'youtube') show('youtube'); addLinks(text); $('convert').focus();
}
document.addEventListener('paste', e => { if (e.clipboardData.files.length || !e.target.matches?.('textarea,input:not([type=radio],[type=checkbox],[type=file])')) take(e, e.clipboardData); else if (e.target === $('links') && findLinks(e.clipboardData.getData('text')).ids.length) { e.preventDefault(); addLinks(e.clipboardData.getData('text')); } });
let over = 0; const drag = n => { over = n; document.body.classList.toggle('dragging', n > 0); };
document.addEventListener('dragenter', () => drag(over + 1)); document.addEventListener('dragleave', () => drag(over - 1)); document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', e => { drag(0); e.preventDefault(); take(e, e.dataTransfer); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
window.addEventListener('still-native-message', e => { toast(e.detail.message); shownFiles = ''; library().catch(() => {}); }); window.addEventListener('still-shared', () => { if (ready) shared(); });

if (android) { $('where').textContent = 'Everything stays on this phone.'; $('folders').hidden = true; $('save-ready-label').textContent = 'Save every finished file to Downloads'; }
if (browser) { $('where').textContent = 'Your files stay in this browser.'; $('folders').hidden = true; }
$('save-ready').checked = prefs.saveReady ?? (android || Boolean(browser) || prefs.autoDownload === true);
show(browser?.start() || (tools[prefs.tool] ? prefs.tool : browser ? 'audio' : 'youtube')); poll();
