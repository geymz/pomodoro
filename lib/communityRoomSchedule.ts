// Authoritative shared-room schedule. All times are absolute milliseconds.
export const ROOM_MAX_SETS=12,ROOM_MAX_TOTAL_MINUTES=720;
export type RoomPlan={minutes:number;sets:number;breakMinutes:number;totalSeconds:number;focusSeconds:number;breakSeconds:number};
export type RoomScheduleSource={minutes:number;sets?:number;breakMinutes?:number;state:string;endsAt?:number|null;remaining?:number;scheduleStartedAt?:number|null};
export type RoomPhase={state:"idle"|"running"|"complete";phase:"focus"|"break"|null;currentSet:number;sets:number;breakMinutes:number;phaseDurationSeconds:number;remaining:number;endsAt:number|null;scheduleStartedAt:number|null;scheduleEndsAt:number|null};
const integer=(v:unknown,min:number,max:number):v is number=>typeof v==="number"&&Number.isInteger(v)&&v>=min&&v<=max;
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
export function validateRoomPlan(minutes:unknown,sets:unknown=1,breakMinutes:unknown=undefined):RoomPlan|null{
 if(!integer(minutes,1,180)||!integer(sets,1,ROOM_MAX_SETS))return null;
 if(breakMinutes!==undefined&&!integer(breakMinutes,0,60))return null;
 const rest=sets===1?0:(breakMinutes??5);
 if(!integer(rest,sets===1?0:1,60))return null;
 const total=minutes*sets+rest*(sets-1);if(total>ROOM_MAX_TOTAL_MINUTES)return null;
 return {minutes,sets,breakMinutes:rest,totalSeconds:total*60,focusSeconds:minutes*60,breakSeconds:rest*60};
}
export function roomPlan(room:RoomScheduleSource):RoomPlan{
 return validateRoomPlan(room.minutes,room.sets??1,room.breakMinutes)??validateRoomPlan(integer(room.minutes,1,180)?room.minutes:25,1,0)!;
}
export function roomPhaseAt(room:RoomScheduleSource,now=Date.now()):RoomPhase{
 const plan=roomPlan(room),{sets,breakMinutes,focusSeconds,breakSeconds,totalSeconds}=plan;
 const oldPaused=room.state==="paused"&&sets===1&&!finite(room.scheduleStartedAt);
 const idleRemaining=oldPaused&&finite(room.remaining)?Math.max(0,Math.min(focusSeconds,Math.ceil(room.remaining))):focusSeconds;
 const idle:RoomPhase={state:"idle",phase:null,currentSet:1,sets,breakMinutes,phaseDurationSeconds:focusSeconds,remaining:idleRemaining,endsAt:null,scheduleStartedAt:null,scheduleEndsAt:null};
 const started=finite(room.scheduleStartedAt)?room.scheduleStartedAt:room.state==="running"&&finite(room.endsAt)?room.endsAt-totalSeconds*1000:null;
 if(started===null)return idle;
 // Legacy records retain their stored final deadline. New schedules store the total deadline.
 const finish=finite(room.endsAt)?room.endsAt:started+totalSeconds*1000;
 if(now>=finish||room.state!=="running")return {...idle,state:"complete",currentSet:sets,remaining:0,scheduleStartedAt:started,scheduleEndsAt:finish};
 const cycleMs=(focusSeconds+breakSeconds)*1000;
 const elapsed=Math.max(0,now-started),currentSet=Math.min(sets,Math.floor(elapsed/cycleMs)+1);
 const setStart=started+(currentSet-1)*cycleMs,focusEnd=setStart+focusSeconds*1000;
 const isBreak=currentSet<sets&&now>=focusEnd;
 const endsAt=Math.min(finish,isBreak?setStart+cycleMs:focusEnd);
 return {state:"running",phase:isBreak?"break":"focus",currentSet,sets,breakMinutes,phaseDurationSeconds:isBreak?breakSeconds:focusSeconds,
   remaining:Math.max(0,Math.ceil((endsAt-now)/1000)),endsAt,scheduleStartedAt:started,scheduleEndsAt:finish};
}
export function roomStartUpdate(room:RoomScheduleSource,now=Date.now()){
 if(finite(room.scheduleStartedAt)||room.state==="running"||room.state==="complete")return null;
 const plan=roomPlan(room);
 // Old paused one-set sessions can finish the original remaining time; no future pauses are allowed.
 const remaining=room.state==="paused"&&plan.sets===1&&finite(room.remaining)?Math.max(1,Math.min(plan.focusSeconds,room.remaining)):plan.focusSeconds;
 const scheduleStartedAt=now-(plan.focusSeconds-remaining)*1000;
 return {state:"running" as const,sets:plan.sets,breakMinutes:plan.breakMinutes,scheduleStartedAt,endsAt:scheduleStartedAt+plan.totalSeconds*1000,remaining};
}
