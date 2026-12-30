import mongoose from "mongoose";
import type {Collection,ClientSession} from "mongodb";
import {merged,personalFocusWindow,type FocusInterval} from "@/lib/roomFocus";
import {PLANT_GROWTH_START} from "@/lib/plantGrowth";
import {dayKey,initialStudy,type AccountTimer,type Session,type RoomGrowth} from "@/lib/study";

// Include actual work from any schedule still active when room rewards were introduced.
// Earlier already-ended room history was not reward-bearing and is kept unchanged.
const FEATURE_START=1798629624794;
type Ledger={_id:string;userId:string;roomId:string;scheduleStartedAt:number;scheduleEndsAt:number;focusMinutes:number;sets:number;breakMinutes:number;joinedAt:number;leftAt:number|null;rewardSetCursor?:number;rewardDone?:boolean};
type Claim={_id:string;userId:string;roomId:string;runStart:number;set:number;start:number;end:number;credited:FocusInterval[]};
type StudyDoc={_id:string;theme?:string;timer?:AccountTimer|null;focusIntervals?:FocusInterval[];roomSessions?:Session[];roomFocusSecondsTotal?:number;roomRewardRevision?:number};
type Candidate={entry:Ledger;set:number;start:number;end:number;setStart:number;setEnd:number};
const db=()=>mongoose.connection.db!;
const rows=()=>db().collection("roomfocusledger") as unknown as Collection<Ledger>;
const claims=()=>db().collection("roomrewardclaims") as unknown as Collection<Claim>;
const studies=()=>db().collection("studyprofiles") as unknown as Collection<StudyDoc>;
let indexes:Promise<unknown>|undefined;
async function ensureIndexes(){
 if(!indexes)indexes=Promise.all([claims().createIndex({userId:1,start:1,end:1}),rows().createIndex({userId:1,rewardDone:1,scheduleEndsAt:1})]).catch(e=>{indexes=undefined;throw e;});
 await indexes;
}
const valid=(e:Ledger)=>Number.isFinite(e.scheduleStartedAt)&&Number.isFinite(e.scheduleEndsAt)&&Number.isInteger(e.sets)&&e.sets>=1&&e.sets<=12&&e.focusMinutes>=1&&e.focusMinutes<=180&&e.breakMinutes>=0&&e.breakMinutes<=60;
const setStart=(e:Ledger,k:number)=>e.scheduleStartedAt+k*(e.focusMinutes+e.breakMinutes)*60000;
const setEnd=(e:Ledger,k:number)=>Math.min(e.scheduleEndsAt,setStart(e,k)+e.focusMinutes*60000);
function candidate(e:Ledger,k:number):Candidate|null{
 const s=setStart(e,k),finish=setEnd(e,k),start=Math.max(s,e.joinedAt),end=Math.min(finish,e.leftAt??e.scheduleEndsAt);
 return end>start?{entry:e,set:k,start,end,setStart:s,setEnd:finish}:null;
}
export function subtractIntervals(source:FocusInterval[],occupied:FocusInterval[]):FocusInterval[]{
 const blocked=merged(occupied),out:FocusInterval[]=[];
 for(const r of merged(source)){
  let start=r.start;
  for(const b of blocked){if(b.end<=start)continue;if(b.start>=r.end)break;if(b.start>start)out.push({start,end:Math.min(b.start,r.end)});start=Math.max(start,b.end);if(start>=r.end)break;}
  if(start<r.end)out.push({start,end:r.end});
 }
 return out;
}
const duration=(ranges:FocusInterval[])=>ranges.reduce((n,r)=>n+r.end-r.start,0);
function finalized(e:Ledger,now:number){
 if(!valid(e))return {candidates:[] as Candidate[],cursor:e.sets||0,done:true};
 const out:Candidate[]=[];
 let k=Math.max(0,e.rewardSetCursor??0);
 while(k<e.sets){
  const start=setStart(e,k),end=setEnd(e,k);
  if(e.leftAt!==null&&e.leftAt<=start){k=e.sets;break;}
  if(e.joinedAt>=end){k++;continue;}
  if(end>now&&(e.leftAt===null||e.leftAt>now))break;
  const c=candidate(e,k);if(c&&c.end<=now)out.push(c);
  k++;
 }
 return {candidates:out,cursor:k,done:k>=e.sets};
}
const query=(id:string,now:number)=>({userId:id,scheduleEndsAt:{$gte:FEATURE_START},joinedAt:{$lte:now},rewardDone:{$ne:true},$or:[{leftAt:null},{leftAt:{$gte:FEATURE_START}}]});
async function atomic<T>(fn:(session:ClientSession)=>Promise<T>){
 const session=mongoose.connection.getClient().startSession();try{return await session.withTransaction(()=>fn(session));}finally{await session.endSession();}
}
const revision=(p:StudyDoc|null)=>p?.roomRewardRevision??0;
export async function reconcileRoomRewards(userId:string,now=Date.now()):Promise<number>{
 await ensureIndexes();
 const preliminary=await rows().find(query(userId,now)).toArray();
 if(!preliminary.some(e=>finalized(e,now).cursor>(e.rewardSetCursor??0)||finalized(e,now).done))return revision(await studies().findOne({_id:userId},{projection:{roomRewardRevision:1}}));
 const process=()=>atomic(async session=>{
  const list=await rows().find(query(userId,now),{session}).toArray();
  const plans=list.map(e=>({e,...finalized(e,now)})).filter(x=>x.cursor>(x.e.rewardSetCursor??0)||x.done);
  if(!plans.length)return revision(await studies().findOne({_id:userId},{session,projection:{roomRewardRevision:1}}));
  const p=await studies().findOne({_id:userId},{session,projection:{theme:1,timer:1,focusIntervals:1,roomRewardRevision:1}});
  const work=plans.flatMap(x=>x.candidates).sort((a,b)=>a.end-b.end||(b.end-b.start)-(a.end-a.start)||a.entry._id.localeCompare(b.entry._id)||a.set-b.set);
  const current=personalFocusWindow(p?.timer,now),personal=merged([...(p?.focusIntervals??[]),...(current?[current]:[])]);
  const from=work.reduce((n,c)=>Math.min(n,c.start),now),to=work.reduce((n,c)=>Math.max(n,c.end),0);
  const previous=work.length?await claims().find({userId,start:{$lt:to},end:{$gt:from}},{session}).toArray():[];
  const claimed=new Set(previous.map(c=>c._id));
  const occupied=previous.flatMap(c=>c.credited);
  const earned:Session[]=[];let seconds=0;
  for(const c of work){
   const id=userId+":"+c.entry._id+":"+c.set;
   if(claimed.has(id))continue;
   const credited=subtractIntervals([{start:c.start,end:c.end}],[...personal,...occupied]);
   const amount=Math.floor(duration(credited)/1000);const complete=c.start===c.setStart&&c.end===c.setEnd&&duration(credited)===c.setEnd-c.setStart;
   await claims().insertOne({_id:id,userId,roomId:c.entry.roomId,runStart:c.entry.scheduleStartedAt,set:c.set,start:c.start,end:c.end,credited},{session});
   occupied.push(...credited);
   if(amount>0){seconds+=amount;earned.push({id:"room:"+c.entry._id+":"+c.set,date:dayKey(new Date(c.start)),minutes:amount/60,seconds:amount,completed:complete&&c.setEnd<=PLANT_GROWTH_START,theme:p?.theme??"sakura",roomId:c.entry.roomId,source:"room"});}
  }
  for(const plan of plans)await rows().updateOne({_id:plan.e._id,userId},{$set:{rewardSetCursor:plan.cursor,rewardDone:plan.done}},{session});
  if(earned.length){
   const {sessions:unused,...initial}=initialStudy;void unused;
   await studies().updateOne({_id:userId},{$setOnInsert:{_id:userId,...initial,sessions:[],focusSecondsTotal:0,taskXp:0},$inc:{roomFocusSecondsTotal:seconds,roomRewardRevision:1},$push:{roomSessions:{$each:earned,$slice:-2000}}} as never,{session,upsert:true});
   return revision(p)+1;
  }
  return revision(p);
 });
 try{return await process();}catch(e){if((e as {code?:number}).code===11000)return process();throw e;}
}

