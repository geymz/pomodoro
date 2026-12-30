import {getActiveUserId} from "@/lib/accountAuth";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { randomBytes, randomUUID } from "node:crypto";
import { connectMongoDB } from "@/lib/mongodb";
import User from "@/models/User";
import StudyProfile from "@/models/StudyProfile";
import { getRewards } from "@/lib/rewards";
import { rewardLevel, themeIsUnlocked, themes } from "@/lib/study";
import { roomPhaseAt, roomStartUpdate, validateRoomPlan } from "@/lib/communityRoomSchedule";
import {closeRoomInTransaction,expireRoomsForUser} from "@/lib/roomExpiry";
import {recordRoomStart,recordRoomJoin,recordRoomLeave,recordRoomLeaveAll} from "@/lib/roomFocus";
import type { Collection, ClientSession } from "mongodb";
import {roomVisibility,type RoomVisibility} from "@/lib/roomAccess";
import {parseMultipart,sanitize,moderateImage,storeMediaBlob,media as roomMedia,blobs as roomMediaBlobs,exposed as exposedMedia,MediaError,type Media} from "@/lib/roomMedia";

type Profile = {_id:string; code:string; name:string; bio:string; avatar:string; wallpaper:string; enabled:boolean; chat:boolean; configured?:boolean; generalChat?:boolean;roomFocusSuspended?:boolean;friendPresenceAt?:number;introRequestVersion?:number;roomCreationVersion?:number;roomJoinVersion?:number;mediaUploadsBlocked?:boolean;lastMediaUploadAt?:number; discover?:boolean; discoverId?:string; presenceAt?:number; presenceLevel?:number};
type Link = {_id:string; members:string[]; sender:string; status:"pending"|"accepted";note?:string;messages?:Message[]};
type Room = {_id:string; owner:string; instanceId?:string;visibility?:RoomVisibility;inviteToken?:string;name:string; minutes:number; sets?:number;breakMinutes?:number;scheduleStartedAt?:number|null; state:"idle"|"running"|"paused"; endsAt:number|null; remaining:number; revision:number; guests?:string[];jamUrl?:string;roomTheme?:string};
type Message = {sender:string; text:string; at:number; id:string};
type Chat = {_id:string; messages:Message[]};
const AVATARS=["\u{1F338}","\u{1F33F}","\u{1F98B}","\u{1F319}","\u{1F431}","\u{1F98A}","\u2615","\u{1F33B}","\u{1F344}","\u{1F337}"];
const ROOM_THEMES=["lofi","rainy-library","moonlit","forest-retreat","cosmos"] as const;
const roomThemeValid=(v:unknown):v is typeof ROOM_THEMES[number]=>typeof v==="string"&&ROOM_THEMES.some(x=>x===v);
const WALLPAPERS=["sakura","forest","space","ocean","sunset","lavender"];
let indexes:Promise<unknown>|undefined;
const db=()=>mongoose.connection.db!;
function cols(){return {
 profiles:db().collection("communityprofiles") as unknown as Collection<Profile>,
 links:db().collection("communitylinks") as unknown as Collection<Link>,
 rooms:db().collection("communityrooms") as unknown as Collection<Room>,
 chats:db().collection("communitychats") as unknown as Collection<Chat>
};}
async function ensureIndexes(){if(!indexes){const {profiles,links,rooms}=cols();indexes=Promise.all([profiles.createIndex({code:1},{unique:true}),profiles.createIndex({discoverId:1},{unique:true,sparse:true}),profiles.createIndex({discover:1,enabled:1,presenceAt:-1}),links.createIndex({members:1}),db().collection("communityintroductions").createIndex({sender:1,createdAt:-1}),db().collection("communityintroductions").createIndex({recipient:1}),rooms.createIndex({owner:1}),rooms.createIndex({visibility:1,state:1,endsAt:1}),rooms.createIndex({inviteToken:1},{unique:true,sparse:true}),rooms.createIndex({state:1,endsAt:1}),rooms.createIndex({owner:1,state:1,endsAt:1}),rooms.createIndex({guests:1,state:1,endsAt:1}),activeStudyCollection().createIndex({"timer.status":1,"timer.endsAt":1})]).catch(e=>{indexes=undefined;throw e;});}await indexes;}
const json=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:{"Cache-Control":"private, no-store, max-age=0"}});
const fail=(message:string,status=400)=>json({message},status);
const pair=(a:string,b:string)=>[a,b].sort().join(":");
const validId=(s:unknown):s is string=>typeof s==="string"&&/^[a-f0-9]{24}$/i.test(s);
const validLinkToken=(s:unknown):s is string=>typeof s==="string"&&/^[a-f0-9]{64}$/.test(s);
const visibilityValid=(v:unknown):v is RoomVisibility=>v==="public"||v==="friends"||v==="link";
const validText=(s:unknown,max:number):s is string=>typeof s==="string"&&s.trim().length>0&&s.length<=max;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const identify=getActiveUserId;
async function roomTransaction<T>(callback:(session:ClientSession)=>Promise<T>){const session=mongoose.connection.getClient().startSession();try{return await session.withTransaction(()=>callback(session));}finally{await session.endSession();}}
async function closeOwnedRoom(id:string,session?:ClientSession){
 if(session)return closeRoomInTransaction("room:"+id,id,session);
 await roomTransaction(s=>closeRoomInTransaction("room:"+id,id,s));
}
async function ownProfile(id:string){
 const {profiles}=cols();
 const cached=await profiles.findOne({_id:id});if(cached){if(typeof cached.configured==="boolean")return cached;const account=await User.findById(id).select("username").lean() as {username?:string}|null;const configured=!!(cached.enabled||cached.chat||cached.bio||cached.wallpaper!=="sakura"||(AVATARS.includes(cached.avatar)&&cached.avatar!==AVATARS[0])||cached.name!==(account?.username?.slice(0,48)||"Bloomora user"));await profiles.updateOne({_id:id,configured:{$exists:false}},{$set:{configured}});return (await profiles.findOne({_id:id}))??cached;}
 const user=await User.findById(id).select("username").lean() as {username?:string}|null;
 if(!user)return null;
 const data:Profile={_id:id,code:randomBytes(8).toString("hex"),name:user.username?.slice(0,48)||"Bloomora user",bio:"",avatar:AVATARS[0],wallpaper:"sakura",enabled:false,chat:false,configured:false,discover:false};
 try{await profiles.updateOne({_id:id},{$setOnInsert:data},{upsert:true});}catch(e){if((e as {code?:number}).code!==11000)throw e;}
 return profiles.findOne({_id:id});
}
async function friend(me:string,other:string){
 const {profiles,links}=cols();
 const [link,p]=await Promise.all([links.findOne({_id:pair(me,other),status:"accepted"}),profiles.findOne({_id:other,enabled:true})]);
 return link&&p?p:null;
}
async function publicProfile(p:Profile,reconcile=true){
 const r=await getRewards(p._id,reconcile);
 const study=await StudyProfile.findById(p._id).select("theme").lean() as {theme?:string}|null;
 const unlocked=themes.filter(t=>themeIsUnlocked(t.id,r.xp)).map(t=>t.id);
 return {id:p._id,name:p.name,bio:p.bio,avatar:AVATARS.includes(p.avatar)?p.avatar:AVATARS[0],wallpaper:p.wallpaper,chat:p.chat,xp:r.xp,level:rewardLevel(r.xp),
 focusMinutes:Math.floor(r.focusSeconds/60),plants:unlocked,theme:unlocked.includes((study?.theme??"sakura") as typeof unlocked[number])?study?.theme??"sakura":"sakura"};
}
// External Spotify link only. Spotify short links cannot be resolved without contacting the service.
function jamInvite(value:unknown):string|null{
 if(typeof value!=="string"||value.length>1024)return null;
 try{
  const u=new URL(value.trim());
  if(u.protocol!=="https:"||u.username||u.password||u.port||u.hash)return null;
  if(u.hostname==="spotify.link"&&/^\/[a-zA-Z0-9]{8,32}\/?$/.test(u.pathname))return "https://spotify.link"+u.pathname.replace(/\/$/,"");
  if(u.hostname==="open.spotify.com"&&/^\/(?:intl-[a-zA-Z]{2}(?:-[a-zA-Z]{2})?\/)?socialsession\/[a-zA-Z0-9]{16,64}\/?$/.test(u.pathname))return "https://open.spotify.com"+u.pathname.replace(/\/$/,"");
 }catch{/* invalid URL */}
 return null;
}
type RoomMember={name:string;avatar:string;host:boolean;you:boolean};
function publicRoom(r:Room,me:string,owners:Map<string,string>,roster?:RoomMember[]){
 const joined=r.owner===me||!!roster?.some(p=>p.you);
 return {id:r._id,owner:r.owner,ownerName:owners.get(r.owner)||"Friend",mine:r.owner===me,visibility:roomVisibility(r),instanceId:r.instanceId,...(r.owner===me&&roomVisibility(r)==="link"&&validLinkToken(r.inviteToken)?{inviteToken:r.inviteToken}:{}),name:r.name,minutes:r.minutes,roomTheme:roomThemeValid(r.roomTheme)?r.roomTheme:"lofi",
 ...roomPhaseAt(r),revision:r.revision,joined,participants:joined?(roster?.length??1):1+(r.guests??[]).length,jamUrl:joined?jamInvite(r.jamUrl):null,...(joined?{roster:roster??[]}: {})};
}
async function joinedRoomRosters(roomList:Room[],me:string):Promise<Map<string,RoomMember[]>>{
 const joined=roomList.filter(r=>r.owner===me||(r.guests??[]).includes(me));const result=new Map<string,RoomMember[]>();
 if(!joined.length)return result;
 const {profiles,links}=cols();
 const candidateIds=[...new Set(joined.flatMap(r=>[r.owner,...(r.guests??[])]))];
 const acceptedIds=[...new Set(joined.flatMap(r=>(r.guests??[]).filter(g=>g!==r.owner).map(g=>pair(r.owner,g))))];
 const [people,approved]=await Promise.all([
   profiles.find({_id:{$in:candidateIds},enabled:true},{projection:{name:1,avatar:1}}).toArray(),
   links.find({_id:{$in:acceptedIds},status:"accepted"},{projection:{_id:1}}).toArray()
 ]);
 const visible=new Map(people.map(p=>[p._id,p])),validLinks=new Set(approved.map(l=>l._id));
 for(const r of joined){
   const ids=[r.owner,...new Set((r.guests??[]).filter(id=>id!==r.owner&&(roomVisibility(r)!=="friends"||validLinks.has(pair(r.owner,id)))))];
   const members=ids.flatMap(id=>{const p=visible.get(id);return p?[{name:p.name,avatar:AVATARS.includes(p.avatar)?p.avatar:AVATARS[0],host:id===r.owner,you:id===me}]:[];});
   // A stale membership does not permit access to the roster or music invite.
   if(r.owner===me||members.some(p=>p.you))result.set(r._id,members);
 }
 return result;
}

