import {getActiveUserId} from "@/lib/accountAuth";
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import type { Collection } from "mongodb";
import { connectMongoDB } from "@/lib/mongodb";
import StudyProfile from "@/models/StudyProfile";
import { ensureFocusTotal, getRewards } from "@/lib/rewards";
import {personalFocusWindow,roomFocusToday} from "@/lib/roomFocus";
import {reconcileRoomRewards,roomGrowthSnapshot} from "@/lib/roomRewards";
import {plantGrowthSnapshot,PLANT_GROWTH_START} from "@/lib/plantGrowth";
import { initialStudy, themes, themeIsUnlocked, type AccountTimer, type TimerSnapshot, type TimerMode, type Session } from "@/lib/study";

type Profile={timer?:AccountTimer|null;timerRevision?:number;roomRewardRevision?:number;plantState?:{version?:number};durations?:typeof initialStudy.durations};
type ProfileDocument=Profile & {_id:string;theme?:string;goal?:number;rooms?:unknown[];cards?:unknown[];sessions?:unknown[]};
const profiles=StudyProfile.collection as unknown as Collection<ProfileDocument>;
const identify=getActiveUserId;
// Native collection avoids dropping new fields when Next dev retains an older compiled Mongoose schema.
const load=async(id:string):Promise<Profile|null>=>await profiles.findOne({_id:id},{projection:{timer:1,timerRevision:1,roomRewardRevision:1,"plantState.version":1,durations:1}}) as unknown as Profile|null;
const snap=(p:Profile|null):TimerSnapshot=>({timer:p?.timer??null,revision:p?.timerRevision??0,serverTime:Date.now()});
const response=async(id:string,p:Profile|null,req:Request,status=200,message?:string)=>{const roomRewardRevision=await reconcileRoomRewards(id);const now=Date.now();const [roomFocus,roomGrowth,plant]=await Promise.all([roomFocusToday(id,req,now),roomGrowthSnapshot(id,now),plantGrowthSnapshot(id,now)]);return NextResponse.json({...snap(p),serverTime:now,...roomFocus,roomGrowth,roomRewardRevision,...plant,...(message?{message}:{})},{status,headers:{"Cache-Control":"no-store"}});};
const fail=(message:string,status:number)=>NextResponse.json({message},{status});
const revisionQuery=(id:string,rev:number,rewardRev:number,plantVersion:number)=>({_id:id,$and:[rev===0?{$or:[{timerRevision:0},{timerRevision:{$exists:false}}]}:{timerRevision:rev},rewardRev===0?{$or:[{roomRewardRevision:0},{roomRewardRevision:{$exists:false}}]}:{roomRewardRevision:rewardRev},plantVersion===0?{$or:[{"plantState.version":0},{"plantState.version":{$exists:false}}]}:{"plantState.version":plantVersion}]});
const isText=(v:unknown,max:number)=>typeof v==="string"&&v.length<=max;
const validMode=(v:unknown):v is TimerMode=>v==="Focus"||v==="Short Break"||v==="Long Break";
const validDuration=(v:unknown,max:number)=>typeof v==="number"&&Number.isInteger(v)&&v>=1&&v<=max;
function workedPart(t:AccountTimer|null,now:number):Session|null{
 if(!t||t.mode!=="Focus"||t.status==="complete")return null;
 const left=t.status==="paused"?t.remainingSeconds:Math.max(0,Math.ceil(((t.endsAt??now)-now)/1000));
 const elapsed=Math.min(t.durationSeconds,Math.max(0,t.durationSeconds-left));
 if(!elapsed)return null;
 return {id:t.id,date:t.date,minutes:Math.floor(elapsed/60),seconds:elapsed,completed:false,theme:t.theme,roomId:t.roomId,taskId:t.taskId};
}