function phaseAt(e:Ledger,now:number):{phase:"focus"|"break"|"complete";set:number;end:number}|null{
 if(!valid(e)||e.scheduleStartedAt>now)return null;
 if(now>=e.scheduleEndsAt)return now-e.scheduleEndsAt<=60000?{phase:"complete",set:e.sets-1,end:e.scheduleEndsAt}:null;
 const k=Math.min(e.sets-1,Math.floor((now-e.scheduleStartedAt)/((e.focusMinutes+e.breakMinutes)*60000)));
 const end=setEnd(e,k);
 return now<end?{phase:"focus",set:k,end}:{phase:"break",set:k,end:Math.min(e.scheduleEndsAt,setStart(e,k+1))};
}
export async function roomGrowthSnapshot(userId:string,now=Date.now()):Promise<RoomGrowth|null>{
 await ensureIndexes();
 // Current schedules, plus the final minute after a completed schedule for a gentle bloom state.
 const all=await rows().find({userId,scheduleEndsAt:{$gte:now-60000},joinedAt:{$lte:now}}).toArray();
 const choices=all.flatMap(e=>{
  const phase=phaseAt(e,now);if(!phase)return [];
  if(e.leftAt!==null&&(phase.phase!=="complete"||e.leftAt<e.scheduleEndsAt))return [];
  return [{e,...phase}];
 }).sort((a,b)=>({focus:0,break:1,complete:2}[a.phase]-({focus:0,break:1,complete:2}[b.phase]))||a.end-b.end||a.e.roomId.localeCompare(b.e.roomId));
 const picked=choices[0];if(!picked)return null;
 const {e,set,phase}=picked,s=setStart(e,set),end=setEnd(e,set);
 const same=all.filter(x=>x.roomId===e.roomId&&x.scheduleStartedAt===e.scheduleStartedAt);
 const actual=same.flatMap(x=>{const c=candidate(x,set);if(!c)return [];const actualEnd=Math.min(c.end,now);return actualEnd>c.start?[{start:c.start,end:actualEnd}]:[];});
 const [p,prior]=await Promise.all([studies().findOne({_id:userId},{projection:{focusIntervals:1,timer:1}}),claims().find({userId,start:{$lt:end},end:{$gt:s}}).toArray()]);
 const current=personalFocusWindow(p?.timer,now),personal=[...(p?.focusIntervals??[]),...(current?[current]:[])];
 const otherCredit=prior.filter(c=>c.roomId!==e.roomId||c.runStart!==e.scheduleStartedAt||c.set!==set).flatMap(c=>c.credited);
 const workedSeconds=Math.min(e.focusMinutes*60,Math.floor(duration(subtractIntervals(actual,[...personal,...otherCredit]))/1000));
 const personalActive=p?.timer?.mode==="Focus"&&p.timer.status==="running"&&(p.timer.endsAt??0)>now;
 return {key:e.roomId+":"+e.scheduleStartedAt+":"+set,roomId:e.roomId,phase,workedSeconds,durationSeconds:e.focusMinutes*60,activeUntil:phase==="focus"&&!personalActive?end:null,serverTime:now};
}