"use client";

// Keep long decorative videos local until the user submits the shortened copy.
// Re-encode the first ~30 seconds without audio, avoiding a server-side binary dependency.
export const ROOM_CLIP_LIMIT=30;
const CAPTURE_SECONDS=29.5;
const VIDEO_MAX=30*1024*1024;
const prepared=new WeakMap<File,{duration:number;trimmed:boolean}>();
export const roomVideoInfo=(file:File)=>prepared.get(file);
function aborted(){return new DOMException("Cancelled","AbortError");}
function waitMedia(video:HTMLVideoElement,event:string,ready:()=>boolean,signal:AbortSignal,timeout=15000){
 if(signal.aborted)return Promise.reject(aborted());
 if(ready())return Promise.resolve();
 return new Promise<void>((resolve,reject)=>{
  const done=()=>{cleanup();resolve();};
  const fail=()=>{cleanup();reject(Error("This video could not be opened."));};
  const cancel=()=>{cleanup();reject(aborted());};
  const timer=setTimeout(fail,timeout);
  function cleanup(){clearTimeout(timer);video.removeEventListener(event,done);video.removeEventListener("error",fail);signal.removeEventListener("abort",cancel);}
  video.addEventListener(event,done,{once:true});video.addEventListener("error",fail,{once:true});signal.addEventListener("abort",cancel,{once:true});
 });
}
export async function prepareRoomVideo(file:File,signal:AbortSignal,onProgress:(progress:number)=>void):Promise<File>{
 if(prepared.has(file))return file;
 const video=document.createElement("video");
 video.muted=true;video.playsInline=true;video.preload="auto";
 const url=URL.createObjectURL(file);video.src=url;
 let stream:MediaStream|undefined;
 try{
  await waitMedia(video,"loadedmetadata",()=>video.readyState>=1,signal);
  if(!video.videoWidth||!video.videoHeight)throw Error("This video could not be opened.");
  const duration=video.duration;
  if(Number.isFinite(duration)&&duration>0&&duration<=ROOM_CLIP_LIMIT){prepared.set(file,{duration,trimmed:false});return file;}
  if(typeof MediaRecorder==="undefined")throw Error("This browser cannot shorten videos. Choose a shorter clip.");
  await waitMedia(video,"loadeddata",()=>video.readyState>=2,signal);
  if(document.hidden)throw Error("Keep this tab open while the video is prepared.");
  const canvas=document.createElement("canvas");
  const scale=Math.min(1,1280/video.videoWidth,720/video.videoHeight);
  canvas.width=Math.max(2,Math.round(video.videoWidth*scale/2)*2);
  canvas.height=Math.max(2,Math.round(video.videoHeight*scale/2)*2);
  const ctx=canvas.getContext("2d",{alpha:false});
  if(!ctx||typeof canvas.captureStream!=="function")throw Error("This browser cannot shorten videos. Choose a shorter clip.");
  const mime=["video/webm;codecs=vp8","video/webm;codecs=vp9","video/webm","video/mp4"].find(type=>MediaRecorder.isTypeSupported(type));
  if(!mime)throw Error("This browser cannot shorten videos. Choose a shorter clip.");
  ctx.drawImage(video,0,0,canvas.width,canvas.height);
  stream=canvas.captureStream(25);
  const recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:2_000_000});
  const parts:Blob[]=[];
  const output=await new Promise<File>((resolve,reject)=>{
   let frame=0,limit:ReturnType<typeof setTimeout>|undefined,started=0,size=0,settled=false,lastDraw=0;
   const cleanup=()=>{cancelAnimationFrame(frame);clearTimeout(limit);signal.removeEventListener("abort",abort);document.removeEventListener("visibilitychange",visibility);video.removeEventListener("ended",finish);video.removeEventListener("error",badVideo);video.pause();};
   const fail=(e:Error)=>{if(settled)return;settled=true;cleanup();try{if(recorder.state!=="inactive")recorder.stop()}catch{}reject(e);};
   const abort=()=>fail(aborted());
   const visibility=()=>{if(document.hidden)fail(Error("Keep this tab open while the video is prepared."));};
   const badVideo=()=>fail(Error("This video could not be opened."));
   const finish=()=>{if(settled||recorder.state!=="recording")return;cancelAnimationFrame(frame);clearTimeout(limit);video.pause();recorder.stop();};
   recorder.ondataavailable=e=>{if(!e.data.size||settled)return;size+=e.data.size;if(size>VIDEO_MAX){fail(Error("The shortened video exceeds 30 MiB."));return;}parts.push(e.data);};
   recorder.onerror=()=>fail(Error("The video could not be shortened. Choose a shorter clip."));
   recorder.onstop=()=>{
    if(settled)return;settled=true;cleanup();
    const captured=Math.min(CAPTURE_SECONDS,Math.max(0,video.currentTime));
    if(!parts.length||captured<0.2||(Number.isFinite(duration)&&duration>30&&captured<CAPTURE_SECONDS-1)){reject(Error("The video could not be shortened. Choose a shorter clip."));return;}
    const base=recorder.mimeType.split(";")[0]||mime.split(";")[0],ext=base==="video/mp4"?"mp4":"webm";
    const name=file.name.replace(/\.[^.]+$/,"")+"-30s."+ext;
    const result=new File(parts,name,{type:base});
    if(!result.size||result.size>VIDEO_MAX){reject(Error("The shortened video exceeds 30 MiB."));return;}
    prepared.set(result,{duration:Math.min(ROOM_CLIP_LIMIT,captured),trimmed:true});onProgress(100);resolve(result);
   };
   function draw(now:number){
    if(settled||recorder.state!=="recording")return;
    try{
     if(now-lastDraw>=35){ctx!.drawImage(video,0,0,canvas.width,canvas.height);lastDraw=now;}
     const elapsed=(performance.now()-started)/1000;
     onProgress(Math.min(99,Math.round(100*video.currentTime/CAPTURE_SECONDS)));
     if(video.currentTime>=CAPTURE_SECONDS||elapsed>=CAPTURE_SECONDS+0.1||video.ended)finish();
     else frame=requestAnimationFrame(draw);
    }catch{fail(Error("The video could not be shortened. Choose a shorter clip."));}
   }
   signal.addEventListener("abort",abort,{once:true});document.addEventListener("visibilitychange",visibility);
   video.addEventListener("ended",finish,{once:true});video.addEventListener("error",badVideo,{once:true});
   if(signal.aborted){abort();return;}
   try{
    recorder.start(1000);started=performance.now();
    limit=setTimeout(finish,(CAPTURE_SECONDS+0.15)*1000);
    void video.play().then(()=>{if(!settled)frame=requestAnimationFrame(draw);}).catch(()=>fail(Error("This video could not be opened.")));
   }catch{fail(Error("The video could not be shortened. Choose a shorter clip."));}
  });
  return output;
 }finally{stream?.getTracks().forEach(t=>t.stop());video.pause();video.removeAttribute("src");video.load();URL.revokeObjectURL(url);}
}
