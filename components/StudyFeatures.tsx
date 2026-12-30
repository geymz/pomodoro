"use client";
import {useLanguage,themeLabel,plantLabel} from "@/components/LanguageProvider";
import { useState, useEffect, useCallback, useRef } from "react";
import type { CSSProperties } from "react";
import LivingPlant from "@/components/LivingPlant";
import DeleteAccount from "@/components/DeleteAccount";
import RoomMediaReview from "@/components/RoomMediaReview";
import gardenReadability from "./GardenReadability.module.css";
import type { RewardUnlock } from "@/components/RewardCelebration";
import { themes, getTheme, initialStudy, dayKey, newId, sessionSeconds, isBloom, themeRequirement, themeIsUnlocked, rewardLevel, rewardProgress, type Study, type Room, type Card } from "@/lib/study";

export const useStudy = (initialTheme=initialStudy.theme) => {
  const [study,setStudy]=useState<Study>(()=>({...initialStudy,theme:initialTheme}));
  const [ready,setReady]=useState(false);
  const [error,setError]=useState("");
  const [pending,setPending]=useState(0);
  const [unlock,setUnlock]=useState<RewardUnlock|null>(null);
  const unlockRef=useRef<RewardUnlock|null>(null);const seenLocal=useRef(1);
  const chain=useRef<Promise<unknown>>(Promise.resolve());
  const apply=useCallback((data:Study)=>{
    const level=rewardLevel(data.rewards?.xp??0);
    const viewed=Math.max(seenLocal.current,data.rewards?.celebratedLevel??1);
    if(level>viewed&&unlockRef.current?.level!==level){
      const reward={themeId:themes[level-1].id,level};unlockRef.current=reward;setUnlock(reward);
    }
    setStudy(data);
  },[]);
  useEffect(()=>{ let live=true; fetch("/api/study",{cache:"no-store"}).then(r=>{if(!r.ok)throw Error();return r.json();}).then(s=>{if(live){apply(s);setReady(true);}}).catch(()=>{if(live)setError("Study data could not load. Refresh to retry.");}); return()=>{live=false;}; },[apply]);
  const save=useCallback((action: Record<string,unknown>)=>{
    setPending(n=>n+1);setError("");
    const call=chain.current.then(async()=>{const r=await fetch("/api/study",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(action)});const data=await r.json();if(!r.ok)throw Error(data.message||"Save failed");apply(data);return true;}).catch(e=>{setError(e instanceof Error?e.message:"Save failed");return false;}).finally(()=>setPending(n=>n-1));
    chain.current=call;return call;
  },[apply]);
  const refresh=useCallback(()=>{
    const call=chain.current.then(async()=>{const r=await fetch("/api/study",{cache:"no-store"});if(!r.ok)throw Error();apply(await r.json());setReady(true);return true;}).catch(()=>false);
    chain.current=call;return call;
  },[apply]);
  const clearUnlock=useCallback(()=>{
    const level=unlockRef.current?.level;
    if(level){seenLocal.current=Math.max(seenLocal.current,level);unlockRef.current=null;setUnlock(null);void save({action:"rewardSeen",level});}
  },[save]);
  const replayUnlock=useCallback(()=>{
    const level=rewardLevel(study.rewards?.xp??0);if(level<=1)return;
    const reward={themeId:themes[level-1].id,level};unlockRef.current=reward;setUnlock(reward);
  },[study.rewards?.xp]);
  return {study,ready,error,pending,save,refresh,unlock,clearUnlock,replayUnlock};
};

