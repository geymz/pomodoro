"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {MessageCircle,Send,Users,ChevronLeft,Lock,Flower2,LogOut,RefreshCw,Search,Check,CheckCheck} from "lucide-react";
import {useLanguage} from "@/components/LanguageProvider";
import s from "./CommunityChat.module.css";
type Mode="inbox"|"room"|"general";
type Person={id:string;name:string;avatar:string};
type Last={text:string;at:number;mine:boolean};
type Thread=Person&{last:Last|null;unread:number;latestIncomingId?:string|null};
type Receipt="sent"|"delivered"|"read";
type Message={id:string;mine:boolean;name:string;avatar:string;text:string;at:number;status?:Receipt};
type ChatState={mode:Mode;available:boolean;threads?:Thread[];peer?:Person|null;name?:string;messages:Message[]};
const errors:Record<string,string>={
 "Enable your community profile first.":"Önce topluluk profilini etkinleştir.",
 "Join this room to use its chat.":"Sohbeti kullanmak için bu odaya katıl.",
 "Invalid chat.":"Geçersiz sohbet.",
 "Invalid request.":"Geçersiz istek.",
 "Invalid origin.":"Geçersiz istek kaynağı.",
 "Chat could not load.":"Sohbet yüklenemedi.",
 "Message could not be sent.":"Mesaj gönderilemedi.",
 "Write a message of 1–500 characters.":"1–500 karakter uzunluğunda bir mesaj yaz.",
 "Only friends who enable private chat can message.":"Yalnızca özel sohbeti etkinleştirmiş arkadaşlar mesajlaşabilir.",
 "Join the general study chat first.":"Önce genel çalışma sohbetine katıl.",
 "Please wait two seconds before sending another message.":"Yeni mesaj göndermeden önce iki saniye bekle."
};
export default function CommunityChat({mode,roomId,initialFriend}:{mode:Mode;roomId?:string;initialFriend?:string|null}){
 const {language,t}=useLanguage();
 const [peer,setPeer]=useState<string|null>(initialFriend??null);
 const [loaded,setLoaded]=useState<{key:string;value:ChatState}|null>(null);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[draft,setDraft]=useState(""),[search,setSearch]=useState(""),[error,setError]=useState("");
 const key=mode+":"+(mode==="inbox"?peer??"":mode==="room"?roomId??"":"");
 const activeKey=useRef(key);activeKey.current=key;
 const requestSeq=useRef(0),sending=useRef(false),scroll=useRef<HTMLDivElement>(null),previousLast=useRef("");
 const deliveryInFlight=useRef(new Set<string>()),deliverySucceeded=useRef(new Map<string,string>());
 const readInFlight=useRef(new Set<string>()),readSucceeded=useRef(new Map<string,string>());
 useEffect(()=>{if(initialFriend)setPeer(initialFriend);},[initialFriend]);
 const current=loaded?.key===key?loaded.value:null;
 const messages=current?.messages??[];
 const refresh=useCallback(async(signal?:AbortSignal)=>{
  if(sending.current)return;
  const seq=++requestSeq.current;
  const query=new URLSearchParams({mode,...(mode==="inbox"&&peer?{peer}:{}),...(mode==="room"&&roomId?{roomId}:{})});
  try{const res=await fetch("/api/community/chat?"+query,{cache:"no-store",signal});const data=await res.json();if(!res.ok)throw Error(data.message||"Chat could not load.");
   if(activeKey.current===key&&seq===requestSeq.current){setLoaded({key,value:data});setError("");}
  }catch(e){if(!signal?.aborted&&activeKey.current===key&&seq===requestSeq.current)setError(e instanceof Error?e.message:"Chat could not load.");}
  finally{if(activeKey.current===key&&seq===requestSeq.current)setLoading(false);}
 },[mode,peer,roomId,key]);
 useEffect(()=>{
  const controller=new AbortController();setLoading(true);setError("");setDraft("");void refresh(controller.signal);
  const tick=setInterval(()=>{if(!document.hidden)void refresh(controller.signal);},3500);
  const visible=()=>{if(!document.hidden)void refresh(controller.signal);};document.addEventListener("visibilitychange",visible);
  return()=>{controller.abort();clearInterval(tick);document.removeEventListener("visibilitychange",visible);};
 },[refresh]);
 useEffect(()=>{
  const latest=messages.at(-1)?.id??"";if(latest!==previousLast.current||messages.length===0){previousLast.current=latest;const box=scroll.current;if(box)box.scrollTop=box.scrollHeight;}
 },[key,messages]);
 useEffect(()=>{
  if(mode!=="inbox"||!current?.available||document.hidden)return;
  for(const thread of current.threads??[]){
   const messageId=thread.latestIncomingId;
   if(!thread.unread||!messageId||deliverySucceeded.current.get(thread.id)===messageId||deliveryInFlight.current.has(thread.id))continue;
   deliveryInFlight.current.add(thread.id);
   void fetch("/api/community/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({mode:"inbox",action:"deliver",peer:thread.id,messageId})})
    .then(res=>{if(res.ok)deliverySucceeded.current.set(thread.id,messageId);})
    .catch(()=>{}).finally(()=>deliveryInFlight.current.delete(thread.id));
  }
 },[mode,current]);
 useEffect(()=>{
  if(mode!=="inbox"||!peer||!current?.available||current.peer?.id!==peer)return;
  const latest=[...(current.messages??[])].reverse().find(m=>!m.mine);
  if(!latest||!(current.threads?.find(x=>x.id===peer)?.unread))return;
  const mark=async()=>{
   if(document.hidden||document.visibilityState!=="visible"||activeKey.current!==key||!scroll.current?.getClientRects().length)return;
   if(readSucceeded.current.get(peer)===latest.id||readInFlight.current.has(peer))return;
   readInFlight.current.add(peer);
   try{
    const res=await fetch("/api/community/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({mode:"inbox",action:"read",peer,messageId:latest.id})});
    if(!res.ok)return;
    const data=await res.json();if(typeof data.readAt!=="number")return;
    readSucceeded.current.set(peer,latest.id);
    setLoaded(old=>{
      if(!old||old.key!==key||activeKey.current!==key)return old;
      const remaining=old.value.messages.filter(m=>!m.mine&&m.at>data.readAt).length;
      return {...old,value:{...old.value,threads:old.value.threads?.map(thread=>thread.id===peer?{...thread,unread:remaining}:thread)}};
    });
    window.dispatchEvent(new Event("bloomora:messages-read"));
   }catch{/* The next visible poll retries a failed acknowledgement. */}
   finally{readInFlight.current.delete(peer);}
  };
  // Acknowledge only after the conversation has actually rendered in a visible tab.
  const frame=requestAnimationFrame(()=>void mark());
  const visible=()=>{if(!document.hidden)void mark();};document.addEventListener("visibilitychange",visible);
  return()=>{cancelAnimationFrame(frame);document.removeEventListener("visibilitychange",visible);};
 },[mode,peer,current,key]);
 async function action(kind:"send"|"join"|"leave"){
  if(sending.current||busy)return;
  if(kind==="send"&&!draft.trim())return;
  const submitted=draft; sending.current=true;setBusy(true);setError("");++requestSeq.current;
  try{
   const res=await fetch("/api/community/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({mode,action:kind,peer,roomId,...(kind==="send"?{text:submitted}:{})})});
   const data=await res.json();if(!res.ok)throw Error(data.message||"Message could not be sent.");
   if(activeKey.current===key){setLoaded({key,value:data});if(kind==="send")setDraft(old=>old===submitted?"":old);}
  }catch(e){if(activeKey.current===key)setError(e instanceof Error?e.message:"Message could not be sent.");}
  finally{sending.current=false;setBusy(false);}
 }
 function choose(id:string|null){setPeer(id);setDraft("");setError("");}
 const receiptLabel=(status:Receipt)=>status==="read"?t("Seen","Görüldü"):status==="delivered"?t("Delivered","İletildi"):t("Sent","Gönderildi");
 const time=(stamp:number)=>new Date(stamp).toLocaleTimeString(language==="tr"?"tr-TR":"en-GB",{hour:"2-digit",minute:"2-digit"});
 const day=(stamp:number)=>new Date(stamp).toLocaleDateString(language==="tr"?"tr-TR":"en-GB",{month:"short",day:"numeric"});
 const threads=(current?.threads??[]).filter(p=>p.name.toLocaleLowerCase(language==="tr"?"tr-TR":"en").includes(search.toLocaleLowerCase(language==="tr"?"tr-TR":"en")));
 const hasConversation=mode!=="inbox"||!!current?.peer;
 const activeTitle=mode==="inbox"?current?.peer?.name:mode==="room"?current?.name:t("Study lounge","Çalışma sohbeti");
 return <section className={s.shell} data-chat-mode={mode}>
  <header className={s.header}><div className={s.badge}>{mode==="inbox"?<MessageCircle/>:mode==="room"?<Users/>:<Flower2/>}</div><div><span className={s.kicker}>{mode==="inbox"?t("PRIVATE MESSAGES","ÖZEL MESAJLAR"):mode==="room"?t("YOUR STUDY CIRCLE","ÇALIŞMA ÇEVREN"):t("GROW TOGETHER","BİRLİKTE GELİŞELİM")}</span><h2>{mode==="inbox"?t("Inbox","Gelen kutusu"):mode==="room"?t("Room chat","Oda sohbeti"):t("Study lounge","Çalışma sohbeti")}</h2><p>{mode==="inbox"?t("A quiet space for you and your friends.","Senin ve arkadaşların için sakin bir alan."):mode==="room"?t("A conversation only for people in this room.","Yalnızca bu odadakilerin sohbeti."):t("Talk about studying, share tips, and encourage each other.","Derslerden konuş, öneri paylaş ve birbirini motive et.")}</p></div>{mode==="general"&&current?.available&&<button className={s.leave} onClick={()=>void action("leave")} disabled={busy}><LogOut size={16}/>{t("Leave chat","Sohbetten ayrıl")}</button>}</header>
  {error&&<div className={s.error} role="alert">{t(error,errors[error]??error)} <button onClick={()=>void refresh()} aria-label={t("Retry","Yeniden dene")}><RefreshCw size={15}/></button></div>}
  {loading&&!current?<div className={s.empty}><MessageCircle size={27}/><p>{t("Loading conversation…","Sohbet yükleniyor…")}</p></div>:
   mode==="general"&&current&&!current.available?<div className={s.optin}><Flower2 size={38}/><h3>{t("Join the study lounge","Çalışma sohbetine katıl")}</h3><p>{t("Keep conversations about studying. Be kind, and never share personal information. Your display name and avatar are visible to participants; your email and private study data are not shared.","Konuşmaları ders ve çalışma konularında tut. Nazik ol, kişisel bilgilerini paylaşma. Görünen adın ve avatarın katılanlara görünür; e-posta adresin ve özel çalışma verilerin paylaşılmaz.")}</p><button className={s.primary} disabled={busy} onClick={()=>void action("join")}>{t("Join general chat","Genel sohbete katıl")}</button></div>:
   mode==="inbox"&&current&&!current.available?<div className={s.optin}><Lock size={30}/><h3>{t("Private chat is off","Özel sohbet kapalı")}</h3><p>{t("Enable friend messaging in your Community profile to use your inbox.","Gelen kutusunu kullanmak için Topluluk profilinde arkadaş mesajlaşmasını etkinleştir.")}</p></div>:
   current?.available?<div className={`${s.workspace} ${mode==="inbox"?s.inbox:""} ${peer?s.withConversation:""}`}>
    {mode==="inbox"&&<aside className={s.threads}><div className={s.search}><Search size={16}/><input aria-label={t("Search friends","Arkadaş ara")} placeholder={t("Search friends","Arkadaş ara")} value={search} onChange={e=>setSearch(e.target.value)}/></div>{threads.length?threads.map(p=><button className={`${s.thread} ${peer===p.id?s.selected:""}`} key={p.id} onClick={()=>choose(p.id)}><span className={s.avatar}>{p.avatar}</span><span className={s.threadBody}><strong>{p.name}</strong><small>{p.last?(p.last.mine?t("You: ","Sen: "):"")+p.last.text:t("Start a conversation","Sohbet başlat")}</small></span><span className={s.threadMeta}>{p.last&&<time>{time(p.last.at)}</time>}{p.unread>0&&<span className={s.unreadBadge} aria-label={t("Unread messages","Okunmam\u0131\u015f mesajlar")+": "+p.unread}>{p.unread>99?"99+":p.unread}</span>}</span></button>):<p className={s.noThreads}>{t("Friends who have enabled private chat appear here.","Özel sohbeti açan arkadaşların burada görünür.")}</p>}</aside>}
    <div className={s.conversation}>
     {hasConversation?<><div className={s.conversationHead}>{mode==="inbox"&&<button className={s.back} onClick={()=>choose(null)} aria-label={t("Back to inbox","Gelen kutusuna dön")}><ChevronLeft size={22}/></button>}<span className={s.avatar}>{mode==="inbox"?current.peer?.avatar:mode==="room"?"🌿":"🌸"}</span><div><strong>{activeTitle}</strong><small>{mode==="inbox"?t("Private conversation","Özel sohbet"):mode==="room"?t("Room members only","Yalnızca oda üyeleri"):t("A kind place for study talk","Ders sohbeti için güzel bir alan")}</small></div></div>
      <div ref={scroll} className={s.messages} aria-label={t("Messages","Mesajlar")} role="log" aria-live="polite">
       {!messages.length?<div className={s.empty}><MessageCircle size={30}/><strong>{mode==="room"?t("A quiet corner for your group","Grubun i\u00e7in sakin bir k\u00f6\u015fe"):t("Say a little hello.","K\u00fc\u00e7\u00fck bir merhaba de.")}</strong><p>{mode==="room"?t("Share a question or a little encouragement.","Bir soru sor veya k\u00fc\u00e7\u00fck bir destek mesaj\u0131 b\u0131rak."):t("Good things start with a conversation.","G\u00fczel \u015feyler bir sohbetle ba\u015flar.")}</p></div>:messages.map((m,i)=>{const newDay=i===0||day(m.at)!==day(messages[i-1].at);return <div key={m.id}>{newDay&&<div className={s.date}>{day(m.at)}</div>}<div className={`${s.bubbleRow} ${m.mine?s.mine:""}`}>{!m.mine&&<span className={s.messageAvatar}>{m.avatar}</span>}<div className={s.bubbleBody}>{!m.mine&&mode!=="inbox"&&<small className={s.author}>{m.name}</small>}<div className={s.bubble}>{m.text}</div><div className={s.messageMeta}><time dateTime={new Date(m.at).toISOString()}>{time(m.at)}</time>{mode==="inbox"&&m.mine&&m.status&&<span className={`${s.receipt} ${m.status==="read"?s.seen:""}`} title={receiptLabel(m.status)} aria-label={receiptLabel(m.status)} role="img">{m.status==="sent"?<Check size={15}/>:<CheckCheck size={16}/>}</span>}</div></div></div></div>;})}
      </div>
      <form className={s.composer} onSubmit={e=>{e.preventDefault();void action("send");}}><textarea aria-label={t("Write a message","Mesaj yaz")} placeholder={t("Write a message…","Mesaj yaz…")} value={draft} rows={2} maxLength={500} onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void action("send");}}}/><button className={s.send} disabled={!draft.trim()||busy} type="submit" aria-label={t("Send message","Mesaj gönder")}><Send size={19}/></button></form><div className={s.composerHint}><span>{t("Be kind. Recent conversations are kept.","Nazik ol. Son konuşmalar saklanır.")}</span><span>{draft.length}/500</span></div>
     </>:<div className={s.empty}><MessageCircle size={36}/><strong>{t("Your conversations","Sohbetlerin")}</strong><p>{t("Choose a friend to start chatting.","Sohbete başlamak için bir arkadaş seç.")}</p></div>}
    </div>
   </div>:null}
 </section>;
}