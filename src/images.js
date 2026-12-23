import {PDFDocument} from 'pdf-lib';
import {outputName,result} from './common.js';

async function open(file){
  const url=URL.createObjectURL(file),image=new Image();
  try{
    image.src=url;
    try{await image.decode();}catch{throw new Error('This browser cannot open that picture. Still for Windows or Android may.');}
    if(!image.naturalWidth)throw new Error('This picture has no size of its own, so it cannot be converted.');
    if(image.naturalWidth*image.naturalHeight>64e6)throw new Error('This picture is over 64 megapixels. Use Still for Windows.');
    return image;
  }finally{URL.revokeObjectURL(url);}
}
function draw(image,width,height,white){
  const ratio=Math.min(1,width?width/image.naturalWidth:1,height?height/image.naturalHeight:1),canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(image.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(image.naturalHeight*ratio));
  const context=canvas.getContext('2d');context.imageSmoothingQuality='high';
  if(white){context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);}
  context.drawImage(image,0,0,canvas.width,canvas.height);return canvas;
}
export async function save(canvas,type,quality){
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,type,quality));canvas.width=canvas.height=1;
  if(blob?.type!==type)throw new Error('This browser cannot save that picture format. Try PNG or JPG.');
  return blob;
}
/** The turn a camera wrote into a JPEG: 1 is upright, 0 means this is not a JPEG that a PDF can hold as it is. */
export function jpegTurn(bytes){
  const view=new DataView(bytes);if(view.byteLength<4||view.getUint16(0)!==0xFFD8)return 0;
  for(let at=2;at+4<view.byteLength;at+=2+view.getUint16(at+2)){
    const marker=view.getUint16(at);
    if(marker>=0xFFC0&&marker<=0xFFC2)return view.getUint8(at+9)===3?1:0;
    if(marker===0xFFDA||marker>>8!==0xFF)return 0;
    if(marker!==0xFFE1||view.getUint32(at+4)!==0x45786966)continue;
    const tiff=at+10,little=view.getUint16(tiff)===0x4949,table=tiff+view.getUint32(tiff+4,little);
    for(let i=0;i<view.getUint16(table,little);i++)if(view.getUint16(table+2+i*12,little)===0x112){const turn=view.getUint16(table+10+i*12,little);if(turn>1)return turn;}
  }
  return 0;
}
export async function convert(format,files,options,ctx){
  if(format==='pdf'){
    const pdf=await PDFDocument.create();
    for(const [i,file] of files.entries()){
      ctx.progress(i/files.length*100,`Adding picture ${i+1} of ${files.length}…`);
      const bytes=await file.arrayBuffer(),image=await open(file);let turn=0;try{turn=jpegTurn(bytes);}catch{/* Odd camera details: draw it again instead. */}
      // An upright JPEG goes in untouched, which keeps it sharp and the PDF small.
      const jpeg=file.type==='image/jpeg'||turn,embedded=turn===1?await pdf.embedJpg(bytes):jpeg?await pdf.embedJpg(await (await save(draw(image,4000,4000,true),'image/jpeg',.92)).arrayBuffer()):await pdf.embedPng(await (await save(draw(image,4000,4000),'image/png')).arrayBuffer());
      const width=image.naturalWidth*.48,height=image.naturalHeight*.48;
      pdf.addPage([width,height]).drawImage(embedded,{x:0,y:0,width,height});await ctx.breathe();
    }
    return result(await pdf.save(),files.length===1?outputName(files[0].name,'pdf'):'Pictures.pdf');
  }
  const limit=value=>{const n=Number(value||0);if(!Number.isInteger(n)||n<0||n>12000)throw new Error('Picture sizes go from 1 to 12,000 pixels.');return n;};
  const canvas=draw(await open(files[0]),limit(options.width),limit(options.height),format==='jpg');ctx.check();
  return result(await save(canvas,format==='jpg'?'image/jpeg':`image/${format}`,Number(options.quality||85)/100),outputName(files[0].name,format));
}