type Save = (action:Record<string,unknown>)=>Promise<boolean>;
export function themeStyle(id:string): CSSProperties {
 const t=getTheme(id);
 return {"--color-primary":t.ink,"--color-secondary":t.muted,"--color-primary-container":t.accent,"--color-secondary-container":t.colors[1],"--study-accent":t.accent,backgroundImage:`linear-gradient(135deg, ${t.colors.join(", ")})`} as CSSProperties;
}
export function Plant({theme,progress=1,size="large"}:{theme:string;progress?:number;size?:"large"|"small"}) {
 const {t:tr,language,setLanguage}=useLanguage();
 const t=getTheme(theme); const value=Math.max(0,Math.min(1,progress));
 return <div className={`study-plant ${size==="small"?"study-plant-small":""}`} style={{"--plant-scale": .35+.65*value,"--plant-accent":t.accent} as CSSProperties}><div className="study-plant-orbit"/><span className="study-plant-emoji" role="img" aria-label={plantLabel(t.plant,language)}>{value<.18?"🌱":value<.48?"🌿":t.icon}</span><div className="study-plant-pot">✦</div></div>;
}
const Panel=({title,subtitle,children}:{title:string;subtitle?:string;children:React.ReactNode})=><section className="glass-panel rounded-[2rem] p-6 md:p-8 study-section"><h2 className="text-2xl font-bold text-primary">{title}</h2>{subtitle&&<p className="study-muted mt-1 mb-5">{subtitle}</p>}{children}</section>;
const Input=({value,onChange,placeholder,required=false}:{value:string;onChange:(s:string)=>void;placeholder:string;required?:boolean})=><input className="study-input" value={value} onChange={e=>onChange(e.target.value)} placeholder={placeholder} required={required}/>;
const Button=({children,onClick,disabled=false,type="button"}:{children:React.ReactNode;onClick?:()=>void;disabled?:boolean;type?:"button"|"submit"})=><button className="study-button" type={type} disabled={disabled} onClick={onClick}>{children}</button>;
export function RewardMeter({xp}:{xp:number}){
 const {t:tr,language,setLanguage}=useLanguage();
 const progress=rewardProgress(xp);
 return <div className="reward-meter"><div className="reward-meter-top"><strong>{progress.nextTheme?`${tr("Next")}: ${themeLabel(progress.nextTheme.name,language)}`:tr("All worlds unlocked")}</strong><span>{progress.nextTheme?tr(`${progress.remaining} XP to go`,`${progress.remaining} XP kaldı`):tr("Complete!")}</span></div><div className="reward-meter-track" role="progressbar" aria-label={tr("Progress to next theme")} aria-valuenow={Math.round(progress.percent)} aria-valuemin={0} aria-valuemax={100}><span style={{width:`${progress.percent}%`}}/></div></div>
}
function LockGlyph(){return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="3" stroke="currentColor" strokeWidth="2"/><path d="M8 10V7a4 4 0 018 0v3" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg>}
export function DurationPreferences({study,ready,timerInProgress,onSaveDurations,compact=false}:{study:Study;ready:boolean;timerInProgress:boolean;onSaveDurations:(durations:Study["durations"],dailyGoal:number)=>Promise<boolean>;compact?:boolean}){
 const {t:tr,language,setLanguage}=useLanguage();
 const [focus,setFocus]=useState(String(study.durations.focus));const [short,setShort]=useState(String(study.durations.short));const [long,setLong]=useState(String(study.durations.long));const [dailyGoal,setDailyGoal]=useState(String(study.dailyGoal??120));
 const [status,setStatus]=useState<"idle"|"saving"|"saved"|"error">("idle");
 const dirty=Number(focus)!==study.durations.focus||Number(short)!==study.durations.short||Number(long)!==study.durations.long||Number(dailyGoal)!==(study.dailyGoal??120);
 return <div className={compact?"quick-duration-form":""}>
  <form className="study-settings-form" onSubmit={async e=>{e.preventDefault();setStatus("saving");const saved=await onSaveDurations({focus:Number(focus),short:Number(short),long:Number(long)},Number(dailyGoal));setStatus(saved?"saved":"error");}}>
   {!compact&&<h3 className="font-bold text-primary">{tr("Focus preferences")}</h3>}
   <div className="study-settings-grid">{[["Focus",focus,setFocus,180],["Short break",short,setShort,60],["Long break",long,setLong,60],["Daily goal",dailyGoal,setDailyGoal,720]].map(([label,value,setter,max])=><label key={String(label)} className="study-muted">{tr(String(label))} ({tr("min","dk")})<input aria-label={tr(String(label))+" "+tr("minutes","dakika")} required type="number" min="1" max={Number(max)} className="study-input mt-1" value={String(value)} onChange={e=>{(setter as (v:string)=>void)(e.target.value);setStatus("idle");}}/></label>)}</div>
   <Button type="submit" disabled={!ready||status==="saving"}>{status==="saving"?tr("Saving…"):status==="saved"&&!dirty?tr("✓ Saved preferences"):tr("Save preferences")}</Button>
   {status==="saved"&&!dirty&&<p role="status" className="settings-feedback">{tr("✓ Your new durations are saved and ready to use.")}</p>}
   {status==="error"&&<p role="alert" className="settings-feedback settings-error">{tr("Could not save preferences. Please try again.")}</p>}
  </form>
  {timerInProgress&&<div className="settings-timer-note"><div><strong>{tr("A session is in progress")}</strong><p>{tr("Changing its duration saves the time already focused and resets the timer to the new duration.")}</p></div></div>}
 </div>;
}
export function SettingsPanel({study,save,ready,onClose,onSaveDurations,timerInProgress}:{study:Study;save:Save;ready:boolean;onClose:()=>void;onSaveDurations:(durations:Study["durations"],dailyGoal:number)=>Promise<boolean>;timerInProgress:boolean}){
 const {t:tr,language,setLanguage}=useLanguage();
 const xp=study.rewards?.xp??0;const level=rewardLevel(xp);
 return <div className="settings-shell"><button type="button" className="settings-close" aria-label={tr("Close settings")} title={tr("Return to previous page")} onClick={onClose}><svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"/></svg></button>
 <Panel title={tr("Choose your world")} subtitle={tr("A new plant and world unlock as your focus grows.")}>
  <div className="settings-account-link"><a href="#account-settings">{tr("Account & privacy")} <span aria-hidden="true">↓</span></a></div>
  <div className="reward-settings-banner"><div className="reward-level-badge"><span>{tr("LEVEL")}</span><strong>{level}</strong></div><div className="reward-settings-info"><div className="reward-info-heading"><strong>{tr(`${xp} XP earned`,`${xp} XP kazanıldı`)}</strong><span>{tr(`${level} of ${themes.length} worlds`,`${themes.length} dünyadan ${level} tanesi`)}</span></div><RewardMeter xp={xp}/><small>{tr("1 XP per focus minute • +5 XP per completed task (up to 4 a day)")}</small></div></div>
  <div className="study-theme-grid">{themes.map((t,i)=>{const locked=!themeIsUnlocked(t.id,xp),need=themeRequirement(t.id);return <button key={t.id} disabled={!ready||locked} aria-label={locked?tr(`${t.name}, locked at ${need} XP`,`${themeLabel(t.name,language)}, ${need} XP ile açılır`):tr(`${t.name}, unlocked`,`${themeLabel(t.name,language)}, açık`)} onClick={()=>void save({action:"settings",theme:t.id})} className={`study-theme-card reward-theme-card ${study.theme===t.id?"study-selected":""} ${locked?"reward-theme-locked":""}`} style={{background:`linear-gradient(135deg,${t.colors.join(",")})`,color:t.ink}}>
     <span className="reward-card-level">{tr("LVL")} {i+1}</span>{locked&&<span className="reward-lock"><LockGlyph/></span>}
     <LivingPlant theme={t.id} size="small" compact/><strong>{themeLabel(t.name,language)}</strong><small>{locked?tr(`${need} XP to unlock`,`${need} XP ile açılır`):plantLabel(t.plant,language)}</small><span className={`reward-card-status ${locked?"":"reward-open"}`}>{locked?(i===level?tr("Next world"):tr("Locked")):study.theme===t.id?tr("✓ Selected"):tr("Unlocked")}</span>
   </button>})}</div>
  <DurationPreferences study={study} ready={ready} timerInProgress={timerInProgress} onSaveDurations={onSaveDurations}/>
 </Panel><DeleteAccount/><RoomMediaReview/></div>
}

