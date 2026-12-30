import {createCipheriv,createDecipheriv,createHash,hkdfSync,randomBytes} from "node:crypto";

export type SchoolSource={host:string;name:string;university:string;website:string};
const sourceRegistry: Record<string,SchoolSource>={
 "webonline.cankaya.edu.tr":{host:"webonline.cankaya.edu.tr",name:"WebOnline",university:"Çankaya Üniversitesi",website:"https://webonline.cankaya.edu.tr/"},
 "yulearn.yeditepe.edu.tr":{host:"yulearn.yeditepe.edu.tr",name:"YULearn",university:"Yeditepe Üniversitesi",website:"https://yulearn.yeditepe.edu.tr/"},
 "coadsys.yeditepe.edu.tr":{host:"coadsys.yeditepe.edu.tr",name:"COADSYS",university:"Yeditepe Üniversitesi",website:"https://coadsys.yeditepe.edu.tr/"},
 "moodle.yeditepe.edu.tr":{host:"moodle.yeditepe.edu.tr",name:"Moodle",university:"Yeditepe Üniversitesi",website:"https://moodle.yeditepe.edu.tr/"}
};
export const sourceForHost=(host:string):SchoolSource|null=>Object.prototype.hasOwnProperty.call(sourceRegistry,host.toLowerCase())?sourceRegistry[host.toLowerCase()]:null;
export const sourceForUrl=(url:URL)=>sourceForHost(url.hostname);
const MAX_BYTES=1024*1024;
export type SchoolEvent={id:string;title:string;date:string;startAt:string;allDay:boolean;category:string};
export type MoodleState={connected:boolean;source:SchoolSource|null;events:SchoolEvent[];completedIds:string[];lastSynced:string|null;error:string|null};
export const emptyMoodle:MoodleState={connected:false,source:null,events:[],completedIds:[],lastSynced:null,error:null};
export class CalendarError extends Error{}

