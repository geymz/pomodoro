import {getActiveUserId} from "@/lib/accountAuth";
import {NextResponse} from "next/server";
import mongoose from "mongoose";
import {randomUUID} from "node:crypto";
import type {Collection} from "mongodb";
import {connectMongoDB} from "@/lib/mongodb";
import {validateCalendarUrl,sealCalendar,openCalendar,fetchMoodleEvents,CalendarError,emptyMoodle,sourceForHost,sourceForUrl,type SchoolSource,type MoodleState,type SchoolEvent} from "@/lib/moodleCalendar";

export const runtime="nodejs";
const TTL=5*60*1000;
type Connection={_id:string;connectionId:string;sealedUrl:string;source?:SchoolSource;events:SchoolEvent[];completedIds?:string[];lastSynced:number|null;attemptAt?:number;error?:string|null};
const collection=()=>mongoose.connection.collection("moodleconnections") as unknown as Collection<Connection>;
const idFromCookie=getActiveUserId;
const publicState=(d:Connection|null):MoodleState=>{
 if(!d)return emptyMoodle;
 let source=d.source?sourceForHost(d.source.host):null;
 // Old encrypted Çankaya connections are migrated without re-entering the link.
 if(!source){try{source=sourceForUrl(openCalendar(d.sealedUrl,d._id));}catch{}}
 return {connected:true,source,events:d.events??[],completedIds:d.completedIds??[],lastSynced:d.lastSynced?new Date(d.lastSynced).toISOString():null,error:d.error??null};
};
const respond=(d:Connection|null,status=200)=>NextResponse.json(publicState(d),{status,headers:{"Cache-Control":"private, no-store"}});
const fail=(message:string,status=400)=>NextResponse.json({message},{status,headers:{"Cache-Control":"private, no-store"}});
const safeError=(e:unknown)=>e instanceof CalendarError?e.message:"Could not sync WebOnline right now.";
async function sync(d:Connection,force=false):Promise<Connection|null>{
 const now=Date.now(),col=collection();
 if(!force&&d.lastSynced&&now-d.lastSynced<TTL)return d;
 // One refresh per connection at a time, with throttling on failures.
 const lease=force?15000:60000;
 const claimed=await col.findOneAndUpdate({_id:d._id,connectionId:d.connectionId,$or:[{attemptAt:{$exists:false}},{attemptAt:{$lt:now-lease}}]},{$set:{attemptAt:now}},{returnDocument:"after"});
 if(!claimed)return col.findOne({_id:d._id});
 try{
  const url=openCalendar(claimed.sealedUrl,d._id);const source=sourceForUrl(url);const events=await fetchMoodleEvents(url);
  await col.updateOne({_id:d._id,connectionId:d.connectionId},{$set:{events,lastSynced:Date.now(),error:null,...(source?{source}:{})}});
 }catch(e){await col.updateOne({_id:d._id,connectionId:d.connectionId},{$set:{error:safeError(e)}});}
 return col.findOne({_id:d._id});
}
export async function GET(){
 const id=await idFromCookie();if(!id)return fail("Sign in to connect a calendar.",401);
 try{await connectMongoDB();const d=await collection().findOne({_id:id});return respond(d?await sync(d):null);}catch{return fail("Calendar unavailable.",500);}
}
export async function POST(req:Request){
 const id=await idFromCookie();if(!id)return fail("Sign in to connect a calendar.",401);
 if(!req.headers.get("content-type")?.startsWith("application/json"))return fail("Invalid request.");
 try{
  const body=await req.json();await connectMongoDB();const col=collection();
  if(body.action==="connect"){
   const url=validateCalendarUrl(body.url);const sealedUrl=sealCalendar(url,id);const events=await fetchMoodleEvents(url);
   const d:Connection={_id:id,connectionId:randomUUID(),sealedUrl,source:sourceForUrl(url)??undefined,events,completedIds:[],lastSynced:Date.now(),error:null};
   await col.replaceOne({_id:id},d,{upsert:true});return respond(d);
  }
  if(body.action==="toggleTask"){
   if(typeof body.eventId!=="string"||!/^[a-f0-9]{36}$/.test(body.eventId)||typeof body.completed!=="boolean")return fail("Invalid event task.");
   const query={_id:id,"events.id":body.eventId};
   const update=body.completed?{$addToSet:{completedIds:body.eventId}}:{$pull:{completedIds:body.eventId}};
   const changed=await col.findOneAndUpdate(query,update,{returnDocument:"after"});
   if(!changed)return fail("This calendar event is no longer available.",404);
   return respond(changed);
  }
  if(body.action==="disconnect"){await col.deleteOne({_id:id});return respond(null);}
  if(body.action==="sync"){const d=await col.findOne({_id:id});return respond(d?await sync(d,true):null);}
  return fail("Unknown calendar action.");
 }catch(e){return fail(safeError(e),e instanceof CalendarError?400:500);}
}
