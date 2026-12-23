import {FFmpeg} from '@ffmpeg/ffmpeg';
import classWorkerURL from '@ffmpeg/ffmpeg/worker?worker&url';
import {extension,outputName,result} from './common.js';

const files={'ffmpeg-core.js':['text/javascript','67a48f11645f85439f3fde4f2119042c16b374b910206b7a7a24f342e28dcae3'],'ffmpeg-core.wasm':['application/wasm','9f57947a5bd530d8f00c5b3f2cb2a3492faa7e5d823315342d6a8656d0a6b7b7']};
let engine;
async function fetchPart(name,ctx){
  const [type,sha]=files[name];let last;
  for(const base of ['https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm/','https://unpkg.com/@ffmpeg/core@0.12.10/dist/esm/'])try{
    const response=await fetch(base+name,{signal:ctx.signal});if(!response.ok)throw new Error('Not found');
    const chunks=[];let loaded=0;for(const reader=response.body.getReader();;){const {done,value}=await reader.read();if(done)break;chunks.push(value);loaded+=value.length;ctx.progress(loaded/32.3e6*15,`Getting the video engine, ${Math.round(loaded/1e6)} of 32 MB…`);}
    const blob=new Blob(chunks,{type}),hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))].map(b=>b.toString(16).padStart(2,'0')).join('');
    // It runs on this page, so it has to be exactly the engine this page was tested with.
    if(hash!==sha)throw new Error('Wrong contents');
    return URL.createObjectURL(blob);
  }catch(error){ctx.check();last=error;}
  console.error(last);throw new Error('The video engine could not be downloaded. Check your connection and try again.');
}
let urls;
async function load(ctx){
  if(!globalThis.WebAssembly)throw new Error('This browser cannot convert sound or video. Try a newer one, or Still for Windows or Android.');
  urls??={coreURL:await fetchPart('ffmpeg-core.js',ctx),wasmURL:await fetchPart('ffmpeg-core.wasm',ctx)};
  engine=new FFmpeg();await engine.load({classWorkerURL,...urls},{signal:ctx.signal});return engine;
}
const clock=s=>`${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}`;
function describe(log){
  const time=log.match(/Duration: (\d+):(\d+):([\d.]+)/),lines=log.split('\n').filter(line=>/Stream #0:/.test(line)),sound=lines.find(line=>/: Audio:/.test(line)),picture=lines.find(line=>/: Video:/.test(line)&&!/attached pic/.test(line));
  return {
    duration:time?time[1]*3600+time[2]*60+Number(time[3]):0,bitrate:Number(log.match(/bitrate: (\d+) kb/)?.[1]||0),picture,sound,cover:lines.some(line=>/attached pic/.test(line)),
    rate:Number(sound?.match(/(\d+) Hz/)?.[1]||0),surround:Boolean(sound)&&!/mono|stereo|, [12] channels/.test(sound),hdr:/smpte2084|arib-std-b67/.test(picture||''),stretched:!/SAR 1:1/.test(picture||'SAR 1:1')&&/SAR \d+:\d+/.test(picture||''),
  };
}
export async function convert(tool,format,file,options,ctx){
  const target=Number(options.targetMB)*1e6;
  if(tool==='compress'&&!(target>=5e5&&target<=2e9))throw new Error('Pick a size from 0.5 to 2,000 MB.');
  const abort=()=>{engine?.terminate();engine=null;};ctx.signal.addEventListener('abort',abort,{once:true});
  let log=[],span=1,from=15,part=80,label='';
  try{
    const e=await load(ctx);ctx.check();
    e.on('log',({message})=>{log.push(message);if(log.length>200)log.shift();});
    e.on('progress',({time})=>{if(label)ctx.progress(from+Math.min(1,Math.max(0,time/1e6/span))*part,label);});
    const input='input.'+extension(file.name),output='output.'+format;
    await e.writeFile(input,new Uint8Array(await file.arrayBuffer()));
    const look=async name=>{log=[];await e.exec(['-hide_banner','-i',name]);ctx.check();return describe(log.join('\n'));};
    const run=async args=>{log=[];const code=await e.exec(['-hide_banner','-y',...args]);ctx.check();if(code)throw new Error('The browser could not convert this one. Try a shorter part of it, or Still for Windows or Android.');};
    ctx.progress(15,'Looking at the file…');
    const info=await look(input),start=Number(options.start||0),end=Math.min(Number(options.end||0)||info.duration,info.duration);
    if(!info.duration)throw new Error('This file could not be read. It may be damaged.');
    if(start>=end)throw new Error(`This one is ${clock(info.duration)} long, so it cannot start there.`);
    if(tool!=='audio'&&!info.picture)throw new Error('This file has no video in it.');
    if(tool==='audio'&&!info.sound)throw new Error('This file has no sound in it.');
    span=end-start;const trimmed=start>0||end<info.duration,cut=trimmed?['-ss',String(start),'-i',input,'-t',String(span)]:['-i',input];
    const finish=async()=>{
      ctx.progress(96,'Checking the finished file…');
      const made=await look(output);
      if(!(tool==='audio'?made.sound:made.picture)||!made.duration)throw new Error('The finished file did not play, so it was thrown away. Try Still for Windows or Android.');
      const bytes=await e.readFile(output);if(!bytes.length)throw new Error('The finished file was empty, so it was thrown away.');
      return result(bytes,outputName(file.name,format),{duration:made.duration,...(made.duration<span-Math.max(2,span*.02)?{note:`The original stops at ${clock(made.duration)}, so this file does too`}:{})});
    };
    if(tool==='audio'){
      const lossless=['wav','flac'].includes(format),args=['-map','0:a:0','-sn','-dn'];
      // OGG keeps the title with the sound itself, other formats keep it with the file.
      if(/^(ogg|oga|opus)$/.test(extension(file.name)))args.push('-map_metadata','0:s:a:0');
      if(info.cover&&['mp3','m4a','flac'].includes(format))args.push('-map','0:v:0','-c:v','copy','-disposition:v:0','attached_pic');
      if(format==='m4a'&&/Audio: aac/.test(info.sound)&&!trimmed&&!options.normalize)args.push('-c:a','copy');
      else{
        args.push('-c:a',{mp3:'libmp3lame',m4a:'aac',wav:'pcm_s16le',ogg:'libvorbis',flac:'flac'}[format]);
        if(!lossless)args.push('-b:a',`${Number(options.quality)||192}k`);
        // Only what a format cannot hold is changed; everything else keeps its own quality.
        if(!lossless&&![44100,48000].includes(info.rate))args.push('-ar','48000');
        if(info.surround||format==='ogg')args.push('-ac','2');
        if(options.normalize){
          label='Measuring the volume…';part=25;await run([...cut,'-map','0:a:0','-af','volumedetect','-f','null','-']);
          const peak=log.join('\n').match(/max_volume: (-?[\d.]+) dB/);if(peak)args.push('-af',`volume=${Math.min(24,-1-Number(peak[1])).toFixed(2)}dB`);
          from=40;part=55;
        }
      }
      label='Converting the sound…';await run([...cut,...args,'-id3v2_version','3',output]);return await finish();
    }
    // Phone videos are stored sideways, so the limit is on the shorter side.
    const scale=(most,first='')=>[info.hdr&&'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv',info.stretched&&"scale='trunc(iw*sar/2)*2':ih,setsar=1",first,`scale='if(gt(iw,ih),-2,trunc(min(${most},iw)/2)*2)':'if(gt(iw,ih),trunc(min(${most},ih)/2)*2,-2)'`,'format=yuv420p'].filter(Boolean).join(',');
    const most=Number(options.height)||4320,quiet=options.mute||!info.sound,sound=quiet?['-an']:['-map','0:a:0'],aac=quiet?[]:['-c:a','aac','-b:a','160k',...(info.surround?['-ac','2']:[])];
    const colours=info.hdr?['-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709']:[];
    if(tool==='compress'){
      if(file.size<=target&&!trimmed&&!options.mute&&format===extension(file.name))return result(file,file.name,{duration:info.duration,note:'It already fits, so nothing was changed'});
      const total=target*8/1000/span*.95,voice=quiet?0:Math.max(24,Math.min(128,total*.16));
      let rate=Math.min(total-voice,info.bitrate?info.bitrate*1.05:Infinity);
      for(let attempt=0;attempt<3;attempt++){
        if(rate<30)throw new Error('That size is too small for this video. Pick a bigger one or trim the video.');
        const lines=Number(options.height)||(rate>3000?1080:rate>1200?720:rate>500?480:rate>200?360:240),video=[...cut,'-map','0:v:0','-vf',scale(lines),...colours,'-c:v','libx264','-preset','veryfast','-b:v',`${Math.floor(rate)}k`,'-passlogfile','pass'];
        const again=attempt?` again, try ${attempt+1}`:'';
        from=15;part=30;label=`Measuring the video${again}…`;await run([...video,'-pass','1','-an','-f','null','-']);
        from=45;part=50;label=`Shrinking the video${again}…`;await run([...video,'-pass','2',...sound,...(quiet?[]:['-c:a','aac','-b:a',`${Math.round(voice)}k`,'-ar','48000','-ac','2']),'-sn','-dn','-movflags','+faststart',output]);
        const size=(await e.readFile(output)).length;if(size<=target)return await finish();
        rate*=target/size*.93;
      }
      throw new Error('This video would not fit that size. Pick a bigger one or trim the video.');
    }
    if(format==='gif'){
      if(span>60)throw new Error('A GIF can be up to 60 seconds. Set a start and end time.');
      const frames=scale(Math.min(most,480),'fps=12').replace(/,format=yuv420p$/,'');
      label='Picking colours…';part=30;await run([...cut,'-map','0:v:0','-vf',`${frames},palettegen`,'colours.png']);
      from=45;part=50;label='Making the GIF…';await run([...cut,'-i','colours.png','-filter_complex',`[0:v:0]${frames}[v];[v][1:v]paletteuse`,'-an',output]);return await finish();
    }
    label='Converting the video…';
    // The same pictures and sound in a new wrapper: seconds instead of minutes, and nothing is lost.
    const fits=format!=='webm'&&/Video: h264[^,]*, yuv420p/.test(info.picture)&&(quiet||/Audio: (aac|mp3)/.test(info.sound));
    if(fits&&!trimmed&&!info.stretched&&!Number(options.height))await run([...cut,'-map','0:v:0',...sound,'-c','copy','-sn','-dn',...(format==='mp4'?['-movflags','+faststart']:[]),output]);
    else if(format==='webm')await run([...cut,'-map','0:v:0',...sound,'-vf',scale(most),...colours,'-c:v','libvpx','-crf','12','-b:v','4M','-deadline','realtime','-cpu-used','6',...(quiet?[]:['-c:a','libvorbis','-b:a','160k','-ar','48000','-ac','2']),'-sn','-dn',output]);
    else await run([...cut,'-map','0:v:0',...sound,'-vf',scale(most),...colours,'-c:v','libx264','-preset','veryfast','-crf','21',...aac,'-sn','-dn',...(format==='mp4'?['-movflags','+faststart']:[]),output]);
    return await finish();
  }catch(error){if(!ctx.signal.aborted)console.error(error,log.slice(-6));ctx.check();throw error;}
  finally{ctx.signal.removeEventListener('abort',abort);abort();}
}