export function Garden({study,onStart,onThemes}:{study:Study;onStart:()=>void;onThemes:()=>void}){
 const {t:tr,language,setLanguage}=useLanguage();
 const xp=study.rewards?.xp??0;const reward=rewardProgress(xp);const selected=getTheme(study.theme);
 const blooms=study.sessions.filter(isBloom);const minutes=Math.floor((study.rewards?.focusSeconds??study.sessions.reduce((n,s)=>n+sessionSeconds(s),0))/60);
 return <section className={`garden-page reward-garden ${gardenReadability.garden}`}>
  <div className="garden-heading"><div><span className="eyebrow">{tr("YOUR LITTLE WORLD")}</span><h1>{tr("The blooming garden")}</h1><p>{tr("Every moment of focus brings your world to life.")}</p></div><button className="garden-start" onClick={onStart}>{tr("Start focusing")}</button></div>
  <div className="reward-garden-hero">
   <div className="reward-garden-scene"><div className="reward-scene-glow"/><div className="reward-scene-orbit"/><span className="reward-scene-star s1">✧</span><span className="reward-scene-star s2">✦</span><span className="reward-scene-star s3">✧</span><span className="reward-scene-star s4">✦</span><LivingPlant theme={selected.id} progress={1}/><div className="reward-plant-caption"><span>{themeLabel(selected.name,language)}</span><strong>{plantLabel(selected.plant,language)}</strong></div></div>
   <div className="reward-garden-info"><span className="eyebrow">{tr("YOUR PROGRESS")}</span><h2>{tr("Level")} {reward.level}</h2><p>{reward.nextTheme?tr("A new world is waiting for you."):tr("Every world is yours to explore.")}</p><div className="reward-xp-number">{xp}<span> {tr("XP earned","XP kazanıldı")}</span></div><RewardMeter xp={xp}/><div className="reward-mini-stats"><div><strong>{Math.floor(minutes/60)}{tr("h","sa")} {minutes%60}{tr("m","dk")}</strong><span>{tr("Total focused")}</span></div><div><strong>{blooms.length}</strong><span>{tr("Blooms earned")}</span></div><div><strong>{reward.level}/{themes.length}</strong><span>{tr("Worlds unlocked")}</span></div></div><button className="study-button" onClick={onThemes}>{tr("Explore your worlds")}</button></div>
  </div>
 </section>
}

