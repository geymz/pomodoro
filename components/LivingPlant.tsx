"use client";
import {useLanguage,themeLabel,plantLabel} from "@/components/LanguageProvider";
import { useId, memo } from "react";
import type { CSSProperties } from "react";
import { getTheme } from "@/lib/study";

const clamp = (x:number) => Math.max(0,Math.min(1,x));
const grow = (p:number,start:number,end:number) => clamp((p-start)/(end-start));
type Branch = { d:string; width:number; start:number; end:number };
const sakuraBranches:Branch[]=[
 {d:"M130 207 C133 166 115 131 127 93 C132 75 141 48 142 32",width:8,start:.06,end:.50},
 {d:"M126 129 C104 116 80 102 57 76",width:5,start:.20,end:.63},
 {d:"M122 112 C100 87 86 64 96 38",width:4,start:.29,end:.72},
 {d:"M128 100 C147 80 169 70 198 49",width:5,start:.25,end:.66},
 {d:"M134 150 C157 128 183 111 212 110",width:5,start:.25,end:.65},
 {d:"M100 111 C77 117 58 112 40 103",width:3,start:.36,end:.72},
 {d:"M164 77 C175 59 175 43 169 24",width:3,start:.40,end:.75},
 {d:"M181 116 C199 102 215 86 219 71",width:3,start:.40,end:.76},
 {d:"M127 89 C119 71 112 52 116 31",width:3,start:.34,end:.72},
 {d:"M78 97 C65 84 72 64 65 51",width:3,start:.34,end:.73},
];
const sakuraFlowers:[[number,number,number,number],... [number,number,number,number][]]=[
 [142,34,14,.59],[116,32,9,.69],[96,39,13,.64],[65,51,11,.71],[57,76,15,.60],[40,103,12,.73],[78,91,10,.77],[92,62,12,.76],[117,60,11,.72],[147,60,15,.69],[169,25,10,.74],[174,52,13,.68],[198,49,16,.62],[213,110,15,.62],[219,72,13,.70],[190,90,11,.77],[181,112,14,.72],[160,100,9,.83],[100,116,11,.82],[73,119,11,.79],[126,83,10,.85],[151,79,11,.78],[200,116,9,.84]
];
const flowerThemes=["sakura","sunset","lavender","space","peach","mint"];
const leafThemes=["forest","matcha","autumn"];
const fernFronds=[
 {end:[64,95],control:[65,167],start:.08,size:1.05},
 {end:[197,93],control:[196,171],start:.10,size:1.05},
 {end:[101,52],control:[87,133],start:.16,size:.95},
 {end:[160,43],control:[185,139],start:.19,size:.97},
 {end:[131,28],control:[126,125],start:.24,size:.86},
 {end:[36,146],control:[79,182],start:.28,size:.85},
 {end:[224,145],control:[181,181],start:.30,size:.85},
] as const;
function FernFronds({progress}:{progress:number}){
 return <g>{fernFronds.map((frond,index)=>{
   const [ex,ey]=frond.end,[cx,cy]=frond.control,bx=130,by=207,amount=grow(progress,frond.start,Math.min(.8,frond.start+.44));
   const stemColor=index%2?"#4e8964":"#568d68";
   return <g key={index}>
     <path d={`M${bx} ${by} Q${cx} ${cy} ${ex} ${ey}`} pathLength="1" fill="none" stroke={stemColor} strokeWidth={index===4?2.8:2.4} strokeLinecap="round" strokeDasharray="1" strokeDashoffset={1-amount} className="living-branch"/>
     {Array.from({length:11},(_,j)=>{
       const q=.10+j*.078,inv=1-q,x=inv*inv*bx+2*inv*q*cx+q*q*ex,y=inv*inv*by+2*inv*q*cy+q*q*ey;
       const dx=2*inv*(cx-bx)+2*q*(ex-cx),dy=2*inv*(cy-by)+2*q*(ey-cy),angle=Math.atan2(dy,dx)*180/Math.PI;
       const emergence=grow(progress,frond.start+.08+j*.034,Math.min(1,frond.start+.29+j*.049));
       if(emergence===0)return null;
       const length=(12+9*Math.sin(q*Math.PI))*(1-q*.70)*frond.size*emergence;
       return [-1,1].map(side=><g key={j+":"+side} transform={`translate(${x} ${y}) rotate(${angle+side*64})`} opacity={emergence*.95}>
         <path d={`M0 0 Q${length*.42} ${-length*.20*side} ${length} 0 Q${length*.45} ${length*.23*side} 0 0 Z`} fill={index%3===0?"#77b28b":index%3===1?"#8ac49a":"#5e9d78"} stroke="#4d8a64" strokeWidth=".42"/>
       </g>);
     })}
   </g>;
 })}</g>;
}
type PlantProps={theme:string;progress?:number;size?:"large"|"small";compact?:boolean};
function LivingPlant({theme,progress=1,size="large",compact=false}:PlantProps) {
 const {t:tr,language,setLanguage}=useLanguage();
 const t=getTheme(theme);const p=clamp(progress);const id=useId().replace(/[^a-z0-9_-]/gi,"");
 const sakura=theme==="sakura";const fern=theme==="forest";const coral=theme==="ocean";const pine=theme==="winter";const mushroom=theme==="rain";const lavender=theme==="lavender";const sunflower=theme==="sunset";const tulip=theme==="peach";const clover=theme==="mint";const cosmic=theme==="space";
 const leaf=leafThemes.includes(theme);const flower=flowerThemes.includes(theme);
 const bark=coral?"#da829c":pine?"#745a48":lavender?"#758b73":sakura?"#927061":"#658365";
 const petal=sakura?"#f6a8c1":sunflower?"#f7c052":lavender?"#bba3e0":tulip?"#ef9b8e":cosmic?"#bab4ed":clover?"#88c9a5":theme==="autumn"?"#dc9867":t.accent;
 const blossomCore=sakura?"#ed749e":sunflower?"#9c6840":lavender?"#8175bb":tulip?"#cf796e":"#fff5ca";
 const branches=sakura||leaf||coral||cosmic?sakuraBranches:[
  {d:"M130 207 Q125 149 130 108 Q132 70 130 48",width:6,start:.08,end:.55},
  {d:"M128 163 Q100 140 80 100",width:4,start:.22,end:.70},
  {d:"M128 144 Q157 123 177 86",width:4,start:.27,end:.72},
  {d:"M130 120 Q115 100 108 71",width:3,start:.32,end:.78},
  {d:"M130 111 Q143 92 152 67",width:3,start:.35,end:.82},
 ];
 const blossoms=sakura||cosmic?sakuraFlowers:([ [130,48,sunflower?22:16,.60],[80,100,14,.72],[177,86,15,.64],[108,71,13,.72],[152,67,12,.78] ] as [number,number,number,number][]);
 const phase=p===0?"Seed":p<.26?"Sprouting":p<.58?"Growing":p<.86?"Budding":p<1?"Blooming":"In full bloom";
 const groups=blossoms.map(([x,y,r,at],i)=>{
   const amount=grow(p,at,Math.min(1,at+.14));
   if(!flower||!amount)return null;
   return <g key={i} className="living-bloom" style={{opacity:amount,transform:`scale(${.25+.75*amount})`,transformOrigin:`${x}px ${y}px`} as CSSProperties}>
    {clover?Array.from({length:4},(_,k)=><ellipse key={k} cx={x} cy={y-r*.48} rx={r*.55} ry={r*.60} fill={petal} stroke="#ffffff77" strokeWidth=".8" transform={`rotate(${k*90} ${x} ${y})`}/>):tulip?<><path d={`M${x-r} ${y-r*.75} Q${x-r*1.1} ${y+r} ${x} ${y+r*.60} Q${x+r*1.1} ${y+r} ${x+r} ${y-r*.8} L${x+r*.22} ${y-r*.28} L${x} ${y-r} L${x-r*.24} ${y-r*.25} Z`} fill={petal} stroke="#fff5f2" strokeWidth="1.4"/></>:Array.from({length:sunflower?10:5},(_,k)=><ellipse key={k} cx={x} cy={y-r*.55} rx={r*(sunflower?.27:.43)} ry={r*.59} fill={petal} stroke="#ffffff99" strokeWidth=".6" transform={`rotate(${k*360/(sunflower?10:5)} ${x} ${y})`}/>)}
    {!tulip&&<circle cx={x} cy={y} r={r*(sunflower?.40:.22)} fill={blossomCore}/>}
   </g>
 });
 const leaves = [[111,153,-50],[144,142,46],[100,124,-65],[158,115,70],[91,91,-45],[168,79,40],[114,76,-30],[149,60,34],[64,90,-60],[193,107,62],[117,107,-30],[177,127,60]] as const;
 return <div className={`living-plant ${size==="small"?"living-small":""} ${compact?"living-compact":""}`} aria-label={`${plantLabel(t.plant,language)}: ${tr(phase)}, ${Math.round(p*100)} ${tr("percent","yüzde")}`}>
  <svg role="img" viewBox="0 0 260 250" className="living-plant-svg" aria-hidden="true">
   <defs>
    <radialGradient id={id+"halo"}><stop offset="0" stopColor={t.colors[1]} stopOpacity=".95"/><stop offset="1" stopColor={t.accent} stopOpacity="0"/></radialGradient>
    <linearGradient id={id+"soil"} x1="0" x2="0" y1="0" y2="1"><stop stopColor="#c8a589"/><stop offset="1" stopColor="#a57e69"/></linearGradient>
    <linearGradient id={id+"pot"} x1="0" x2="1"><stop stopColor="#e0c3ac"/><stop offset=".45" stopColor="#f7dfc7"/><stop offset="1" stopColor="#d4ac98"/></linearGradient>
   </defs>
   <circle cx="130" cy="108" r="107" fill={`url(#${id}halo)`}/>
   {Array.from({length:8},(_,i)=><circle key={i} cx={[31,228,47,211,20,241,65,192][i]} cy={[45,39,139,157,113,101,26,22][i]} r={i%3+1.3} fill="#fff" opacity={(.2+grow(p,.4,.8)*.55)} className="living-spark" style={{animationDelay:`${i*.43}s`}}/>)}
   <ellipse cx="130" cy="233" rx="60" ry="9" fill="#785746" opacity=".10"/>
   <g className="living-tree">
    {!pine&&!mushroom&&!fern&&branches.map((b,i)=><path key={i} d={b.d} pathLength="1" fill="none" stroke={bark} strokeWidth={b.width} strokeLinecap="round" strokeLinejoin="round" strokeDasharray="1" strokeDashoffset={1-grow(p,b.start,b.end)} className="living-branch"/>)}
    {!fern&&(leaf||lavender||!sakura&&!coral&&!cosmic&&!pine&&!mushroom)&&leaves.map(([x,y,a],i)=>{const g=grow(p,.31+i*.025,.52+i*.024);return <ellipse key={i} cx={x} cy={y} rx={(leaf?12:7)*g} ry={(leaf?5:3.5)*g} transform={`rotate(${a} ${x} ${y})`} fill={theme==="autumn"?(i%2?"#d89a62":"#b96e4e"):"#81b59a"} opacity={g*.93} className="living-leaf"/>;})}
    {fern&&<FernFronds progress={p}/>}
    {pine&&<g opacity={grow(p,.1,.3)}><path d="M127 207 L129 74" stroke={bark} strokeWidth="7" strokeLinecap="round" pathLength="1" strokeDasharray="1" strokeDashoffset={1-grow(p,.1,.55)}/>{[0,1,2,3].map(i=>{const y=154-i*31,g=grow(p,.18+i*.12,.52+i*.12);return <path key={i} d={`M130 ${y-68*g} Q${130-25*g} ${y-15*g} ${130-47*g} ${y+13*g} Q130 ${y+25*g} ${130+47*g} ${y+13*g} Q${130+25*g} ${y-15*g} 130 ${y-68*g}Z`} fill={i%2?"#72a9a0":"#548f88"} stroke="#f8fdff" strokeOpacity=".75" strokeWidth="2"/>;})}</g>}
    {mushroom&&<g><path d="M125 209 Q120 173 127 115 L137 115 Q143 175 137 209Z" fill="#f6e6c8" opacity={grow(p,.1,.55)}/><path d="M130 66 C91 66 71 99 66 131 Q130 143 194 131 C186 94 169 66 130 66Z" fill="#c88f91" opacity={grow(p,.4,.82)} transform={`translate(130 131) scale(${grow(p,.35,.85)}) translate(-130 -131)`}/>{[[105,92],[148,91],[130,112],[83,121],[169,120]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r={5+(i%2)} fill="#fff1d9" opacity={grow(p,.68,.94)}/>)}</g>}
    {coral&&sakuraFlowers.slice(0,14).map(([x,y,r,a],i)=><circle key={i} cx={x} cy={y} r={r*.30*grow(p,a,Math.min(a+.14,1))} fill="#eaa6b8" stroke="#fff3f5" strokeWidth="1"/>)}
    {groups}
    {sakura&&sakuraFlowers.slice(0,12).map(([x,y,r,a],i)=>{const v=grow(p,a-.15,a);return <circle key={i} cx={x} cy={y} r={r*.22*v} fill="#d77f9e" opacity={v*(1-grow(p,a,a+.1))}/>;})}
   </g>
   {p<.25&&<g opacity={1-grow(p,.11,.25)}><ellipse cx="130" cy="196" rx="6" ry="8" fill="#b38c65" transform="rotate(-26 130 196)"/><path d="M130 196 Q139 189 141 182" stroke="#81a887" strokeWidth="2.5" fill="none"/></g>}
   <ellipse cx="130" cy="207" rx="35" ry="8" fill={`url(#${id}soil)`}/>
   <path d="M95 207 L103 235 Q130 243 157 235 L165 207 Q130 217 95 207Z" fill={`url(#${id}pot)`} stroke="#bc9682" strokeOpacity=".3"/>
   <path d="M96 207 Q130 216 164 207" fill="none" stroke="#fff6e9" strokeOpacity=".65" strokeWidth="2.4"/>
   {sakura&&p>.77&&[0,1,2,3,4].map(i=><ellipse key={i} className="living-falling-petal" cx={65+i*29} cy={53+i*9} rx="3.8" ry="2.2" fill="#f5a8c0" opacity={grow(p,.77,.99)} style={{animationDelay:`${i*1.19}s`}}/>)}
  </svg>
 </div>
}
export function PlantPhase({progress}:{progress:number}){
 const {t:tr,language,setLanguage}=useLanguage();const phase=progress===0?"A little seed":progress<.26?"Finding light":progress<.58?"Growing branches":progress<.86?"Buds are forming":progress<1?"Almost in bloom":"In full bloom";return <span>{tr(phase)}</span>;}

export default memo(LivingPlant);