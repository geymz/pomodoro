"use client";
import {useLanguage} from "@/components/LanguageProvider";
import {useEffect,useRef,useState} from "react";
import type {PointerEvent as ReactPointerEvent} from "react";
import {Eraser,Pencil,Trash2,Save,CheckCircle2} from "lucide-react";
import s from "./Whiteboard.module.css";

const colors=["#151d22","#78555e","#37656b","#ba1a1a"];
type Point={x:number;y:number};
function pointFor(canvas:HTMLCanvasElement,event:{clientX:number;clientY:number}):Point{
 const rect=canvas.getBoundingClientRect();
 return {x:(event.clientX-rect.left)*canvas.width/Math.max(1,rect.width),y:(event.clientY-rect.top)*canvas.height/Math.max(1,rect.height)};
}
export default function Whiteboard(){
 const {t}=useLanguage();
 const canvasRef=useRef<HTMLCanvasElement>(null),activePointer=useRef<number|null>(null),last=useRef<Point|null>(null),touched=useRef(false),saveTimeout=useRef<ReturnType<typeof setTimeout>|null>(null);
 const [color,setColor]=useState(colors[0]),[isEraser,setIsEraser]=useState(false),[saveStatus,setSaveStatus]=useState<"idle"|"saving"|"saved">("idle"),[saveError,setSaveError]=useState("");
 useEffect(()=>{
  const canvas=canvasRef.current;if(!canvas)return;
  // Keep a stable backing bitmap; CSS adapts the viewport without resetting the drawing.
  // All pointer positions are translated from current CSS pixels to bitmap coordinates.
  const rect=canvas.getBoundingClientRect(),ratio=Math.max(1,Math.min(2,window.devicePixelRatio||1,1600/Math.max(rect.width,1)));
  canvas.width=Math.max(1000,Math.round(rect.width*ratio));canvas.height=Math.max(760,Math.round(rect.height*ratio));
  const ctrl=new AbortController();
  void fetch("/api/dashboard",{cache:"no-store",signal:ctrl.signal}).then(r=>r.ok?r.json():null).then(data=>{
   if(ctrl.signal.aborted||touched.current||typeof data?.canvasImage!=="string"||!data.canvasImage.startsWith("data:image/png;base64,"))return;
   const image=new Image();
   image.onload=()=>{
    if(ctrl.signal.aborted||touched.current)return;
    const ctx=canvas.getContext("2d");if(!ctx)return;
    ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
   };
   image.src=data.canvasImage;
  }).catch(()=>{/* unsaved sketches remain usable offline */});
  return()=>{ctrl.abort();if(saveTimeout.current)clearTimeout(saveTimeout.current);};
 },[]);
 const configure=(ctx:CanvasRenderingContext2D,canvas:HTMLCanvasElement)=>{
  const rect=canvas.getBoundingClientRect();
  ctx.lineCap="round";ctx.lineJoin="round";
  ctx.lineWidth=(isEraser?20:3)*Math.min(canvas.width/Math.max(1,rect.width),canvas.height/Math.max(1,rect.height));
  ctx.globalCompositeOperation=isEraser?"destination-out":"source-over";
  ctx.strokeStyle=ctx.fillStyle=isEraser?"#000":color;
 };
 const startDrawing=(e:ReactPointerEvent<HTMLCanvasElement>)=>{
  if(activePointer.current!==null||e.pointerType==="mouse"&&e.button!==0)return;
  const canvas=e.currentTarget,ctx=canvas.getContext("2d");if(!ctx)return;
  e.preventDefault();touched.current=true;activePointer.current=e.pointerId;last.current=pointFor(canvas,e);
  try{canvas.setPointerCapture(e.pointerId);}catch{/* pointer already ended */}
  const p=last.current;configure(ctx,canvas);ctx.beginPath();ctx.arc(p.x,p.y,ctx.lineWidth/2,0,Math.PI*2);ctx.fill();ctx.globalCompositeOperation="source-over";
 };
 const draw=(e:ReactPointerEvent<HTMLCanvasElement>)=>{
  if(activePointer.current!==e.pointerId||!last.current)return;
  const canvas=e.currentTarget,ctx=canvas.getContext("2d");if(!ctx)return;
  e.preventDefault();configure(ctx,canvas);ctx.beginPath();ctx.moveTo(last.current.x,last.current.y);
  const events=typeof e.nativeEvent.getCoalescedEvents==="function"?e.nativeEvent.getCoalescedEvents():[];
  for(const event of events.length?events:[e.nativeEvent]){const p=pointFor(canvas,event);ctx.lineTo(p.x,p.y);last.current=p;}
  ctx.stroke();ctx.globalCompositeOperation="source-over";
 };
 const stopDrawing=(e:ReactPointerEvent<HTMLCanvasElement>)=>{
  if(activePointer.current!==e.pointerId)return;
  activePointer.current=null;last.current=null;
  try{if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);}catch{/* already lost */}
 };
 const clearCanvas=()=>{
  const canvas=canvasRef.current;if(!canvas)return;
  touched.current=true;activePointer.current=null;last.current=null;
  canvas.getContext("2d")?.clearRect(0,0,canvas.width,canvas.height);setSaveStatus("idle");setSaveError("");
 };
 const handleSave=async()=>{
  const canvas=canvasRef.current;if(!canvas||saveStatus==="saving")return;
  setSaveStatus("saving");setSaveError("");if(saveTimeout.current)clearTimeout(saveTimeout.current);
  try{
   const response=await fetch("/api/dashboard",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({canvasImage:canvas.toDataURL("image/png")})});
   if(!response.ok)throw Error("save failed");
   setSaveStatus("saved");saveTimeout.current=setTimeout(()=>setSaveStatus("idle"),2000);
  }catch{setSaveStatus("idle");setSaveError(t("Canvas could not be saved. Please try again.","\u00c7izim kaydedilemedi. L\u00fctfen tekrar dene."));}
 };
 return <section className={"glass-panel "+s.board} aria-label={t("Whiteboard","\u00c7izim tahtas\u0131")}>
  <div className={"glass-panel "+s.toolbar} role="toolbar" aria-label={t("Drawing tools","\u00c7izim ara\u00e7lar\u0131")}>
   <div className={s.tools}><button type="button" aria-label={t("Pencil","Kalem")} aria-pressed={!isEraser} title={t("Pencil","Kalem")} onClick={()=>setIsEraser(false)}><Pencil size={19}/></button><button type="button" aria-label={t("Eraser","Silgi")} aria-pressed={isEraser} title={t("Eraser","Silgi")} onClick={()=>setIsEraser(true)}><Eraser size={19}/></button></div>
   <div className={s.colors}>{colors.map(c=><button type="button" aria-label={t("Color","Renk")+" "+c} aria-pressed={color===c&&!isEraser} key={c} onClick={()=>{setColor(c);setIsEraser(false);}}><span style={{backgroundColor:c}}/></button>)}</div>
   <div className={s.actions}><button type="button" onClick={clearCanvas} title={t("Clear canvas","Tahtay\u0131 temizle")} aria-label={t("Clear canvas","Tahtay\u0131 temizle")}><Trash2 size={17}/> <span>{t("Clear","Temizle")}</span></button><button type="button" className={s.save} data-saved={saveStatus==="saved"} disabled={saveStatus==="saving"} onClick={()=>void handleSave()}>{saveStatus==="saving"?t("Saving...","Kaydediliyor..."):saveStatus==="saved"?<><CheckCircle2 size={16}/> {t("Saved","Kaydedildi")}</>:<><Save size={16}/> {t("Save canvas","Tahtay\u0131 kaydet")}</>}</button></div>
  </div>
  {saveError&&<p className={s.error} role="alert">{saveError}</p>}
  <p className={s.hint}>{t("Draw with a mouse, stylus or your finger.","Fare, kalem veya parma\u011f\u0131nla \u00e7iz.")}</p>
  <div className={s.surface}><canvas ref={canvasRef} aria-label={t("Drawing canvas","\u00c7izim alan\u0131")} onPointerDown={startDrawing} onPointerMove={draw} onPointerUp={stopDrawing} onPointerCancel={stopDrawing} onLostPointerCapture={stopDrawing}/></div>
 </section>;
}