type DiscoveryActivity="online"|"focus"|"break"|"room";
type DiscoveryProfile={_id:string;discoverId?:string;name:string;avatar:string;presenceAt?:number;presenceLevel?:number};
type DiscoveryCandidate={person:DiscoveryProfile;activity:DiscoveryActivity};
const DISCOVERY_TTL=120000;
const DISCOVERY_LIMIT=24;
const activePersonalTimer=(now:number)=>({"timer.status":"running","timer.endsAt":{$gt:now},"timer.mode":{$in:["Focus","Short Break","Long Break"]}});
const activeRoomTimer=(now:number)=>({state:"running" as const,endsAt:{$gt:now}});
const activeStudyCollection=()=>db().collection<{_id:string;timer?:{status:string;endsAt:number|null;mode:string}}>(StudyProfile.collection.name);
const publicDiscoveryProjection={_id:1,discoverId:1,name:1,avatar:1,presenceLevel:1,presenceAt:1};
function discoveryProfileLookup(localField:string){
 return {$lookup:{from:"communityprofiles",localField,foreignField:"_id",pipeline:[{$match:{enabled:true,discover:true,roomFocusSuspended:{$ne:true},discoverId:{$exists:true}}},{$project:publicDiscoveryProjection}],as:"person"}};
}
async function discoveryCandidates(exclude:string,now:number):Promise<DiscoveryCandidate[]>{
 const {profiles,rooms}=cols();
 // Only current timer records are projected; no journal, tasks, names, or chat history.
 const [heartbeat,personal,shared]=await Promise.all([
   profiles.find({enabled:true,discover:true,roomFocusSuspended:{$ne:true},discoverId:{$exists:true},presenceAt:{$gte:now-DISCOVERY_TTL},_id:{$ne:exclude}},{projection:publicDiscoveryProjection}).sort({presenceAt:-1}).limit(DISCOVERY_LIMIT).toArray(),
   activeStudyCollection().aggregate<DiscoveryCandidate>([
    {$match:{_id:{$ne:exclude},...activePersonalTimer(now)}},
    {$project:{_id:1,activity:{$cond:[{$eq:["$timer.mode","Focus"]},"focus","break"]}}},
    discoveryProfileLookup("_id"),{$unwind:"$person"},{$limit:DISCOVERY_LIMIT},{$project:{_id:0,person:1,activity:1}}
   ]).toArray(),
   rooms.aggregate<DiscoveryCandidate>([
    {$match:activeRoomTimer(now)},{$project:{_id:0,owner:1,visibility:1,personIds:{$setUnion:[["$owner"],{$ifNull:["$guests",[]]}]}}},
    {$lookup:{from:"communityprofiles",localField:"owner",foreignField:"_id",pipeline:[{$match:{enabled:true}},{$project:{_id:1}}],as:"activeOwner"}},
    {$match:{"activeOwner.0":{$exists:true}}},{$unwind:"$personIds"},{$match:{personIds:{$ne:exclude}}},
    {$addFields:{linkId:{$cond:[{$lt:["$personIds","$owner"]},{$concat:["$personIds",":","$owner"]},{$concat:["$owner",":","$personIds"]}]}}},
    {$lookup:{from:"communitylinks",localField:"linkId",foreignField:"_id",pipeline:[{$match:{status:"accepted"}},{$project:{_id:1}}],as:"acceptedLink"}},
    {$match:{$expr:{$or:[{$eq:["$personIds","$owner"]},{$in:["$visibility",["public","link"]]},{$gt:[{$size:"$acceptedLink"},0]}]}}},
    {$group:{_id:"$personIds"}},discoveryProfileLookup("_id"),{$unwind:"$person"},{$limit:DISCOVERY_LIMIT},{$project:{_id:0,person:1,activity:{$literal:"room"}}}
   ]).toArray()
 ]);
 const people=new Map<string,DiscoveryCandidate>();
 for(const p of heartbeat)people.set(p._id,{person:p,activity:"online"});
 for(const p of personal)people.set(p.person._id,p);
 for(const p of shared)people.set(p.person._id,p);
 const order={room:0,focus:1,break:2,online:3};
 return [...people.values()].sort((a,b)=>order[a.activity]-order[b.activity]).slice(0,DISCOVERY_LIMIT);
}
async function isDiscoverableNow(person:Profile,now:number){
 if(!person.enabled||!person.discover||!person.discoverId||person.roomFocusSuspended)return false;
 if((person.presenceAt??0)>=now-DISCOVERY_TTL)return true;
 const {profiles,links,rooms}=cols();
 const [personal,activeRooms]=await Promise.all([
  activeStudyCollection().findOne({_id:person._id,...activePersonalTimer(now)},{projection:{_id:1}}),
  rooms.find({...activeRoomTimer(now),$or:[{owner:person._id},{guests:person._id}]},{projection:{owner:1,visibility:1}}).toArray()
 ]);
 if(personal||activeRooms.some(r=>r.owner===person._id))return true;
 const owners=[...new Set(activeRooms.map(r=>r.owner))];
 if(!owners.length)return false;
 const [activeOwners,approved]=await Promise.all([
   profiles.find({_id:{$in:owners},enabled:true},{projection:{_id:1}}).toArray(),
   links.find({_id:{$in:owners.map(owner=>pair(person._id,owner))},status:"accepted"},{projection:{_id:1}}).toArray()
 ]);
 const allowed=new Set(approved.map(l=>l._id));
 return activeOwners.some(p=>allowed.has(pair(person._id,p._id))||activeRooms.some(r=>r.owner===p._id&&roomVisibility(r)!=="friends"));
}

