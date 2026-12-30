import mongoose from "mongoose";
import {randomUUID} from "node:crypto";
import type {ClientSession} from "mongodb";
import {recordRoomLeave} from "@/lib/roomFocus";

type ExpiringRoom={_id:string;owner:string;guests?:string[];name:string;state:string;endsAt:number|null;revision:number};
export type RoomClosure={_id:string;roomId:string;members:string[];name:string;reason:"complete"|"closed";endsAt:number|null;closedAt:number;revision:number;expiresAt:Date};
const db=()=>mongoose.connection.db!;
const rooms=()=>db().collection<ExpiringRoom>("communityrooms");
const closures=()=>db().collection<RoomClosure>("communityroomclosures");
let indexes:Promise<unknown>|undefined;
async function ensureIndexes(){
 if(!indexes)indexes=Promise.all([closures().createIndex({expiresAt:1},{expireAfterSeconds:0}),closures().createIndex({members:1,closedAt:-1})]).catch(e=>{indexes=undefined;throw e;});
 await indexes;
}
export async function closeRoomInTransaction(roomId:string,owner:string,session:ClientSession,onlyExpired=false){
 const now=Date.now();
 const room=await rooms().findOne({_id:roomId,owner},{session});
 if(!room)return;
 const complete=room.state==="running"&&typeof room.endsAt==="number"&&room.endsAt<=now;
 if(onlyExpired&&!complete)return;
 const closedAt=complete?room.endsAt!:now;
 // The actual end, not the time a client happened to query, stops focus credit.
 await recordRoomLeave(roomId,null,closedAt,session);
 const deleted=await rooms().deleteOne({_id:roomId,owner},{session});
 if(!deleted.deletedCount)return;
 await db().collection<{_id:string;owner:string}>("roommedia").deleteOne({_id:roomId,owner},{session});
 await db().collection("roommediablobs").deleteMany({roomId,owner},{session});
 await closures().insertOne({_id:randomUUID(),roomId,members:[...new Set([owner,...(room.guests??[])])],name:room.name,reason:complete?"complete":"closed",endsAt:complete?room.endsAt:null,closedAt,revision:room.revision,expiresAt:new Date(now+86400000)},{session});
}
export async function expireRoomsForUser(id:string){
 await ensureIndexes();
 const expired=await rooms().find({state:"running",endsAt:{$lte:Date.now(),$ne:null},$or:[{owner:id},{guests:id}]},{projection:{_id:1,owner:1}}).limit(100).toArray();
 for(const room of expired){
  const session=mongoose.connection.getClient().startSession();
  try{await session.withTransaction(()=>closeRoomInTransaction(room._id,room.owner,session,true));}
  finally{await session.endSession();}
 }
}
