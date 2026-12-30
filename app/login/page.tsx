"use client";
import {useLanguage} from "@/components/LanguageProvider";
import {useEffect,useRef,useState} from "react";
import {useRouter} from "next/navigation";
import {ArrowRight,ArrowUpRight,ChevronDown,Clock3,Eye,EyeOff,Flower2,Globe2,Heart,Lock,Mail,Sparkles,User,Users} from "lucide-react";
import s from "./Login.module.css";

const validInvite=(value:string|null)=>!!value&&/^[a-f0-9]{64}$/.test(value);
export default function Login(){
 const {t,language,setLanguage}=useLanguage();
 const [isLogin,setIsLogin]=useState(true),[username,setUsername]=useState(""),[email,setEmail]=useState(""),[password,setPassword]=useState(""),[showPassword,setShowPassword]=useState(false),[error,setError]=useState(""),[loading,setLoading]=useState(false),[invited,setInvited]=useState(false);
 const router=useRouter(),submitting=useRef(false),errorRef=useRef<HTMLDivElement>(null);
 useEffect(()=>{setInvited(validInvite(new URLSearchParams(window.location.search).get("roomInvite")));},[]);
 useEffect(()=>{if(error)errorRef.current?.focus();},[error]);
 const changeMode=(login:boolean)=>{if(loading||submitting.current||login===isLogin)return;setIsLogin(login);setError("");setShowPassword(false);};
 const handleSubmit=async(e:React.FormEvent)=>{
  e.preventDefault();
  if(submitting.current)return;
  submitting.current=true;setError("");setLoading(true);
  const endpoint=isLogin?"/api/auth/login":"/api/auth/register";
  const body=isLogin?{email,password}:{username,email,password};
  try{
   const res=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
   const data=await res.json().catch(()=>({}));
   if(res.ok){
    const invite=new URLSearchParams(window.location.search).get("roomInvite");
    router.push(validInvite(invite)?"/?roomInvite="+invite:"/");
    router.refresh();
    return;
   }
   setError(typeof data.message==="string"&&data.message?data.message:"An error occurred.");
  }catch{setError("Could not connect to the server. Please try again.");}
  finally{submitting.current=false;setLoading(false);}
 };
 const title=isLogin?t("Welcome back.","Tekrar hoş geldin."):t("Let’s grow together.","Birlikte büyüyelim.");
 const subtitle=isLogin?t("Your little corner of calm is waiting for you.","Huzurlu küçük köşen seni bekliyor."):t("Plant the first seed of your focus journey.","Odaklanma yolculuğunun ilk tohumunu ek.");
 const features=[{Icon:Clock3,label:t("Find your rhythm","Ritmini bul"),caption:t("Make time for what matters","Önemli olana zaman ayır")},{Icon:Flower2,label:t("Watch yourself bloom","Çiçek açtığını izle"),caption:t("Celebrate the little steps","Küçük adımları kutla")},{Icon:Users,label:t("Grow together","Birlikte geliş"),caption:t("Find your study circle","Birlikte çalışmanın keyfini çıkar")}];
 return <main className={s.page}>
  <div className={s.background} aria-hidden="true"><i/><i/><i/><i/></div>
  <section className={s.shell} aria-label={t("Bloomora sign in","Bloomora oturum açma")}>
   <aside className={s.hero}>
    <div className={s.heroDecor} aria-hidden="true"><div className={s.heroGlow}/><span className={s.star}>✦</span><span className={s.star}>✧</span><span className={s.star}>✦</span><span className={s.petal}/><span className={s.petal}/><span className={s.petal}/></div>
    <div className={s.brand}><img src="/bloomora.svg" width={50} height={50} alt=""/><div><span className={s.brandName}>Bloomora</span><span className={s.brandTag}>{t("YOUR QUIET CORNER","HUZURLU KÖŞEN")}</span></div></div>
    <div className={s.heroBody}>
      <div className={s.lotusScene} aria-hidden="true">
       <div className={s.orbitOuter}/><div className={s.orbitInner}/><div className={s.lotusHalo}/>
       <svg className={s.waves} viewBox="0 0 400 130" fill="none"><ellipse cx="200" cy="95" rx="160" ry="17" stroke="#fff7f1" strokeWidth="1.2" opacity=".7"/><ellipse cx="200" cy="95" rx="117" ry="12" stroke="#fff7f1" strokeWidth="1.2" opacity=".62"/><ellipse cx="200" cy="95" rx="72" ry="8" fill="#fff7f3" opacity=".27"/><path d="M61 86c38-8 53-9 92-3M249 84c39-9 59-7 103 5" stroke="#fff9f3" strokeWidth="2" strokeLinecap="round" opacity=".54"/></svg>
       <img className={s.heroLotus} src="/bloomora.svg" alt="" width={180} height={180}/>
       <span className={s.orbitSpark}>✧</span><span className={s.orbitSparkTwo}>✦</span><span className={s.orbitSparkThree}>✧</span>
      </div>
      <span className={s.heroKicker}><Sparkles size={13}/>{t("SMALL STEPS, BEAUTIFUL CHANGE","KÜÇÜK ADIMLAR, GÜZEL DEĞİŞİMLER")}</span>
      <h1>{t("Find your focus.","Odağını bul.")}<br/><em>{t("Let your world bloom.","Dünyan çiçek açsın.")}</em></h1>
      <p className={s.heroCopy}>{t("A gentle space to study, build good habits, and become a little more yourself, one focused moment at a time.","Çalışmak, güzel alışkanlıklar edinmek ve her odak anında kendine biraz daha yaklaşmak için sakin bir alan.")}</p>
    </div>
    <div className={s.featureList}>{features.map(({Icon,label,caption})=><div className={s.feature} key={label}><Icon size={18}/><div><strong>{label}</strong><small>{caption}</small></div></div>)}</div>
    <div className={s.heroFoot}><span><Heart size={13}/> {t("Made for mindful study","Bilinçli çalışma için")}</span><span>Focus <i/> Bloom</span></div>
   </aside>

   <div className={s.formPanel}>
    <div className={s.topline}><span className={s.mobileBrand}><img src="/bloomora.svg" width={38} height={38} alt=""/><strong>Bloomora</strong></span><label className={s.language}><Globe2 size={16}/><select aria-label={t("Language","Dil")} value={language} onChange={e=>setLanguage(e.target.value==="tr"?"tr":"en")}><option value="en">English</option><option value="tr">Türkçe</option></select><ChevronDown size={14}/></label></div>
    <div className={s.formContent}>
     <div className={s.greeting}><span className={s.formKicker}><i/>{isLogin?t("A FRESH LITTLE MOMENT","YENİ, KÜÇÜK BİR AN"):t("YOUR JOURNEY BEGINS","YOLCULUĞUN BAŞLIYOR")}</span><h2>{title}</h2><p>{subtitle}</p></div>
     {invited&&<div className={s.inviteNotice}><Users size={19}/><span><strong>{t("You have a study room invitation.","Bir çalışma odası davetin var.")}</strong><small>{t("Sign in or register to continue to the invitation.","Davetine devam etmek için giriş yap veya kayıt ol.")}</small></span></div>}
     <div className={s.modeSwitch} role="group" aria-label={t("Account access","Hesap erişimi")}><button type="button" aria-pressed={isLogin} disabled={loading} className={isLogin?s.selected:""} onClick={()=>changeMode(true)}>{t("Log In","Giriş yap")}</button><button type="button" aria-pressed={!isLogin} disabled={loading} className={!isLogin?s.selected:""} onClick={()=>changeMode(false)}>{t("Register","Kayıt ol")}</button></div>
     {error&&<div ref={errorRef} tabIndex={-1} role="alert" className={s.error}>{t(error)}</div>}
     <form className={s.form} onSubmit={handleSubmit} aria-busy={loading}>
      {!isLogin&&<div className={s.field}><label htmlFor="bloomora-username">{t("Username","Kullanıcı adı")}</label><div className={s.input}><User size={19} aria-hidden="true"/><input id="bloomora-username" name="username" type="text" autoComplete="username" required maxLength={48} value={username} onChange={e=>setUsername(e.target.value)} placeholder={t("Choose a username","Kullanıcı adı seç")} disabled={loading}/></div></div>}
      <div className={s.field}><label htmlFor="bloomora-email">{t("Email Address","E-posta adresi")}</label><div className={s.input}><Mail size={19} aria-hidden="true"/><input id="bloomora-email" name="email" type="email" autoComplete="email" inputMode="email" required maxLength={254} value={email} onChange={e=>setEmail(e.target.value)} placeholder={t("you@example.com","sen@ornek.com")} disabled={loading}/></div></div>
      <div className={s.field}><label htmlFor="bloomora-password">{t("Password","Şifre")}</label><div className={s.input}><Lock size={19} aria-hidden="true"/><input id="bloomora-password" name="password" type={showPassword?"text":"password"} autoComplete={isLogin?"current-password":"new-password"} required value={password} onChange={e=>setPassword(e.target.value)} placeholder={isLogin?t("Enter your password","Şifreni gir"):t("Choose a password","Bir şifre seç")} disabled={loading}/><button className={s.eye} type="button" aria-label={showPassword?t("Hide password","Şifreyi gizle"):t("Show password","Şifreyi göster")} aria-pressed={showPassword} onClick={()=>setShowPassword(value=>!value)}>{showPassword?<EyeOff size={19}/>:<Eye size={19}/>}</button></div></div>
      <button className={s.submit} disabled={loading} type="submit"><span>{loading?(isLogin?t("Signing in...","Giriş yapılıyor..."):t("Creating your account...","Hesabın oluşturuluyor...")):isLogin?t("Sign in to Bloomora","Bloomora’ya giriş yap"):t("Create my account","Hesabımı oluştur")}</span>{loading?<span className={s.spinner} aria-hidden="true"/>:<ArrowRight size={20} aria-hidden="true"/>}</button>
     </form>
     <div className={s.switchText}>{isLogin?t("New to Bloomora?","Bloomora’da yeni misin?"):t("Already growing with us?","Zaten bizimle büyüyor musun?")} <button type="button" disabled={loading} onClick={()=>changeMode(!isLogin)}>{isLogin?t("Create an account","Hesap oluştur"):t("Log In","Giriş yap")} <ArrowUpRight size={14}/></button></div>
     <div className={s.formFoot}><span className={s.footerFlower}><Flower2 size={15}/></span>{isLogin?t("Every little moment of focus counts.","Her küçük odak anı değerlidir."):t("By registering, you agree to the Terms & Privacy","Kayıt olarak Kullanım Şartları ve Gizlilik Politikasını kabul edersin.")}</div>
    </div>
   </div>
  </section>
  <div className={s.pageFoot}><span>✿</span> Bloomora <i/> {t("A space to grow at your own pace.","Kendi hızında gelişmek için bir alan.")}</div>
 </main>;
}