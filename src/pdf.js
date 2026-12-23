import {PDFDocument,degrees} from 'pdf-lib';
import {outputName,pack,pageIndices,result,stem} from './common.js';

async function load(file){
  let doc;
  try{doc=await PDFDocument.load(await file.arrayBuffer(),{updateMetadata:false});}
  catch(error){throw new Error(/encrypt/i.test(error.message)?'This PDF has a password. Remove it first in Still for Windows or Android.':'This PDF is damaged and could not be opened.');}
  if(doc.getPageCount()>500)throw new Error('This PDF is over 500 pages. Use Still for Windows.');
  return doc;
}
// Copied pages leave the form behind, so its answers are written onto the page first instead of vanishing.
function keepAnswers(doc){
  try{const form=doc.getForm();if(!form.getFields().length)return false;form.flatten();return true;}catch{return false;}
}
export async function convert(files,options,ctx){
  const action=options.action,file=files[0];
  const note=answered=>answered?{note:'The answers in its form are now part of the page'}:{};
  if(action==='merge'){
    if(files.length<2)throw new Error('Choose at least two PDFs to merge.');
    const output=await PDFDocument.create();let answered=false;
    for(const [i,f] of files.entries()){
      ctx.progress(i/files.length*100,`Merging PDF ${i+1} of ${files.length}…`);
      const source=await load(f);answered=keepAnswers(source)||answered;
      if(output.getPageCount()+source.getPageCount()>1000)throw new Error('Together these are over 1,000 pages. Use Still for Windows.');
      for(const page of await output.copyPages(source,source.getPageIndices()))output.addPage(page);await ctx.breathe();
    }
    return result(await output.save(),'Merged.pdf',note(answered));
  }
  const source=await load(file);
  if(action==='compress'){
    const bytes=await source.save({useObjectStreams:true});
    return bytes.length<file.size?result(bytes,outputName(file.name,'pdf')):result(file,file.name,{note:'It was already as small as it gets here'});
  }
  const pages=pageIndices(options.pages,source.getPageCount());
  if(action==='rotate'){
    for(const i of pages){const page=source.getPage(i);page.setRotation(degrees((page.getRotation().angle+Number(options.degrees||90))%360));}
    return result(await source.save(),outputName(file.name,'pdf'));
  }
  const answered=keepAnswers(source);
  if(action==='extract'){
    const output=await PDFDocument.create();for(const page of await output.copyPages(source,pages))output.addPage(page);
    return result(await output.save(),outputName(file.name,'pdf'),note(answered));
  }
  const entries={};
  for(const [n,i] of pages.entries()){
    ctx.progress(n/pages.length*95,`Splitting page ${n+1} of ${pages.length}…`);
    const one=await PDFDocument.create();one.addPage((await one.copyPages(source,[i]))[0]);
    entries[`${stem(file.name)} page ${String(i+1).padStart(3,'0')}.pdf`]=await one.save();await ctx.breathe();
  }
  return result(await pack(entries,ctx),outputName(file.name,'zip'),note(answered));
}
