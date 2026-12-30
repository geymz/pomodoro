import mongoose from "mongoose";
import type {ClientSession} from "mongodb";

export type RoomVisibility="public"|"friends"|"link";
export type JoinedRoomAccess={owner:string;guests?:string[];visibility?:unknown;state?:string;endsAt?:number|null};

/** Legacy, absent, and unknown visibility values remain friends-only. */
export function roomVisibility(room:{visibility?:unknown}):RoomVisibility{
 return room.visibility==="public"||room.visibility==="link"?room.visibility:"friends";
}
export function roomAccessActive(room:JoinedRoomAccess,now=Date.now()){
 return room.state!=="complete"&&!(room.state==="running"&&typeof room.endsAt==="number"&&room.endsAt<=now);
}
const pair=(a:string,b:string)=>[a,b].sort().join(":");
/**
 * Authorize actual room members. A public directory entry or knowledge of a room ID
 * does not itself grant access to chat, roster, backdrop, music, or focus credit.
 * Link and invitation admission must have established persisted membership through
 * the room admission API before calling this helper.
 */
export async function filterAccessibleJoinedRooms<T extends JoinedRoomAccess>(userId:string,rooms:T[],session?:ClientSession):Promise<T[]>{
 const matches=rooms.filter(room=>roomAccessActive(room)&&typeof room.owner==="string"&&room.owner&&(userId===room.owner||Array.isArray(room.guests)&&room.guests.includes(userId)));
 if(!matches.length)return [];
 const ids=[...new Set([userId,...matches.map(r=>r.owner)])],db=mongoose.connection.db!;
 const active=await db.collection<{_id:string;enabled:boolean}>("communityprofiles").find({_id:{$in:ids},enabled:true},{session,projection:{_id:1}}).toArray();
 const enabled=new Set(active.map(p=>p._id));
 if(!enabled.has(userId))return [];
 const hostKeys=[...new Set(matches.filter(room=>userId!==room.owner&&enabled.has(room.owner)&&roomVisibility(room)==="friends").map(r=>pair(userId,r.owner)))];
 const accepted=hostKeys.length?await db.collection<{_id:string;members:string[];status:string}>("communitylinks").find({_id:{$in:hostKeys},members:userId,status:"accepted"},{session,projection:{_id:1,members:1}}).toArray():[];
 const links=new Map(accepted.map(l=>[l._id,l.members]));
 return matches.filter(room=>enabled.has(room.owner)&&(room.owner===userId||roomVisibility(room)!=="friends"||links.get(pair(userId,room.owner))?.includes(room.owner)));
}
export async function canAccessJoinedRoom(userId:string,room:JoinedRoomAccess,session?:ClientSession):Promise<boolean>{
 return (await filterAccessibleJoinedRooms(userId,[room],session)).length===1;
}