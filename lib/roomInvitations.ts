import mongoose from "mongoose";
import type {Collection,ClientSession} from "mongodb";
import {randomUUID,randomBytes} from "node:crypto";
import User from "@/models/User";
import {recordRoomJoin} from "@/lib/roomFocus";
import type {RoomVisibility} from "@/lib/roomAccess";

type Profile={_id:string;name:string;avatar:string;enabled:boolean;roomInvitations?:boolean;roomFocusSuspended?:boolean;presenceAt?:number;friendPresenceAt?:number;lastRoomInviteAt?:number;lastRoomInviteReceivedAt?:number};
type Link={_id:string;members:string[];status:string};
type Room={_id:string;owner:string;name:string;state:string;endsAt:number|null;instanceId?:string;scheduleStartedAt?:number|null;revision:number;minutes:number;sets?:number;breakMinutes?:number;guests?:string[];inviteUpdatedAt?:number;visibility?:RoomVisibility};
type Invite={_id:string;sender:string;recipient:string;roomId:string;roomInstance:string;roomRevision:number;status:"pending"|"accepted"|"declined"|"cancelled";createdAt:number;expiresAt:number;purgeAt:Date;actedAt?:number};
type Study={_id:string;timer?:{status:string;endsAt:number|null;mode:string}};
export type IncomingInvitation={id:string;from:{id:string;name:string;avatar:string};roomName:string;createdAt:number;expiresAt:number};
type SentInvitation={id:string;to:{id:string;name:string;avatar:string};roomName:string;createdAt:number;expiresAt:number};
const db=()=>mongoose.connection.db!;
const profiles=()=>db().collection("communityprofiles") as unknown as Collection<Profile>;
const links=()=>db().collection("communitylinks") as unknown as Collection<Link>;
const rooms=()=>db().collection("communityrooms") as unknown as Collection<Room>;
const studies=()=>db().collection("studyprofiles") as unknown as Collection<Study>;
const invites=()=>db().collection("communityinvitations") as unknown as Collection<Invite>;
const pair=(a:string,b:string)=>[a,b].sort().join(":");
export const validInvitationId=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
export const validFriendId=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{24}$/i.test(v);
const summary=(p:Profile)=>({id:p._id,name:typeof p.name==="string"?p.name.slice(0,48):"Bloomora friend",avatar:typeof p.avatar==="string"&&p.avatar.length<=12?p.avatar:"🌸"});
const active=(r:Room|undefined|null,now:number)=>!!r&&r.state==="running"&&typeof r.endsAt==="number"&&r.endsAt>now&&typeof r.scheduleStartedAt==="number";
const identity=(r:Room)=>r.instanceId??(r._id+":"+r.scheduleStartedAt);
let indexes:Promise<unknown>|undefined;
async function ensureIndexes(){
 if(!indexes)indexes=Promise.all([invites().createIndex({purgeAt:1},{expireAfterSeconds:0}),invites().createIndex({recipient:1,status:1,expiresAt:1}),invites().createIndex({sender:1,createdAt:-1}),invites().createIndex({sender:1,recipient:1,roomInstance:1},{unique:true,partialFilterExpression:{status:"pending"}})]).catch(e=>{indexes=undefined;throw e;});
 await indexes;
}
export class InviteError extends Error{constructor(message:string,public status=400){super(message);}}
async function transaction<T>(fn:(session:ClientSession)=>Promise<T>){
 const session=mongoose.connection.getClient().startSession();try{return await session.withTransaction(()=>fn(session));}finally{await session.endSession();}
}
async function ownProfile(userId:string){
 const existing=await profiles().findOne({_id:userId});if(existing)return existing;
 const u=await User.findById(userId).select("username").lean() as {username?:string}|null;
 if(!u)return null;
 try{await profiles().updateOne({_id:userId},{$setOnInsert:{_id:userId,code:randomBytes(8).toString("hex"),name:u.username?.slice(0,48)||"Bloomora user",avatar:"🌸",bio:"",wallpaper:"sakura",enabled:false,chat:false,configured:false,discover:false} as Profile},{upsert:true});}
 catch(e){if((e as {code?:number}).code!==11000)throw e;}
 return profiles().findOne({_id:userId});
}
async function acceptedFriends(userId:string,session?:ClientSession){
 const rows=await links().find({members:userId,status:"accepted"},{session,projection:{members:1}}).limit(100).toArray();
 const ids=[...new Set(rows.flatMap(r=>r.members.filter(id=>id!==userId)))];
 return profiles().find({_id:{$in:ids},enabled:true},{session,projection:{_id:1,name:1,avatar:1,enabled:1,roomInvitations:1,roomFocusSuspended:1,presenceAt:1,friendPresenceAt:1}}).toArray();
}
async function onlineFriends(people:Profile[],now:number,session?:ClientSession){
 const eligible=people.filter(p=>!p.roomFocusSuspended);
 const ids=eligible.map(p=>p._id);
 if(!ids.length)return new Set<string>();
 const ordinary=eligible.filter(p=>Math.max(p.presenceAt??0,p.friendPresenceAt??0)>=now-120000).map(p=>p._id);
 const personal=await studies().find({_id:{$in:ids},"timer.status":"running","timer.endsAt":{$gt:now},"timer.mode":{$in:["Focus","Short Break","Long Break"]}},{session,projection:{_id:1}}).toArray();
 const shared=await rooms().find({state:"running",endsAt:{$gt:now},$or:[{owner:{$in:ids}},{guests:{$in:ids}}]},{session,projection:{owner:1,guests:1}}).toArray();
 const set=new Set([...ordinary,...personal.map(p=>p._id),...shared.flatMap(r=>[r.owner,...(r.guests??[])])]);
 return new Set(ids.filter(id=>set.has(id)));
}
async function pendingInvites(userId:string,direction:"incoming"|"sent",now:number,me:Profile,accepted:Profile[]){
 if(!me.enabled||(direction==="incoming"&&me.roomInvitations===false))return [];
 const inbound=direction==="incoming";
 const rows=await invites().find({[inbound?"recipient":"sender"]:userId,status:"pending",expiresAt:{$gt:now}}).sort({createdAt:-1}).limit(100).toArray();
 const byId=new Map(accepted.map(p=>[p._id,p]));
 const roomList=await rooms().find({_id:{$in:rows.map(r=>r.roomId)}}).toArray();
 const roomMap=new Map(roomList.map(r=>[r._id,r]));
 return rows.flatMap(i=>{
  const other=byId.get(inbound?i.sender:i.recipient),r=roomMap.get(i.roomId);
  if(!other||!r||!active(r,now)||r.owner!==i.sender||identity(r)!==i.roomInstance||r.revision!==i.roomRevision||(r.guests??[]).includes(i.recipient)||(inbound?me:other).roomInvitations===false)return [];
  return [{invite:i,other,r}];
 });
}
export async function incomingRoomInvitations(userId:string):Promise<IncomingInvitation[]>{
 await ensureIndexes();
 const me=await profiles().findOne({_id:userId});
 if(!me?.enabled||me.roomInvitations===false)return [];
 const accepted=await acceptedFriends(userId);
 return (await pendingInvites(userId,"incoming",Date.now(),me,accepted)).map(({invite:i,other,r})=>({id:i._id,from:summary(other),roomName:r.name,createdAt:i.createdAt,expiresAt:Math.min(i.expiresAt,r.endsAt!)}));
}
export async function invitationSnapshot(userId:string){
 await ensureIndexes();
 const me=await profiles().findOne({_id:userId});
 if(!me?.enabled)return {enabled:me?.roomInvitations!==false,incoming:[],sent:[],onlineFriendIds:[],invitableFriendIds:[]};
 const now=Date.now(),accepted=await acceptedFriends(userId);
 const [incoming,sent,online,owned]=await Promise.all([pendingInvites(userId,"incoming",now,me,accepted),pendingInvites(userId,"sent",now,me,accepted),onlineFriends(accepted,now),rooms().findOne({_id:"room:"+userId,owner:userId})]);
 return {enabled:me.roomInvitations!==false,incoming:incoming.map(({invite:i,other,r}):IncomingInvitation=>({id:i._id,from:summary(other),roomName:r.name,createdAt:i.createdAt,expiresAt:Math.min(i.expiresAt,r.endsAt!)})),sent:sent.map(({invite:i,other,r}):SentInvitation=>({id:i._id,to:summary(other),roomName:r.name,createdAt:i.createdAt,expiresAt:Math.min(i.expiresAt,r.endsAt!)})),onlineFriendIds:[...online],invitableFriendIds:active(owned,now)&&(owned?.guests??[]).length<20?accepted.filter(p=>online.has(p._id)&&p.roomInvitations!==false&&!(owned?.guests??[]).includes(p._id)).map(p=>p._id):[]};
}
export async function invitationSettings(userId:string,enabled:boolean){
 await ensureIndexes();const p=await ownProfile(userId);if(!p)throw new InviteError("Profile unavailable.",403);
 await transaction(async session=>{
  await profiles().updateOne({_id:userId},{$set:{roomInvitations:enabled}},{session});
  if(!enabled)await invites().updateMany({recipient:userId,status:"pending"},{$set:{status:"cancelled",actedAt:Date.now()}},{session});
 });
}
export async function sendRoomInvitation(userId:string,friendId:string){
 await ensureIndexes();
 await transaction(async session=>{
  const now=Date.now();
  const me=await profiles().findOne({_id:userId,enabled:true,roomFocusSuspended:{$ne:true}},{session});
  const friend=await profiles().findOne({_id:friendId,enabled:true,roomInvitations:{$ne:false},roomFocusSuspended:{$ne:true}},{session});
  if(!me||!friend||!await links().findOne({_id:pair(userId,friendId),members:{$all:[userId,friendId]},status:"accepted"},{session,projection:{_id:1}}))throw new InviteError("Only online friends who allow invitations may be invited.",403);
  if(!(await onlineFriends([friend],now,session)).has(friendId))throw new InviteError("This friend is not online.",403);
  const r=await rooms().findOne({_id:"room:"+userId,owner:userId},{session});
  if(!r||!active(r,now)||(r.guests??[]).includes(friendId)||(r.guests??[]).length>=20)throw new InviteError("Room unavailable or friend already joined.",409);
  const instance=identity(r);
  // Serialize sender cooldown and recipient opt-out against concurrent send attempts.
  const sender=await profiles().updateOne({_id:userId,enabled:true,$or:[{lastRoomInviteAt:{$exists:false}},{lastRoomInviteAt:{$lte:now-2000}}]},{$set:{lastRoomInviteAt:now}},{session});
  if(!sender.matchedCount)throw new InviteError("Wait a moment before sending another invitation.",429);
  const target=await profiles().updateOne({_id:friendId,enabled:true,roomInvitations:{$ne:false},roomFocusSuspended:{$ne:true}},{$set:{lastRoomInviteReceivedAt:now}},{session});
  if(!target.matchedCount)throw new InviteError("This friend does not accept invitations.",403);
  await rooms().updateOne({_id:r._id,owner:userId,revision:r.revision,scheduleStartedAt:r.scheduleStartedAt},{$set:{inviteUpdatedAt:now}},{session});
  await invites().updateMany({sender:userId,recipient:friendId,roomInstance:instance,status:"pending",expiresAt:{$lte:now}},{$set:{status:"cancelled",actedAt:now}},{session});
  if(await invites().findOne({sender:userId,recipient:friendId,roomInstance:instance,status:"pending"},{session,projection:{_id:1}}))throw new InviteError("Invitation already pending.",409);
  if(await invites().countDocuments({sender:userId,createdAt:{$gt:now-60000}},{session})>=10||await invites().findOne({sender:userId,recipient:friendId,roomInstance:instance,createdAt:{$gt:now-30000}},{session,projection:{_id:1}}))throw new InviteError("Please wait before inviting again.",429);
  const expiresAt=Math.min(now+600000,r.endsAt!);
  await invites().insertOne({_id:randomUUID(),sender:userId,recipient:friendId,roomId:r._id,roomInstance:instance,roomRevision:r.revision,status:"pending",createdAt:now,expiresAt,purgeAt:new Date(expiresAt+86400000)},{session});
 });
}
export async function respondRoomInvitation(userId:string,id:string,accept:boolean):Promise<string|null>{
 await ensureIndexes();
 return transaction(async session=>{
  const now=Date.now(),i=await invites().findOne({_id:id,recipient:userId,status:"pending",expiresAt:{$gt:now}},{session});
  if(!i)throw new InviteError("Invitation is no longer available.",404);
  if(!accept){await invites().updateOne({_id:id,recipient:userId,status:"pending"},{$set:{status:"declined",actedAt:now}},{session});return null;}
  const me=await profiles().findOne({_id:userId,enabled:true,roomInvitations:{$ne:false},roomFocusSuspended:{$ne:true}},{session});
  const host=await profiles().findOne({_id:i.sender,enabled:true},{session});
  if(!me||!host||!await links().findOne({_id:pair(userId,i.sender),members:{$all:[userId,i.sender]},status:"accepted"},{session,projection:{_id:1}}))throw new InviteError("Invitation is no longer available.",403);
  const room=await rooms().findOne({_id:i.roomId,owner:i.sender,revision:i.roomRevision},{session});
  if(!room||!active(room,now)||identity(room)!==i.roomInstance)throw new InviteError("This room has closed.",409);
  if(!(room.guests??[]).includes(userId)){
   const result=await rooms().updateOne({_id:room._id,owner:i.sender,revision:i.roomRevision,scheduleStartedAt:room.scheduleStartedAt,state:"running",endsAt:{$gt:now},"guests.19":{$exists:false}},{$addToSet:{guests:userId},$set:{inviteUpdatedAt:now}},{session});
   if(!result.matchedCount)throw new InviteError("Room full or unavailable.",409);
   await recordRoomJoin({...room,guests:[...(room.guests??[]),userId]},userId,now,session);
  }
  const result=await invites().updateOne({_id:id,recipient:userId,status:"pending",expiresAt:{$gt:now}},{$set:{status:"accepted",actedAt:now}},{session});
  if(!result.matchedCount)throw new InviteError("Invitation is no longer available.",409);
  return room._id;
 });
}