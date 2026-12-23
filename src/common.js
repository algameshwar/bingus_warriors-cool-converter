import {strFromU8,unzipSync,zip} from 'fflate';

export const extension=name=>name.includes('.')?name.split('.').pop().toLowerCase():'';
export const stem=name=>name.replace(/\.[^.]+$/,'')||'file';
// Counted in whole characters: cutting an emoji in half makes a name that cannot be saved.
export const outputName=(name,ext)=>[...stem(name)].slice(0,120).join('')+'.'+ext;
export const mime={
  pdf:'application/pdf',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif',
  json:'application/json',csv:'text/csv',txt:'text/plain',zip:'application/zip',
  mp4:'video/mp4',webm:'video/webm',mkv:'video/x-matroska',mp3:'audio/mpeg',m4a:'audio/mp4',ogg:'audio/ogg',wav:'audio/wav',flac:'audio/flac',
  docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
export const fileOf=(content,name)=>new File([content],name,{type:mime[extension(name)]||'application/octet-stream'});
export const result=(content,name,extra={})=>({files:[fileOf(content,name)],...extra});

/** What each kind of document can become here. */
export const becomes={docx:['pdf','txt'],pptx:['pdf','txt'],pdf:['docx','txt'],txt:['pdf','docx'],md:['pdf','docx'],html:['pdf','docx','txt'],htm:['pdf','docx','txt'],csv:['xlsx','json'],xlsx:['csv','json']};

/** Text files come in several encodings; reading them all as UTF-8 ruins accents for good. */
export function decode(bytes){
  if(bytes[0]===0xFF&&bytes[1]===0xFE)return new TextDecoder('utf-16le').decode(bytes);
  if(bytes[0]===0xFE&&bytes[1]===0xFF)return new TextDecoder('utf-16be').decode(bytes);
  try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{return new TextDecoder('windows-1252').decode(bytes);}
}
export const readText=async file=>decode(new Uint8Array(await file.arrayBuffer()));

// Word and Excel refuse a whole file over one control character, so those are left out.
export const xmlEscape=s=>String(s).replace(/[^\x09\x0A\x0D\x20-\uFFFD\u{10000}-\u{10FFFF}]/gu,'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
export function xml(text){
  const doc=new DOMParser().parseFromString(text,'application/xml');
  if(doc.getElementsByTagName('parsererror').length)throw new Error('This document is damaged and could not be read.');
  return doc;
}
export const nodes=(parent,name)=>[...parent.getElementsByTagNameNS('*',name)];
export function archive(bytes,maxFiles=2000){
  let total=0,count=0;
  try{return unzipSync(bytes,{filter:entry=>{
    total+=entry.originalSize;
    if(++count>maxFiles||total>200e6)throw new Error(`This ZIP opens into too much for a browser (over ${maxFiles} files or 200 MB). Still for Windows can open it.`);
    const name=entry.name.replaceAll('\\','/');
    if(name.startsWith('/')||/^[a-z]:/i.test(name)||name.split('/').includes('..')||name.includes('\0'))throw new Error('This ZIP tries to write outside its own folder, so it was not opened.');
    return true;
  }});}catch(error){throw error.code===undefined?error:new Error('This file is damaged and could not be opened.');}
}
export function entryText(entries,name){
  if(!entries[name])throw new Error('This document is damaged: a part of it is missing.');
  return strFromU8(entries[name]);
}
export function pack(entries,ctx){
  ctx.check();
  return new Promise((resolve,reject)=>{
    const stop=zip(entries,{level:6},(error,bytes)=>{ctx.signal.removeEventListener('abort',abort);if(error)reject(error);else resolve(bytes);});
    const abort=()=>{stop();reject(ctx.signal.reason);};
    ctx.signal.addEventListener('abort',abort,{once:true});
  });
}
/** Two files with one name would overwrite each other. */
export function freeName(name,taken){
  let free=name;const ext=extension(name);
  for(let n=2;taken.has(free.toLowerCase());n++)free=`${stem(name)} (${n})${ext&&'.'+ext}`;
  taken.add(free.toLowerCase());return free;
}
export function pageIndices(text,count){
  if(!String(text||'').trim())return Array.from({length:count},(_,i)=>i);
  const pages=[];
  for(const part of text.split(',')){
    const match=part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if(!match)throw new Error('Write pages like 1-3, 5.');
    const start=Number(match[1]),end=Number(match[2]||match[1]);
    if(start<1||end>count||start>end)throw new Error(`This PDF has pages 1 to ${count}.`);
    for(let n=start;n<=end;n++)if(!pages.includes(n-1))pages.push(n-1);
  }
  return pages;
}