export function validateCalendarUrl(input:unknown):URL{
 if(typeof input!=="string"||input.length>2500)throw new CalendarError("Paste a valid Moodle calendar URL.");
 let url:URL;
 try{url=new URL(input.trim().replace(/^webcal:/i,"https:"));}catch{throw new CalendarError("Paste a valid Moodle calendar URL.");}
 if(!sourceForHost(url.hostname)||url.username||url.password||url.port||url.hash||url.pathname!=="/calendar/export_execute.php"||!["http:","https:"].includes(url.protocol)||!url.search)throw new CalendarError("Use Get calendar URL from a supported university Moodle (Çankaya or Yeditepe).");
 // Older Moodle installations sometimes generate HTTP URLs. Only transmit
 // credentials via HTTPS, even when such a link was copied.
 url.protocol="https:";
 return url;
}
function key(){
 const secret=process.env.CALENDAR_ENCRYPTION_KEY||process.env.JWT_SECRET;
 if(!secret||secret.length<16)throw new CalendarError("Calendar storage is not configured securely.");
 return Buffer.from(hkdfSync("sha256",secret,"animedoro-moodle-v1","calendar-url encryption",32));
}
export function sealCalendar(url:URL,userId:string):string{
 const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",key(),iv);cipher.setAAD(Buffer.from(userId));
 const encrypted=Buffer.concat([cipher.update(url.href,"utf8"),cipher.final()]);
 return [iv,cipher.getAuthTag(),encrypted].map(b=>b.toString("base64url")).join(".");
}
export function openCalendar(sealed:string,userId:string):URL{
 try{const [iv,tag,data]=sealed.split(".").map(s=>Buffer.from(s,"base64url"));if(!iv||iv.length!==12||!tag||tag.length!==16||!data)throw Error();const dec=createDecipheriv("aes-256-gcm",key(),iv);dec.setAAD(Buffer.from(userId));dec.setAuthTag(tag);return validateCalendarUrl(Buffer.concat([dec.update(data),dec.final()]).toString("utf8"));}catch{throw new CalendarError("Your calendar connection could not be opened. Please reconnect it.");}
}
function icsText(s:string):string{
 return s.replace(/\\[nN]/g," ").replace(/\\([\\,;])/g,"$1").replace(/[\u0000-\u001f\u007f]/g," ").replace(/\s+/g," ").trim();
}
type Field={value:string;params:Record<string,string>};
function property(line:string):{name:string;field:Field}|null{
 const colon=line.indexOf(":");if(colon<0)return null;
 const parts=line.slice(0,colon).split(";");const name=parts.shift()?.toUpperCase();if(!name)return null;
 const params:Record<string,string>={};for(const p of parts){const i=p.indexOf("=");if(i>0)params[p.slice(0,i).toUpperCase()]=p.slice(i+1).replace(/^"|"$/g,"");}
 return {name,field:{value:line.slice(colon+1),params}};
}
function utcFromZone(parts:number[],zone:string):number{
 const [y,m,d,h,min,s]=parts;const desired=Date.UTC(y,m-1,d,h,min,s);
 let sample=desired;
 try{const formatter=new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
  for(let i=0;i<3;i++){const obj=Object.fromEntries(formatter.formatToParts(new Date(sample)).map(p=>[p.type,p.value]));const got=Date.UTC(+obj.year,+obj.month-1,+obj.day,+obj.hour,+obj.minute,+obj.second);sample+=desired-got;}
  return sample;
 }catch{return desired;}
}
function dateField(f:Field|undefined):{date:string;startAt:string;allDay:boolean}|null{
 if(!f)return null;const v=f.value.trim();
 const m=v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z|[+-]\d{4})?)?$/i);if(!m)return null;
 const y=+m[1],mo=+m[2],d=+m[3],h=+(m[4]??0),min=+(m[5]??0),s=+(m[6]??0);
 if(y<2000||y>2100||mo<1||mo>12||d<1||d>31||h>23||min>59||s>59)return null;
 const day=`${m[1]}-${m[2]}-${m[3]}`;const allDay=!m[4]||f.params.VALUE==="DATE";let epoch=Date.UTC(y,mo-1,d,h,min,s);
 if(!allDay){const suffix=m[7];if(suffix&&suffix.toUpperCase()!=="Z"){const sign=suffix[0]==="+"?1:-1;epoch-=sign*(Number(suffix.slice(1,3))*60+Number(suffix.slice(3,5)))*60000;}else if(!suffix)epoch=utcFromZone([y,mo,d,h,min,s],f.params.TZID||"Europe/Istanbul");}
 const startAt=new Date(epoch).toISOString();
 const local=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Istanbul",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(epoch)).map(p=>[p.type,p.value]));const date=allDay?day:`${local.year}-${local.month}-${local.day}`;
 return {date,startAt,allDay};
}
export function parseCalendar(content:string):SchoolEvent[]{
 const text=content.replace(/^\uFEFF/,"").trim();
 if(!/^BEGIN:VCALENDAR(?:\s|$)/i.test(text)||! /END:VCALENDAR\s*$/i.test(text))throw new CalendarError("This link did not return a calendar. Re-copy Get calendar URL.");
 const lines=text.replace(/\r\n/g,"\n").replace(/\r/g,"\n").replace(/\n[ \t]/g,"").split("\n");
 const events=new Map<string,SchoolEvent>();let fields:Record<string,Field>|null=null;
 for(const line of lines){
  if(line.toUpperCase()==="BEGIN:VEVENT"){fields={};continue;}
  if(line.toUpperCase()==="END:VEVENT"&&fields){
   const title=icsText(fields.SUMMARY?.value??"").slice(0,350);
   const dt=dateField(fields.DUE||fields.DTSTART);
   if(title&&dt&&fields.STATUS?.value.toUpperCase()!=="CANCELLED"){
    const uid=fields.UID?.value||title+":"+dt.startAt;
    const instance=fields["RECURRENCE-ID"]?.value||"";
    const id=createHash("sha256").update(uid+":"+instance).digest("hex").slice(0,36);
    events.set(id,{id,title,...dt,category:icsText(fields.CATEGORIES?.value??"").slice(0,100)});
   }fields=null;continue;
  }
  if(fields){const p=property(line);if(p&&["SUMMARY","DTSTART","DUE","UID","RECURRENCE-ID","STATUS","CATEGORIES"].includes(p.name))fields[p.name]=p.field;}
 }
 return [...events.values()].sort((a,b)=>a.startAt.localeCompare(b.startAt)).slice(0,700);
}
export async function fetchMoodleEvents(url:URL,fetcher:typeof fetch=fetch):Promise<SchoolEvent[]>{
 try{
  const safe=validateCalendarUrl(url.href);
  const res=await fetcher(safe,{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(12000),headers:{Accept:"text/calendar, application/octet-stream;q=0.8"}});
  if(!res.ok)throw new CalendarError("Your university Moodle rejected this calendar link. Try generating a fresh URL.");
  const length=Number(res.headers.get("content-length")||0);if(length>MAX_BYTES)throw new CalendarError("Calendar is too large. Choose Recent and next 60 days.");
  if(!res.body)throw new CalendarError("Moodle returned an empty calendar response.");
  const reader=res.body.getReader(),chunks:Uint8Array[]=[];let bytes=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>MAX_BYTES){await reader.cancel();throw new CalendarError("Calendar is too large. Choose Recent and next 60 days.");}chunks.push(value);}}finally{reader.releaseLock();}
  return parseCalendar(Buffer.concat(chunks).toString("utf8"));
 }catch(e){if(e instanceof CalendarError)throw e;throw new CalendarError("Could not reach your university Moodle. Try syncing again in a moment.");}
}
