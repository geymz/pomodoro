"use client";
import {useLanguage,themeLabel,plantLabel} from "@/components/LanguageProvider";
import {useEffect,useRef} from "react";
import type {CSSProperties} from "react";
import LivingPlant from "@/components/LivingPlant";
import styles from "./RewardCelebration.module.css";
import {getTheme,themeRequirement} from "@/lib/study";
export type RewardUnlock={themeId:string;level:number};
const bursts=[[-124,-112,-22],[-88,-142,45],[-41,-162,-18],[3,-167,31],[56,-154,-38],[114,-116,26],[147,-62,45],[141,15,-15],[111,73,34],[-109,76,-36],[-151,10,39],[-147,-51,-21]] as const;
export default function RewardCelebration({reward,onExplore,onClose}:{reward:RewardUnlock;onExplore:()=>void;onClose:()=>void}){
 const {t:tr,language,setLanguage}=useLanguage();
 const t=getTheme(reward.themeId);const button=useRef<HTMLButtonElement>(null);const panel=useRef<HTMLDivElement>(null);
 useEffect(()=>{const previous=document.activeElement as HTMLElement|null;const oldOverflow=document.body.style.overflow;document.body.style.overflow="hidden";button.current?.focus();const onKey=(e:KeyboardEvent)=>{if(e.key==="Escape")onClose();if(e.key==="Tab"){const els=panel.current?.querySelectorAll<HTMLButtonElement>("button");if(!els?.length)return;const first=els[0],last=els[els.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}};document.addEventListener("keydown",onKey);return()=>{document.removeEventListener("keydown",onKey);document.body.style.overflow=oldOverflow;previous?.focus();};},[onClose]);
 return <div className={styles.backdrop} style={{position:"fixed",inset:0,zIndex:120,display:"grid",placeItems:"center",padding:"18px",background:"rgba(25,29,35,.58)"}}><div ref={panel} className={styles.card} role="dialog" aria-modal="true" aria-labelledby="level-celebration-title" style={{position:"relative",width:"min(100%, 520px)",maxHeight:"calc(100dvh - 36px)",overflow:"auto",display:"flex",flexDirection:"column",alignItems:"center",textAlign:"center",borderRadius:32,background:`linear-gradient(150deg,#fffdfa,${t.colors[1]},${t.colors[2]})`,color:"#263a32", "--celebration-ink":t.ink,"--celebration-accent":t.accent,"--celebration-soft":t.colors[1],"--celebration-bg":t.colors[2]} as CSSProperties}>
   <button className={styles.close} style={{position:"absolute",right:14,top:14,width:46,height:46,borderRadius:"50%",display:"grid",placeItems:"center",background:"#fff",color:"#294238",zIndex:4}} aria-label={tr("Close celebration")} onClick={onClose}><svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" fill="none"/></svg></button>
   <div className={styles.ribbon}><span>✦</span> {tr(`LEVEL ${reward.level} UNLOCKED`,`SEVİYE ${reward.level} AÇILDI`)} <span>✦</span></div>
   <div className={styles.art}><div className={styles.halo}/><div className={styles.orbit}/>{bursts.map(([x,y,r],i)=><i aria-hidden="true" key={i} className={`${styles.particle} cp-${i%3}`} style={{"--burst-x":`${x}px`,"--burst-y":`${y}px`,"--burst-rotate":`${r}deg`,"--burst-delay":`${i*.025}s`} as CSSProperties}/>)}<LivingPlant theme={reward.themeId} progress={1}/></div>
   <h2 id="level-celebration-title" className={styles.title}>{tr("A new world blooms!")}</h2><p className={styles.world}>{themeLabel(t.name,language)}</p><p className={styles.description}>{tr("You earned","Kazandın:")} <strong>{themeRequirement(reward.themeId)} XP</strong>. {tr(`Your focus has unlocked a new world and its magical ${t.plant.toLowerCase()}.`,`Odaklanarak yeni bir dünya ve büyülü ${plantLabel(t.plant,language).toLocaleLowerCase("tr-TR")} bitkisini açtın.`)}</p>
   <button className={styles.primary} ref={button} onClick={onExplore}>{tr("Explore new world")} <span aria-hidden="true">→</span></button><button className={styles.secondary} onClick={onClose}>{tr("Keep focusing")}</button>
 </div></div>
}
