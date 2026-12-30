import {createHash} from "node:crypto";
import mongoose from "mongoose";
import type {Collection, ClientSession} from "mongodb";
import {NextResponse} from "next/server";
import {connectMongoDB} from "@/lib/mongodb";
import {getActiveUserId} from "@/lib/accountAuth";
import {canAccessJoinedRoom,type RoomVisibility} from "@/lib/roomAccess";
import User from "@/models/User";
import sharp from "sharp";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {mkdtemp,writeFile,readFile,unlink,rmdir} from "node:fs/promises";
import {tmpdir} from "node:os";
import {isAbsolute,join} from "node:path";

export type MediaKind="image"|"video";
export type MediaState="approved"|"pending"|"rejected";
export type Media={id:string;kind:MediaKind;state:MediaState;reason?:string;createdAt:number;mime:string};
export type MediaDoc={_id:string;owner:string;approved?:Media;pending?:Media;blocked?:boolean};
export type MediaBlob={_id:string;owner:string;roomId:string;mime:string;bytes?:Buffer;chunkCount?:number;totalLength?:number;mediaId?:string;part?:number};
type Room={_id:string;owner:string;guests?:string[];mediaUpdatedAt?:number;visibility?:RoomVisibility;state?:string;endsAt?:number|null};
type Profile={_id:string;enabled:boolean;name:string;mediaUploadsBlocked?:boolean;lastMediaUploadAt?:number;lastVideoReviewAt?:number};
type Link={_id:string;members:string[];status:string};
export const IMAGE_MAX=3*1024*1024,VIDEO_MAX=30*1024*1024, REQUEST_MAX=VIDEO_MAX+64*1024;
const db=()=>mongoose.connection.db!;
export const media=()=>db().collection("roommedia") as unknown as Collection<MediaDoc>;
export const blobs=()=>db().collection("roommediablobs") as unknown as Collection<MediaBlob>;
const CHUNK_SIZE=5*1024*1024,MAX_CHUNKS=Math.ceil(VIDEO_MAX/CHUNK_SIZE);
export async function storeMediaBlob(item:{id:string;roomId:string;owner:string;mime:string;bytes:Buffer},session:ClientSession){
 const rest={roomId:item.roomId,owner:item.owner,mime:item.mime};
 const {id,bytes}=item;
 if(bytes.length<=CHUNK_SIZE){await blobs().insertOne({_id:id,...rest,bytes},{session});return;}
 if(bytes.length>VIDEO_MAX)throw new MediaError("File is too large.",413);
 const chunkCount=Math.ceil(bytes.length/CHUNK_SIZE);
 const docs:MediaBlob[]=[{_id:id,...rest,totalLength:bytes.length,chunkCount}];
 for(let part=0;part<chunkCount;part++)docs.push({_id:id+":"+part,...rest,mediaId:id,part,bytes:bytes.subarray(part*CHUNK_SIZE,Math.min(bytes.length,(part+1)*CHUNK_SIZE))});
 await blobs().insertMany(docs,{session,ordered:true});
}
export async function deleteMediaVersions(roomId:string,owner:string,ids:string[],session:ClientSession){
 if(!ids.length)return;
 const all=ids.flatMap(id=>[id,...Array.from({length:MAX_CHUNKS},(_,i)=>id+":"+i)]);
 await blobs().deleteMany({_id:{$in:all},roomId,owner},{session});
}
function blobBytes(raw:unknown):Buffer|null{
 if(Buffer.isBuffer(raw))return raw;
 if(raw&&typeof raw==="object"&&"buffer" in raw){
  const b=(raw as {buffer:unknown;position?:number}).buffer,p=(raw as {position?:number}).position;
  if(b instanceof Uint8Array)return Buffer.from(b.subarray(0,typeof p==="number"&&p>=0?p:b.length));
 }
 return null;
}
export function mediaBlobLength(header:MediaBlob){
 const bytes=blobBytes(header.bytes);
 if(bytes)return bytes.length>0&&bytes.length<=VIDEO_MAX?bytes.length:0;
 const length=header.totalLength,count=header.chunkCount;
 return typeof length==="number"&&Number.isSafeInteger(length)&&length>CHUNK_SIZE&&length<=VIDEO_MAX&&count===Math.ceil(length/CHUNK_SIZE)?length:0;
}
export async function readMediaRange(header:MediaBlob,start:number,end:number):Promise<Buffer|null>{
 const length=mediaBlobLength(header);
 if(!length||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end>=length||end<start)return null;
 const bytes=blobBytes(header.bytes);if(bytes)return bytes.subarray(start,end+1);
 const from=Math.floor(start/CHUNK_SIZE),to=Math.floor(end/CHUNK_SIZE);
 const ids=Array.from({length:to-from+1},(_,i)=>header._id+":"+(from+i));
 const chunks=await blobs().find({_id:{$in:ids},roomId:header.roomId,owner:header.owner,mime:header.mime,mediaId:header._id}).toArray();
 const byId=new Map(chunks.map(c=>[c._id,c]));
 const parts:Buffer[]=[];
 for(let i=from;i<=to;i++){
  const c=byId.get(header._id+":"+i),part=blobBytes(c?.bytes);
  const expected=Math.min(CHUNK_SIZE,length-i*CHUNK_SIZE);
  if(c?.part!==i||!part||part.length!==expected)return null;
  parts.push(part.subarray(Math.max(0,start-i*CHUNK_SIZE),Math.min(part.length,end+1-i*CHUNK_SIZE)));
 }
 return Buffer.concat(parts,end-start+1);
}
/** Deliver the first stored chunk immediately without assembling an entire video in memory. */
export async function openMediaRange(header:MediaBlob,start:number,end:number):Promise<Uint8Array|ReadableStream<Uint8Array>|null>{
 const length=mediaBlobLength(header);
 if(!length||start<0||end>=length||end<start||!Number.isSafeInteger(start)||!Number.isSafeInteger(end))return null;
 if(Math.floor(start/CHUNK_SIZE)===Math.floor(end/CHUNK_SIZE)){
  const bytes=await readMediaRange(header,start,end);return bytes?new Uint8Array(bytes):null;
 }
 const firstEnd=Math.min(end,(Math.floor(start/CHUNK_SIZE)+1)*CHUNK_SIZE-1);
 const first=await readMediaRange(header,start,firstEnd);if(!first)return null;
 let cursor=firstEnd+1,cancelled=false;
 return new ReadableStream<Uint8Array>({
  start(controller){controller.enqueue(new Uint8Array(first));},
  async pull(controller){
   if(cancelled)return;
   if(cursor>end){controller.close();return;}
   const nextEnd=Math.min(end,(Math.floor(cursor/CHUNK_SIZE)+1)*CHUNK_SIZE-1);
   const bytes=await readMediaRange(header,cursor,nextEnd);
   if(cancelled)return;
   if(!bytes){controller.error(new Error("Media no longer available."));return;}
   cursor=nextEnd+1;controller.enqueue(new Uint8Array(bytes));
   if(cursor>end)controller.close();
  },
  cancel(){cancelled=true;}
 });
}
export const rooms=()=>db().collection("communityrooms") as unknown as Collection<Room>;
export const profiles=()=>db().collection("communityprofiles") as unknown as Collection<Profile>;
const links=()=>db().collection("communitylinks") as unknown as Collection<Link>;
export const validRoom=(v:unknown):v is string=>typeof v==="string"&&/^room:[a-f0-9]{24}$/i.test(v);
export const validMediaId=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const pair=(a:string,b:string)=>[a,b].sort().join(":");
export const json=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:{"Cache-Control":"private, no-store, max-age=0"}});
export const fail=(message:string,status=400)=>json({message},status);
export const validOrigin=(req:Request)=>{
 if(req.headers.get("sec-fetch-site")==="cross-site")return false;
 const origin=req.headers.get("origin");if(!origin)return true;
 try{return new URL(origin).host===(req.headers.get("host")||new URL(req.url).host);}catch{return false;}
};
export async function activeAccount(){const id=await getActiveUserId();if(!id)return null;await connectMongoDB();return id;}
export async function isModerator(id:string){
 const allow=(process.env.BLOOMORA_MODERATOR_EMAILS??"").split(/[;,\s]+/).map(s=>s.trim().toLowerCase()).filter(Boolean);
 if(!allow.length)return false;
 const u=await User.findById(id).select("email").lean() as {email?:string}|null;
 return !!u?.email&&allow.includes(u.email.trim().toLowerCase());
}
export async function authorizedRoom(id:string,roomId:unknown,session?:ClientSession){
 if(!validRoom(roomId))return null;
 const r=await rooms().findOne({_id:roomId,$or:[{owner:id},{guests:id}]},{session});
 return r&&await canAccessJoinedRoom(id,r,session)?r:null;
}
export function exposed(roomId:string,m?:Media){
 if(!m)return null;
 const {id,kind,state,reason,createdAt}=m;
 return {id,kind,state,...(reason?{reason}:{}),createdAt,url:"/api/community/media/file?"+new URLSearchParams({roomId,id})};
}
export async function roomMetadata(room:Room,me:string){
 const d=await media().findOne({_id:room._id,owner:room.owner});
 const owner=room.owner===me;
 const restricted=owner?await profiles().findOne({_id:me},{projection:{mediaUploadsBlocked:1}}):null; return {approved:exposed(room._id,d?.approved),pending:owner?exposed(room._id,d?.pending):null,canUpload:owner&&!restricted?.mediaUploadsBlocked&&!d?.blocked};
}
export class MediaError extends Error{constructor(message:string,public status=400){super(message);}}
export function errorResponse(e:unknown){return e instanceof MediaError?fail(e.message,e.status):fail("Room media could not be processed.",500);}
export async function transaction<T>(callback:(session:ClientSession)=>Promise<T>){
 const session=mongoose.connection.getClient().startSession();
 try{return await session.withTransaction(()=>callback(session));}finally{await session.endSession();}
}
export async function parseMultipart(req:Request){
 const length=req.headers.get("content-length");if(length&&(!/^\d+$/.test(length)||Number(length)>REQUEST_MAX))throw new MediaError("File is too large.",413);
 if(!req.headers.get("content-type")?.toLowerCase().startsWith("multipart/form-data;"))throw new MediaError("Upload a file.",415);
 const reader=req.body?.getReader();if(!reader)throw new MediaError("Upload a file.");
 const chunks:Buffer[]=[];let total=0;
 try{while(true){const item=await reader.read();if(item.done)break;total+=item.value.byteLength;if(total>REQUEST_MAX){await reader.cancel();throw new MediaError("File is too large.",413);}chunks.push(Buffer.from(item.value));}}
 finally{reader.releaseLock();}
 try{return await new Response(new Uint8Array(Buffer.concat(chunks)),{headers:{"Content-Type":req.headers.get("content-type")!}}).formData();}
 catch{throw new MediaError("Invalid file upload.");}
}
function imageSignature(b:Buffer){return (b.length>12&&(b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||b.subarray(0,3).equals(Buffer.from([255,216,255]))||(b.toString("ascii",0,4)==="RIFF"&&b.toString("ascii",8,12)==="WEBP")));}
function videoSignature(b:Buffer):"video/mp4"|"video/webm"|null{
 if(b.length>16&&b.toString("ascii",4,8)==="ftyp"){const size=b.readUInt32BE(0);if(size>=16&&size<=b.length&&size<4096)return "video/mp4";}
 if(b.length>12&&b.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3]))&&b.subarray(0,512).includes(Buffer.from("webm")))return "video/webm";
 return null;
}
export async function sanitize(file:File):Promise<{kind:MediaKind;mime:string;bytes:Buffer}>{
 if(!file.size||file.size>VIDEO_MAX)throw new MediaError("File is too large.",413);
 const b=Buffer.from(await file.arrayBuffer());
 if(imageSignature(b)){
  if(file.size>IMAGE_MAX)throw new MediaError("Images must be 3 MiB or smaller.",413);
  try{const image=sharp(b,{limitInputPixels:16_000_000,failOn:"error",animated:false});const md=await image.metadata();if(!md.width||!md.height||md.width<16||md.height<16||!["jpeg","png","webp"].includes(md.format??"")||(md.pages??1)>1)throw Error("format");
   const bytes=await image.rotate().resize({width:1920,height:1080,fit:"inside",withoutEnlargement:true}).webp({quality:82}).toBuffer();
   if(bytes.length>IMAGE_MAX)throw Error("output");
   return {kind:"image",mime:"image/webp",bytes};
  }catch{throw new MediaError("This image could not be decoded.",415);}
 }
 const mime=videoSignature(b);if(mime)return {kind:"video",mime,bytes:b};
 throw new MediaError("Only JPEG, PNG, WebP, MP4 and WebM are accepted.",415);
}
type ModerationResult="clean"|"flagged"|"uncertain"|"unavailable";
async function scanImage(bytes:Buffer,key:string,timeout=12000):Promise<ModerationResult>{
 try{
  const res=await fetch("https://api.openai.com/v1/moderations",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({model:"omni-moderation-latest",input:[{type:"image_url",image_url:{url:"data:image/webp;base64,"+bytes.toString("base64")}}]}),signal:AbortSignal.timeout(timeout),cache:"no-store",redirect:"error"});
  if(!res.ok)throw Error("moderation");
  const result=(await res.json())?.results?.[0];
  if(result?.flagged===true)return "flagged";
  const categories=["sexual","sexual/minors","violence","violence/graphic","self-harm","self-harm/intent","self-harm/instructions"];
  const scores=result?.category_scores;
  if(result?.flagged===false&&categories.every(c=>typeof scores?.[c]==="number"&&scores[c]>=0&&scores[c]<.10)&&categories.every(c=>result?.categories?.[c]===false))return "clean";
  return "uncertain";
 }catch{return "unavailable";}
}
const run=promisify(execFile);
let activeVideoScans=0;
const pending=(reason:string)=>({state:"pending" as const,reason});
const MAX_FRAMES=60,MAX_SCENES=30,MAX_VIDEO_SECONDS=30;
async function scanVideo(bytes:Buffer,key:string|undefined){
 const ffmpeg=process.env.FFMPEG_PATH,ffprobe=process.env.FFPROBE_PATH;
 if(!key||!ffmpeg||!ffprobe||!isAbsolute(ffmpeg)||!isAbsolute(ffprobe))return pending("Video automated frame review is unavailable. Human review required.");
 if(activeVideoScans>=1)return pending("Video automated frame review is busy. Retry automatic review or wait for a reviewer.");
 const mime=videoSignature(bytes);if(!mime)return pending("Video format could not be verified. Human review required.");
 const mp4=mime==="video/mp4";
 let directory:string|undefined;
 const uniformNames=Array.from({length:MAX_FRAMES},(_,i)=>"frame-"+String(i+1).padStart(2,"0")+".png");
 const sceneNames=Array.from({length:MAX_SCENES+1},(_,i)=>"scene-"+String(i+1).padStart(2,"0")+".png");
 const sourceName=mp4?"source.mp4":"source.webm";
 activeVideoScans++;
 try{
  directory=await mkdtemp(join(tmpdir(),"bloomora-video-review-"));
  const source=join(directory,sourceName);
  await writeFile(source,bytes,{flag:"wx",mode:0o600});
  const demux=["-protocol_whitelist","file,pipe","-f",mp4?"mov":"matroska",...(mp4?["-enable_drefs","0","-use_absolute_path","0"]:[])];
  const probe=await run(ffprobe,["-v","error","-max_alloc","134217728",...demux,"-show_entries","format=duration:stream=codec_type,width,height","-of","json",source],{timeout:6000,maxBuffer:64*1024,windowsHide:true,shell:false,encoding:"utf8"});
  const parsed=JSON.parse(probe.stdout),containerDuration=Number(parsed?.format?.duration);
  if(Number.isFinite(containerDuration)&&containerDuration>MAX_VIDEO_SECONDS+.1)throw new MediaError("Videos must be 30 seconds or shorter.",413);
  const streams=Array.isArray(parsed?.streams)?parsed.streams.filter((v:{codec_type?:string})=>v.codec_type==="video"):[];
  const video=streams[0];
  if(streams.length!==1||!video||!Number.isFinite(video.width)||!Number.isFinite(video.height)||video.width<=0||video.height<=0||video.width>4096||video.height>4096)return pending("Video duration, dimensions or stream could not be verified. Human review required.");
  // MediaRecorder/WebM clips often lack a container duration. Inspect bounded
  // server-decoded packet timestamps instead of trusting browser-provided metadata.
  const packets=await run(ffprobe,["-v","error","-max_alloc","134217728",...demux,"-select_streams","v:0","-show_entries","packet=pts_time,duration_time","-of","csv=p=0",source],{timeout:7000,maxBuffer:512*1024,windowsHide:true,shell:false,encoding:"utf8"});
  const samples=packets.stdout.trim().split(/\r?\n/).map(line=>{const [pts,duration]=line.split(",");return {pts:pts?Number(pts):NaN,duration:duration?Number(duration):NaN};}).filter(p=>Number.isFinite(p.pts)).sort((a,b)=>a.pts-b.pts);
  if(samples.length<1)return pending("Video packet time could not be verified. Human review required.");
  const gaps=samples.slice(1).map((p,i)=>p.pts-samples[i].pts).filter(n=>n>0&&Number.isFinite(n)).sort((a,b)=>a-b);
  const estimatedFrameDuration=gaps.length?gaps[Math.floor(gaps.length/2)]:0;
  const start=samples[0].pts;
  const end=Math.max(...samples.map(p=>p.pts+(Number.isFinite(p.duration)&&p.duration>0?p.duration:estimatedFrameDuration)));
  const packetDuration=end-start;
  const seconds=Math.max(Number.isFinite(containerDuration)?containerDuration:0,packetDuration);
  if(!Number.isFinite(seconds)||seconds<=0)return pending("Video duration could not be verified. Human review required.");
  if(seconds>MAX_VIDEO_SECONDS+.1)throw new MediaError("Videos must be 30 seconds or shorter.",413);
  // Two uniformly spaced frames per second plus sharp scene changes; only trusted
  // server-decoded pixels leave for moderation. A missing or excessive sample fails closed.
  const fps=Math.min(60,Math.max(2,1/seconds));
  const scale="scale=w=512:h=512:force_original_aspect_ratio=decrease";
  const common=["-nostdin","-v","error","-max_alloc","134217728","-threads","1",...demux,"-i",source,"-map","0:v:0","-an","-sn","-dn","-filter_threads","1"];
  const frameFilter="fps="+fps.toFixed(8)+","+scale;
  await run(ffmpeg,[...common,"-vf",frameFilter,"-threads","1","-frames:v",String(MAX_FRAMES),"-start_number","1","-f","image2",join(directory,"frame-%02d.png")],{timeout:20000,maxBuffer:64*1024,windowsHide:true,shell:false,encoding:"utf8"});
  await run(ffmpeg,[...common,"-vf","select=gt(scene\\,0.20),"+scale,"-fps_mode","vfr","-threads","1","-frames:v",String(MAX_SCENES+1),"-start_number","1","-f","image2",join(directory,"scene-%02d.png")],{timeout:20000,maxBuffer:64*1024,windowsHide:true,shell:false,encoding:"utf8"});
  const frames:Buffer[]=[];const hashes=new Set<string>();let uniformCount=0,sceneCount=0,decodeFailed=false;
  for(const name of [...uniformNames,...sceneNames]){
   let frame:Buffer;
   try{frame=await readFile(join(directory,name));}catch{continue;}
   name.startsWith("scene-")?sceneCount++:uniformCount++;
   try{
    if(frame.length>2*1024*1024)throw Error("frame too big");
    const normalized=await sharp(frame,{limitInputPixels:512*512,failOn:"error"}).webp({quality:85}).toBuffer();
    const hash=createHash("sha256").update(normalized).digest("hex");
    if(!hashes.has(hash)){hashes.add(hash);frames.push(normalized);}
   }catch{decodeFailed=true;}
  }
  const expected=Math.max(1,Math.min(MAX_FRAMES,Math.floor(seconds*fps)-1));
  if(decodeFailed||uniformCount<expected||!frames.length||sceneCount>MAX_SCENES)return pending("Video frame sampling was incomplete or had too many scene changes. Human review required.");
  // Bound concurrency and stop on the first flagged/uncertain/unavailable batch.
  const parallel=8;
  for(let i=0;i<frames.length;i+=parallel){
    const checks=await Promise.all(frames.slice(i,i+parallel).map(frame=>scanImage(frame,key,10000)));
    if(checks.some(r=>r==="flagged"))return pending("Automated review flagged a video frame. Human review required.");
    if(checks.some(r=>r==="uncertain"||r==="unavailable"))return pending("Some video frames could not be cleared. Human review required.");
  }
  return {state:"approved" as const};
 }catch(e){
  if(e instanceof MediaError)throw e;
  return pending("Automated video frame review could not complete. Human review required.");
 }finally{
  activeVideoScans--;
  if(directory){await Promise.allSettled([sourceName,...uniformNames,...sceneNames].map(name=>unlink(join(directory!,name))));await rmdir(directory).catch(()=>{});}
 }
}

export async function moderateImage(kind:MediaKind,bytes:Buffer):Promise<{state:"approved"|"pending";reason?:string}>{
 const key=process.env.BLOOMORA_MODERATION_API_KEY?.trim();
 if(kind==="video")return scanVideo(bytes,key);
 if(!key)return pending("Automated moderation is unavailable. Human review required.");
 const result=await scanImage(bytes,key);
 if(result==="clean")return {state:"approved"};
 if(result==="unavailable")return pending("Automated moderation is unavailable. Human review required.");
 return pending("Human review required after automated moderation.");
}