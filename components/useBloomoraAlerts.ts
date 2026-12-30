"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import type {AccountTimer,TimerMode} from "@/lib/study";
type Tone=TimerMode|"Room";
type Alert={id:string;kind:"request"|"message"|"timer"|"room"|"roomClosed"|"invitation";name?:string;roomName?:string;mode?:TimerMode;peerId?:string;roomPhase?:"focus"|"break"|"complete"};
type MessageAlert={id:string;peerId:string;name:string;count:number;at:number};
export type JoinedRoom={id:string;name:string;mine:boolean};
function sameJoinedRooms(a:JoinedRoom[],b:JoinedRoom[]){return a.length===b.length&&a.every((room,i)=>room.id===b[i].id&&room.name===b[i].name&&room.mine===b[i].mine); }
function keepJoinedRooms(previous:JoinedRoom[],next:JoinedRoom[]){return sameJoinedRooms(previous,next)?previous:next;}
type AlertSnapshot={joinedRooms?:JoinedRoom[];requests:{id:string;name:string}[];rooms:{id:string;name:string;endsAt:number;revision:number;phase?:"focus"|"break"|"complete";closed?:boolean}[];closedRooms?:{id:string;name:string;closedAt:number}[];invitations?:{id:string;name:string;roomName:string}[];timer:{id:string;status:string;mode:TimerMode;endsAt:number|null}|null;messages?:MessageAlert[];unread?:number;serverTime:number};

