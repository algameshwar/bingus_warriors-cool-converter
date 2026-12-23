import Papa from 'papaparse';
import {archive,fileOf,freeName,mime,extension,outputName,pack,readText,result} from './common.js';

export function parseCsv(text,header=false){
  const parsed=Papa.parse(text.replace(/^\uFEFF/,''),{header,skipEmptyLines:'greedy',transformHeader:v=>v.trim()});
  // Short and long rows are common in real files and lose nothing here.
  const broken=parsed.errors.find(e=>e.type==='Quotes');
  if(broken)throw new Error(`This CSV has a quotation mark in the wrong place${broken.row===undefined?'':` near row ${broken.row+1}`}.`);
  return parsed.data;
}
// Excel only recognises accents in a CSV that starts with this mark.
export const csvText=rows=>'\uFEFF'+Papa.unparse(rows);

// JavaScript rounds long numbers and rewrites 1.10 as 1.1, so numbers travel as marked text and come out as they were.
const MARK='\uE000',token=/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
export function parseJson(text){
  text=text.replace(/^\uFEFF/,'');
  try{JSON.parse(text);}catch{throw new Error('This JSON has a mistake in it, so it cannot be converted.');}
  return JSON.parse(text.replace(token,t=>t[0]==='"'?t:`"${MARK}${t}"`));
}
export const writeJson=(value,indent)=>JSON.stringify(value,null,indent).replaceAll(new RegExp(`"${MARK}([^"]*)"`,'g'),'$1');
const plain=value=>value===null||value===undefined?'':typeof value==='object'?writeJson(value):typeof value==='string'&&value.startsWith(MARK)?value.slice(1):value;
function jsonCsv(data){
  const rows=Array.isArray(data)?data:[data];
  if(!rows.length||rows.some(row=>!row||typeof row!=='object'||Array.isArray(row)))throw new Error('Only a JSON list of records can become a CSV.');
  // Every record counts: a column that first appears in the last one is still a column.
  const fields=[...new Set(rows.flatMap(row=>Object.keys(row)))];
  return csvText({fields,data:rows.map(row=>fields.map(field=>plain(row[field])))});
}
export async function convert(files,options,ctx){
  const file=files[0],action=options.action;
  if(action==='zip'){
    const entries=Object.create(null),taken=new Set();
    for(const f of files){entries[freeName(f.name.replace(/[\\/]/g,'_'),taken)]=new Uint8Array(await f.arrayBuffer());ctx.check();}
    return result(await pack(entries,ctx),files.length===1?outputName(file.name,'zip'):'Files.zip');
  }
  if(action==='unzip'){
    const entries=Object.entries(archive(new Uint8Array(await file.arrayBuffer()),200)).filter(([name])=>!name.endsWith('/'));
    if(!entries.length)throw new Error('This ZIP is empty.');
    return {files:entries.map(([name,bytes])=>new File([bytes],name,{type:mime[extension(name)]||'application/octet-stream'}))};
  }
  if(action==='hash'){
    let text='';
    for(const f of files){text+=[...new Uint8Array(await crypto.subtle.digest('SHA-256',await f.arrayBuffer()))].map(b=>b.toString(16).padStart(2,'0')).join('')+'  '+f.name+'\n';ctx.check();}
    return result(text,files.length===1?outputName(file.name,'txt'):'Checksums.txt');
  }
  if(action==='base64-encode'){
    const bytes=new Uint8Array(await file.arrayBuffer()),parts=[];
    // A multiple of three bytes, so the pieces join without padding in the middle.
    for(let i=0;i<bytes.length;i+=30000)parts.push(btoa(String.fromCharCode(...bytes.subarray(i,i+30000))));
    return result(parts.join(''),outputName(file.name,'txt'));
  }
  const text=await readText(file);ctx.check();
  if(action==='base64-decode'){
    let binary;try{binary=atob(text.replace(/^\uFEFF?\s*data:[^,]*;base64,/i,'').replace(/\s+/g,''));}catch{throw new Error('This file does not hold Base64 text.');}
    return result(Uint8Array.from(binary,c=>c.charCodeAt(0)),outputName(file.name,'bin'));
  }
  if(action==='csv-json')return result(JSON.stringify(parseCsv(text,true),null,2),outputName(file.name,'json'));
  if(action==='json-csv')return result(jsonCsv(parseJson(text)),outputName(file.name,'csv'));
  return result(writeJson(parseJson(text),action==='json-minify'?0:2),outputName(file.name,'json'));
}