async function activateLegacyRooms(me:Profile){
 if(!me.enabled||me.roomFocusSuspended)return;
 const {rooms,profiles,links}=cols();
 // Only migrate a legacy room when an actual member returns to it.
 const candidates=await rooms.find({state:{$in:["idle","paused"]},scheduleStartedAt:null,$or:[{owner:me._id},{guests:me._id}]},{projection:{_id:1,owner:1}}).limit(100).toArray();
 for(const candidate of candidates)await roomTransaction(async session=>{
   const r=await rooms.findOne({_id:candidate._id,owner:candidate.owner,state:{$in:["idle","paused"]},scheduleStartedAt:null,$or:[{owner:me._id},{guests:me._id}]},{session});if(!r)return;
   if(!await profiles.findOne({_id:r.owner,enabled:true},{session,projection:{_id:1}}))return;
   if(r.owner!==me._id&&roomVisibility(r)==="friends"&&!await links.findOne({_id:pair(me._id,r.owner),status:"accepted"},{session,projection:{_id:1}}))return;
   const now=Date.now(),update=roomStartUpdate(r,now);if(!update)return;
   const result=await rooms.updateOne({_id:r._id,owner:r.owner,state:r.state,scheduleStartedAt:null},{$set:update,$inc:{revision:1}},{session});
   if(result.modifiedCount)await recordRoomStart({...r,...update},now,session);
 });
}
async function snapshot(me:Profile,chatWith?:string,showDiscover=false,inviteToken?:string){
 const {profiles,links,rooms,chats}=cols();
 await expireRoomsForUser(me._id);
 await activateLegacyRooms(me);
 const profile=await publicProfile(me);
 if(!me.enabled)return {profile:{...profile,enabled:false,code:me.code,configured:!!me.configured,discover:false},friends:[],requests:[],rooms:[],messages:[],...(inviteToken!==undefined?{linkPreviewId:null}:{}),serverTime:Date.now()};
 const all=await links.find({members:me._id},{projection:{messages:0}}).limit(100).toArray();
 const others=all.flatMap(l=>l.members.filter(x=>x!==me._id));
 const active=await profiles.find({_id:{$in:others},enabled:true}).limit(100).toArray();
 const map=new Map(active.map(p=>[p._id,p]));
 const accepted=all.filter(l=>l.status==="accepted").flatMap(l=>l.members.filter(x=>x!==me._id&&map.has(x)));
 const friends=await Promise.all(accepted.map(id=>publicProfile(map.get(id)!,false)));
 const requests=all.filter(l=>l.status==="pending").flatMap(l=>{const id=l.members.find(x=>x!==me._id)!;const p=map.get(id);return p?[{id,name:p.name,avatar:p.avatar,incoming:l.sender!==me._id,...(typeof l.note==="string"?{note:l.note}:{})}]:[];});
 const owners=new Map([[me._id,me.name],...friends.map(f=>[f.id,f.name] as [string,string])]);
 const live={$nor:[{state:"running" as const,endsAt:{$lte:Date.now(),$ne:null}}]};
 // Personal memberships are loaded separately so a busy public directory cannot hide them.
 const [memberRooms,directory,linkPreview]=await Promise.all([
   rooms.find({...live,$or:[{owner:me._id},{guests:me._id}]},{projection:{messages:0}}).limit(101).toArray(),
   rooms.find({...live,$or:[{visibility:"public"},{owner:{$in:accepted},visibility:{$nin:["link","public"]}}]},{projection:{messages:0,inviteToken:0}}).limit(100).toArray(),
   validLinkToken(inviteToken)?rooms.findOne({...live,visibility:"link",inviteToken},{projection:{messages:0,inviteToken:0}}):Promise.resolve(null)
 ]);
 const found=new Map([...memberRooms,...directory,...(linkPreview?[linkPreview]:[])].map(r=>[r._id,r]));
 for(const r of memberRooms)found.set(r._id,r);
 const candidateOwners=[...new Set([...found.values()].map(r=>r.owner))];
 const visibleOwners=await profiles.find({_id:{$in:candidateOwners},enabled:true},{projection:{name:1}}).toArray();
 for(const p of visibleOwners)owners.set(p._id,p.name);
 const ownerSet=new Set(visibleOwners.map(p=>p._id));
 const roomList=[...found.values()].filter(r=>ownerSet.has(r.owner)&&(r.owner===me._id||roomVisibility(r)!=="friends"||accepted.includes(r.owner)));
 const rosters=await joinedRoomRosters(roomList,me._id);
 let messages:Message[]=[];
 if(chatWith&&accepted.includes(chatWith)&&me.chat&&map.get(chatWith)?.chat){
   messages=(await links.findOne({_id:pair(me._id,chatWith),status:"accepted"},{projection:{messages:1}}))?.messages??[];
 }
 const relation=new Map(all.flatMap(l=>{const id=l.members.find(x=>x!==me._id);return id?[[id,l] as const]:[];}));
 const discoverNow=Date.now();
 const discovered=showDiscover&&me.enabled&&me.discover?await discoveryCandidates(me._id,discoverNow):[];
 return {profile:{...profile,enabled:true,code:me.code,configured:!!me.configured,discover:!!me.discover},friends,requests,rooms:roomList.map(r=>publicRoom(r,me._id,owners,rosters.get(r._id))),...(inviteToken!==undefined?{linkPreviewId:linkPreview&&ownerSet.has(linkPreview.owner)?linkPreview._id:null}:{}),
 discovery:discovered.map(({person:p,activity})=>{const link=relation.get(p._id);const relationship=link?.status==="accepted"?"friend":link?.status==="pending"?(link.sender===me._id?"pending":"incoming"):"none";return {token:p.discoverId,name:p.name,avatar:AVATARS.includes(p.avatar)?p.avatar:AVATARS[0],level:Math.max(1,Math.min(themes.length,p.presenceLevel??1)),online:(p.presenceAt??0)>=discoverNow-DISCOVERY_TTL,activity,relationship,...(relationship==="friend"?{friendId:p._id}:{})};}),chatPeer:chatWith??null,messages:messages.map(m=>({id:m.id,mine:m.sender===me._id,text:m.text,at:m.at})),serverTime:Date.now()};
}
async function auth(){
 const id=await identify();if(!id)return null;
 await connectMongoDB();await ensureIndexes();return ownProfile(id);
}
export async function GET(req:Request){
 try{const me=await auth();if(!me)return fail("Unauthorized",401);const params=new URL(req.url).searchParams;const chatWith=params.get("chat")||undefined;return json(await snapshot(me,validId(chatWith)?chatWith:undefined,params.get("discover")==="1",params.get("roomInvite")??undefined));}
 catch{return fail("Community could not be loaded.",500);}
}
export async function POST(req:Request){
 try{
  const id=await identify();if(!id)return fail("Unauthorized",401);
  const origin=req.headers.get("origin");if(origin){let originHost:string;try{originHost=new URL(origin).host;}catch{return fail("Invalid origin",403);}const host=req.headers.get("host")||new URL(req.url).host;if(originHost!==host)return fail("Invalid origin",403);}
  if(req.headers.get("sec-fetch-site")==="cross-site")return fail("Invalid origin",403);
  const contentType=req.headers.get("content-type")?.toLowerCase()??"";
  let raw:string,creationFile:File|undefined;
  if(contentType.startsWith("multipart/form-data;")){
    const form=await parseMultipart(req),payload=form.get("payload"),file=form.get("file");
    if(typeof payload!=="string"||form.getAll("payload").length!==1||!file||typeof file==="string"||form.getAll("file").length!==1||form.get("acknowledge")!=="yes")return fail("Confirm automated moderation and choose a file.");
    raw=payload;creationFile=file;
  }else if(contentType.startsWith("application/json"))raw=await req.text();
  else return fail("JSON or room media upload required",415);
  if(raw.length>8000)return fail("Request too large",413);
  let b:unknown;try{b=JSON.parse(raw);}catch{return fail("Invalid JSON");}
  if(!object(b))return fail("Invalid payload");
  if(creationFile&&b.action!=="createRoom")return fail("Room media must be uploaded when creating a room.");
  await connectMongoDB();await ensureIndexes();
  if(b.action==="presence"){
    const {profiles}=cols();
    const row=await profiles.findOne({_id:id,enabled:true,roomFocusSuspended:{$ne:true}},{projection:{presenceAt:1,friendPresenceAt:1,discover:1}});
    if(!row)return json({online:false});
    const now=Date.now();
    if(!row.friendPresenceAt||row.friendPresenceAt<now-25000)await profiles.updateOne({_id:id,enabled:true,roomFocusSuspended:{$ne:true}},{$set:{friendPresenceAt:now}});
    if(row.discover&&(!row.presenceAt||row.presenceAt<now-25000)){
      const rewards=await getRewards(id);
      await profiles.updateOne({_id:id,enabled:true,discover:true,$or:[{presenceAt:{$exists:false}},{presenceAt:{$lt:now-25000}}]},{$set:{presenceAt:now,presenceLevel:rewardLevel(rewards.xp)}});
    }
    return json({online:true});
  }
  let me=await ownProfile(id);if(!me)return fail("Unauthorized",401);
  await expireRoomsForUser(id);
  const {profiles,links,rooms,chats}=cols();
  const action=b.action;
  if(action==="profile"){
    if(!validText(b.name,48)||typeof b.bio!=="string"||b.bio.length>240||typeof b.avatar!=="string"||!AVATARS.includes(b.avatar)||
      typeof b.wallpaper!=="string"||!WALLPAPERS.includes(b.wallpaper)||typeof b.enabled!=="boolean"||typeof b.chat!=="boolean"||(b.discover!==undefined&&typeof b.discover!=="boolean"))return fail("Invalid profile");
    const discover=b.enabled&&(typeof b.discover==="boolean"?b.discover:!!me.discover);
    const presence=discover?{discoverId:me.discoverId||randomBytes(16).toString("hex"),presenceAt:Date.now(),presenceLevel:rewardLevel((await getRewards(id)).xp)}:{};
    const update={$set:{name:b.name.trim(),bio:b.bio.trim(),avatar:b.avatar,wallpaper:b.wallpaper,enabled:b.enabled,chat:b.enabled&&b.chat,configured:true,discover,...(!b.enabled?{generalChat:false}:{}),...presence},...(!discover?{$unset:{presenceAt:"" as const,presenceLevel:"" as const,discoverId:"" as const}}:{})};
    if(!b.enabled){const session=mongoose.connection.getClient().startSession();try{await session.withTransaction(async()=>{await profiles.updateOne({_id:id},update,{session});await closeOwnedRoom(id,session);await recordRoomLeaveAll(id,Date.now(),session);await rooms.updateMany({guests:id},{$pull:{guests:id}},{session});});}finally{await session.endSession();}}else await profiles.updateOne({_id:id},update);
    me=(await profiles.findOne({_id:id}))!;
    return json(await snapshot(me));
  }
  if(!me.enabled)return fail("Enable your community profile first",403);
  if(action==="request"||action==="discoverRequest"){
    let other:Profile|null;
    if(action==="discoverRequest"){
      if(!me.discover||typeof b.token!=="string"||!/^([a-f0-9]{32})$/i.test(b.token))return fail("Enable online discovery first",403);
      other=await profiles.findOne({discoverId:b.token.toLowerCase(),enabled:true,discover:true});if(other&&!(await isDiscoverableNow(other,Date.now())))other=null;
    }else{
      if(typeof b.code!=="string"||!/^[a-f0-9]{16}$/i.test(b.code))return fail("Invalid friend code");
      other=await profiles.findOne({code:b.code.toLowerCase(),enabled:true});
    }
    if(!other||other._id===id)return fail("Friend not found",404);
    if(await links.countDocuments({members:id})>=100||await links.countDocuments({members:other._id})>=100)return fail("Friend limit reached",409);
    const key=pair(id,other._id);if(action==="discoverRequest"&&await links.findOne({_id:key},{projection:{_id:1}}))return fail("Already connected or request pending.",409);
    if(b.note!==undefined&&(typeof b.note!=="string"||b.note.length>140||/[\u0000-\u001f\u007f]/.test(b.note)))return fail("Introduction notes must be plain text, up to 140 characters.");
    const note=typeof b.note==="string"?b.note.trim():"";
    if(note){
      const otherId=other._id,notes=db().collection<{_id:string;sender:string;recipient:string;createdAt:number}>("communityintroductions");
      const result=await roomTransaction(async session=>{
        if(await links.findOne({_id:key},{session,projection:{_id:1}}))return "Already connected or request pending.";
        if(!await profiles.findOne({_id:otherId,enabled:true},{session,projection:{_id:1}}))return "Friend not found";
        const introId=id+":"+otherId;
        if(await notes.findOne({_id:introId},{session,projection:{_id:1}}))return "You have already sent an introduction to this person.";
        const recent=await notes.countDocuments({sender:id,createdAt:{$gt:Date.now()-3600000}},{session,limit:10});
        if(recent>=10)return "Please wait before sending more introduction notes.";
        // Touch the sender document to serialize concurrent introduction attempts.
        await profiles.updateOne({_id:id,enabled:true},{$inc:{introRequestVersion:1}},{session});
        await notes.insertOne({_id:introId,sender:id,recipient:otherId,createdAt:Date.now()},{session});
        await links.insertOne({_id:key,members:[id,otherId],sender:id,status:"pending",note},{session});
        return null;
      }).catch(e=>{if((e as {code?:number}).code===11000)return "Already connected or request pending.";throw e;});
      if(result)return fail(result,409);
    }else{
      try{await links.updateOne({_id:key},{$setOnInsert:{_id:key,members:[id,other._id],sender:id,status:"pending"}},{upsert:true});}catch(e){if((e as {code?:number}).code!==11000)throw e;}
    }
  }else if(action==="accept"||action==="remove"){
    if(!validId(b.id)||b.id===id)return fail("Invalid friend");
    const key=pair(id,b.id);
    if(action==="accept"){
      if(!(await profiles.findOne({_id:b.id,enabled:true})))return fail("Friend not found",404);
      const res=await links.updateOne({_id:key,members:id,sender:b.id,status:"pending"},{$set:{status:"accepted"},$unset:{note:""}});
      if(!res.matchedCount)return fail("Request not found",404);
    }else{
      const otherId=b.id;
      await roomTransaction(async session=>{
       const now=Date.now();
       for(const [owner,guest] of [[id,otherId],[otherId,id]]){
        const room=await rooms.findOne({_id:"room:"+owner,owner},{session});
        if(room&&roomVisibility(room)==="friends"){await recordRoomLeave(room._id,guest,now,session);await rooms.updateOne({_id:room._id,owner},{$pull:{guests:guest}},{session});}
       }
       await links.deleteOne({_id:key,members:id},{session});
       await chats.deleteOne({_id:key},{session});
      });
    }
  }else if(action==="createRoom"){
    await expireRoomsForUser(id);
    const plan=validateRoomPlan(b.minutes,b.sets??1,b.breakMinutes);if(!validText(b.name,60)||!plan)return fail("Choose 1-180 focus minutes, 1-12 sets, 1-60 break minutes and at most 12 hours total.");
    const key="room:"+id;
    if(b.roomTheme!==undefined&&!roomThemeValid(b.roomTheme))return fail("Invalid room theme.");
    if(b.visibility!==undefined&&!visibilityValid(b.visibility))return fail("Invalid room visibility.");
    const visibility=visibilityValid(b.visibility)?b.visibility:"friends";
    if(await rooms.findOne({_id:key,owner:id},{projection:{_id:1}}))return fail("Close your existing room first",409);
    const room:Room={_id:key,owner:id,instanceId:randomUUID(),visibility,...(visibility==="link"?{inviteToken:randomBytes(32).toString("hex")}:{}),name:b.name.trim(),minutes:plan.minutes,sets:plan.sets,breakMinutes:plan.breakMinutes,scheduleStartedAt:null,state:"idle",endsAt:null,remaining:plan.focusSeconds,revision:0,guests:[],roomTheme:roomThemeValid(b.roomTheme)?b.roomTheme:"lofi"};
    let prepared:{item:Media;bytes:Buffer}|undefined;
    if(creationFile){
      if(me.mediaUploadsBlocked)return fail("Your upload access is restricted.",403);
      const normalized=await sanitize(creationFile);
      const now=Date.now();
      const gate=await profiles.updateOne({_id:id,enabled:true,roomFocusSuspended:{$ne:true},mediaUploadsBlocked:{$ne:true},$or:[{lastMediaUploadAt:{$exists:false}},{lastMediaUploadAt:{$lte:now-5000}}]},{$set:{lastMediaUploadAt:now}});
      if(!gate.matchedCount)return fail("Please wait a few seconds before uploading again.",429);
      const decision=await moderateImage(normalized.kind,normalized.bytes);
      prepared={item:{id:randomUUID(),kind:normalized.kind,mime:normalized.mime,createdAt:Date.now(),...decision},bytes:normalized.bytes};
    }
    try{
      const created=await roomTransaction(async session=>{
        if(await rooms.findOne({_id:key,owner:id},{session,projection:{_id:1}}))return false;
        // A concurrent logout, community opt-out or account deletion must conflict with room creation.
        const host=await profiles.updateOne({_id:id,enabled:true,roomFocusSuspended:{$ne:true},...(prepared?{mediaUploadsBlocked:{$ne:true}}:{})},{$inc:{roomCreationVersion:1}},{session});
        if(!host.matchedCount)throw new MediaError("Community profile or upload access is unavailable.",403);
        if(prepared){
          const {item,bytes}=prepared;
          // Remove only stale media for this exact room key if a prior room was already closed.
          await roomMedia().deleteOne({_id:key,owner:id},{session});
          await roomMediaBlobs().deleteMany({roomId:key,owner:id},{session});
          await storeMediaBlob({id:item.id,roomId:key,owner:id,mime:item.mime,bytes},session);
          await roomMedia().insertOne({_id:key,owner:id,...(item.state==="approved"?{approved:item}:{pending:item})},{session});
        }
        // Do not start the shared timer until the media bytes and metadata are prepared.
        const now=Date.now(),start=roomStartUpdate(room,now)!;
        const active={...room,...start,revision:1};
        const res=await rooms.updateOne({_id:key},{$setOnInsert:active},{upsert:true,session});
        if(!res.upsertedCount)throw new MediaError("Close your existing room first",409);
        await recordRoomStart(active,now,session);
        return true;
      });
      if(!created)return fail("Close your existing room first",409);
    }catch(e){if((e as {code?:number}).code===11000)return fail("Close your existing room first",409);throw e;}
    if(prepared){const item=prepared.item;return json({...await snapshot(me),creationMedia:{approved:item.state==="approved"?exposedMedia(key,item):null,pending:item.state==="pending"?exposedMedia(key,item):null,canUpload:true}});}
  }else if(action==="joinRoom"||action==="leaveRoom"){
    if(!validId(b.id)||b.id===id)return fail("Invalid room");
    const owner=b.id,key="room:"+owner;
    const error=await roomTransaction(async session=>{
      const now=Date.now();
      if(action==="joinRoom"){
        const p=await profiles.findOne({_id:owner,enabled:true},{session,projection:{_id:1}});
        const self=await profiles.findOne({_id:id,enabled:true,roomFocusSuspended:{$ne:true}},{session,projection:{_id:1}});
        if(!p||!self)return {message:"Room unavailable",status:403};
        const room=await rooms.findOne({_id:key,owner},{session});
        if(!room||(room.state==="running"&&typeof room.endsAt==="number"&&room.endsAt<=now))return {message:"Room full or unavailable",status:409};
        const visibility=roomVisibility(room),joined=(room.guests??[]).includes(id);
        if(visibility==="friends"&&!await links.findOne({_id:pair(id,owner),status:"accepted",members:{$all:[id,owner]}},{session,projection:{_id:1}}))return {message:"Only friends can join",status:403};
        if(visibility==="link"&&!joined&&(!validLinkToken(b.token)||b.token!==room.inviteToken))return {message:"A valid room invitation link is required",status:403};
        if(joined)return null;
        const touched=await profiles.updateOne({_id:id,enabled:true,roomFocusSuspended:{$ne:true}},{$inc:{roomJoinVersion:1}},{session});
        if(!touched.matchedCount)return {message:"Room unavailable",status:403};
        const result=await rooms.updateOne({_id:key,owner,"guests.19":{$exists:false}},{$addToSet:{guests:id}},{session});
        if(!result.matchedCount)return {message:"Room full or unavailable",status:409};
        await recordRoomJoin({...room,guests:[...(room.guests??[]),id]},id,now,session);
      }else{
        await recordRoomLeave(key,id,now,session);
        await rooms.updateOne({_id:key,owner,guests:id},{$pull:{guests:id}},{session});
      }
      return null;
    });
    if(error)return fail(error.message,error.status);
  }else if(action==="roomTheme"){
    if(!roomThemeValid(b.roomTheme))return fail("Invalid room theme.");
    if(b.roomId!=="room:"+id)return fail("Only the room host can change its theme.",403);
    const r=await rooms.updateOne({_id:"room:"+id,owner:id},{$set:{roomTheme:b.roomTheme}});
    if(!r.matchedCount)return fail("Only the room host can change its theme.",403);
  }else if(action==="shareJam"||action==="removeJam"){
    const jamUrl=action==="shareJam"?jamInvite(b.url):null;
    if(action==="shareJam"&&!jamUrl)return fail("Paste a Spotify Jam invitation link (spotify.link or open.spotify.com/socialsession).");
    const update=jamUrl?{$set:{jamUrl}}:{$unset:{jamUrl:"" as const}};
    const r=await rooms.updateOne({_id:"room:"+id,owner:id},update);
    if(!r.matchedCount)return fail("Only a room host can manage music.",403);
  }else if(action==="deleteRoom"){
    await closeOwnedRoom(id);
  }else if(action==="roomCommand"){
    return fail("Room schedules start automatically and cannot be paused or reset.",409);
  }else if(action==="message"){
    if(!validId(b.id)||!validText(b.text,280)||!me.chat)return fail("Chat is disabled or message invalid");
    const p=await friend(id,b.id);if(!p?.chat)return fail("Only friends who enable chat can message",403);
    const key=pair(id,b.id);
    const msg:Message={id:randomUUID(),sender:id,text:b.text.trim(),at:Date.now()};
    // Atomic per-conversation anti-spam: at most one message per 2 seconds per author.
    const res=await links.updateOne({_id:key,status:"accepted",members:id,$expr:{$and:[
      {$eq:[{$size:{$filter:{input:{$ifNull:["$messages",[]]},as:"m",cond:{$and:[{$eq:["$$m.sender",id]},{$gt:["$$m.at",msg.at-2000]}]}}}},0]}
    ]}},{$push:{messages:{$each:[msg],$slice:-100}}});
    if(!res.matchedCount)return fail("Please wait a moment before sending another message.",429);
    return json(await snapshot(me,b.id));
  }else return fail("Unknown action");
  return json(await snapshot(me));
 }catch(e){return e instanceof MediaError?fail(e.message,e.status):fail("Community action failed.",500);}
}
