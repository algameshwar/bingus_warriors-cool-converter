// Stands in for the Still app: app.js asks it the same questions, and it converts inside this page.
import {becomes,extension,stem} from './common.js';

const pictures=['jpg','jpeg','jfif','png','webp','gif','bmp','avif','svg','ico'],videos=['mp4','m4v','mov','mkv','webm','avi','3gp','mpg','mpeg','ts','wmv','flv'],sounds=['mp3','m4a','wav','flac','ogg','oga','opus','aac','aiff','aif','wma','amr'];
const accepts={video:videos,audio:sounds,images:pictures,documents:['docx','pptx','pdf','txt','md','html','htm','csv','xlsx'],pdf:['pdf']};
const formats={video:['mp4','gif','webm','mkv'],audio:['mp3','m4a','wav','flac','ogg'],images:['jpg','png','webp','pdf'],pdfActions:['merge','split','extract','rotate','compress','text']};
const isMedia=tool=>['audio','video','compress'].includes(tool),limit=tool=>isMedia(tool)?256e6:100e6;

const uploads=new Map(),jobs=[],links=new Map(),unsaved=new Set(),lanes={};let results=[];
const busy=job=>['queued','converting'].includes(job.status);
const shown=({id,title,format,status,message,progress,file})=>({id,title,format,status,message,progress,file});

async function run(job){
  if(job.status!=='queued')return;
  job.status='converting';job.message='Getting ready…';
  const {signal}=job.control,{tool,format,options,files}=job;
  const ctx={signal,check:()=>signal.throwIfAborted(),progress:(percent,message)=>{if(signal.aborted)return;job.progress=percent;job.message=message;},breathe:async()=>{await new Promise(done=>setTimeout(done));signal.throwIfAborted();}};
  try{
    const made=isMedia(tool)?await (await import('./media.js')).convert(tool,format,files[0],options,ctx)
      :tool==='images'?await (await import('./images.js')).convert(format,files,options,ctx)
      :tool==='files'?await (await import('./files.js')).convert(files,options,ctx)
      :tool==='pdf'&&options.action!=='text'?await (await import('./pdf.js')).convert(files,options,ctx)
      :await (await import('./documents.js')).convert(extension(files[0].name),format,files[0],ctx);
    ctx.check();
    const records=made.files.map(file=>{
      const id=made.files.length>1?crypto.randomUUID():job.id;links.set(id,URL.createObjectURL(file));unsaved.add(id);
      return {id,title:file.name.includes('/')?file.name:stem(file.name),filename:file.name.split('/').pop(),format:extension(file.name)||'file',size:file.size,duration:made.duration,note:made.note,available:true,toolbox:true,createdAt:new Date().toISOString()};
    });
    results=[...records,...results];job.status='complete';job.message='Ready.';
    // One download starts by itself. A ZIP full of files waits for a choice.
    if(records.length===1)job.file=records[0];
  }catch(error){
    if(!signal.aborted){console.error(error);job.status='failed';job.message=error instanceof Error&&error.constructor===Error?error.message:'This file could not be converted. It may be damaged. Still for Windows or Android can try it too.';}
  }
  job.files=[];
}
function add({tool,format,options,inputs}){
  const files=inputs.map(id=>uploads.get(id));for(const id of inputs)uploads.delete(id);
  const job={id:crypto.randomUUID(),tool,format,options,files,title:files.length>1?`${files.length} files`:files[0].name,status:'queued',message:'Waiting…',progress:null,control:new AbortController()};
  jobs.push(job);
  // Sound and video take turns, because each one needs most of the memory. Small jobs do not wait for them.
  const lane=isMedia(tool)?'media':'light';lanes[lane]=(lanes[lane]||Promise.resolve()).then(()=>run(job));
  return shown(job);
}
window.StillBrowser={
  async api(url,body){
    if(url==='/api/health')return {token:'',platform:'browser',ready:true,formats,accepts};
    if(url==='/api/jobs')return jobs.map(shown);
    if(url==='/api/tool-jobs')return add(body);
    if(url==='/api/library')return results;
    const [,what,id,verb]=url.match(/^\/api\/(jobs|files)\/([^/]+)\/(\w+)$/)||[];
    if(what==='jobs'&&verb==='cancel'){const job=jobs.find(j=>j.id===id);if(busy(job)){job.status='cancelled';job.message='Cancelled.';job.files=[];}job.control.abort(new DOMException('Cancelled','AbortError'));return shown(job);}
    if(what==='files'&&verb==='delete'){URL.revokeObjectURL(links.get(id));links.delete(id);unsaved.delete(id);results=results.filter(r=>r.id!==id);return {};}
    throw new Error('That is not possible in the browser.');
  },
  async upload(file,tool){
    const most=limit(tool);
    if(!file.size)throw new Error('This file is empty.');
    if(file.size>most)throw new Error(`This file is over ${most/1e6} MB, which is too much for a browser. Still for Windows or Android can convert it.`);
    const id=crypto.randomUUID();uploads.set(id,file);return {id};
  },
  address:file=>links.get(file.id),saved:id=>unsaved.delete(id),limit:tool=>`${limit(tool)/1e6} MB`,documentFormats:ext=>becomes[ext]||[],
  about:{pdf:'Merge, split, turn or shrink.'},
  start:()=>({'#mp3':'audio','#youtube':'youtube'})[location.hash],
  note(tool,options){
    if(isMedia(tool)&&options.format!=='gif')return 'The first time, this downloads a 32 MB engine. Long videos are much quicker in Still for Windows or Android.';
    if(tool==='documents'&&['pdf','docx'].includes(options.format))return 'The browser keeps the words. Still for Windows also keeps the layout and pictures.';
    if(tool==='pdf'&&options.action==='compress')return 'This leaves the pictures alone, so some PDFs stay the same size. Still for Windows can shrink those too.';
  },
};
// On a phone, the phone app comes first.
if(/Android/.test(navigator.userAgent)){
  const [windows,android]=document.querySelectorAll('#youtube-area .button');windows.classList.remove('primary');android.classList.add('primary');windows.before(android);
}
// Results only exist in this page, so closing it by accident would lose them.
window.addEventListener('beforeunload',event=>{if(jobs.some(busy)||unsaved.size)event.preventDefault();});