// Brief, low-volume functional earcons; no recordings or external media.
const notes:Record<Tone,number[]>={"Focus":[523.25,659.25,783.99],"Short Break":[440,523.25],"Long Break":[392,493.88,587.33],"Room":[523.25,587.33,698.46]};
const storage=(name:string)=>{try{return localStorage.getItem(name)}catch{return null}};
export function useBloomoraAlerts(timer:AccountTimer|null){
 const [incoming,setIncoming]=useState(0),[invitationCount,setInvitationCount]=useState(0),[unread,setUnread]=useState(0),[joinedRooms,setJoinedRooms]=useState<JoinedRoom[]>([]),[alerts,setAlerts]=useState<Alert[]>([]),[muted,setMuted]=useState(false),[serverQuiet,setServerQuiet]=useState(false);
 const context=useRef<AudioContext|null>(null),mutedRef=useRef(false),seenRequests=useRef(new Set<string>()),seenMessages=useRef(new Set<string>()),seenTimers=useRef(new Set<string>()),seenClosures=useRef(new Set<string>()),seenInvites=useRef(new Set<string>());
 const lastTimer=useRef<{id:string;status:string}|null>(null),roomEnd=useRef(new Map<string,number>()),pending=useRef(false),lastChime=useRef(0);
 const membershipVersion=useRef(0);
 const deferred=useRef(new Map<string,Alert>()),quietRef=useRef(false),deliveryAcknowledged=useRef(new Map<string,string>());
 const focusQuiet=(timer?.mode==="Focus"&&timer.status==="running")||serverQuiet;
 quietRef.current=focusQuiet;
 const play=useCallback((id:string,tone:Tone)=>{
  if(mutedRef.current||storage("bloomora-chime:"+id))return;
  const ctx=context.current;if(!ctx||ctx.state!=="running")return;
  try{localStorage.setItem("bloomora-chime:"+id,"1")}catch{}
  const start=Math.max(ctx.currentTime+.035,lastChime.current+.15);lastChime.current=start+notes[tone].length*.15;
  for(const [i,f] of notes[tone].entries()){
   const osc=ctx.createOscillator(),gain=ctx.createGain();osc.type="sine";osc.frequency.value=f;
   const when=start+i*.14;gain.gain.setValueAtTime(.0001,when);gain.gain.exponentialRampToValueAtTime(.05,when+.035);gain.gain.exponentialRampToValueAtTime(.0001,when+.28);
   osc.connect(gain);gain.connect(ctx.destination);osc.start(when);osc.stop(when+.3);
  }
 },[]);
 const add=useCallback((a:Alert)=>{
   setAlerts(old=>[...old.filter(x=>x.id!==a.id),a].slice(-3));
   setTimeout(()=>setAlerts(old=>old.some(x=>x.id===a.id)?old.filter(x=>x.id!==a.id):old),12000);
 },[]);
 const socially=useCallback((a:Alert)=>{
   if(quietRef.current){deferred.current.set(a.kind==="message"?"message:"+a.peerId:a.kind==="request"?"request":a.id,a);return;}
   add(a);
 },[add]);
 const finish=useCallback((id:string,tone:Tone,roomName?:string,roomPhase?:"focus"|"break"|"complete")=>{
   if(seenTimers.current.has(id))return;seenTimers.current.add(id);
   const a:Alert={id,kind:tone==="Room"?"room":"timer",name:roomName,...(tone==="Room"?{roomPhase}:{mode:tone})};
   if(tone==="Room"&&quietRef.current){deferred.current.set(id,a);return;}
   add(a);play(id,tone);
 },[add,play]);
 useEffect(()=>{
   if(focusQuiet)return;
   const saved=[...deferred.current.values()].slice(-3);deferred.current.clear();
   for(const a of saved)add(a);
 },[focusQuiet,add]);
 useEffect(()=>{
   const value=storage("bloomora-timer-muted")==="1";mutedRef.current=value;setMuted(value);
   function unlock(){try{const AudioClass=window.AudioContext;if(!AudioClass)return;const ctx=context.current??new AudioClass();context.current=ctx;if(ctx.state==="suspended")void ctx.resume().catch(()=>{});}catch{}}
   window.addEventListener("pointerdown",unlock,{passive:true});window.addEventListener("keydown",unlock);
   return()=>{window.removeEventListener("pointerdown",unlock);window.removeEventListener("keydown",unlock);if(context.current)void context.current.close().catch(()=>{});context.current=null;};
 },[]);
 const toggleMuted=()=>{const v=!mutedRef.current;mutedRef.current=v;setMuted(v);try{localStorage.setItem("bloomora-timer-muted",v?"1":"0")}catch{}};
 useEffect(()=>{
  const previous=lastTimer.current;
  if(timer?.status==="complete"&&previous?.id===timer.id&&previous.status!=="complete")finish("personal:"+timer.id,timer.mode);
  if(timer)lastTimer.current={id:timer.id,status:timer.status};
 },[timer?.id,timer?.status,timer?.mode,finish,timer]);
 useEffect(()=>{
   let mounted=true;
   const poll=async()=>{
    if(pending.current)return;pending.current=true;const roomRevision=membershipVersion.current;
    try{
      const r=await fetch("/api/community/alerts",{cache:"no-store",signal:AbortSignal.timeout(10000)});if(!r.ok)return;
      const a:AlertSnapshot=await r.json();if(!mounted)return;
      // Use the authoritative clock too, so a second device starting Focus also silences social alerts.
      const silent=a.timer?.mode==="Focus"&&a.timer.status==="running"&&(a.timer.endsAt??0)>a.serverTime;
      setServerQuiet(silent);quietRef.current=silent||quietRef.current;
      setIncoming(a.requests.length);setUnread(a.unread??0);if(roomRevision===membershipVersion.current)setJoinedRooms(old=>keepJoinedRooms(old,a.joinedRooms??[]));
      const newRequests=a.requests.filter(x=>!seenRequests.current.has(x.id));seenRequests.current=new Set(a.requests.map(req=>req.id));
      if(!a.requests.length)deferred.current.delete("request");
      if(newRequests.length){const newest=newRequests[newRequests.length-1];socially({id:"friend:"+newest.id,kind:"request",name:newest.name});}
      const invites=a.invitations??[];setInvitationCount(invites.length);
      const inviteIds=new Set(invites.map(i=>i.id));
      for(const k of deferred.current.keys())if(k.startsWith("invite:")&&!inviteIds.has(k.slice(7)))deferred.current.delete(k);
      for(const invite of invites.filter(i=>!seenInvites.current.has(i.id)).slice(-3))socially({id:"invite:"+invite.id,kind:"invitation",name:invite.name,roomName:invite.roomName});
      seenInvites.current=inviteIds;
      const incoming=a.messages??[];
      // Receiving the private notification is delivery, even in quiet Focus mode.
      // Reading remains separate until the actual conversation is visibly opened.
      for(const m of incoming){
        if(deliveryAcknowledged.current.get(m.peerId)===m.id)continue;
        deliveryAcknowledged.current.set(m.peerId,m.id);
        void fetch("/api/community/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({mode:"inbox",action:"deliver",peer:m.peerId,messageId:m.id}),signal:AbortSignal.timeout(10000)})
          .then(r=>{if(!r.ok&&deliveryAcknowledged.current.get(m.peerId)===m.id)deliveryAcknowledged.current.delete(m.peerId);})
          .catch(()=>{if(deliveryAcknowledged.current.get(m.peerId)===m.id)deliveryAcknowledged.current.delete(m.peerId);});
      }
      const newMessages=incoming.filter(m=>!seenMessages.current.has(m.id)&&a.serverTime-m.at<300000);
      seenMessages.current=new Set(incoming.map(m=>m.id));
      const peers=new Set(incoming.map(m=>m.peerId));
      for(const k of deferred.current.keys())if(k.startsWith("message:")&&!peers.has(k.slice(8)))deferred.current.delete(k);
      for(const m of newMessages.sort((x,y)=>x.at-y.at).slice(-3))socially({id:"dm:"+m.id,kind:"message",name:m.name,peerId:m.peerId});
      if(a.timer){
       const old=lastTimer.current;
       if((a.timer.status==="complete"&&old?.id===a.timer.id&&old.status!=="complete")||(a.timer.status==="running"&&a.timer.endsAt!==null&&a.serverTime>=a.timer.endsAt&&a.serverTime-a.timer.endsAt<60000))
          finish("personal:"+a.timer.id,a.timer.mode);
       lastTimer.current={id:a.timer.id,status:a.timer.status};
      }
      const activeKeys=new Set<string>();
      for(const room of a.rooms){const key="room:"+room.id+":"+room.revision+":"+room.endsAt;activeKeys.add(key);if(room.endsAt>a.serverTime)roomEnd.current.set(key,room.endsAt);else if(room.closed||roomEnd.current.has(key)||a.serverTime-room.endsAt<10000)finish(key,"Room",room.name,room.phase);}
      for(const closed of a.closedRooms??[]){if(seenClosures.current.has(closed.id))continue;seenClosures.current.add(closed.id);const key="room-closed:"+closed.id;if(storage("bloomora-notice:"+key))continue;try{localStorage.setItem("bloomora-notice:"+key,"1")}catch{}socially({id:key,kind:"roomClosed",name:closed.name});}
      for(const key of roomEnd.current.keys())if(!activeKeys.has(key))roomEnd.current.delete(key);
    }catch{}finally{pending.current=false;}
   };
   let tick:ReturnType<typeof setInterval>;
   const schedule=()=>{clearInterval(tick);void poll();tick=setInterval(poll,document.hidden?10000:5000);};
      const membership=(event:Event)=>{membershipVersion.current++;const detail=(event as CustomEvent<{rooms?:JoinedRoom[]}>).detail;if(Array.isArray(detail?.rooms))setJoinedRooms(old=>keepJoinedRooms(old,detail.rooms!));void poll();};
   schedule();document.addEventListener("visibilitychange",schedule);window.addEventListener("bloomora:messages-read",poll);window.addEventListener("bloomora:room-invitations",poll);window.addEventListener("bloomora:room-membership",membership);window.addEventListener("bloomora:room-membership-sync",membership);
   return()=>{mounted=false;clearInterval(tick);document.removeEventListener("visibilitychange",schedule);window.removeEventListener("bloomora:messages-read",poll);window.removeEventListener("bloomora:room-invitations",poll);window.removeEventListener("bloomora:room-membership",membership);window.removeEventListener("bloomora:room-membership-sync",membership);};
 },[socially,finish]);
 return {incoming,invitationCount,unread,joinedRooms,focusQuiet,alerts:focusQuiet?[]:alerts,dismiss:(id:string)=>setAlerts(old=>old.some(a=>a.id===id)?old.filter(a=>a.id!==id):old),muted,toggleMuted};
}