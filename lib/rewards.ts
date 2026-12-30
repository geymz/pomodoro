import type { Collection } from "mongodb";
import StudyProfile from "@/models/StudyProfile";
import {reconcileRoomRewards} from "@/lib/roomRewards";
import { initialStudy, sessionSeconds, rewardLevel, type Session, type Rewards } from "@/lib/study";

type RewardDoc={_id:string;sessions?:Session[];focusSecondsTotal?:number;roomFocusSecondsTotal?:number;taskXp?:number;celebratedLevel?:number;rewardedTaskKeys?:string[];taskRewardDaily?:Record<string,number>};
const profiles=StudyProfile.collection as unknown as Collection<RewardDoc>;
const nonnegative=(n:unknown)=>typeof n==="number"&&Number.isFinite(n)&&n>=0?Math.floor(n):0;

// Migrate existing accounts once. Thereafter timer completion increases this
// total atomically, so deleting old journal entries cannot revoke a theme.
export async function ensureFocusTotal(id:string):Promise<number>{
 const doc=await profiles.findOne({_id:id},{projection:{focusSecondsTotal:1}});
 if(!doc)return 0;
 if(typeof doc.focusSecondsTotal==="number")return nonnegative(doc.focusSecondsTotal);
 const history=await profiles.findOne({_id:id},{projection:{sessions:1,focusSecondsTotal:1}});
 if(typeof history?.focusSecondsTotal==="number")return nonnegative(history.focusSecondsTotal);
 const total=(history?.sessions??[]).reduce((sum,s)=>sum+nonnegative(sessionSeconds(s)),0);
 await profiles.updateOne({_id:id,focusSecondsTotal:{$exists:false}},{$set:{focusSecondsTotal:total}});
 const latest=await profiles.findOne({_id:id},{projection:{focusSecondsTotal:1}});
 return nonnegative(latest?.focusSecondsTotal);
}
export async function getRewards(id:string,reconcile=true):Promise<Rewards>{
 if(reconcile)await reconcileRoomRewards(id);
 const doc=await profiles.findOne({_id:id},{projection:{focusSecondsTotal:1,taskXp:1,celebratedLevel:1,roomFocusSecondsTotal:1}});
 let personalSeconds=nonnegative(doc?.focusSecondsTotal);
 if(typeof doc?.focusSecondsTotal!=="number"){
  if(reconcile)personalSeconds=await ensureFocusTotal(id);
  else if(doc){
   const legacy=await profiles.findOne({_id:id},{projection:{sessions:1}});
   personalSeconds=(legacy?.sessions??[]).reduce((n,s)=>n+nonnegative(sessionSeconds(s)),0);
  }
 }
 const taskXp=nonnegative(doc?.taskXp),focusSeconds=personalSeconds+nonnegative(doc?.roomFocusSecondsTotal);
 return {xp:Math.floor(focusSeconds/60)+taskXp,focusSeconds,taskXp,celebratedLevel:Math.max(1,nonnegative(doc?.celebratedLevel))};
}
export async function rewardCompletedTasks(id:string,date:string,tasks:unknown){
 if(!Array.isArray(tasks)||!/^\d{4}-\d{2}-\d{2}$/.test(date))return;
 const completed=tasks.filter((t):t is {id:number;text:string;completed:true}=>!!t&&typeof t==="object"&&Number.isSafeInteger(t.id)&&typeof t.text==="string"&&!!t.text.trim()&&t.completed===true);
 if(!completed.length)return;
 try{await profiles.updateOne({_id:id},{$setOnInsert:{_id:id,...initialStudy,focusSecondsTotal:0,taskXp:0}},{upsert:true});}catch(e){if((e as {code?:number}).code!==11000)throw e;}
 const daily="taskRewardDaily."+date;
 // Repeat toggles cannot earn XP again; at most four task bonuses per day.
 const earned=await profiles.findOne({_id:id},{projection:{rewardedTaskKeys:1,taskRewardDaily:1}});
 const remaining=Math.max(0,4-(earned?.taskRewardDaily?.[date]??0));
 const keys=new Set(earned?.rewardedTaskKeys??[]);
 for(const task of completed.filter(t=>!keys.has(date+":"+t.id)).slice(0,remaining)){
  const key=date+":"+task.id;
  await profiles.updateOne({_id:id,rewardedTaskKeys:{$ne:key},$or:[{[daily]:{$exists:false}},{[daily]:{$lt:4}}]},{$addToSet:{rewardedTaskKeys:key},$inc:{taskXp:5,[daily]:1}});
 }
}

export async function markRewardSeen(id:string,level:number):Promise<boolean>{
 const r=await getRewards(id);
 if(!Number.isInteger(level)||level<1||level>rewardLevel(r.xp))return false;
 await profiles.updateOne({_id:id},{$max:{celebratedLevel:level}});
 return true;
}