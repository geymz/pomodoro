"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import type {TimerSnapshot} from "@/lib/study";
export type RoomGrowth={key:string;roomId:string;phase:"focus"|"break"|"complete";workedSeconds:number;durationSeconds:number;activeUntil:number|null;serverTime:number};
export type PlantGrowth={theme:string;workedSeconds:number;durationSeconds:number;activeUntil:number|null;serverTime:number;bloomed?:boolean;lastBloomAt?:number};
type RoomTimerSnapshot = TimerSnapshot & {plantGrowth?:PlantGrowth|null;plantRevision?:number;roomFocusTodaySeconds?:number;roomFocusActiveUntil?:number|null;roomGrowth?:RoomGrowth|null;roomRewardRevision?:number};
const projectedRoomGrowth=(growth:RoomGrowth,now:number,personalFocus:boolean)=>Math.min(Math.max(1,growth.durationSeconds),Math.max(0,growth.workedSeconds+(growth.phase==="focus"&&growth.activeUntil&&!personalFocus?Math.max(0,Math.floor((Math.min(now,growth.activeUntil)-growth.serverTime)/1000)):0)));
const projectedPlantSeconds=(growth:PlantGrowth,now:number)=>Math.min(Math.max(1,growth.durationSeconds),Math.max(0,growth.workedSeconds+(growth.activeUntil?Math.max(0,Math.floor((Math.min(now,growth.activeUntil)-growth.serverTime)/1000)):0)));
type RoomFocusClock={seconds:number;at:number;until:number|null};
const projectedRoomSeconds=(clock:RoomFocusClock,now:number,personalFocus:boolean)=>clock.seconds+(clock.until&&!personalFocus?Math.max(0,Math.floor((Math.min(now,clock.until)-clock.at)/1000)):0);
function timerUrl(){const start=new Date();start.setHours(0,0,0,0);const end=new Date(start);end.setDate(end.getDate()+1);return "/api/timer?dayStart="+start.getTime()+"&dayEnd="+end.getTime();}
export function useAccountTimer(showTicks:boolean,onCompleted:()=>void){
 const [snapshot,setSnapshot]=useState<TimerSnapshot|null>(null);
 const [now,setNow]=useState(()=>Date.now());
 const [roomFocus,setRoomFocus]=useState<RoomFocusClock>({seconds:0,at:0,until:null});
 const roomClock=useRef(roomFocus);
 const [roomGrowth,setRoomGrowth]=useState<RoomGrowth|null>(null);const growthClock=useRef<RoomGrowth|null>(null),roomRewardVersion=useRef<number|null>(null);
 const [plantGrowth,setPlantGrowth]=useState<PlantGrowth|null>(null);const plantClock=useRef<PlantGrowth|null>(null),plantVersion=useRef<number|null>(null);
 const [busy,setBusy]=useState(false);
 const [timerError,setTimerError]=useState("");
 const busyRef=useRef(false),loadingRef=useRef(false),latest=useRef<TimerSnapshot|null>(null),offset=useRef(0),completeId=useRef(""),channel=useRef<BroadcastChannel|null>(null),callback=useRef(onCompleted),mounted=useRef(true);
 useEffect(()=>{callback.current=onCompleted;},[onCompleted]);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 const accept=useCallback((data:RoomTimerSnapshot,start:number)=>{
   if(!mounted.current)return;
   if(latest.current&&(data.revision<latest.current.revision||(data.revision===latest.current.revision&&data.serverTime<latest.current.serverTime)))return;
   offset.current=data.serverTime-((start+Date.now())/2);
   const shifted=Date.now()+offset.current;
   if(typeof data.roomFocusTodaySeconds==="number"){
    const next={seconds:Math.max(0,Math.floor(data.roomFocusTodaySeconds)),at:data.serverTime,until:data.roomFocusActiveUntil??null};
    const old=roomClock.current,personal=data.timer?.status==="running"&&data.timer.mode==="Focus";
    // Polls re-anchor the local clock only when the server changes its displayed total or phase.
    // A matching projected second does not need to re-render the whole Focus page.
    if(old.until!==next.until||projectedRoomSeconds(old,shifted,personal)!==projectedRoomSeconds(next,shifted,personal)){roomClock.current=next;setRoomFocus(next);if(old.until!==next.until&&next.until)setNow(shifted);}
   }
   if(data.roomGrowth!==undefined){
    const next=data.roomGrowth,old=growthClock.current,personal=data.timer?.status==="running"&&data.timer.mode==="Focus";
    if(next===null){if(old){growthClock.current=null;setRoomGrowth(null);}}
    else if(!old||old.key!==next.key||old.phase!==next.phase||old.durationSeconds!==next.durationSeconds||old.activeUntil!==next.activeUntil||projectedRoomGrowth(old,shifted,personal)!==projectedRoomGrowth(next,shifted,personal)){
      growthClock.current=next;setRoomGrowth(next);if(!old||old.key!==next.key||old.phase!==next.phase||old.activeUntil!==next.activeUntil)setNow(shifted);
    }
   }
   if(data.plantGrowth!==undefined){
     const next=data.plantGrowth,old=plantClock.current;
     if(!next){if(old){plantClock.current=null;setPlantGrowth(null);}}
     else if(!old||old.theme!==next.theme||old.durationSeconds!==next.durationSeconds||old.activeUntil!==next.activeUntil||old.bloomed!==next.bloomed||old.lastBloomAt!==next.lastBloomAt||projectedPlantSeconds(old,shifted)!==projectedPlantSeconds(next,shifted)){
       plantClock.current=next;setPlantGrowth(next);if(!old||old.theme!==next.theme||old.activeUntil!==next.activeUntil||old.bloomed!==next.bloomed)setNow(shifted);
     }
   }
   if(typeof data.plantRevision==="number"&&plantVersion.current!==data.plantRevision){const was=plantVersion.current;plantVersion.current=data.plantRevision;if(was!==null||data.plantRevision>0)callback.current();}
   if(typeof data.roomRewardRevision==="number"&&roomRewardVersion.current!==data.roomRewardRevision){const was=roomRewardVersion.current;roomRewardVersion.current=data.roomRewardRevision;if(was!==null||data.roomRewardRevision>0)callback.current();}
   const previous=latest.current;
   latest.current=data;
   if(!previous||data.revision!==previous.revision){setSnapshot(data);setNow(shifted);if(previous&&data.revision!==previous.revision)callback.current();}
   if(data.timer?.status==="complete"&&data.timer.id!==completeId.current){completeId.current=data.timer.id;if(!previous)callback.current();}
 },[]);
 const sync=useCallback(async()=>{
   if(busyRef.current||loadingRef.current)return;
   loadingRef.current=true;
   const start=Date.now();
   try{const res=await fetch(timerUrl(),{cache:"no-store",signal:AbortSignal.timeout(10000)});if(!res.ok)throw Error();const data=await res.json();accept(data,start);setTimerError("");}catch{if(mounted.current)setTimerError("Timer connection lost. Reconnecting…");}finally{loadingRef.current=false;}
 },[accept]);
 useEffect(()=>{
   let interval:ReturnType<typeof setInterval>;
   const schedule=()=>{clearInterval(interval);if(!document.hidden){void sync();interval=setInterval(()=>void sync(),2500);}};
   const initial=setTimeout(schedule,0);
   document.addEventListener("visibilitychange",schedule);window.addEventListener("focus",schedule);
   if(typeof BroadcastChannel!=="undefined"){channel.current=new BroadcastChannel("animedoro-account-timer");channel.current.onmessage=()=>void sync();}
   return()=>{clearTimeout(initial);clearInterval(interval);document.removeEventListener("visibilitychange",schedule);window.removeEventListener("focus",schedule);channel.current?.close();channel.current=null;};
 },[sync]);
 const timer=snapshot?.timer??null;
 useEffect(()=>{
   if(!showTicks||(timer?.status!=="running"&&!roomFocus.until&&!roomGrowth?.activeUntil&&!plantGrowth?.activeUntil))return;
   let id:ReturnType<typeof setInterval>;
   const tick=()=>{const time=Date.now()+offset.current;setNow(time);if((timer?.endsAt&&time>=timer.endsAt)||(roomFocus.until&&time>=roomFocus.until)||(roomGrowth?.activeUntil&&time>=roomGrowth.activeUntil)||(plantGrowth?.activeUntil&&time>=plantGrowth.activeUntil))void sync();};
   const schedule=()=>{clearInterval(id);if(!document.hidden){tick();id=setInterval(tick,1000);}};
   // Event/interval callbacks keep render work to one update a second.
   const start=setTimeout(schedule,0);
   document.addEventListener("visibilitychange",schedule);
   return()=>{clearTimeout(start);clearInterval(id);document.removeEventListener("visibilitychange",schedule);};
 },[showTicks,timer?.status,timer?.endsAt,roomFocus.until,roomGrowth?.activeUntil,plantGrowth?.activeUntil,sync]);
 const command=useCallback(async(action:string,extra:Record<string,unknown>={})=>{
   if(busyRef.current||!latest.current)return false;
   busyRef.current=true;setBusy(true);setTimerError("");
   const start=Date.now();
   try{
     const res=await fetch(timerUrl(),{method:"POST",signal:AbortSignal.timeout(10000),headers:{"Content-Type":"application/json"},body:JSON.stringify({action,revision:latest.current.revision,...extra})});
     const data=await res.json();
     if(typeof data.revision==="number")accept(data,start);
     if(!res.ok){setTimerError(data.message||"Could not update timer");return false;}
     channel.current?.postMessage("timer-changed");
     return true;
   }catch{setTimerError("Could not update timer. Please retry.");return false;}finally{busyRef.current=false;setBusy(false);}
 },[accept]);
 const remaining=!timer?null:timer.status==="complete"?0:timer.status==="paused"?timer.remainingSeconds:Math.max(0,Math.min(timer.durationSeconds,Math.ceil(((timer.endsAt??0)-now)/1000)));
 const roomFocusTodaySeconds=projectedRoomSeconds(roomFocus,now,timer?.status==="running"&&timer.mode==="Focus");
 const liveRoomGrowth=roomGrowth?{...roomGrowth,workedSeconds:projectedRoomGrowth(roomGrowth,now,timer?.status==="running"&&timer.mode==="Focus")}:null;
 const livePlantGrowth=plantGrowth?{...plantGrowth,workedSeconds:projectedPlantSeconds(plantGrowth,now)}:null;
 return {timer,remaining,roomFocusTodaySeconds,roomGrowth:liveRoomGrowth,plantGrowth:livePlantGrowth,ready:!!snapshot,busy,timerError,command,sync};
}
