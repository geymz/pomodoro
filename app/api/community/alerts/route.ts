import {NextResponse} from "next/server";
import mongoose from "mongoose";
import {getActiveUserId} from "@/lib/accountAuth";
import type {AccountTimer} from "@/lib/study";
import {roomPhaseAt,type RoomScheduleSource} from "@/lib/communityRoomSchedule";
import {expireRoomsForUser,type RoomClosure} from "@/lib/roomExpiry";
import {incomingRoomInvitations} from "@/lib/roomInvitations";
import {filterAccessibleJoinedRooms,type RoomVisibility} from "@/lib/roomAccess";

export async function GET(){
 const id=await getActiveUserId();if(!id)return NextResponse.json({message:"Unauthorized"},{status:401});
 try{
  const db=mongoose.connection.db!;
  const profile=await db.collection<{_id:string;enabled:boolean;chat?:boolean}>("communityprofiles").findOne({_id:id},{projection:{enabled:1,chat:1}});
  const study=await db.collection<{_id:string;timer?:AccountTimer|null}>("studyprofiles").findOne({_id:id},{projection:{timer:1}});
  const timer=study?.timer?{id:study.timer.id,status:study.timer.status,mode:study.timer.mode,endsAt:study.timer.endsAt}:null;
  let messages:{id:string;peerId:string;name:string;count:number;at:number}[]=[];
  let joinedRooms:{id:string;name:string;mine:boolean}[]=[];
  let requests:{id:string;name:string}[]=[],rooms:{id:string;name:string;endsAt:number;revision:number;phase:"focus"|"break"|"complete";closed?:boolean}[]=[];
  let closedRooms:{id:string;name:string;closedAt:number}[]=[];let invitations:{id:string;name:string;roomName:string}[]=[];
  if(profile?.enabled){
    await expireRoomsForUser(id);
    invitations=(await incomingRoomInvitations(id)).map(i=>({id:i.id,name:i.from.name,roomName:i.roomName}));
    const links=await db.collection<{_id:string;members:string[];sender:string;status:string}>("communitylinks").find({status:"pending",members:id,sender:{$ne:id}},{projection:{_id:1,sender:1}}).limit(100).toArray();
    const senders=links.map(x=>x.sender);
    const people=await db.collection<{_id:string;name:string;enabled:boolean}>("communityprofiles").find({_id:{$in:senders},enabled:true},{projection:{name:1}}).toArray();
    const byId=new Map(people.map(p=>[p._id,p.name]));
    requests=links.flatMap(l=>byId.has(l.sender)?[{id:l._id,name:byId.get(l.sender)!}]:[]);
    if(profile.chat){
      const recent=await db.collection("communitylinks").aggregate<{count:number;latest:{id:string;sender:string;at:number}}>([
        {$match:{members:id,status:"accepted"}},
        {$project:{unread:{$filter:{input:{$ifNull:["$messages",[]]},as:"m",cond:{$and:[{$ne:["$$m.sender",id]},{$gt:["$$m.at",{$ifNull:["$readAt."+id,0]}]}]}}}}},
        {$project:{count:{$size:"$unread"},latest:{$arrayElemAt:["$unread",-1]}}},
        {$match:{count:{$gt:0}}},{$limit:100}
      ]).toArray();
      const peers=await db.collection<{_id:string;name:string}>("communityprofiles").find({_id:{$in:recent.map(r=>r.latest.sender)},enabled:true,chat:true},{projection:{name:1}}).toArray();
      const names=new Map(peers.map(p=>[p._id,p.name]));
      messages=recent.flatMap(r=>names.has(r.latest.sender)?[{id:r.latest.id,peerId:r.latest.sender,name:names.get(r.latest.sender)!,count:r.count,at:r.latest.at}]:[]);
    }
    const roomList=await filterAccessibleJoinedRooms(id,await db.collection<RoomScheduleSource&{_id:string;owner:string;guests?:string[];name:string;revision:number;visibility?:RoomVisibility}>("communityrooms").find({$or:[{owner:id},{guests:id}]},{projection:{_id:1,owner:1,guests:1,visibility:1,name:1,state:1,endsAt:1,revision:1,minutes:1,sets:1,breakMinutes:1,scheduleStartedAt:1,remaining:1}}).limit(100).toArray());
    joinedRooms=roomList.map(r=>({id:r._id,name:r.name,mine:r.owner===id}));
        const now=Date.now();
    rooms=roomList.flatMap(r=>{
      if(r.state!=="running"||typeof r.endsAt!=="number"||r.endsAt<=now-60000)return [];
      const phase=roomPhaseAt(r,now), events:{id:string;name:string;endsAt:number;revision:number;phase:"focus"|"break"|"complete";closed?:boolean}[]=[];
      const add=(endsAt:number,kind:"focus"|"break"|"complete")=>{if(!events.some(e=>e.endsAt===endsAt))events.push({id:r._id,name:r.name,endsAt,revision:r.revision,phase:kind});};
      if(phase.state==="complete"){add(r.endsAt,"complete");return events;}
      if(phase.state==="running"&&phase.endsAt!==null&&phase.phase){
        add(phase.endsAt,phase.endsAt===r.endsAt?"complete":phase.phase);
        const phaseStart=phase.endsAt-phase.phaseDurationSeconds*1000;
        if(phase.scheduleStartedAt!==null&&phaseStart>phase.scheduleStartedAt&&phaseStart>now-60000){
          const previous=roomPhaseAt(r,phaseStart-1);if(previous.endsAt===phaseStart&&previous.phase)add(phaseStart,previous.phase);
        }
      }
      return events;
    });
    const closures=await db.collection<RoomClosure>("communityroomclosures").find({members:id,closedAt:{$gt:now-60000}},{projection:{_id:1,roomId:1,name:1,reason:1,endsAt:1,closedAt:1,revision:1}}).sort({closedAt:-1}).limit(100).toArray();
    closedRooms=closures.filter(c=>c.reason==="closed").map(c=>({id:c._id,name:c.name,closedAt:c.closedAt}));
    for(const c of closures){if(c.reason==="complete"&&typeof c.endsAt==="number"&&!rooms.some(r=>r.id===c.roomId&&r.revision===c.revision&&r.endsAt===c.endsAt))rooms.push({id:c.roomId,name:c.name,endsAt:c.endsAt,revision:c.revision,phase:"complete",closed:true});}
  }
  return NextResponse.json({requests,rooms,joinedRooms,closedRooms,invitations,timer,messages,unread:messages.reduce((n,m)=>n+m.count,0),serverTime:Date.now()},{headers:{"Cache-Control":"private, no-store"}});
 }catch{return NextResponse.json({message:"Alerts unavailable"},{status:503});}
}