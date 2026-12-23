import {strToU8} from 'fflate';
import {archive,becomes,entryText,nodes,outputName,pack,readText,result,xml,xmlEscape} from './common.js';
import {csvText,parseCsv,convert as convertData} from './files.js';

const parts=map=>Object.fromEntries(Object.entries(map).map(([name,text])=>[name,strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+text)]));
const types='http://schemas.openxmlformats.org/package/2006/content-types',relations='http://schemas.openxmlformats.org/package/2006/relationships';
const office='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const contentTypes=overrides=>`<Types xmlns="${types}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${Object.entries(overrides).map(([part,type])=>`<Override PartName="/${part}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`).join('')}</Types>`;
const relation=(id,type,target)=>`<Relationship Id="${id}" Type="${office}/${type}" Target="${target}"/>`;

function word(text,ctx){
  const lines=text.replace(/\r\n?/g,'\n').split('\n').map(line=>`<w:p><w:r>${line.split('\t').map(piece=>`<w:t xml:space="preserve">${xmlEscape(piece)}</w:t>`).join('<w:tab/>')}</w:r></w:p>`);
  return pack(parts({
    '[Content_Types].xml':contentTypes({'word/document.xml':'wordprocessingml.document.main'}),
    '_rels/.rels':`<Relationships xmlns="${relations}">${relation('rId1','officeDocument','word/document.xml')}</Relationships>`,
    'word/document.xml':`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${lines.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr></w:body></w:document>`,
  }),ctx);
}
/** The words of a Word or PowerPoint part, one line for each paragraph, with the cells of a table row side by side. */
export function paragraphs(root){
  const lines=[];
  const words=node=>{
    let text='';
    for(const child of node.children){
      const name=child.localName;
      if(name==='t')text+=child.textContent;
      else if(name==='tab'&&node.localName==='r')text+='\t';
      else if(name==='br'||name==='cr')text+='\n';
      // The old copy of a drawing, deleted words, and text boxes (listed on their own).
      else if(!['Fallback','del','moveFrom','txbxContent'].includes(name))text+=words(child);
      if(name==='txbxContent')walk(child);
    }
    return text;
  };
  const walk=node=>{
    for(const child of node.children){
      if(child.localName==='p')lines.push(words(child));
      else if(child.localName==='tr')lines.push([...child.children].filter(c=>c.localName==='tc'||c.localName==='sdt').map(cell=>paragraphs(cell).join(' ')).join('\t'));
      else if(child.localName!=='Fallback')walk(child);
    }
  };
  walk(root);return lines;
}
async function textPdf(sections,title,ctx){
  const {jsPDF}=await import('jspdf'),doc=new jsPDF({unit:'pt',format:'a4',compress:true});
  doc.setProperties({title});doc.setFont('helvetica');doc.setFontSize(11);
  const width=doc.internal.pageSize.getWidth()-90,bottom=doc.internal.pageSize.getHeight()-48;
  for(const [i,section] of sections.entries()){
    // The fonts built into every PDF reader stop here. Anything else would silently turn into wrong letters.
    if(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF\u2013\u2014\u2018-\u201E\u2020-\u2022\u2026\u2030\u2039\u203A\u20AC\u2122]/.test(section))throw new Error('This text has letters a browser cannot put into a PDF. Still for Windows or Android can.');
    if(i)doc.addPage();let y=48;
    for(const line of doc.splitTextToSize(section.replace(/\r\n?/g,'\n').replace(/\t/g,'    '),width)){if(y>bottom){doc.addPage();y=48;}doc.text(line,45,y);y+=15;}
    await ctx.breathe();
  }
  return doc.output('arraybuffer');
}
async function pdfText(file,ctx){
  const pdfjs=await import('pdfjs-dist/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc=(await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  const task=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,useSystemFonts:true});
  const abort=()=>task.destroy();ctx.signal.addEventListener('abort',abort,{once:true});
  try{
    const doc=await task.promise,pages=[];
    if(doc.numPages>500)throw new Error('This PDF is over 500 pages. Use Still for Windows.');
    for(let i=1;i<=doc.numPages;i++){
      ctx.progress(i/doc.numPages*90,`Reading page ${i} of ${doc.numPages}…`);
      const page=await doc.getPage(i);let text='',before;
      for(const item of (await page.getTextContent()).items){
        const [,,,,x,y]=item.transform;
        // A space only where the page shows a gap: PDFs often store one word in several pieces.
        if(before&&!/\s$/.test(text)&&!/^\s/.test(item.str))text+=Math.abs(y-before.y)>3?'\n':x-before.end>1?' ':'';
        text+=item.str+(item.hasEOL?'\n':'');before=item.hasEOL?null:{y,end:x+item.width};
      }
      pages.push(text.trim());page.cleanup();ctx.check();
    }
    if(!pages.join(''))throw new Error('This PDF only holds pictures of its pages, so there are no words to take out.');
    return pages;
  }catch(error){throw error.name==='PasswordException'?new Error('This PDF has a password. Use Still for Windows or Android.'):error;}
  finally{ctx.signal.removeEventListener('abort',abort);await task.destroy();}
}

/* Spreadsheets */
const column=index=>{let name='';for(index++;index;index=Math.floor((index-1)/26))name=String.fromCharCode(65+(index-1)%26)+name;return name;};
const columnNumber=name=>[...name].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1;
// Only a number Excel would write in just the same way becomes one: 00123 and long account numbers stay text.
const isNumber=value=>/^-?\d{1,15}(\.\d+)?$/.test(value)&&String(Number(value))===value;
function spreadsheet(rows,ctx){
  if(rows.reduce((n,row)=>n+row.length,0)>200000||rows.length>50000)throw new Error('This sheet is too large for a browser. Use Still for Windows.');
  const sheet=rows.map((row,i)=>`<row r="${i+1}">${row.map((value,j)=>value===''?'':isNumber(value)?`<c r="${column(j)}${i+1}"><v>${value}</v></c>`:`<c r="${column(j)}${i+1}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`).join('')}</row>`).join('');
  return pack(parts({
    '[Content_Types].xml':contentTypes({'xl/workbook.xml':'spreadsheetml.sheet.main','xl/worksheets/sheet1.xml':'spreadsheetml.worksheet'}),
    '_rels/.rels':`<Relationships xmlns="${relations}">${relation('rId1','officeDocument','xl/workbook.xml')}</Relationships>`,
    'xl/workbook.xml':`<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${office}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels':`<Relationships xmlns="${relations}">${relation('rId1','worksheet','worksheets/sheet1.xml')}</Relationships>`,
    'xl/worksheets/sheet1.xml':`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheet}</sheetData></worksheet>`,
  }),ctx);
}
/** Excel stores a date as a count of days, and only the cell's style says that it is one. */
function dateKinds(entries){
  if(!entries['xl/styles.xml'])return [];
  const styles=xml(entryText(entries,'xl/styles.xml')),codes=Object.fromEntries(nodes(styles,'numFmt').map(n=>[n.getAttribute('numFmtId'),n.getAttribute('formatCode')]));
  return [...(nodes(styles,'cellXfs')[0]?.children||[])].map(xf=>{
    const id=Number(xf.getAttribute('numFmtId')),code=(codes[id]??'').replace(/"[^"]*"|\\.|\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi,'');
    if(codes[id]!==undefined)return {date:/[yd]/i.test(code)||/m/i.test(code)&&!/[hs]/i.test(code),time:/[hs]/i.test(code)};
    return {date:id>=14&&id<=17||id===22||id>=27&&id<=36||id>=50&&id<=58,time:id>=18&&id<=22||id>=45&&id<=47};
  });
}
function excelDate(serial,kind,from1904){
  const days=serial+(from1904?1462:serial<60?1:0),iso=new Date(Math.round((days-25569)*86400)*1000).toISOString();
  return kind.date&&kind.time||kind.date&&serial%1?`${iso.slice(0,10)} ${iso.slice(11,19)}`:kind.date?iso.slice(0,10):iso.slice(11,19);
}
export function readSpreadsheet(entries){
  const book=xml(entryText(entries,'xl/workbook.xml')),id=nodes(book,'sheet')[0]?.getAttributeNS(office,'id');
  const target=nodes(xml(entryText(entries,'xl/_rels/workbook.xml.rels')),'Relationship').find(n=>n.getAttribute('Id')===id)?.getAttribute('Target');
  if(!target)throw new Error('This workbook has no sheets.');
  const from1904=/^(1|true)$/.test(nodes(book,'workbookPr')[0]?.getAttribute('date1904')||''),kinds=dateKinds(entries);
  const words=node=>nodes(node,'t').filter(t=>t.parentNode.localName!=='rPh').map(t=>t.textContent).join('');
  const strings=entries['xl/sharedStrings.xml']?nodes(xml(entryText(entries,'xl/sharedStrings.xml')),'si').map(words):[];
  const rows=[];let total=0;
  for(const row of nodes(xml(entryText(entries,target.startsWith('/')?target.slice(1):'xl/'+target.replace(/^\.\//,''))),'row')){
    const values=[],at=Number(row.getAttribute('r')||rows.length+1)-1;
    if(at>=50000)throw new Error('This sheet is too large for a browser. Use Still for Windows.');
    for(const cell of nodes(row,'c')){
      const col=cell.hasAttribute('r')?columnNumber(cell.getAttribute('r').match(/^[A-Z]+/)[0]):values.length;
      if(++total>200000||col>1000)throw new Error('This sheet is too large for a browser. Use Still for Windows.');
      const type=cell.getAttribute('t'),raw=nodes(cell,'v')[0]?.textContent??'',kind=kinds[Number(cell.getAttribute('s')||0)];
      values[col]=type==='s'?strings[Number(raw)]??'':type==='inlineStr'?words(cell):type==='b'?raw==='1'?'TRUE':'FALSE':type||raw===''||!(kind?.date||kind?.time)?raw:excelDate(Number(raw),kind,from1904);
    }
    rows[at]=values;
  }
  const wide=rows.reduce((n,row)=>Math.max(n,row.length),0);
  return Array.from(rows,row=>Array.from({length:wide},(_,i)=>row?.[i]??''));
}

async function readWords(ext,file,ctx){
  if(ext==='pdf')return pdfText(file,ctx);
  if(ext==='txt'||ext==='md')return [await readText(file)];
  if(ext==='html'||ext==='htm'){
    const page=new DOMParser().parseFromString(await readText(file),'text/html');
    for(const node of page.querySelectorAll('script,style,template,noscript'))node.remove();
    for(const node of page.querySelectorAll('br'))node.replaceWith('\n');
    for(const node of page.querySelectorAll('td,th'))node.append('\t');
    for(const node of page.querySelectorAll('p,div,section,article,header,footer,li,tr,h1,h2,h3,h4,h5,h6,pre,blockquote,dt,dd'))node.append('\n');
    return [page.body.textContent.replace(/[ \r]+/g,' ').replace(/\n\s*\n\s*/g,'\n').trim()];
  }
  const entries=archive(new Uint8Array(await file.arrayBuffer()));
  if(ext==='docx')return [paragraphs(xml(entryText(entries,'word/document.xml')).documentElement).join('\n')];
  const targets=Object.fromEntries(nodes(xml(entryText(entries,'ppt/_rels/presentation.xml.rels')),'Relationship').map(n=>[n.getAttribute('Id'),n.getAttribute('Target')]));
  return nodes(xml(entryText(entries,'ppt/presentation.xml')),'sldId').map(n=>{const target=targets[n.getAttributeNS(office,'id')];return paragraphs(xml(entryText(entries,target.startsWith('/')?target.slice(1):'ppt/'+target)).documentElement).join('\n');});
}
export async function convert(ext,format,file,ctx){
  if(!becomes[ext]?.includes(format))throw new Error('The browser cannot turn that kind of document into this one.');
  if(ext==='csv')return format==='json'?convertData([file],{action:'csv-json'},ctx):result(await spreadsheet(parseCsv(await readText(file)),ctx),outputName(file.name,'xlsx'));
  if(ext==='xlsx'){
    const rows=readSpreadsheet(archive(new Uint8Array(await file.arrayBuffer())));
    if(format==='csv')return result(csvText(rows),outputName(file.name,'csv'));
    const [keys=[],...rest]=rows;return result(JSON.stringify(rest.map(row=>Object.fromEntries(keys.map((key,i)=>[key,row[i]]))),null,2),outputName(file.name,'json'));
  }
  const sections=await readWords(ext,file,ctx),text=sections.join('\n\n');ctx.check();
  if(text.length>2e6)throw new Error('This document is too long for a browser. Use Still for Windows.');
  return result(format==='pdf'?await textPdf(sections,file.name,ctx):format==='docx'?await word(text,ctx):text,outputName(file.name,format));
}
