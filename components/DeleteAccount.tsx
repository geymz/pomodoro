"use client";
import {useLanguage,themeLabel,plantLabel} from "@/components/LanguageProvider";
import {useState} from "react";
import {Trash2,AlertTriangle,Lock,X} from "lucide-react";
import s from "./DeleteAccount.module.css";

export default function DeleteAccount(){
 const {t:tr,language,setLanguage}=useLanguage();
 const [expanded,setExpanded]=useState(false),[password,setPassword]=useState(""),[confirmation,setConfirmation]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const cancel=()=>{if(busy)return;setExpanded(false);setPassword("");setConfirmation("");setError("");};
 const destroy=async(e:React.FormEvent)=>{e.preventDefault();if(busy||confirmation!=="DELETE"||!password)return;setBusy(true);setError("");
  try{const r=await fetch("/api/auth/delete-account",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({password,confirm:confirmation})});
   if(!r.ok){const d=await r.json().catch(()=>({}));throw Error(d.message||"Could not delete account.");}
   window.location.replace("/login");
  }catch(e){setError(e instanceof Error?e.message:"Could not delete account.");setBusy(false);}
 };
 return <section id="account-settings" className={s.section}><div className={s.head}><div className={s.icon}><Trash2 size={21}/></div><div><h2>{tr("Account")}</h2><p>{tr("Manage your Bloomora account and privacy.")}</p></div></div>
  <div className={s.danger}><div><strong>{tr("Delete account")}</strong><p>{tr("Permanently remove your account, progress, plants and saved personal data.")}</p></div>{!expanded&&<button type="button" className={s.outline} onClick={()=>setExpanded(true)}>{tr("Delete account")}</button>}</div>
  {expanded&&<form className={s.form} onSubmit={destroy}><div className={s.warning}><AlertTriangle size={20}/><p><strong>{tr("This cannot be undone.")}</strong> {tr("Your profile, focus history, tasks, garden, connected calendars, Spotify preference, friendships and room data will be removed. Your school or Spotify accounts will not be deleted.")}</p></div>
   <label><Lock size={15}/> {tr("Confirm your current password")}<input type="password" autoComplete="current-password" required maxLength={512} value={password} aria-label={tr("Current password")} onChange={e=>setPassword(e.target.value)}/></label>
   <label>{tr("Type DELETE to confirm")}<input value={confirmation} required placeholder="DELETE" aria-label={tr("Confirm deletion")} autoComplete="off" onChange={e=>setConfirmation(e.target.value)}/></label>
   {error&&<p role="alert" className={s.error}>{tr(error)}</p>}
   <div className={s.buttons}><button className={s.cancel} disabled={busy} type="button" onClick={cancel}><X size={17}/> {tr("Cancel")}</button><button className={s.delete} disabled={busy||confirmation!=="DELETE"||!password} type="submit"><Trash2 size={17}/>{busy?tr("Deleting..."):tr("Permanently delete my account")}</button></div>
  </form>}
 </section>;
}