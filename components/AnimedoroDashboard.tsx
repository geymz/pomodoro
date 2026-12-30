"use client";
import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from "react";
import {createPortal} from "react-dom";
import { Play, Pause, RotateCcw, Plus, Timer, Music, Settings, Check, Trash2, Calendar, ChevronDown, BookOpen, Sprout, Clock3, Flower2, Leaf, Sparkles, ChevronRight, LogOut, UserPlus, BellRing, X, Volume2, VolumeX, MessageCircle, Users } from "lucide-react";
import Whiteboard from "@/components/Whiteboard";
import SpotifyPlayer from "@/components/SpotifyPlayer";
import Community from "@/components/Community";
import CommunityChat from "@/components/CommunityChat";
import AmbientSparkles from "@/components/AmbientSparkles";
import RewardCelebration from "@/components/RewardCelebration";
import {MoodleCalendar,MoodlePreview,useMoodleCalendar} from "@/components/MoodleCalendar";
import { useStudy, themeStyle, SettingsPanel, DurationPreferences, Garden, Flashcards, Stats } from "@/components/StudyFeatures";
import LivingPlant,{PlantPhase} from "@/components/LivingPlant";
import { dayKey,getTheme,sessionSeconds,isBloom,rewardLevel,type TimerMode,type Study } from "@/lib/study";
import { useAccountTimer } from "@/components/useAccountTimer";
import {useBloomoraAlerts} from "@/components/useBloomoraAlerts";
import {useLanguage,themeLabel,plantLabel} from "@/components/LanguageProvider";
type Task={id:number;text:string;pomodoros:number;completed:boolean;targetMinutes?:number};
type HistoryLog={_id:string;dateString:string;tasks?:Task[];scratchpad?:string;canvasImage?:string};
type Mode=TimerMode;

