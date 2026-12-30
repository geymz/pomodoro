"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {ShieldCheck,ShieldAlert,RefreshCw,ImageIcon,Film,Eye,EyeOff,Check,X,Lock} from "lucide-react";
import {useLanguage} from "@/components/LanguageProvider";
import s from "./RoomMediaReview.module.css";

type MediaItem={id:string;roomId:string;kind:"image"|"video";state:string;reason?:string;createdAt?:string|number;ownerName?:string};
type Queue={canReview:boolean;items:MediaItem[]};
type Decision={key:string;reason:string;blockUploads:boolean};
const hidden:Queue={canReview:false,items:[]};
function itemValid(v:unknown):v is MediaItem {
 if(!v||typeof v!=="object")return false;
 const i=v as MediaItem;
 return typeof i.id==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(i.id)&&typeof i.roomId==="string"&&/^room:[a-f0-9]{24}$/i.test(i.roomId)&&(i.kind==="image"||i.kind==="video")&&i.state==="pending"&&(i.reason===undefined||typeof i.reason==="string")&&(i.ownerName===undefined||typeof i.ownerName==="string");
}
const keyOf=(item:MediaItem)=>item.roomId+":"+item.id;
const previewUrl=(item:MediaItem)=>"/api/community/media/file?"+new URLSearchParams({roomId:item.roomId,id:item.id});
export default function RoomMediaReview(){
 const {language,t}=useLanguage();
 const [queue,setQueue]=useState<Queue>(hidden);
 const [refreshing,setRefreshing]=useState(false),[busy,setBusy]=useState<string|null>(null),[error,setError]=useState(""),[feedback,setFeedback]=useState("");
 const [revealed,setRevealed]=useState<Set<string>>(new Set());
 const [decision,setDecision]=useState<Decision|null>(null);
 const request=useRef(0);
 const refresh=useCallback(async(signal?:AbortSignal)=>{
  const version=++request.current;setRefreshing(true);setError("");
  try{
   const r=await fetch("/api/community/media/review",{cache:"no-store",signal});
   if(version!==request.current)return;
   if(r.status===401||r.status===403){setQueue(hidden);setRevealed(new Set());setDecision(null);return;}
   if(!r.ok){setError("Could not load the review queue.");return;}
   const data=await r.json();
   if(version!==request.current)return;
   if(data?.canReview!==true||!Array.isArray(data.items)){setQueue(hidden);setRevealed(new Set());setDecision(null);return;}
   const items=data.items.filter(itemValid);
   setQueue({canReview:true,items});
   const keys=new Set<string>(items.map(keyOf));setRevealed(prev=>new Set([...prev].filter(k=>keys.has(k))));
   setDecision(prev=>prev&&keys.has(prev.key)?prev:null);
  }catch{if(!signal?.aborted&&version===request.current)setError("Could not load the review queue.");}
  finally{if(version===request.current&&!signal?.aborted)setRefreshing(false);}
 },[]);
 useEffect(()=>{const c=new AbortController();void refresh(c.signal);return()=>{c.abort();++request.current;};},[refresh]);
 if(!queue.canReview)return null;
 const toggle=(key:string)=>setRevealed(prev=>{const n=new Set(prev);if(n.has(key))n.delete(key);else n.add(key);return n;});
 const date=(v:MediaItem["createdAt"])=>{if(v===undefined)return "";const d=new Date(v);return Number.isFinite(d.getTime())?d.toLocaleString(language==="tr"?"tr-TR":"en-GB",{dateStyle:"medium",timeStyle:"short"}):"";};
 async function resolve(item:MediaItem,kind:"approve"|"reject",detail?:Decision){
  if(busy||!queue.canReview)return;
  if(kind==="reject"&&(!detail||detail.key!==keyOf(item)||!detail.reason.trim()))return;
  setBusy(keyOf(item));setError("");setFeedback("");++request.current;
  try{
   const r=await fetch("/api/community/media/review",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({roomId:item.roomId,id:item.id,decision:kind,...(kind==="reject"?{reason:detail!.reason.trim(),blockUploads:detail!.blockUploads}:{})})});
   if(r.status===401||r.status===403){setQueue(hidden);setRevealed(new Set());setDecision(null);return;}
   if(!r.ok)throw Error("Could not save the review decision.");
   setQueue(prev=>({...prev,items:prev.items.filter(i=>keyOf(i)!==keyOf(item))}));
   setRevealed(prev=>{const next=new Set(prev);next.delete(keyOf(item));return next;});
   setDecision(null);setFeedback(kind==="approve"?t("Background approved.","Arka plan onaylandı."):detail?.blockUploads?t("Background rejected and future uploads restricted.","Arka plan reddedildi ve gelecekteki yüklemeler kısıtlandı."):t("Background rejected.","Arka plan reddedildi."));
   await refresh();
  }catch{setError("Could not save the review decision.");}
  finally{setBusy(null);}
 }
 return <section className={s.section} aria-labelledby="media-review-title">
  <header className={s.header}><div className={s.icon}><ShieldCheck size={24}/></div><div><span className={s.kicker}>{t("MODERATOR TOOLS","MODERATÖR ARAÇLARI")}</span><h2 id="media-review-title">{t("Room media review","Oda medya incelemesi")}</h2><p>{t("Review uploaded images and videos before they appear in study rooms.","Yüklenen görsel ve videoları çalışma odalarında gösterilmeden önce incele.")}</p></div><button className={s.refresh} onClick={()=>void refresh()} disabled={refreshing||!!busy} aria-label={t("Refresh review queue","İnceleme sırasını yenile")}><RefreshCw size={18}/></button></header>
  <div className={s.rules}><ShieldAlert size={21}/><div><strong>{t("Keep Bloomora a safe study space","Bloomora'yı güvenli bir çalışma alanı olarak koru")}</strong><p>{t("Approve only appropriate study backgrounds. Reject explicit sexual content, graphic violence, harassment, hate, or private personal information. Automated flags can make mistakes; unconfigured screening or uncertain media should remain pending for human review.","Yalnızca uygun çalışma arka planlarını onayla. Açık cinsel içerik, ağır şiddet, taciz, nefret veya özel kişisel bilgi içeren medyayı reddet. Otomatik işaretlemeler hatalı olabilir; sistem yapılandırılmamışsa veya emin değilsen insan incelemesi için beklemede bırak.")}</p><p>{t("Restrict future uploads only after a deliberate moderator decision; rejection alone does not restrict the account.","Gelecekteki yüklemeleri yalnızca bilinçli bir moderatör kararıyla kısıtla; tek başına reddetmek hesabı kısıtlamaz.")}</p></div></div>
  <div className={s.listHeading}><strong>{t("Pending backgrounds","Bekleyen arka planlar")}</strong><span className={s.count}>{queue.items.length}</span></div>
  {error&&<p role="alert" className={s.error}>{t(error,error==="Could not load the review queue."?"İnceleme sırası yüklenemedi.":"İnceleme kararı kaydedilemedi.")}</p>}
  {feedback&&<p role="status" className={s.feedback}><Check size={16}/>{feedback}</p>}
  {queue.items.length===0?<div className={s.empty}><ShieldCheck size={30}/><strong>{t("No backgrounds awaiting review","İnceleme bekleyen arka plan yok")}</strong><span>{t("New submissions will appear here.","Yeni yüklemeler burada görünecek.")}</span></div>:<div className={s.grid}>{queue.items.map(item=>{
    const key=keyOf(item),open=revealed.has(key),reject=decision?.key===key;
    return <article className={s.card} key={key}><div className={s.itemHead}><span className={s.type}>{item.kind==="video"?<Film size={15}/>:<ImageIcon size={15}/>} {item.kind==="video"?t("Video","Video"):t("Image","Görsel")}</span><span className={s.pending}>{t("Pending","Beklemede")}</span></div>
     <div className={s.preview}>{open?(item.kind==="image"?<img src={previewUrl(item)} alt={t("Submitted background under review","İncelenen arka plan")} referrerPolicy="same-origin"/>:<video src={previewUrl(item)} controls muted playsInline preload="metadata" controlsList="nodownload noremoteplayback" disablePictureInPicture onVolumeChange={e=>{if(!e.currentTarget.muted)e.currentTarget.muted=true;}} aria-label={t("Submitted video background (muted)","İncelenen video arka planı (sessiz)")}/>):<div className={s.cover}><Lock size={27}/><strong>{t("Media hidden until preview","Medya önizlemeye kadar gizli")}</strong><small>{t("Review content at your discretion.","İçeriği kendi takdirinle incele.")}</small></div>}</div>
     <div className={s.detail}><div><strong>{item.ownerName||t("Room member","Oda üyesi")}</strong>{date(item.createdAt)&&<time>{date(item.createdAt)}</time>}</div><button className={s.previewButton} onClick={()=>toggle(key)}>{open?<EyeOff size={15}/>:<Eye size={15}/>} {open?t("Hide preview","Önizlemeyi gizle"):t("Reveal preview","Önizlemeyi göster")}</button></div>
     {item.reason&&<p className={s.flag}><strong>{t("Screening note","Tarama notu")}</strong>{item.reason}</p>}
     {reject?<form className={s.rejectForm} onSubmit={e=>{e.preventDefault();void resolve(item,"reject",decision!);}}>
       <label>{t("Reason for rejection","Ret gerekçesi")}<textarea required maxLength={300} rows={3} placeholder={t("Explain the reason briefly…","Gerekçeyi kısaca açıkla…")} value={decision!.reason} onChange={e=>setDecision(d=>d?{...d,reason:e.target.value}:null)}/></label>
       <label className={s.check}><input type="checkbox" checked={decision!.blockUploads} onChange={e=>setDecision(d=>d?{...d,blockUploads:e.target.checked}:null)}/><span>{t("Also restrict this member's future room media uploads","Bu üyenin gelecekteki oda medya yüklemelerini de kısıtla")}<small>{t("This only restricts uploads, not the whole account.","Bu işlem tüm hesabı değil, yalnızca yüklemeleri kısıtlar.")}</small></span></label>
       {decision!.blockUploads&&<p className={s.warning} role="status">{t("Confirming will both reject this media and restrict future uploads.","Onaylarsan bu medya reddedilir ve gelecekteki yüklemeler kısıtlanır.")}</p>}
       <div className={s.actions}><button type="button" className={s.cancel} disabled={!!busy} onClick={()=>setDecision(null)}>{t("Cancel","İptal")}</button><button type="submit" className={s.reject} disabled={!!busy||!decision!.reason.trim()}><X size={16}/>{decision!.blockUploads?t("Reject & restrict uploads","Reddet ve yüklemeyi kısıtla"):t("Confirm rejection","Reddi onayla")}</button></div>
      </form>:<div className={s.actions}><button className={s.rejectOutline} disabled={!!busy||refreshing} onClick={()=>setDecision({key,reason:"",blockUploads:false})}><X size={16}/>{t("Reject","Reddet")}</button><button className={s.approve} disabled={!!busy||refreshing||!open} title={!open?t("Reveal the media before approving","Onaylamadan önce medyayı göster"):undefined} onClick={()=>void resolve(item,"approve")}><Check size={16}/>{t("Approve","Onayla")}</button></div>}
    </article>;
  })}</div>}
 </section>;
}