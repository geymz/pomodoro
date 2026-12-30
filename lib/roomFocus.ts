import mongoose from "mongoose";
import type {Collection,ClientSession} from "mongodb";
import {randomUUID} from "node:crypto";
import type {AccountTimer} from "@/lib/study";
import {canAccessJoinedRoom,type RoomVisibility} from "@/lib/roomAccess";

type RoomPlan={_id:string;owner:string;guests?:string[];state:string;minutes:number;sets?:number;breakMinutes?:number;scheduleStartedAt?:number|null;endsAt:number|null;roomFocusUpdatedAt?:number;visibility?:RoomVisibility};
type Ledger={_id:string;userId:string;roomId:string;scheduleStartedAt:number;scheduleEndsAt:number;focusMinutes:number;sets:number;breakMinutes:number;joinedAt:number;leftAt:number|null};
type Profile={_id:string;enabled?:boolean;roomFocusSuspended?:boolean};
type Link={_id:string;status:string;members:string[]};
export type FocusInterval={start:number;end:number;durationSeconds?:number};
type Study={_id:string;focusIntervals?:FocusInterval[];timer?:AccountTimer|null;plantFocusBoundary?:number};
const db=()=>mongoose.connection.db!;
const ledger=()=>db().collection("roomfocusledger") as unknown as Collection<Ledger>;
const profiles=()=>db().collection("communityprofiles") as unknown as Collection<Profile>;
const rooms=()=>db().collection("communityrooms") as unknown as Collection<RoomPlan>;
const links=()=>db().collection("communitylinks") as unknown as Collection<Link>;
const study=()=>db().collection("studyprofiles") as unknown as Collection<Study>;
const pair=(a:string,b:string)=>[a,b].sort().join(":");
let indexPromise:Promise<unknown>|undefined;
async function ensureIndexes(){
 if(!indexPromise)indexPromise=ledger().createIndex({userId:1,scheduleEndsAt:1}).catch(e=>{indexPromise=undefined;throw e;});
 await indexPromise;
}
function validSchedule(room:RoomPlan){
 const start=room.scheduleStartedAt,end=room.endsAt,sets=room.sets??1,breakMinutes=room.breakMinutes??0;
 if(room.state!=="running"||typeof start!=="number"||typeof end!=="number"||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||!Number.isInteger(room.minutes)||room.minutes<1||room.minutes>180||!Number.isInteger(sets)||sets<1||sets>12||!Number.isInteger(breakMinutes)||breakMinutes<0||breakMinutes>60||end!==start+(room.minutes*sets+breakMinutes*(sets-1))*60000)return null;
 return {scheduleStartedAt:start,scheduleEndsAt:end,focusMinutes:room.minutes,sets,breakMinutes};
}
export async function recordRoomJoin(room:RoomPlan,userId:string,now:number,session:ClientSession){
 const plan=validSchedule(room);if(!plan||now>=plan.scheduleEndsAt)return;
 if(!await canAccessJoinedRoom(userId,room,session))return;
 const p=await profiles().findOne({_id:userId,enabled:true,roomFocusSuspended:{$ne:true}},{session,projection:{_id:1}});if(!p)return;

 const active=await ledger().findOne({roomId:room._id,userId,scheduleStartedAt:plan.scheduleStartedAt,leftAt:null},{session,projection:{_id:1}});if(active)return;
 await ledger().insertOne({_id:randomUUID(),roomId:room._id,userId,...plan,joinedAt:Math.max(plan.scheduleStartedAt,now),leftAt:null},{session});
 await study().updateOne({_id:userId},{$inc:{plantFocusBoundary:1}},{session});
}
export async function recordRoomStart(room:RoomPlan,now:number,session:ClientSession){
 for(const member of [room.owner,...new Set((room.guests??[]).filter(id=>id!==room.owner))])await recordRoomJoin(room,member,now,session);
}
export async function recordRoomLeave(roomId:string,userId:string|null,now:number,session:ClientSession){
 const filter={roomId,leftAt:null,...(userId?{userId}:{})};
 const members=await ledger().distinct("userId",filter,{session});
 await ledger().updateMany(filter,{$set:{leftAt:now}},{session});
 for(const member of members)await study().updateOne({_id:member},{$inc:{plantFocusBoundary:1}},{session});
}
export async function recordRoomLeaveAll(userId:string,now:number,session:ClientSession){
 const result=await ledger().updateMany({userId,leftAt:null},{$set:{leftAt:now}},{session});
 if(result.modifiedCount)await study().updateOne({_id:userId},{$inc:{plantFocusBoundary:1}},{session});
}
export async function suspendRoomFocus(userId:string,now:number){
 const session=mongoose.connection.getClient().startSession();
 try{await session.withTransaction(async()=>{await profiles().updateOne({_id:userId},{$set:{roomFocusSuspended:true}},{session});await recordRoomLeaveAll(userId,now,session);});}finally{await session.endSession();}
}
export async function resumeRoomFocus(userId:string,now:number){
 const session=mongoose.connection.getClient().startSession();
 try{await session.withTransaction(async()=>{
  const profile=await profiles().findOne({_id:userId,enabled:true},{session});if(!profile)return;
  await profiles().updateOne({_id:userId},{$set:{roomFocusSuspended:false}},{session});
  const joined=await rooms().find({state:"running",endsAt:{$gt:now},$or:[{owner:userId},{guests:userId}]},{session}).toArray();
  for(const room of joined){
   // Bind reopening to the current room membership, conflicting with concurrent close/leave.
   const res=await rooms().updateOne({_id:room._id,$or:[{owner:userId},{guests:userId}],scheduleStartedAt:room.scheduleStartedAt},{$set:{roomFocusUpdatedAt:now}},{session});
   if(res.matchedCount)await recordRoomJoin(room,userId,now,session);
  }
 });}finally{await session.endSession();}
}
export function personalFocusWindow(timer:AccountTimer|null|undefined,now:number):FocusInterval|null{
 if(!timer||timer.mode!=="Focus"||timer.status!=="running"||!timer.endsAt||!Number.isFinite(timer.remainingSeconds))return null;
 const start=timer.endsAt-timer.remainingSeconds*1000,end=Math.min(timer.endsAt,now);
 return Number.isFinite(start)&&end>start?{start,end,durationSeconds:timer.durationSeconds}:null;
}
export function dayBounds(req:Request|undefined,now=Date.now()):FocusInterval{
 const params=req?new URL(req.url).searchParams:null;
 const a=params?.get("dayStart"),b=params?.get("dayEnd");
 if(a!==null&&a!==undefined&&b!==null&&b!==undefined&&/^\d+$/.test(a)&&/^\d+$/.test(b)){
  const start=Number(a),end=Number(b);
  if(Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start<=now&&now<end&&end-start>=23*3600000&&end-start<=25*3600000)return {start,end};
 }
 const first=new Date(now);first.setHours(0,0,0,0);const next=new Date(first);next.setDate(next.getDate()+1);return {start:+first,end:+next};
}
function clipped(s:number,e:number,bounds:FocusInterval):FocusInterval|null{
 const start=Math.max(s,bounds.start),end=Math.min(e,bounds.end);return Number.isFinite(start)&&Number.isFinite(end)&&end>start?{start,end}:null;
}
export function merged(intervals:FocusInterval[]):FocusInterval[]{
 const sorted=intervals.filter(x=>Number.isFinite(x.start)&&Number.isFinite(x.end)&&x.end>x.start).sort((a,b)=>a.start-b.start||a.end-b.end);
 const out:FocusInterval[]=[];
 for(const x of sorted){const last=out.at(-1);if(last&&x.start<=last.end)last.end=Math.max(last.end,x.end);else out.push({...x});}
 return out;
}
function roomWindows(entry:Ledger,bounds:FocusInterval):FocusInterval[]{
 const intervals:FocusInterval[]=[];
 if(!Number.isInteger(entry.sets)||entry.sets<1||entry.sets>12||entry.focusMinutes<=0||entry.breakMinutes<0)return intervals;
 for(let k=0;k<entry.sets;k++){
  const phaseStart=entry.scheduleStartedAt+k*(entry.focusMinutes+entry.breakMinutes)*60000;
  const x=clipped(Math.max(entry.joinedAt,phaseStart),Math.min(entry.leftAt??entry.scheduleEndsAt,entry.scheduleEndsAt,phaseStart+entry.focusMinutes*60000),bounds);
  if(x)intervals.push(x);
 }
 return intervals;
}
export function computeRoomFocus(entries:Ledger[],personal:FocusInterval[],currentPersonal:AccountTimer|null|undefined,bounds:FocusInterval,now:number){
 const all=merged(entries.flatMap(e=>roomWindows(e,bounds)));
 const worked=all.map(x=>clipped(x.start,x.end,{start:bounds.start,end:Math.min(now,bounds.end)})).filter((x):x is FocusInterval=>!!x);
 const current=personalFocusWindow(currentPersonal,now);
 const personalUnion=merged([...personal,...(current?[current]:[])].map(x=>clipped(x.start,x.end,{start:bounds.start,end:Math.min(now,bounds.end)})).filter((x):x is FocusInterval=>!!x));
 let additional=0;
 for(const r of worked){
  let covered=0;
  for(const p of personalUnion){if(p.start>=r.end)break;covered+=Math.max(0,Math.min(r.end,p.end)-Math.max(r.start,p.start));}
  additional+=Math.max(0,r.end-r.start-covered);
 }
 const activeRoom=all.find(x=>x.start<=now&&x.end>now);
 const personalActive=!!(currentPersonal?.mode==="Focus"&&currentPersonal.status==="running"&&currentPersonal.endsAt&&currentPersonal.endsAt>now);
 return {roomFocusTodaySeconds:Math.floor(additional/1000),roomFocusActiveUntil:activeRoom&&!personalActive?activeRoom.end:null};
}
export async function roomFocusToday(userId:string,req?:Request,now=Date.now()){
 await ensureIndexes();
 const bounds=dayBounds(req,now);
 const [entries,p]=await Promise.all([ledger().find({userId,scheduleEndsAt:{$gt:bounds.start},joinedAt:{$lt:bounds.end},$or:[{leftAt:null},{leftAt:{$gt:bounds.start}}]}).toArray(),study().findOne({_id:userId},{projection:{focusIntervals:1,timer:1}})]);
 return computeRoomFocus(entries,p?.focusIntervals??[],p?.timer,bounds,now);
}