export function Rooms({study,save,selected,onSelect,ready}:{study:Study;save:Save;selected:string;onSelect:(id:string)=>void;ready:boolean}){
 const {t:tr,language,setLanguage}=useLanguage();
 const [name,setName]=useState("");const [draft,setDraft]=useState<Room|null>(null);const [task,setTask]=useState("");
 const room=draft||study.rooms.find(r=>r.id===selected)||null;
 const select=(id:string)=>{onSelect(id);setDraft(null);};
 return <Panel title={tr("Study Rooms")} subtitle={tr("Keep each subject's tasks, notes and focus sessions in its own space.")}><form className="study-inline" onSubmit={async e=>{e.preventDefault();if(!name.trim())return;const r={id:newId(),name:name.trim(),notes:"",tasks:[]};if(await save({action:"room",room:r})){setName("");select(r.id);}}}><Input value={name} onChange={setName} placeholder={tr("e.g. Calculus")} required/><Button type="submit" disabled={!ready}>{tr("+ New room")}</Button></form><div className="study-room-layout"><aside className="study-room-list"><button className="study-card" onClick={()=>select("")}>{tr("General focus")}</button>{study.rooms.map(r=><button key={r.id} className={`study-card text-left ${selected===r.id?"study-selected":""}`} onClick={()=>select(r.id)}><strong>{r.name}</strong><p>{Math.floor(study.sessions.filter(s=>s.roomId===r.id).reduce((n,s)=>n+sessionSeconds(s),0)/60)} {tr("min focused","dk odak")}</p></button>)}</aside>{room&&<article className="study-card space-y-3"><div className="study-inline justify-between"><h3 className="font-bold text-xl text-primary">{room.name}</h3><Button onClick={()=>{if(confirm(tr("Delete this room? Past sessions and cards are kept.")))void save({action:"deleteRoom",id:room.id}).then(ok=>{if(ok)select("");});}}>{tr("Delete")}</Button></div><p className="study-muted">{tr("Room selected for your next focus session.")}</p><textarea className="study-input min-h-40" value={room.notes} onChange={e=>setDraft({...room,notes:e.target.value})} placeholder={tr("Subject notes...")}/><form className="study-inline" onSubmit={e=>{e.preventDefault();if(!task.trim())return;setDraft({...room,tasks:[...room.tasks,{id:newId(),text:task.trim(),done:false}]});setTask("");}}><Input value={task} onChange={setTask} placeholder={tr("Add a room task")}/><Button type="submit">{tr("Add")}</Button></form>{room.tasks.map(t=><div key={t.id} className="study-inline"><label className="flex-1"><input type="checkbox" checked={t.done} onChange={()=>setDraft({...room,tasks:room.tasks.map(x=>x.id===t.id?{...x,done:!x.done}:x)})}/> <span className={t.done?"line-through":""}>{t.text}</span></label><button onClick={()=>setDraft({...room,tasks:room.tasks.filter(x=>x.id!==t.id)})} aria-label={tr("Delete task")}>×</button></div>)}<Button disabled={!draft||!ready} onClick={()=>void save({action:"room",room}).then(ok=>{if(ok)setDraft(null);})}>{tr("Save room")}</Button></article>}</div></Panel>
}
export function Flashcards({study,save,ready}:{study:Study;save:Save;ready:boolean}){
 const {t:tr,language,setLanguage}=useLanguage();
 const [question,setQuestion]=useState("");const [answer,setAnswer]=useState("");const [roomId,setRoomId]=useState("");const [filter,setFilter]=useState("all");const [reveal,setReveal]=useState(false);
 const [now,setNow]=useState(()=>Date.now()); useEffect(()=>{const id=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(id);},[]); const due=study.cards.filter(c=> (filter==="all"||c.roomId===filter)&&Date.parse(c.due)<=now);
 const card=due[0];
 const review=(easy:boolean)=>{if(!card)return;const level=easy?Math.min(card.level+1,5):0;const days=easy?[0,1,3,7,14,30][level]:0;const date=new Date(Date.now()+(easy?days*86400000:10*60000));void save({action:"card",card:{...card,level,due:date.toISOString()}}).then(ok=>{if(ok)setReveal(false);});};
 return <Panel title={tr("Flashcards")} subtitle={tr("Build your own deck. Review due cards and let spaced repetition schedule the next practice.")}><form className="study-card space-y-3" onSubmit={async e=>{e.preventDefault();if(!question.trim()||!answer.trim())return;const c:Card={id:newId(),question,answer,roomId,level:0,due:new Date().toISOString()};if(await save({action:"card",card:c})){setQuestion("");setAnswer("");setReveal(false);}}}><Input value={question} onChange={setQuestion} placeholder={tr("Question")} required/><textarea className="study-input" value={answer} onChange={e=>setAnswer(e.target.value)} placeholder={tr("Answer")} required/><select className="study-input" value={roomId} onChange={e=>setRoomId(e.target.value)}><option value="">{tr("General deck")}</option>{study.rooms.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select><Button type="submit" disabled={!ready}>{tr("Create card")}</Button></form><div className="study-inline my-5"><strong>{tr(`${due.length} due · ${study.cards.length} total`,`${due.length} tekrar · ${study.cards.length} toplam`)}</strong><select className="study-input" value={filter} onChange={e=>{setFilter(e.target.value);setReveal(false);}}><option value="all">{tr("All decks")}</option><option value="">{tr("General")}</option>{study.rooms.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></div>{card?<div className="study-review study-card"><small>{tr("REVIEW CARD")}</small><h3>{card.question}</h3>{reveal?<><p className="whitespace-pre-wrap">{card.answer}</p><div className="study-inline"><Button onClick={()=>review(false)}>{tr("Again · 10 min")}</Button><Button onClick={()=>review(true)}>{tr("Got it")}</Button></div></>:<Button onClick={()=>setReveal(true)}>{tr("Reveal answer")}</Button>}</div>:<div className="study-empty">{tr("No cards due in this deck. Add a card or come back later.")}</div>}<h3 className="font-bold mt-6">{tr("Your cards")}</h3><div className="study-garden-grid">{study.cards.map(c=><div key={c.id} className="study-card"><strong>{c.question}</strong><p className="study-muted">{tr("Next")}: {new Date(c.due).toLocaleDateString(language==="tr"?"tr-TR":"en-GB")}</p><button onClick={()=>{if(confirm(tr("Delete this flashcard?")))void save({action:"deleteCard",id:c.id});}} className="study-muted">{tr("Delete")}</button></div>)}</div></Panel>
}
export function Stats({study}:{study:Study}){
 const {t:tr,language,setLanguage}=useLanguage();
 const today=dayKey();const minutes=Math.floor(study.sessions.filter(s=>s.date===today).reduce((n,s)=>n+sessionSeconds(s),0)/60);
 const week=Array.from({length:7},(_,i)=>{const d=new Date();d.setDate(d.getDate()-6+i);return {label:d.toLocaleDateString(language==="tr"?"tr-TR":"en-GB",{weekday:"short"}),key:dayKey(d),value:Math.floor(study.sessions.filter(s=>s.date===dayKey(d)).reduce((n,s)=>n+sessionSeconds(s),0)/60)};});
 const target=study.dailyGoal??120;
 const keys=new Set(study.sessions.map(s=>s.date));let streak=0;const d=new Date();if(!keys.has(dayKey(d)))d.setDate(d.getDate()-1);while(keys.has(dayKey(d))){streak++;d.setDate(d.getDate()-1);}
 const total=Math.floor(study.sessions.reduce((n,s)=>n+sessionSeconds(s),0)/60);
 return <Panel title={tr("Study Journey")} subtitle={tr("Small steps, beautiful progress. See how your focus adds up.")}><div className="study-summary"><div><strong>{minutes}/{target} {tr("m","dk")}</strong><span>{tr("Today's goal")}</span></div><div><strong>{streak} {tr("days","gün")}</strong><span>{tr("Current streak")}</span></div><div><strong>{total} {tr("m","dk")}</strong><span>{tr("All-time focus")}</span></div></div><div className="study-card mt-5"><div className="journey-chart-heading"><h3 className="font-bold">{tr("Last seven days")}</h3><span>{tr("Daily target:","Günlük hedef:")} {target} {tr("min","dk")}</span></div><div className="study-chart">{week.map(day=><div className="study-chart-column" key={day.key}><strong>{day.value} {tr("m","dk")}{day.value>=target&&<span aria-label={tr("Goal reached")} className="journey-goal-check"> ✓</span>}</strong><div className="study-chart-track"><div className="study-chart-bar" style={{height:`${Math.min(100,day.value/target*100)}%`}}/></div><small>{day.label}</small></div>)}</div></div><h3 className="font-bold mt-6 mb-3">{tr("Milestones")}</h3><div className="study-garden-grid">{[{label:"First bloom",icon:"🌱",ok:study.sessions.filter(isBloom).length>=1},{label:"Focus keeper",icon:"🌸",ok:study.sessions.filter(isBloom).length>=10},{label:"Three-day streak",icon:"🔥",ok:streak>=3},{label:"Ten focused hours",icon:"🏆",ok:total>=600}].map(b=><div key={b.label} className={`study-card text-center ${b.ok?"":"opacity-50"}`}><span className="text-3xl">{b.icon}</span><p>{tr(b.label)}</p><small>{b.ok?tr("Unlocked"):tr("Locked")}</small></div>)}</div></Panel>
}
