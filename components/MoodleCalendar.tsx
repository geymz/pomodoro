"use client";
import {useLanguage,themeLabel,plantLabel} from "@/components/LanguageProvider";
import {useCallback,useEffect,useRef,useState,useMemo,memo} from "react";
import type {MoodleState,SchoolEvent} from "@/lib/moodleCalendar";
import styles from "./MoodleCalendar.module.css";
const empty:MoodleState={connected:false,source:null,events:[],completedIds:[],lastSynced:null,error:null};
export function useMoodleCalendar(){
 const [state,setState]=useState<MoodleState>(empty);
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const inFlight=useRef(false),changing=useRef(false),revision=useRef(0);
 const refresh=useCallback(async()=>{
  if(inFlight.current||changing.current)return;
  inFlight.current=true;const version=revision.current;
  try{const r=await fetch("/api/integrations/moodle",{cache:"no-store",signal:AbortSignal.timeout(16000)});if(!r.ok)throw Error();const data=await r.json();if(version===revision.current){setState(data);setError("");}}catch{if(version===revision.current)setError("Could not load the calendar. You can retry.");}finally{inFlight.current=false;setLoading(false);}
 },[]);
 useEffect(()=>{const timer=setTimeout(()=>void refresh(),0);return()=>clearTimeout(timer);},[refresh]);
 useEffect(()=>{
  if(!state.connected)return;
  const timer=setInterval(()=>{if(!document.hidden)void refresh();},5*60*1000);
  const visible=()=>{if(!document.hidden)void refresh();};
  document.addEventListener("visibilitychange",visible);window.addEventListener("focus",visible);
  return()=>{clearInterval(timer);document.removeEventListener("visibilitychange",visible);window.removeEventListener("focus",visible);};
 },[state.connected,refresh]);
 const action=useCallback(async(name:"connect"|"disconnect"|"sync"|"toggleTask",input?:string|{eventId:string;completed:boolean})=>{
  if(changing.current)return false;
  changing.current=true;revision.current++;setBusy(true);setError("");
  try{const r=await fetch("/api/integrations/moodle",{method:"POST",signal:AbortSignal.timeout(16000),headers:{"Content-Type":"application/json"},body:JSON.stringify({action:name,...(typeof input==="string"?{url:input}:input??{})})});const body=await r.json();if(!r.ok)throw Error(body.message||"Calendar update failed.");setState(body);return true;}catch(e){setError(e instanceof Error?e.message:"Calendar update failed.");return false;}finally{changing.current=false;setBusy(false);setLoading(false);}
 },[]);
 return useMemo(()=>({state,loading,busy,error,refresh,action}),[state,loading,busy,error,refresh,action]);
}
type CalendarHook=ReturnType<typeof useMoodleCalendar>;
function today(){const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Istanbul",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date()).map(p=>[p.type,p.value]));return `${p.year}-${p.month}-${p.day}`;}
function dateLabel(event:SchoolEvent, language:"en"|"tr"){
 const date=event.allDay?new Date(event.date+"T12:00:00+03:00"):new Date(event.startAt);
 return new Intl.DateTimeFormat(language==="tr"?"tr-TR":"en-GB",{timeZone:"Europe/Istanbul",day:"numeric",month:"short",year:"numeric",...(event.allDay?{}:{hour:"2-digit",minute:"2-digit",hourCycle:"h23"})}).format(date);
}
function upcoming(events:SchoolEvent[]){return events.filter(e=>e.date>=today());}
function TaskCheck({completed,onClick,busy}:{completed:boolean;onClick:()=>void;busy:boolean}){
 const {t:tr,language,setLanguage}=useLanguage();return <button type="button" aria-label={completed?tr("Mark school task incomplete"):tr("Mark school task complete")} aria-pressed={completed} className={`${styles.taskCheck} ${completed?styles.taskDone:""}`} disabled={busy} onClick={onClick}>{completed?"✓":""}</button>}
function EventRow({event,completed=false,busy=false,onToggle}:{event:SchoolEvent;completed?:boolean;busy?:boolean;onToggle?:()=>void}){
 const {t:tr,language,setLanguage}=useLanguage();return <article className={`${styles.event} ${completed?styles.completedEvent:""}`}>{onToggle?<TaskCheck completed={completed} busy={busy} onClick={onToggle}/>:<span className={styles.eventIcon} aria-hidden="true">▤</span>}<div><h3>{event.title}</h3>{event.category&&<p>{event.category}</p>}<time dateTime={event.startAt}>{dateLabel(event,language)}</time></div></article>}
export function MoodleCalendar({calendar}:{calendar:CalendarHook}){
 const {t:tr,language,setLanguage}=useLanguage();
 const {state,loading,busy,error,action,refresh}=calendar;
 const [url,setUrl]=useState("");
 const source=state.source;const label=source?.name||"Moodle";const events=upcoming(state.events),recent=state.events.filter(e=>e.date<today()).reverse().slice(0,8);
 return <section className={styles.panel}>
  <div className={styles.header}><div><span className={styles.kicker}>{tr("YOUR SCHOOL, IN ONE PLACE")}</span><h1>{tr(`${label} calendar`,`${label} takvimi`)}</h1><p>{source?source.university+" · "+tr("Course events and assignment dates, synced privately.","Ders etkinlikleri ve ödev tarihleri gizli şekilde eşitlenir."):tr("Connect your university Moodle calendar privately.")}</p></div><span className={`${styles.status} ${state.connected?styles.connected:""}`}>{state.connected?tr("Connected"):tr("Not connected")}</span></div>
  {(error||state.error)&&<div role="alert" className={styles.alert}>{tr(error||state.error||"")}</div>}
  {loading?<p role="status">{tr("Loading calendar.")}</p>:!state.connected?<div className={styles.connectBox}>
   <h2>{tr("Connect your Moodle calendar")}</h2><p>{tr("Only your personal calendar feed is connected; no university password is needed.")}</p>
   <ol><li>{tr("Open your university Moodle site:")} <a href="https://webonline.cankaya.edu.tr/" target="_blank" rel="noopener noreferrer">Çankaya WebOnline</a> {tr("or")} <a href="https://yulearn.yeditepe.edu.tr/" target="_blank" rel="noopener noreferrer">Yeditepe YULearn</a>.</li><li>{tr("Calendar → Export calendar → All events.")}</li><li>{tr("Select Recent and next 60 days, then Get calendar URL.")}</li><li>{tr("Paste your calendar link below. Do not post it anywhere public.")}</li></ol>
   <form onSubmit={async e=>{e.preventDefault();if(await action("connect",url.trim()))setUrl("");}}><label htmlFor="moodle-feed">{tr("Private calendar URL")}</label><input id="moodle-feed" type="password" autoComplete="off" spellCheck={false} required value={url} onChange={e=>setUrl(e.target.value)} placeholder={tr("Paste Get calendar URL here")}/><button className={styles.primary} type="submit" disabled={busy||!url.trim()}>{busy?tr("Connecting."):tr("Connect Moodle")}</button></form>
   <p className={styles.security}>{tr("Your link is encrypted on the server, scoped to your account, and never returned to the browser after connecting.")}</p>
   {error&&<button type="button" className={styles.secondary} onClick={()=>void refresh()}>{tr("Retry connection status")}</button>}
  </div>:<>
   <div className={styles.toolbar}><div><strong>{tr(`${events.length} upcoming ${events.length===1?"event":"events"}`,`${events.length} yaklaşan etkinlik`)}</strong><small>{state.lastSynced?`${tr("Last synced:","Son eşitleme:")} ${new Date(state.lastSynced).toLocaleString(language==="tr"?"tr-TR":"en-GB",{timeZone:"Europe/Istanbul"})}`:tr("Not yet synced")}</small></div><div className={styles.controls}><button className={styles.primary} disabled={busy} onClick={()=>void action("sync")}>{busy?tr("Syncing."):tr("Sync now")}</button><button className={styles.secondary} disabled={busy} onClick={()=>{if(confirm(tr("Disconnect Moodle? The encrypted calendar link and cached school events will be removed from your Bloomora account.","Moodle bağlantısı kesilsin mi? Şifreli takvim bağlantısı ve önbellekteki okul etkinlikleri Bloomora hesabından kaldırılacak.")))void action("disconnect");}}>{tr("Disconnect")}</button></div></div>
   <p className={styles.note}>{tr("Updates automatically every five minutes while Bloomora is open. Your checkmarks are personal Bloomora tasks only; submit assignments in your university Moodle.","Bloomora açıkken beş dakikada bir otomatik güncellenir. İşaretlemeler yalnızca kişisel Bloomora görevlerini etkiler; ödevlerini üniversitenin Moodle sisteminde teslim et.")}</p>
   <div className={styles.events}><h2>{tr("Upcoming")}</h2>{events.length?events.map(e=><EventRow key={e.id} event={e} completed={(state.completedIds??[]).includes(e.id)} busy={busy} onToggle={()=>void action("toggleTask",{eventId:e.id,completed:!(state.completedIds??[]).includes(e.id)})}/>):<div className={styles.empty}>{tr("No upcoming events in your calendar.")}</div>}</div>
   {recent.length>0&&<details className={styles.events}><summary>{tr(`Recent events (${recent.length})`,`Son etkinlikler (${recent.length})`)}</summary>{recent.map(e=><EventRow key={e.id} event={e}/>)}</details>}
   {source&&<a className={styles.webLink} href={source.website} target="_blank" rel="noopener noreferrer">{tr(`Open ${label} ↗`,`${label} sitesini aç ↗`)}</a>}
  </>}
 </section>
}
export const MoodlePreview=memo(function MoodlePreview({calendar,onOpen,onSelect,selected,active}:{calendar:CalendarHook;onOpen:()=>void;onSelect:(id:string)=>void;selected:string;active:boolean}){
 const {t:tr,language,setLanguage}=useLanguage();
 const {state,busy,action}=calendar;
 if(!state.connected)return null;
 const events=upcoming(state.events);
 const completed=new Set(state.completedIds??[]);
 return <section className={styles.preview}><button className={styles.previewHeader} onClick={onOpen}><span>{tr(`${state.source?.name||"Moodle"} tasks`,`${state.source?.name||"Moodle"} görevleri`)}</span><small>{events.filter(e=>completed.has(e.id)).length}/{events.length} {tr("done →","tamamlandı →")}</small></button>
 <div className={styles.previewList}>{events.map(e=><article key={e.id} className={`${styles.schoolTask} ${selected==="moodle:"+e.id?styles.schoolTaskSelected:""} ${completed.has(e.id)?styles.schoolTaskDone:""}`}><TaskCheck completed={completed.has(e.id)} busy={busy} onClick={()=>void action("toggleTask",{eventId:e.id,completed:!completed.has(e.id)})}/><button type="button" disabled={active} className={styles.schoolTaskLabel} onClick={()=>onSelect("moodle:"+e.id)}><span>{e.title}</span><small>{dateLabel(e,language)}</small></button></article>)}{events.length===0&&<p>{tr("No upcoming events")}</p>}</div>
 </section>
});
