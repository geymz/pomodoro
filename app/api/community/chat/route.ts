import {NextResponse} from "next/server";
import {getActiveUserId} from "@/lib/accountAuth";
import {canAccessJoinedRoom,type RoomVisibility} from "@/lib/roomAccess";
import {connectMongoDB} from "@/lib/mongodb";
import mongoose from "mongoose";
import type {Collection, Filter} from "mongodb";
import {randomUUID} from "node:crypto";

export const runtime="nodejs";
type ChatMode="inbox"|"room"|"general";
type Receipt="sent"|"delivered"|"read";
type Message={id:string;sender:string;text:string;at:number};
type Profile={_id:string;name:string;avatar:string;enabled:boolean;chat:boolean;generalChat?:boolean};
type Link={_id:string;members:string[];status:string;messages?:Message[];readAt?:Record<string,number>;deliveredAt?:Record<string,number>};
type LinkPreview={_id:string;members:string[];last?:Message|null;latestIncoming?:Message|null;unread:number};
type Room={_id:string;owner:string;guests?:string[];name:string;messages?:Message[];visibility?:RoomVisibility;state?:string;endsAt?:number|null;instanceId?:string};
type General={_id:string;messages?:Message[]};
const interval=2000, history=250;
const db=()=>mongoose.connection.db!;
const profiles=()=>db().collection("communityprofiles") as unknown as Collection<Profile>;
const links=()=>db().collection("communitylinks") as unknown as Collection<Link>;
const rooms=()=>db().collection("communityrooms") as unknown as Collection<Room>;
const chats=()=>db().collection("communitychats") as unknown as Collection<General>;
const response=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:{"Cache-Control":"private, no-store, max-age=0"}});
const fail=(message:string,status=400)=>response({message},status);
const validId=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{24}$/i.test(v);
const validRoom=(v:unknown):v is string=>typeof v==="string"&&/^room:[a-f0-9]{24}$/i.test(v);
const pair=(a:string,b:string)=>[a.toLowerCase(),b.toLowerCase()].sort().join(":");
const modeValid=(v:unknown):v is ChatMode=>v==="inbox"||v==="room";
const avatar=(a:unknown)=>typeof a==="string"&&a.length<=12?a:"🌸";
const cleanName=(v:unknown)=>typeof v==="string"?v.slice(0,48):"Bloomora friend";
async function auth(){const id=await getActiveUserId();if(!id)return null;await connectMongoDB();return profiles().findOne({_id:id,enabled:true});}
async function authorizedRoom(id:string,key:unknown){
 if(!validRoom(key))return null;
 const room=await rooms().findOne({_id:key,$or:[{owner:id},{guests:id}]});
 return room&&await canAccessJoinedRoom(id,room)?room:null;
}
async function dm(me:Profile,peer:unknown){
 if(!me.chat||!validId(peer)||peer===me._id)return null;
 const [other,link]=await Promise.all([profiles().findOne({_id:peer,enabled:true,chat:true}),links().findOne({_id:pair(me._id,peer),members:me._id,status:"accepted"})]);
 return other&&link?{other,link}:null;
}
const summary=(p:Profile)=>({id:p._id,name:cleanName(p.name),avatar:avatar(p.avatar)});
async function renderMessages(messages:Message[],me:Profile,kind:ChatMode,peer?:Profile,link?:Link){
 const list=messages.slice(-history);
 const ids=[...new Set(list.map(m=>m.sender).filter(id=>id!==me._id))];
 const people=kind==="inbox"&&peer?[peer]:ids.length?await profiles().find({_id:{$in:ids},enabled:true},{projection:{_id:1,name:1,avatar:1,...(kind==="general"?{generalChat:1}:{})}}).toArray():[];
 const map=new Map([...people,me].map(p=>[p._id,p]));
 return list.flatMap(m=>{
   const person=map.get(m.sender);
   if(!person||(kind==="general"&&person._id!==me._id&&!person.generalChat))return [];
   const mine=m.sender===me._id;
   const status:Receipt|undefined=kind==="inbox"&&mine&&peer&&link?(m.at<=(link.readAt?.[peer._id]??0)?"read":m.at<=(link.deliveredAt?.[peer._id]??0)?"delivered":"sent"):undefined;
   return [{id:m.id,text:m.text,at:m.at,mine,name:cleanName(person.name),avatar:avatar(person.avatar),...(status?{status}:{})}];
 });
}
async function inbox(me:Profile,peer:unknown){
 if(!me.chat)return {mode:"inbox",available:false,threads:[],peer:null,messages:[]};
 const accepted=await links().aggregate<LinkPreview>([
   {$match:{members:me._id,status:"accepted"}},{$limit:100},
   {$project:{members:1,last:{$arrayElemAt:[{$ifNull:["$messages",[]]},-1]},latestIncoming:{$arrayElemAt:[{$filter:{input:{$ifNull:["$messages",[]]},as:"m",cond:{$ne:["$$m.sender",me._id]}}},-1]},unread:{$size:{$filter:{input:{$ifNull:["$messages",[]]},as:"m",cond:{$and:[{$ne:["$$m.sender",me._id]},{$gt:["$$m.at",{$ifNull:["$readAt."+me._id,0]}]}]}}}}}}
 ]).toArray();
 const others=accepted.flatMap(l=>l.members.filter(id=>id!==me._id));
 const friends=await profiles().find({_id:{$in:others},enabled:true,chat:true},{projection:{_id:1,name:1,avatar:1}}).toArray();
 const map=new Map(friends.map(p=>[p._id,p]));
 const threads=accepted.flatMap(l=>{const other=map.get(l.members.find(i=>i!==me._id)||"");if(!other)return [];const last=l.last;return [{...summary(other),unread:l.unread,latestIncomingId:l.latestIncoming?.id??null,last:last?{text:last.text,at:last.at,mine:last.sender===me._id}:null}];}).sort((a,b)=>(b.last?.at??0)-(a.last?.at??0)||a.name.localeCompare(b.name));
 const conv=peer?await dm(me,peer):null;
 return {mode:"inbox",available:true,threads,peer:conv?summary(conv.other):null,messages:conv?await renderMessages(conv.link.messages??[],me,"inbox",conv.other,conv.link):[]};
}
async function snapshot(me:Profile,mode:ChatMode,peer:unknown,roomId:unknown){
 if(mode==="inbox")return response(await inbox(me,peer));
 if(mode==="room"){
  const room=await authorizedRoom(me._id,roomId);
  if(!room)return fail("Join this room to use its chat.",403);
  return response({mode,available:true,name:room.name,messages:await renderMessages(room.messages??[],me,"room")});
 }
 if(!me.generalChat)return response({mode,available:false,messages:[]});
 const g=await chats().findOne({_id:"general"});
 return response({mode,available:true,messages:await renderMessages(g?.messages??[],me,"general")});
}
function fresh(id:string,now:number){
 return {$expr:{$eq:[{$size:{$filter:{input:{$ifNull:["$messages",[]]},as:"m",cond:{$and:[{$eq:["$$m.sender",id]},{$gt:["$$m.at",now-interval]}]}}}},0]}};
}
const push=(m:Message)=>({$push:{messages:{$each:[m],$slice:-history}}});
export async function GET(req:Request){
 try{const me=await auth();if(!me)return fail("Enable your community profile first.",403);const p=new URL(req.url).searchParams;const mode=p.get("mode");if(!modeValid(mode))return fail("Invalid chat.");return snapshot(me,mode,p.get("peer"),p.get("roomId"));}
 catch{return fail("Chat could not load.",500);}
}
export async function POST(req:Request){
 try{
  if(req.headers.get("sec-fetch-site")==="cross-site")return fail("Invalid origin.",403);
  const origin=req.headers.get("origin");if(origin){try{if(new URL(origin).host!==(req.headers.get("host")||new URL(req.url).host))return fail("Invalid origin.",403);}catch{return fail("Invalid origin.",403);}}
  if(!req.headers.get("content-type")?.startsWith("application/json"))return fail("Invalid request.",415);
  const raw=await req.text();if(raw.length>4096)return fail("Invalid request.",413);
  let b:Record<string,unknown>;try{b=JSON.parse(raw);}catch{return fail("Invalid request.");}
  if(!b||typeof b!=="object"||Array.isArray(b)||!modeValid(b.mode))return fail("Invalid request.");
  const me=await auth();if(!me)return fail("Enable your community profile first.",403);
  const mode=b.mode;
  if(mode==="general"&&(b.action==="join"||b.action==="leave")){
    const join=b.action==="join";
    await profiles().updateOne({_id:me._id,enabled:true},{$set:{generalChat:join}});
    return snapshot({...me,generalChat:join},mode,null,null);
  }
  if(b.action==="read"||b.action==="deliver"){
    if(mode!=="inbox"||typeof b.messageId!=="string"||b.messageId.length>100)return fail("Invalid message.");
    const conv=await dm(me,b.peer);if(!conv)return fail("Only friends who enable private chat can message.",403);
    const msg=conv.link.messages?.find(m=>m.id===b.messageId&&m.sender===conv.other._id);
    if(!msg)return fail("Message no longer available.",404);
    const updated=await links().findOneAndUpdate({_id:conv.link._id,status:"accepted",members:me._id,messages:{$elemMatch:{id:msg.id,sender:conv.other._id,at:msg.at}}},{$max:{["deliveredAt."+me._id]:msg.at,...(b.action==="read"?{["readAt."+me._id]:msg.at}:{})}},{returnDocument:"after",projection:{readAt:1,deliveredAt:1}});
    if(!updated)return fail("Message no longer available.",404);
    return response({ok:true,readAt:updated.readAt?.[me._id]??0,deliveredAt:updated.deliveredAt?.[me._id]??0});
  }
  if(b.action!=="send"||typeof b.text!=="string"||b.text.length>500||!b.text.trim()||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(b.text))return fail("Write a message of 1–500 characters.");
  const message={id:randomUUID(),sender:me._id,text:b.text.trim(),at:Date.now()};
  let matched=0;
  if(mode==="inbox"){
    const conv=await dm(me,b.peer);if(!conv)return fail("Only friends who enable private chat can message.",403);
    const res=await links().updateOne({_id:conv.link._id,members:me._id,status:"accepted",...fresh(me._id,message.at)} as Filter<Link>,push(message));matched=res.matchedCount;
  }else if(mode==="room"){
    const room=await authorizedRoom(me._id,b.roomId);if(!room)return fail("Join this room to use its chat.",403);
    const res=await rooms().updateOne({_id:room._id,...(room.instanceId?{instanceId:room.instanceId}:{}),...(room.visibility?{visibility:room.visibility}: {visibility:{$exists:false}}),...((room.state==="running"&&typeof room.endsAt==="number")?{endsAt:{$gt:message.at}}:{}),$or:[{owner:me._id},{guests:me._id}],...fresh(me._id,message.at)} as Filter<Room>,push(message));matched=res.matchedCount;
  }else{
    if(!me.generalChat)return fail("Join the general study chat first.",403);
    try{await chats().updateOne({_id:"general"},{$setOnInsert:{_id:"general",messages:[]}},{upsert:true});}catch(e){if((e as {code?:number}).code!==11000)throw e;}
    const res=await chats().updateOne({_id:"general",...fresh(me._id,message.at)} as Filter<General>,push(message));matched=res.matchedCount;
  }
  if(!matched)return fail("Please wait two seconds before sending another message.",429);
  return await snapshot(me,mode,b.peer,b.roomId);
 }catch{return fail("Message could not be sent.",500);}
}