// One atomic update claims completion and writes the earned bloom, even
// if several browsers reach zero together or the user was offline.
async function reconcile(id:string,p:Profile|null):Promise<Profile|null>{
 const t=p?.timer;
 if(!t||t.status!=="running"||!t.endsAt||t.endsAt>Date.now())return p;
 const completed:AccountTimer={...t,status:"complete",remainingSeconds:0,endsAt:null};
 const update:Record<string,unknown>={$set:{timer:completed},$inc:{timerRevision:1}};
 if(t.mode==="Focus"){await ensureFocusTotal(id);update.$inc={timerRevision:1,focusSecondsTotal:t.durationSeconds};update.$push={sessions:{$each:[{id:t.id,date:t.date,minutes:t.durationSeconds/60,seconds:t.durationSeconds,completed:t.endsAt<=PLANT_GROWTH_START,theme:t.theme,roomId:t.roomId,taskId:t.taskId}],$slice:-2000}};}
 const window=personalFocusWindow(t,t.endsAt);if(window)update.$push={...(update.$push as Record<string,unknown>??{}),focusIntervals:{$each:[window],$slice:-5000}};
 await profiles.updateOne({...revisionQuery(id,p?.timerRevision??0,p?.roomRewardRevision??0,p?.plantState?.version??0),"timer.id":t.id,"timer.status":"running"},update);
 return load(id);
}
export async function GET(req:Request){
 const id=await identify();if(!id)return fail("Unauthorized",401);
 try{await connectMongoDB();return await response(id,await reconcile(id,await load(id)),req);}catch{return fail("Timer unavailable",500);}
}
export async function POST(req:Request){
 const id=await identify();if(!id)return fail("Unauthorized",401);
 try{
  const b=await req.json();
  if(!b||typeof b!=="object"||!Number.isInteger(b.revision)||b.revision<0)return fail("Invalid timer request",400);
  await connectMongoDB();
  let p=await reconcile(id,await load(id));
  if(!p){try{await profiles.updateOne({_id:id},{$setOnInsert:{_id:id,...initialStudy,timer:null,timerRevision:0,focusSecondsTotal:0,taskXp:0}},{upsert:true});}catch(e){if((e as {code?:number}).code!==11000)throw e;}p=await load(id);}
  const r=p?.timerRevision??0;
  if(r!==b.revision)return await response(id,p,req,409,"Timer changed in another tab. Synced to its latest state.");
  const t=p?.timer??null;let next:AccountTimer|null=null;let partial:Session|null=null;let updatedDurations:typeof initialStudy.durations|undefined;let updatedDailyGoal:number|undefined;
  const now=Date.now();
  if(b.action==="preferences"){
   const d=b.durations;
   if(!d||!validDuration(d.focus,180)||!validDuration(d.short,60)||!validDuration(d.long,60))return fail("Invalid duration",400);
   updatedDurations={focus:d.focus,short:d.short,long:d.long};
   if(b.dailyGoal!==undefined){if(!validDuration(b.dailyGoal,720))return fail("Invalid daily goal",400);updatedDailyGoal=b.dailyGoal;}
   const intended=t?(t.mode==="Focus"?d.focus:t.mode==="Short Break"?d.short:d.long)*60:null;
   if(t&&t.durationSeconds!==intended){partial=workedPart(t,now);next=null;}else next=t;
  }else if(b.action==="start"){
   if(t&&t.status!=="complete")return await response(id,p,req,409,"A timer is already active.");
   if(!validMode(b.mode)||!themes.some(x=>x.id===b.theme)||!isText(b.roomId,80)||!isText(b.taskId,80)||!isText(b.taskLabel,500)||!(b.targetMinutes===null||Number.isInteger(b.targetMinutes)&&b.targetMinutes>=1&&b.targetMinutes<=720)||!isText(b.date,10)||!/^\d{4}-\d{2}-\d{2}$/.test(b.date))return fail("Invalid timer settings",400);
   const earned=await getRewards(id);if(!themeIsUnlocked(b.theme,earned.xp))return fail("This theme is still locked.",403);
   const fresh=await load(id);if((fresh?.timerRevision??0)!==r)return await response(id,fresh,req,409,"Timer changed in another tab. Synced to its latest state.");p=fresh;
   const d=p?.durations??initialStudy.durations;
   const minutes=b.mode==="Focus"?d.focus:b.mode==="Short Break"?d.short:d.long;
   const duration=minutes*60;
   next={id:randomUUID(),mode:b.mode,durationSeconds:duration,remainingSeconds:duration,status:"running",endsAt:Date.now()+duration*1000,theme:b.theme,roomId:b.roomId,taskId:b.taskId,taskLabel:b.taskLabel,targetMinutes:b.targetMinutes,date:b.date};
  }else if(b.action==="pause"){
   if(!t||t.status!=="running"||!t.endsAt)return await response(id,p,req,409,"Timer is not running.");
   const remaining=Math.max(0,Math.ceil((t.endsAt-now)/1000));
   if(!remaining)return await response(id,await reconcile(id,p),req,409,"Timer has already completed.");
   next={...t,status:"paused",remainingSeconds:remaining,endsAt:null};
  }else if(b.action==="resume"){
   if(!t||t.status!=="paused"||t.remainingSeconds<=0)return await response(id,p,req,409,"Timer is not paused.");
   next={...t,status:"running",endsAt:Date.now()+t.remainingSeconds*1000};
  }else if(b.action==="reset"){
   if(!t)return await response(id,p,req);
   partial=workedPart(t,now);next=null;
  }else return fail("Unknown timer action",400);
  const update:Record<string,unknown>={$set:{timer:next,...(updatedDurations?{durations:updatedDurations}:{}),...(updatedDailyGoal!==undefined?{dailyGoal:updatedDailyGoal}:{})},$inc:{timerRevision:1}};
  if(partial){await ensureFocusTotal(id);update.$inc={timerRevision:1,focusSecondsTotal:partial.seconds??0};update.$push={sessions:{$each:[partial],$slice:-2000}};}
  const window=personalFocusWindow(t,now);
  if(window&&(next?.id!==t?.id||next?.status!=="running"))update.$push={...(update.$push as Record<string,unknown>??{}),focusIntervals:{$each:[window],$slice:-5000}};
  const result=await profiles.updateOne(revisionQuery(id,r,p?.roomRewardRevision??0,p?.plantState?.version??0),update);
  const latest=await load(id);
  return await (result.modifiedCount?response(id,latest,req):response(id,latest,req,409,"Timer changed in another tab. Synced to its latest state."));
 }catch{return fail("Could not update timer",500);}
}
