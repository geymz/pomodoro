import mongoose from "mongoose";
import type {Collection,ClientSession} from "mongodb";
import {randomUUID} from "node:crypto";
import {dayKey,initialStudy,themes,type AccountTimer,type Session,type PlantGrowth} from "@/lib/study";
import type {FocusInterval} from "@/lib/roomFocus";

// Old completed timer/set blooms predate independent theme progress.
export const PLANT_GROWTH_START=1798630355642;
type Growth={workedMs:number;targetMs:number;lastBloomAt?:number;lastTargetMs?:number};
type PlantState={theme:string;cursorAt:number;version:number;revision:number;byTheme:Record<string,Growth>};
type StudyDoc={_id:string;theme?:string;durations?:typeof initialStudy.durations;timer?:AccountTimer|null;focusIntervals?:FocusInterval[];plantState?:PlantState;plantBlooms?:Session[];plantFocusBoundary?:number};
type Ledger={userId:string;roomId:string;scheduleStartedAt:number;scheduleEndsAt:number;focusMinutes:number;sets:number;breakMinutes:number;joinedAt:number;leftAt:number|null};
type Context={start:number;end:number;targetMs:number;priority:number;key:string;roomId:string;blocked?:boolean};
type Segment={start:number;end:number;targetMs:number;roomId:string};
const db=()=>mongoose.connection.db!;
const studies=()=>db().collection("studyprofiles") as unknown as Collection<StudyDoc>;
const rows=()=>db().collection("roomfocusledger") as unknown as Collection<Ledger>;
const themeName=(name:unknown)=>typeof name==="string"&&themes.some(t=>t.id===name)?name:"sakura";
const target=(seconds:unknown,fallback=1500)=>typeof seconds==="number"&&Number.isFinite(seconds)?Math.max(60000,Math.min(10800000,Math.round(seconds*1000))):fallback*1000;
const empty=():Growth=>({workedMs:0,targetMs:0});
function personalContext(timer:AccountTimer|null|undefined):Context|null{
 if(!timer||timer.mode!=="Focus"||timer.status!=="running"||!timer.endsAt||!Number.isFinite(timer.remainingSeconds))return null;
 return {start:timer.endsAt-timer.remainingSeconds*1000,end:timer.endsAt,targetMs:target(timer.durationSeconds),priority:0,key:timer.id,roomId:timer.roomId};
}
async function contexts(id:string,p:StudyDoc|null,now:number,session?:ClientSession){
 const fallback=p?.durations?.focus??25;
 const initial=!p?.plantState;
 const cursor=p?.plantState?.cursorAt??PLANT_GROWTH_START;
 // Take already-started but unfinished-at-launch intervals, without historical completed flowers.
 const queryStart=initial?PLANT_GROWTH_START-12*3600000:cursor;
 const ledger=await rows().find({userId:id,scheduleEndsAt:{$gt:queryStart},joinedAt:{$lte:now},$or:[{leftAt:null},{leftAt:{$gt:queryStart}}]},{session}).toArray();
 const list:Context[]=[];
 for(const e of ledger){
  if(!Number.isInteger(e.sets)||e.sets<1||e.sets>12||e.focusMinutes<1||e.focusMinutes>180||e.breakMinutes<0||e.breakMinutes>60)continue;
  for(let k=0;k<e.sets;k++){
   const start=e.scheduleStartedAt+k*(e.focusMinutes+e.breakMinutes)*60000;
   const end=Math.min(e.scheduleEndsAt,start+e.focusMinutes*60000,e.leftAt??e.scheduleEndsAt);
   const actualStart=Math.max(start,e.joinedAt);
   if(end>actualStart&&end>queryStart&&(!initial||end>PLANT_GROWTH_START))list.push({start:actualStart,end,targetMs:target(e.focusMinutes*60),priority:1,key:e.roomId+":"+e.scheduleStartedAt+":"+k,roomId:e.roomId});
  }
 }
 for(const x of p?.focusIntervals??[]){
  if(Number.isFinite(x.start)&&Number.isFinite(x.end)&&x.end>x.start&&x.end>queryStart&&(!initial||x.end>PLANT_GROWTH_START))list.push({start:x.start,end:x.end,targetMs:target(x.durationSeconds,fallback*60),priority:0,key:"personal:"+x.start,roomId:""});
 }
 if(initial){
  const oldPersonal=(p?.focusIntervals??[]).filter(x=>x.end<=PLANT_GROWTH_START&&x.end>queryStart);
  const oldRoom=await db().collection<{userId:string;start:number;end:number;credited:FocusInterval[]}>("roomrewardclaims").find({userId:id,start:{$lt:PLANT_GROWTH_START},end:{$gt:queryStart,$lte:PLANT_GROWTH_START}},{session,projection:{credited:1}}).toArray();
  for(const x of [...oldPersonal,...oldRoom.flatMap(c=>c.credited)])if(x.end>x.start)list.push({start:x.start,end:x.end,targetMs:60000,priority:-1,key:"historical:"+x.start,roomId:"",blocked:true});
 }
 const current=personalContext(p?.timer);if(current&&current.end>queryStart&&(!initial||current.end>PLANT_GROWTH_START))list.push(current);
 return list;
}
export function focusSegments(list:Context[],start:number,end:number):Segment[]{
 const relevant=list.filter(x=>x.end>start&&x.start<end&&x.end>x.start);
 const boundaries=[...new Set([start,end,...relevant.flatMap(x=>[Math.max(start,x.start),Math.min(end,x.end)])])].sort((a,b)=>a-b);
 const out:Segment[]=[];
 for(let i=0;i<boundaries.length-1;i++){
  const a=boundaries[i],b=boundaries[i+1];if(b<=a)continue;
  const chosen=relevant.filter(x=>x.start<=a&&x.end>=b).sort((x,y)=>x.priority-y.priority||x.end-y.end||x.key.localeCompare(y.key))[0];
  if(!chosen||chosen.blocked)continue;
  const last=out.at(-1);if(last&&last.end===a&&last.targetMs===chosen.targetMs&&last.roomId===chosen.roomId)last.end=b;else out.push({start:a,end:b,targetMs:chosen.targetMs,roomId:chosen.roomId});
 }
 return out;
}
function activeContext(list:Context[],now:number){
 return list.filter(x=>!x.blocked&&x.start<=now&&x.end>now).sort((a,b)=>a.priority-b.priority||a.end-b.end||a.key.localeCompare(b.key))[0];
}
function initState(p:StudyDoc|null,list:Context[],now:number):PlantState{
 const from=list.reduce((n,x)=>!x.blocked&&x.start<now&&x.end>PLANT_GROWTH_START?Math.min(n,x.start):n,Math.min(now,PLANT_GROWTH_START));
 return {theme:themeName(p?.theme),cursorAt:from,version:0,revision:0,byTheme:{}};
}
function applyWork(state:PlantState,segments:Segment[]){
 const next:PlantState={...state,byTheme:{...state.byTheme}};
 let growth={...(next.byTheme[next.theme]??empty())};
 const blooms:Session[]=[];
 for(const segment of segments){
  let position=segment.start;
  while(position<segment.end){
   if(!growth.targetMs)growth.targetMs=segment.targetMs;
   const available=segment.end-position,need=growth.targetMs-growth.workedMs;
   const used=Math.min(available,Math.max(1,need));
   growth.workedMs+=used;position+=used;
   if(growth.workedMs>=growth.targetMs){
    const seconds=Math.round(growth.targetMs/1000);
    blooms.push({id:"plant:"+randomUUID(),date:dayKey(new Date(position)),minutes:seconds/60,seconds:0,plantSeconds:seconds,theme:next.theme,roomId:segment.roomId,source:"plant",completed:true});
    growth={workedMs:0,targetMs:0,lastBloomAt:position,lastTargetMs:growth.targetMs};
   }
  }
 }
 next.byTheme[next.theme]=growth;
 return {next,blooms};
}
function shape(state:PlantState,p:StudyDoc|null,list:Context[],now:number):PlantGrowth{
 const growth=state.byTheme[state.theme]??empty(),active=activeContext(list,now);
 const bloomVisible=!active&&!growth.workedMs&&!!growth.lastBloomAt;
 const targetMs=growth.targetMs||(bloomVisible?growth.lastTargetMs:undefined)||active?.targetMs||target((p?.durations?.focus??25)*60);
 const workedMs=bloomVisible?targetMs:growth.workedMs;
 return {theme:state.theme,workedSeconds:Math.min(Math.round(targetMs/1000),Math.floor(workedMs/1000)),durationSeconds:Math.round(targetMs/1000),activeUntil:active?Math.min(active.end,now+Math.max(0,targetMs-growth.workedMs)):null,serverTime:now,bloomed:bloomVisible,lastBloomAt:growth.lastBloomAt};
}
async function calculate(id:string,p:StudyDoc|null,now:number,session?:ClientSession){
 const list=await contexts(id,p,now,session);
 const base=p?.plantState??initState(p,list,now);
 const segments=focusSegments(list,Math.min(base.cursorAt,now),now);
 const {next,blooms}=applyWork(base,segments);
 return {state:{...next,cursorAt:Math.max(base.cursorAt,now)},blooms,list,worked:segments.length>0,live:!!activeContext(list,now)};
}
async function atomic<T>(fn:(session:ClientSession)=>Promise<T>){
 const session=mongoose.connection.getClient().startSession();try{return await session.withTransaction(()=>fn(session));}finally{await session.endSession();}
}
async function writeState(id:string,p:StudyDoc,state:PlantState,blooms:Session[],settings:Record<string,unknown>,session:ClientSession){
 const next={...state,version:(p.plantState?.version??0)+1,revision:(p.plantState?.revision??0)+blooms.length+(themeName(settings.theme??p.theme)!==themeName(p.theme)?1:0)};
 await studies().updateOne({_id:id},{$set:{...settings,plantState:next},...(blooms.length?{$push:{plantBlooms:{$each:blooms,$slice:-2000}}}:{})} as never,{session});
 return next;
}
export async function plantGrowthSnapshot(id:string,now=Date.now()):Promise<{plantGrowth:PlantGrowth;plantRevision:number}>{
 const p=await studies().findOne({_id:id},{projection:{theme:1,durations:1,timer:1,focusIntervals:1,plantState:1}});
 const calc=await calculate(id,p,now);
 const changed=calc.state.theme!==themeName(p?.theme);
 // Live snapshots are computed, not persisted every second. Settle at a bloom, idle boundary, or initial creation.
 if(!p||p.plantState&&!calc.blooms.length&&!changed&&(calc.live||!calc.worked)){
  return {plantGrowth:shape(calc.state,p,calc.list,now),plantRevision:(p?.plantState?.revision??0)};
 }
 return atomic(async session=>{
  const stamp=Date.now(),fresh=await studies().findOne({_id:id},{session,projection:{theme:1,durations:1,timer:1,focusIntervals:1,plantState:1}});
  const c=await calculate(id,fresh,stamp,session);
  if(!fresh)return {plantGrowth:shape(c.state,fresh,c.list,stamp),plantRevision:0};
  const selected=themeName(fresh.theme);
  if(fresh.plantState&&!c.blooms.length&&c.state.theme===selected&&(c.live||!c.worked))return {plantGrowth:shape(c.state,fresh,c.list,stamp),plantRevision:fresh.plantState.revision};
  const state=c.state.theme===selected?c.state:{...c.state,theme:selected};
  const next=await writeState(id,fresh,state,c.blooms,{},session);
  return {plantGrowth:shape(next,fresh,c.list,stamp),plantRevision:next.revision};
 });
}
export async function changePlantTheme(id:string,settings:Record<string,unknown>){
 return atomic(async session=>{
  const now=Date.now(),p=await studies().findOne({_id:id},{session,projection:{theme:1,durations:1,timer:1,focusIntervals:1,plantState:1}});
  if(!p)return false;
  const calc=await calculate(id,p,now,session),selected=themeName(settings.theme??p.theme);
  const state={...calc.state,theme:selected};
  await writeState(id,p,state,calc.blooms,{...settings,theme:selected},session);
  return true;
 });
}