type Tab="Focus"|"Garden"|"Flashcards"|"Journey"|"Canvas"|"History"|"Settings"|"Moodle"|"Community"|"Messages";
const modes:Mode[]=["Focus","Short Break","Long Break"];
const fmt=(n:number)=>`${String(Math.floor(n/60)).padStart(2,"0")}:${String(n%60).padStart(2,"0")}`;
const focusText=(n:number)=>`${Math.floor(n/3600)}h ${Math.floor(n%3600/60)}m ${String(n%60).padStart(2,"0")}s`;
export default function Dashboard({initialTheme,accountId}:{initialTheme:string;accountId:string}){
 const {language,setLanguage,t}=useLanguage();
 const {study,ready,error,save,refresh,unlock,clearUnlock}=useStudy(initialTheme);
 const modeLabel=(m:Mode)=>m==="Focus"?t("Focus","Odaklan"):m==="Short Break"?t("Short Break","Kısa Mola"):t("Long Break","Uzun Mola");
 const tabLabel=(name:Tab)=>({Focus:t("Focus","Odak"),Garden:t("Garden","Bahçe"),Flashcards:t("Flashcards","Bilgi kartları"),Journey:t("Journey","Yolculuk"),Canvas:t("Canvas","Çizim"),History:t("History","Geçmiş"),Settings:t("Settings","Ayarlar"),Moodle:"Moodle",Community:t("Community","Topluluk"),Messages:t("Messages","Mesajlar")}[name]);
 const moodle=useMoodleCalendar();
 useEffect(()=>{
   let live=true;
   const presence=()=>{if(live)void fetch("/api/community",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"presence"})}).catch(()=>{});};
   presence();const interval=setInterval(presence,60000);document.addEventListener("visibilitychange",presence);
   return()=>{live=false;clearInterval(interval);document.removeEventListener("visibilitychange",presence);};
 },[]);
 const [tab,setTab]=useState<Tab>("Focus");const [settingsOrigin,setSettingsOrigin]=useState<Tab>("Focus");const [navMenu,setNavMenu]=useState<"study"|"journal"|"music"|"timer"|"language"|"account"|null>(null);
 const [loggingOut,setLoggingOut]=useState(false);
 const [localMode,setLocalMode]=useState<Mode>("Focus");
 const {timer,remaining:accountRemaining,roomFocusTodaySeconds,roomGrowth,plantGrowth,ready:timerReady,busy:timerBusy,timerError,command,sync:syncTimer}=useAccountTimer(tab==="Focus",refresh);
 useEffect(()=>{if(ready)void syncTimer();},[study.theme,ready,syncTimer]);
 const notifications=useBloomoraAlerts(timer);
 const [communityStart,setCommunityStart]=useState<"profile"|"friends"|"rooms"|"discover">("profile");
 const [communityKey,setCommunityKey]=useState(0);
 const [roomStart,setRoomStart]=useState<string|null>(null);const [roomStartSchedule,setRoomStartSchedule]=useState<number|null|undefined>(undefined);const [roomStartInstance,setRoomStartInstance]=useState<string|undefined>(undefined);const [leavingRoom,setLeavingRoom]=useState<string|null>(null);
 const [restoreGate,setRestoreGate]=useState(true);const releaseRestoreGate=useCallback(()=>setRestoreGate(false),[]);const roomViewKey="bloomora:room-view:"+accountId;const [roomInvite,setRoomInvite]=useState<string|null>(null);
 const clearRoomView=()=>{try{sessionStorage.removeItem(roomViewKey);}catch{/* storage unavailable */}};
 useLayoutEffect(()=>{
  try{
   const token=new URL(location.href).searchParams.get("roomInvite");
   if(token&&/^[a-f0-9]{64}$/.test(token)){setRoomInvite(token);setCommunityStart("rooms");setTab("Community");setRestoreGate(false);return;}
   const saved=JSON.parse(sessionStorage.getItem(roomViewKey)||"null");
   if(saved&&typeof saved.id==="string"&&/^room:[a-f0-9]{24}$/i.test(saved.id)&&(saved.startedAt===null||typeof saved.startedAt==="number")){
    setRoomStart(saved.id);setRoomStartSchedule(saved.startedAt);setRoomStartInstance(typeof saved.instanceId==="string"?saved.instanceId:undefined);setCommunityStart("rooms");setTab("Community");return;
   }
   sessionStorage.removeItem(roomViewKey);
  }catch{/* storage unavailable */}
  setRestoreGate(false);
 },[roomViewKey]);
 useEffect(()=>{if(!restoreGate)return;const i=setTimeout(releaseRestoreGate,14000);return()=>clearTimeout(i);},[restoreGate,releaseRestoreGate]); const [messagePeer,setMessagePeer]=useState<string|null>(null);const [messageKey,setMessageKey]=useState(0);
 const mode=timer?.mode??localMode;
 const run=timer?.status??"idle";
 const [tasks,setTasks]=useState<Task[]>([]);const [scratchpad,setScratchpad]=useState("");const [dashboardReady,setDashboardReady]=useState(false);const [dashboardError,setDashboardError]=useState("");
 const [taskText,setTaskText]=useState("");const [target,setTarget]=useState("");const [selectedTask,setSelectedTask]=useState<string|null>(null);
 const loaded=useRef("");const queue=useRef<Promise<unknown>>(Promise.resolve());
 const [history,setHistory]=useState<HistoryLog[]>([]);const [loadingHistory,setLoadingHistory]=useState(false);const [historyError,setHistoryError]=useState("");
 const toggleMenu=(menu:NonNullable<typeof navMenu>)=>setNavMenu(current=>current===menu?null:menu);
 useEffect(()=>{
  if(!navMenu)return;
  const outside=(event:PointerEvent)=>{const el=event.target;if(el instanceof Element&&!el.closest('[data-menu-root="'+navMenu+'"]'))setNavMenu(null);};
  const key=(event:KeyboardEvent)=>{if(event.key==="Escape")setNavMenu(null);};
  document.addEventListener("pointerdown",outside);document.addEventListener("keydown",key);
  return()=>{document.removeEventListener("pointerdown",outside);document.removeEventListener("keydown",key);};
 },[navMenu]);
 useEffect(()=>{let live=true;fetch("/api/dashboard").then(r=>{if(!r.ok)throw Error();return r.json();}).then(d=>{if(live){const a=d.tasks||[],b=d.scratchpad||"";setTasks(a);setScratchpad(b);loaded.current=JSON.stringify([a,b]);setDashboardReady(true);}}).catch(()=>{if(live)setDashboardError("Could not load your tasks. Refresh to retry.");});return()=>{live=false;};},[]);
 const persist=useCallback((next:Task[],notes:string)=>{
   const snapshot=JSON.stringify([next,notes]);if(loaded.current===snapshot)return;
   queue.current=queue.current.then(async()=>{if(loaded.current===snapshot)return;const res=await fetch("/api/dashboard",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({tasks:next,scratchpad:notes})});if(!res.ok)throw Error();const previous=(JSON.parse(loaded.current||"[]")[0]||[]) as Task[];const rewarded=JSON.stringify(previous.map(t=>[t.id,t.completed]))!==JSON.stringify(next.map(t=>[t.id,t.completed]))&&next.some(t=>t.completed);loaded.current=snapshot;setDashboardError("");if(rewarded)void refresh();}).catch(()=>setDashboardError("Could not save. Your edits are still here; try again."));
 },[refresh]);
 useEffect(()=>{if(!dashboardReady)return;const id=setTimeout(()=>persist(tasks,scratchpad),900);return()=>clearTimeout(id);},[tasks,scratchpad,dashboardReady,persist]);
 const active=run==="running"||run==="paused";
 const taskSelection=active?(timer?.taskId||""):(selectedTask??timer?.taskId??"");
 const roomSelection=active?(timer?.roomId||""):"";
 const duration=(mode==="Focus"?study.durations.focus:mode==="Short Break"?study.durations.short:study.durations.long)*60;
 const total=timer?.durationSeconds??duration;const remaining=accountRemaining??duration;
 const personalProgress=mode==="Focus"?Math.min(1,Math.max(0,run==="complete"?1:1-remaining/total)):0;
  const useRoomPlant=!!roomGrowth&&!(mode==="Focus"&&run==="running");
  const visiblePlant=plantGrowth?.theme===study.theme?plantGrowth:null;
  const progress=visiblePlant?((visiblePlant.bloomed&&!visiblePlant.activeUntil)?1:Math.min(1,Math.max(0,visiblePlant.workedSeconds/Math.max(1,visiblePlant.durationSeconds)))):plantGrowth?0:useRoomPlant&&roomGrowth?Math.min(1,Math.max(0,roomGrowth.workedSeconds/Math.max(1,roomGrowth.durationSeconds))):personalProgress;
 const theme=getTheme(study.theme);const palette=useMemo(()=>themeStyle(study.theme),[study.theme]);const plantTheme=study.theme;const plantProgress=progress>=1?1:Math.floor(progress*100)/100;
 const activeTask=tasks.find(t=>String(t.id)===taskSelection);
 const selectedSchool=moodle.state.events.find(e=>"moodle:"+e.id===taskSelection);
 const taskLabel=activeTask?.text||selectedSchool?.title||(timer?.taskId===taskSelection?timer?.taskLabel:"")||"";
 const taskTarget=activeTask?.targetMinutes??(timer?.taskId===taskSelection?timer?.targetMinutes:null);
 const todayKey=dayKey();
 const daily=useMemo(()=>{
  const byTask=new Map<string,number>();const ids=new Set<string>();
  let seconds=0,blooms=0;
  for(const s of study.sessions){ids.add(s.id);if(s.date!==todayKey)continue;const time=sessionSeconds(s);if(!("source" in s&&(s.source==="room"||s.source==="plant")))seconds+=time;if(isBloom(s))blooms++;if(s.taskId)byTask.set(s.taskId,(byTask.get(s.taskId)??0)+time);}
  return {byTask,ids,seconds,blooms};
 },[study.sessions,todayKey]);
 const liveSeconds=timer?.date===todayKey&&mode==="Focus"&&active?total-remaining:0;
 const pendingSeconds=timer?.date===todayKey&&run==="complete"&&mode==="Focus"&&!daily.ids.has(timer.id)?timer.durationSeconds:0;
 const todaySeconds=daily.seconds+liveSeconds+pendingSeconds+roomFocusTodaySeconds;
 const secondsFor=(taskId:string)=>(daily.byTask.get(taskId)??0)+(timer?.taskId===taskId?liveSeconds+pendingSeconds:0);
 const reset=async()=>{if(timerBusy)return;if(timer){const previous=mode;if(await command("reset"))setLocalMode(previous);}};
 const changeMode=async(next:Mode)=>{if(next===mode||timerBusy)return;if(active&&!window.confirm(t("End this shared session and switch timer mode? Focused time will be kept.","Bu oturumu bitirip sayaç modunu değiştirmek istediğine emin misin? Odaklandığın süre korunacak.")))return;if(timer&&!(await command("reset")))return;setLocalMode(next);};
 const toggleTimer=async()=>{
   if(!ready||!timerReady||timerBusy)return;
   if(run==="running"){await command("pause");return;}
   if(run==="paused"){await command("resume");return;}
   await command("start",{mode,theme:study.theme,roomId:roomSelection,taskId:taskSelection,taskLabel,targetMinutes:taskTarget??null,date:dayKey()});
 };
 const logout=async()=>{
   if(loggingOut)return;setLoggingOut(true);setNavMenu(null);setDashboardError("");
   try{
     if(dashboardReady){
       persist(tasks,scratchpad);
       await queue.current;
       if(loaded.current!==JSON.stringify([tasks,scratchpad]))throw Error("Could not save your latest tasks. Please try again before logging out.");
     }
     const res=await fetch("/api/auth/logout",{method:"POST"});
     if(!res.ok){const data=await res.json().catch(()=>({}));throw Error(data.message||"Could not log out. Please try again.");}
     clearRoomView();window.location.replace("/login");
   }catch(e){setDashboardError(e instanceof Error?e.message:"Could not log out. Please try again.");setLoggingOut(false);}
 };
 const show=(next:Tab)=>{if(next!=="Community")clearRoomView();if(next==="Settings"&&tab!=="Settings")setSettingsOrigin(tab);setTab(next);setNavMenu(null);if(next==="History"){setLoadingHistory(true);setHistoryError("");fetch("/api/history").then(r=>{if(!r.ok)throw Error();return r.json();}).then(setHistory).catch(()=>setHistoryError("History could not load.")).finally(()=>setLoadingHistory(false));}};
 const openCommunity=(section:"profile"|"friends"|"rooms"|"discover",roomId?:string)=>{if(!roomId)clearRoomView();setCommunityStart(section);setRoomStart(roomId??null);setRoomStartSchedule(undefined);setRoomStartInstance(undefined);setCommunityKey(n=>n+1);show("Community");};
 const leaveJoinedRoom=async(room:{id:string;name:string;mine:boolean})=>{
  if(room.mine||leavingRoom||!/^room:[a-f0-9]{24}$/i.test(room.id))return;
  setLeavingRoom(room.id);
  try{const res=await fetch("/api/community",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"leaveRoom",id:room.id.slice(5)})});const data=await res.json();if(!res.ok)throw Error(data.message||"Could not leave the room.");
    const rooms=(data.rooms??[]).filter((r:{joined:boolean})=>r.joined).map((r:{id:string;name:string;mine:boolean})=>({id:r.id,name:r.name,mine:r.mine}));
    window.dispatchEvent(new CustomEvent("bloomora:room-membership",{detail:{action:"leaveRoom",rooms}}));
  }catch(e){setDashboardError(e instanceof Error?e.message:"Could not leave the room.");}
  finally{setLeavingRoom(null);}
 };
 const openMessages=(friend?:string)=>{setMessagePeer(friend??null);setMessageKey(n=>n+1);show("Messages");};
 const addTask=(e:React.FormEvent)=>{e.preventDefault();if(!dashboardReady||!taskText.trim())return;const n=Number(target);if(target&&(!Number.isInteger(n)||n<1||n>720))return;const next=[...tasks,{id:Date.now(),text:taskText.trim(),pomodoros:1,completed:false,...(target?{targetMinutes:n}:{})}];setTasks(next);setTaskText("");setTarget("");persist(next,scratchpad);if(!taskSelection&&run==="idle")setSelectedTask(String(next[next.length-1].id));};
 const updateTask=(id:number,remove=false)=>{const next=remove?tasks.filter(t=>t.id!==id):tasks.map(t=>t.id===id?{...t,completed:!t.completed}:t);setTasks(next);persist(next,scratchpad);if(remove&&String(id)===taskSelection)setSelectedTask("");};
 const saveDurations=async(durations:Study["durations"],dailyGoal:number)=>{const currentMode=mode;const ok=await command("preferences",{durations,dailyGoal});if(ok){setLocalMode(currentMode);await refresh();}return ok;};
 const openMoodle=useCallback(()=>{try{sessionStorage.removeItem(roomViewKey);}catch{}setTab("Moodle");setNavMenu(null);},[]);
 const selStudy=["Flashcards","Canvas","Moodle"].includes(tab);const selJournal=["Journey","History"].includes(tab);const taskSeconds=taskSelection?secondsFor(taskSelection):0;
 const radius=112,circ=2*Math.PI*radius;
 return <main style={palette} data-active-tab={tab} className="animedoro-shell min-h-screen">
  {restoreGate&&<div role="status" aria-live="polite" style={{position:"fixed",inset:0,zIndex:99999,background:"#202b33",color:"#eef3f2",display:"grid",placeItems:"center",fontSize:"0.85rem",letterSpacing:".04em"}}>{t("Opening your space...","Alan\u0131n a\u00e7\u0131l\u0131yor...")}</div>}
  <AmbientSparkles/>
  {unlock&&timerReady&&!notifications.focusQuiet&&<RewardCelebration reward={unlock} onClose={clearUnlock} onExplore={()=>{clearUnlock();show("Settings");}}/>}
  <header className="animedoro-header">
   <button className="animedoro-brand" onClick={()=>show("Focus")}><img src="/bloomora.svg" alt="" width="37" height="37"/><span className="font-pacifico">Bloomora</span></button>
   <nav className="animedoro-nav" aria-label={t("Main navigation","Ana menü")}>
    <button className={tab==="Focus"?"nav-active":""} onClick={()=>show("Focus")}>{tabLabel("Focus")}</button>
    <button className={tab==="Garden"?"nav-active":""} onClick={()=>show("Garden")}>{tabLabel("Garden")}</button>
    <div data-menu-root="study" className="nav-group"><button className={selStudy?"nav-active":""} aria-expanded={navMenu==="study"} onClick={()=>toggleMenu("study")}>{t("Study","Çalışma")} <ChevronDown size={13}/></button>{navMenu==="study"&&<div className="nav-dropdown">{(["Flashcards","Canvas","Moodle"] as Tab[]).map(x=><button key={x} onClick={()=>show(x)}>{tabLabel(x)}<ChevronRight size={14}/></button>)}</div>}</div>
    <div data-menu-root="journal" className="nav-group"><button className={selJournal?"nav-active":""} aria-expanded={navMenu==="journal"} onClick={()=>toggleMenu("journal")}>{t("Journal","Günlük")} <ChevronDown size={13}/></button>{navMenu==="journal"&&<div className="nav-dropdown">{(["Journey","History"] as Tab[]).map(x=><button key={x} onClick={()=>show(x)}>{tabLabel(x)}<ChevronRight size={14}/></button>)}</div>}</div>
    <button className={tab==="Community"?"nav-active":""} onClick={()=>openCommunity("profile")}>{tabLabel("Community")}{notifications.joinedRooms.length>0&&<span className="nav-room-dot" title={t("You are in a study room","\u00c7al\u0131\u015fma odas\u0131ndas\u0131n")} aria-label={t("You are in a study room","\u00c7al\u0131\u015fma odas\u0131ndas\u0131n")}/>}{(notifications.incoming+notifications.invitationCount)>0&&<span className="community-badge" aria-label={t("Pending requests","Bekleyen istekler")}>{notifications.incoming+notifications.invitationCount}</span>}</button>
   </nav>
   <div className="animedoro-utilities">
    <div className="nav-group" data-menu-root="timer"><button className={navMenu==="timer"?"utility-open":""} aria-label={t("Timer settings","Sayaç ayarları")} title={t("Timer settings","Sayaç ayarları")} aria-expanded={navMenu==="timer"} onClick={()=>toggleMenu("timer")}><Timer size={21}/></button>
     {navMenu==="timer"&&<div className="nav-dropdown timer-quick-dropdown"><div className="quick-duration-title"><Timer size={21}/><div><strong>{t("Focus preferences","Odaklanma ayarları")}</strong><small>{t("Make every minute yours.","Her dakika sana ait.")}</small></div></div>{ready&&timerReady?<DurationPreferences compact study={study} ready={ready&&timerReady} timerInProgress={active} onSaveDurations={saveDurations}/>:<p role="status" className="study-muted">{t("Loading preferences...","Ayarlar yükleniyor...")}</p>}<button type="button" className="timer-sound-toggle" aria-pressed={!notifications.muted} onClick={notifications.toggleMuted}>{notifications.muted?<VolumeX size={17}/>:<Volume2 size={17}/>} {t("Timer sounds","Sayaç sesleri")} <strong>{notifications.muted?t("Off","Kapalı"):t("On","Açık")}</strong></button></div>}
    </div>
    <div className="nav-group" data-menu-root="music"><button className={navMenu==="music"?"utility-open":""} aria-label={t("Spotify music","Spotify müzik")} title={t("Spotify music","Spotify müzik")} aria-expanded={navMenu==="music"} onClick={()=>toggleMenu("music")}><Music size={20}/></button><SpotifyPlayer open={navMenu==="music"}/></div>
    <button className={tab==="Messages"?"utility-open bloomora-message-button":"bloomora-message-button"} aria-label={t("Messages","Mesajlar")} title={t("Messages","Mesajlar")} onClick={()=>openMessages()}><MessageCircle size={21}/>{notifications.unread>0&&<span className="message-unread-badge" aria-label={t("Unread messages","Okunmamış mesajlar")}>{notifications.unread>99?"99+":notifications.unread}</span>}</button>
    <div className="nav-group" data-menu-root="language"><button aria-label={t("Language","Dil")} title={t("Language","Dil")} aria-expanded={navMenu==="language"} className={navMenu==="language"?"utility-open language-button":"language-button"} onClick={()=>toggleMenu("language")}><span className="language-code">{language==="tr"?"TR":"ENG"}</span></button>{navMenu==="language"&&<div className="nav-dropdown language-dropdown"><small>{t("Choose language","Dil seç")}</small><button onClick={()=>{setLanguage("en");setNavMenu(null);}}>English{language==="en"&&<Check size={15}/>}</button><button onClick={()=>{setLanguage("tr");setNavMenu(null);}}>Türkçe{language==="tr"&&<Check size={15}/>}</button></div>}</div>
    <div className="nav-group" data-menu-root="account"><button aria-label={t("Account settings","Hesap ayarları")} title={t("Account settings","Hesap ayarları")} aria-expanded={navMenu==="account"} className={navMenu==="account"?"utility-open":""} onClick={()=>toggleMenu("account")}><Settings size={21}/></button>{navMenu==="account"&&<div className="nav-dropdown account-dropdown"><small>{t("Your account","Hesabın")}</small><button onClick={()=>show("Settings")}><span><Settings size={16}/> {t("Settings","Ayarlar")}</span><ChevronRight size={14}/></button><button className="account-signout" disabled={loggingOut||timerBusy} onClick={()=>void logout()}><span><LogOut size={16}/> {loggingOut?t("Leaving...","Çıkılıyor..."):t("Log out","Çıkış yap")}</span></button></div>}</div>
   </div>
  </header>
   {notifications.joinedRooms.length>0&&<div className="room-membership-banner" aria-label={t("Current study rooms","Kat\u0131ld\u0131\u011f\u0131n \u00e7al\u0131\u015fma odalar\u0131")}><span className="room-membership-live"><span className="room-membership-dot"/>{t("You are in a study room","Bir \u00e7al\u0131\u015fma odas\u0131ndas\u0131n")}</span>{notifications.joinedRooms.map(room=><button key={room.id} type="button" className="room-membership-link" onClick={()=>openCommunity("rooms",room.id)}><Users size={16}/><strong>{room.name}</strong><span>{t("Back to room","Odaya d\u00f6n")}</span><ChevronRight size={16}/></button>)}</div>}
  {notifications.joinedRooms.length>0&&typeof document!=="undefined"&&createPortal(<aside className="room-presence-tray" aria-label={t("Joined study rooms","Katıldığın çalışma odaları")} style={{...palette,backgroundImage:"none",backgroundColor:"transparent"}}>
    {notifications.joinedRooms.map(room=><div className="room-presence-card" key={room.id}><span className="room-presence-icon"><Users size={21}/><span className="room-membership-dot"/></span><div className="room-presence-copy"><small>{t("IN STUDY ROOM","ÇALIŞMA ODASINDASIN")}</small><strong title={room.name}>{room.name}</strong></div><button type="button" className="room-presence-return" aria-label={t("Return to room","Odaya dön")+": "+room.name} onClick={()=>openCommunity("rooms",room.id)}>{t("Return","Dön")} <ChevronRight size={15}/></button>{!room.mine&&<button type="button" title={t("Leave room","Odadan ayrıl")} aria-label={t("Leave room","Odadan ayrıl")+": "+room.name} disabled={leavingRoom===room.id} className="room-presence-leave" onClick={()=>void leaveJoinedRoom(room)}><LogOut size={17}/></button>}</div>)}
  </aside>,document.body)}
  {notifications.alerts.length>0&&typeof document!=="undefined"&&createPortal(<div className="bloomora-toasts" style={{...palette,backgroundImage:"none",backgroundColor:"transparent"}} aria-live="polite" aria-relevant="additions">
   {notifications.alerts.map(a=><div key={a.id} className="bloomora-toast"><div className="toast-icon">{a.kind==="invitation"?<Users size={21}/>:a.kind==="request"?<UserPlus size={21}/>:a.kind==="message"?<MessageCircle size={21}/>:<BellRing size={21}/>}</div><div className="toast-text"><strong>{a.kind==="invitation"?t("Study room invitation","\u00c7al\u0131\u015fma odas\u0131 daveti"):a.kind==="request"?t("New friend request","Yeni arkadaş isteği"):a.kind==="message"?t("New message","Yeni mesaj"):a.kind==="roomClosed"?t("Study room closed","\u00c7al\u0131\u015fma odas\u0131 kapat\u0131ld\u0131"):a.kind==="room"?(a.roomPhase==="focus"?t("Room focus complete","Oda odak seti tamamland\u0131"):a.roomPhase==="break"?t("Room break complete","Oda molas\u0131 tamamland\u0131"):t("Study room complete","Ortak \u00e7al\u0131\u015fma tamamland\u0131")):(modeLabel(a.mode||"Focus")+" "+t("complete","tamamlandı"))}</strong><small>{a.kind==="invitation"?a.name+" / "+a.roomName:a.kind==="request"||a.kind==="message"||a.kind==="room"||a.kind==="roomClosed"?a.name:t("Time for your next little step.","Bir sonraki küçük adımın zamanı.")}</small><button onClick={()=>{notifications.dismiss(a.id);if(a.kind==="invitation")openCommunity("rooms");else if(a.kind==="request")openCommunity("friends");else if(a.kind==="message")openMessages(a.peerId);else if(a.kind==="room"||a.kind==="roomClosed"){if(!document.querySelector('[data-room-immersive="true"]'))openCommunity("rooms");}else show("Focus");}}>{t("View","Gör")}</button></div><button className="toast-close" aria-label={t("Dismiss notification","Bildirimi kapat")} onClick={()=>notifications.dismiss(a.id)}><X size={19}/></button></div>)}
  </div>,document.body)}
  <div className="animedoro-content">
   
   {error&&<div role="alert" className="study-alert">{t(error)}</div>}{timerError&&<div role="alert" className="study-alert">{t(timerError)}</div>}
   {dashboardError&&<div role="alert" className="study-alert">{t(dashboardError)}{dashboardReady&&<button className="study-button" onClick={()=>persist(tasks,scratchpad)}>{t("Retry","Tekrar dene")}</button>}</div>}
   {tab==="Focus"&&<>
    <div className="focus-intro"><div><span className="eyebrow"><Sparkles size={15}/> {t("YOUR QUIET CORNER","SENİN SAKİN KÖŞEN")}</span><h1>{t("Let your focus bloom.","Odaklan, çiçek aç.")}</h1><p>{t("A little progress today, a beautiful garden tomorrow.","Bugün küçük bir adım, yarın güzel bir bahçe.")}</p></div><div className="focus-reward-actions"><span className="focus-level-pill">{t("Level","Seviye")} {rewardLevel(study.rewards?.xp??0)} · {study.rewards?.xp??0} XP</span><button className="theme-pill" onClick={()=>show("Settings")}><span className="theme-dot" style={{background:theme.accent}}/>{themeLabel(theme.name,language)}<ChevronDown size={14}/></button></div></div>
    <div className="focus-layout">
     <section className="focus-card growth-card">
      <div className="focus-card-heading"><div><span className="eyebrow">{t("LIVE GROWTH","CANLI BÜYÜME")}</span><h2>{t("Focus Plant","Odak Bitkisi")}</h2></div><Leaf size={22}/></div>
      <div className="growth-stage"><LivingPlant theme={plantTheme} progress={plantProgress}/><div className="growth-phase"><Flower2 size={15}/><PlantPhase progress={progress}/></div></div>
      <div className="growth-details"><strong>{plantLabel(getTheme(plantTheme).plant,language)}</strong><div className="growth-meter"><span style={{width:`${progress*100}%`}}/></div><div className="growth-caption"><span>{language==="tr"?"%"+Math.floor(progress*100)+" büyüdü":Math.floor(progress*100)+"% grown"}</span><span>{progress>=1?t("Bloomed!","Çiçek açtı!"):t("With your focus","Odaklandıkça")}</span></div></div>
      <div className="focus-today"><span><Clock3 size={16}/> {t("Focus today","Bugünkü odak")}</span><strong data-testid="focus-today">{language==="tr"?Math.floor(todaySeconds/3600)+"sa "+Math.floor(todaySeconds%3600/60)+"dk "+String(todaySeconds%60).padStart(2,"0")+"sn":focusText(todaySeconds)}</strong><small>{daily.blooms} {t(daily.blooms===1?"flower grown":"flowers grown","yeti\u015fen \u00e7i\u00e7ek")}</small>{roomFocusTodaySeconds>0&&<small className="focus-room-credit"><Users size={14}/> {t("Room focus","Odadaki odak")}: {Math.floor(roomFocusTodaySeconds/60)}m {String(roomFocusTodaySeconds%60).padStart(2,"0")}s</small>}</div>
      {taskTarget&&<div className="task-target"><span>{taskLabel}</span><span>{Math.floor(taskSeconds/60)}m {taskSeconds%60}s / {taskTarget}m</span><div className="growth-meter"><span style={{width:`${Math.min(100,taskSeconds/(taskTarget*60)*100)}%`}}/></div></div>}
     </section>
     <section className="focus-card timer-card"><div className="timer-modes">{modes.map(m=><button key={m} onClick={()=>changeMode(m)} className={mode===m?"selected":""}>{modeLabel(m)}</button>)}</div>
      <div className="timer-orbit" data-running={run==="running"}><svg viewBox="0 0 250 250" aria-hidden="true"><defs><linearGradient id="focus-ring-gradient" x1="0" y1="0" x2="1" y2="1"><stop stopColor={theme.accent}/><stop offset="1" stopColor={theme.ink} stopOpacity=".82"/></linearGradient></defs><circle cx="125" cy="125" r={radius} stroke="rgba(255,255,255,.62)" strokeWidth="9" fill="none"/><circle cx="125" cy="125" r={radius} fill="none" stroke="url(#focus-ring-gradient)" strokeWidth="9" strokeLinecap="round" strokeDasharray={`${circ*remaining/total} ${circ*(1-remaining/total)}`} strokeDashoffset={-circ*(1-remaining/total)} opacity={remaining>0?1:0} transform="rotate(-90 125 125)" className="timer-ring"/></svg><div className="timer-face"><span className="eyebrow">{run==="running"?t("IN THE FLOW","AKIŞTASIN"):run==="paused"?t("PAUSED","DURAKLATILDI"):run==="complete"?t("BEAUTIFULLY DONE","TAMAMLANDI"):t("READY WHEN YOU ARE","HAZIR OLDUĞUNDA")}</span><strong data-testid="timer-value">{fmt(remaining)}</strong><span>{mode==="Focus"?t("Breathe. Focus. Bloom.","Nefes al. Odaklan. Çiçek aç."):t("Take a little breather.","Küçük bir mola ver.")}</span></div></div>
      <div className="timer-actions"><button className="timer-play" aria-label={run==="running"?t("Pause focus","Odaklanmayı duraklat"):mode==="Focus"?t("Start focus","Odaklanmayı başlat"):t("Start break","Molayı başlat")} disabled={!ready||!timerReady||timerBusy} onClick={toggleTimer}>{run==="running"?<Pause fill="currentColor" size={23}/>:<Play fill="currentColor" size={24}/>} {run==="running"?t("Pause","Duraklat"):run==="paused"?t("Resume","Devam et"):run==="complete"?t("Start again","Yeniden başlat"):mode==="Focus"?t("Start focus","Odaklan"):t("Start break","Molayı başlat")}</button><button className="timer-reset" aria-label={t("Reset timer","Sayacı sıfırla")} onClick={reset}><RotateCcw size={22}/></button></div>
      <div className="timer-context"><label><Check size={15}/><select aria-label={t("Focus task","Odak görevi")} value={taskSelection} disabled={active} onChange={e=>setSelectedTask(e.target.value)}><option value="">{t("No task selected","Görev seçilmedi")}</option>{taskSelection&&!activeTask&&!selectedSchool&&timer?.taskLabel&&<option value={taskSelection}>{timer.taskLabel}</option>}{tasks.filter(t=>!t.completed||String(t.id)===taskSelection).map(t=><option key={t.id} value={String(t.id)}>{t.text}</option>)}{moodle.state.connected&&<optgroup label={moodle.state.source?.name||"Moodle"}>{moodle.state.events.filter(e=>e.date>=todayKey&&(!(moodle.state.completedIds??[]).includes(e.id)||"moodle:"+e.id===taskSelection)).map(e=><option key={e.id} value={"moodle:"+e.id}>{e.title}</option>)}</optgroup>}</select></label></div>
      {run==="complete"&&mode==="Focus"&&<div className="session-complete"><Sparkles size={17}/> {visiblePlant?.bloomed||progress>=1?t("A flower earned!","Bir \u00e7i\u00e7ek kazand\u0131n!"):t("Focused time saved.","Odak s\u00fcren kaydedildi.")} <button onClick={()=>show("Garden")}>{t("Visit garden","Bahçeni ziyaret et")} <ChevronRight size={14}/></button></div>}
      {timerBusy&&<small role="status" className="study-muted">Syncing your timer…</small>}
     </section>
     <div className="focus-side"><section className="focus-card task-card"><div className="focus-card-heading"><div><span className="eyebrow">{t("A LITTLE AT A TIME","KÜÇÜK ADIMLAR")}</span><h2>{t("Tasks","Görevler")}</h2></div><span className="task-count">{tasks.filter(t=>t.completed).length}/{tasks.length}</span></div><div className="task-list">{!dashboardReady?<p className="quiet-empty">Loading your desk…</p>:tasks.length===0?<p className="quiet-empty">{t("What's on your mind today? Add your first task.","Bugün aklında neler var? İlk görevini ekle.")}</p>:tasks.map(t=>{const id=String(t.id),mins=Math.floor(secondsFor(id)/60);return <div key={t.id} className={`task-row ${taskSelection===id?"task-selected":""}`}><button className={`task-check ${t.completed?"task-done":""}`} aria-label={t.completed?(language==="tr"?"Tamamlanmadı işaretle":"Mark incomplete"):(language==="tr"?"Tamamlandı işaretle":"Mark complete")} onClick={()=>updateTask(t.id)}>{t.completed&&<Check size={13}/>}</button><button className="task-label" disabled={active} onClick={()=>setSelectedTask(id)}><span className={t.completed?"line-through opacity-60":""}>{t.text}</span>{t.targetMinutes&&<small>{mins}/{t.targetMinutes} min</small>}</button><button className="task-trash" disabled={active&&taskSelection===id} aria-label={language==="tr"?"Görevi sil":"Delete task"} onClick={()=>updateTask(t.id,true)}><Trash2 size={15}/></button></div>;})}</div>
      <form className="task-form" onSubmit={addTask}><input aria-label="Task name" placeholder="Add a new task…" disabled={!dashboardReady} required value={taskText} onChange={e=>setTaskText(e.target.value)}/><div><input aria-label={t("Optional task target minutes","İsteğe bağlı görev dakika hedefi")} type="number" placeholder={t("Target min (optional)","Hedef dk (isteğe bağlı)")} min="1" max="720" value={target} onChange={e=>setTarget(e.target.value)}/><button className="add-task-button" aria-label={t("Add task","Görev ekle")} type="submit" disabled={!dashboardReady}><Plus size={18}/> {t("Add","Ekle")}</button></div></form>
      <MoodlePreview calendar={moodle} onOpen={openMoodle} onSelect={setSelectedTask} selected={taskSelection} active={active}/>
     </section><section className="focus-card scratch-card"><div className="focus-card-heading"><div><span className="eyebrow">{t("THOUGHTS & IDEAS","DÜŞÜNCELER VE FİKİRLER")}</span><h2>{t("Scratchpad","Not defteri")}</h2></div><BookOpen size={19}/></div><textarea aria-label={t("Scratchpad","Not defteri")} value={scratchpad} disabled={!dashboardReady} onChange={e=>setScratchpad(e.target.value)} placeholder="Clear your mind here…"/><small>{t("Saved to your daily journal","Günlüğüne kaydedilir")}</small></section></div>
    </div>
   </>}
   {tab==="Garden"&&<Garden study={study} onStart={()=>show("Focus")} onThemes={()=>show("Settings")} />}
   {tab==="Flashcards"&&<Flashcards study={study} save={save} ready={ready}/>}
   {tab==="Journey"&&<Stats study={study}/>}
   {tab==="Canvas"&&<Whiteboard/>}
   {tab==="Community"&&<Community key={communityKey} initialTab={communityStart} initialRoomId={roomStart} initialRoomScheduleStartedAt={roomStartSchedule} initialRoomInstanceId={roomStartInstance} initialRoomInvite={roomInvite} onInviteConsumed={()=>setRoomInvite(null)} onRoomRestoreResolved={releaseRestoreGate} onFocus={()=>show("Focus")} onMessage={openMessages}/>}
   {tab==="Messages"&&<div className="bloomora-inbox-page"><CommunityChat key={messageKey} mode="inbox" initialFriend={messagePeer}/></div>}
   {tab==="Moodle"&&<MoodleCalendar calendar={moodle}/>}
   {tab==="Settings"&&<SettingsPanel study={study} save={save} ready={ready&&timerReady} timerInProgress={active} onClose={()=>show(settingsOrigin)} onSaveDurations={saveDurations}/>}
   {tab==="History"&&<section className="glass-panel rounded-[2rem] p-7"><div className="focus-card-heading mb-6"><h1 className="text-2xl font-bold text-primary">{t("Journal history","Günlük geçmişi")}</h1><Calendar size={25}/></div>{loadingHistory?<p className="study-muted">Loading your journey…</p>:historyError?<p role="alert">{t(historyError)}</p>:history.length===0?<p className="quiet-empty">{t("Start focusing and your days will appear here.","Odaklanmaya başla, günlerin burada görünsün.")}</p>:<div className="study-garden-grid">{history.map(log=><article className="study-card" key={log._id}><strong>{log.dateString}</strong><p className="study-muted">{log.tasks?.filter(t=>t.completed).length||0}/{log.tasks?.length||0} {t("tasks finished","görev tamamlandı")}</p>{log.tasks?.slice(0,4).map(t=><p key={t.id} className={t.completed?"line-through opacity-70":""}>{t.text}</p>)}{log.scratchpad&&<p className="whitespace-pre-wrap mt-3">{log.scratchpad}</p>}{log.canvasImage&&<img src={log.canvasImage} alt={t("Saved canvas","Kaydedilmiş çizim")} className="rounded-xl mt-3 w-full object-cover"/>}</article>)}</div>}</section>}
  </div>
 </main>;
}
