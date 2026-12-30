import {getActiveUserId} from "@/lib/accountAuth";
import { NextResponse } from "next/server";
import { connectMongoDB } from "@/lib/mongodb";
import StudyProfile from "@/models/StudyProfile";
import { getRewards, markRewardSeen } from "@/lib/rewards";
import {changePlantTheme,plantGrowthSnapshot} from "@/lib/plantGrowth";
import { initialStudy, themes, themeIsUnlocked,type Session } from "@/lib/study";
const identify=getActiveUserId;
const fail = (message: string, status=400) => NextResponse.json({message},{status});
const text = (v: unknown, max: number) => typeof v === "string" && v.length <= max;
const integer = (v: unknown, min:number,max:number) => typeof v === "number" && Number.isInteger(v) && v>=min && v<=max;
const themeValid = (v: unknown) => themes.some(t=>t.id===v);
const shaped = async (id:string,p: {theme?: string;goal?: number;dailyGoal?:number;durations?: typeof initialStudy.durations;rooms?: unknown[];cards?: unknown[];sessions?: unknown[];roomSessions?:unknown[]} | null) => {
  const rewards=await getRewards(id);
  await plantGrowthSnapshot(id);
  const freshRoom=await StudyProfile.collection.findOne({_id:id} as never,{projection:{roomSessions:1,plantBlooms:1}}) as {roomSessions?:Session[];plantBlooms?:Session[]}|null;
  const savedTheme=p?.theme??initialStudy.theme;
  const theme=themeIsUnlocked(savedTheme,rewards.xp)?savedTheme:initialStudy.theme;
  return {...initialStudy,theme,goal:p?.goal??initialStudy.goal,dailyGoal:p?.dailyGoal??120,durations:p?.durations??initialStudy.durations,rooms:p?.rooms??[],cards:p?.cards??[],sessions:[...(p?.sessions??[]),...(freshRoom?.roomSessions??[]),...(freshRoom?.plantBlooms??[])],rewards};
};
export async function GET() {
  const id = await identify(); if (!id) return fail("Unauthorized",401);
  try { await connectMongoDB(); return NextResponse.json(await shaped(id,await StudyProfile.findById(id).lean() as never)); } catch { return fail("Could not load study data",500); }
}
export async function POST(req: Request) {
  const id = await identify(); if (!id) return fail("Unauthorized",401);
  try {
    const b = await req.json();
    if (!b || typeof b !== "object") return fail("Invalid payload");
    await connectMongoDB();
    await StudyProfile.updateOne({_id:id},{$setOnInsert:{_id:id}},{upsert:true});
    let update: Record<string, unknown> = {};
    let query: Record<string, unknown> = {_id:id};
    if(b.action==="rewardSeen"){if(!(await markRewardSeen(id,b.level)))return fail("Invalid reward level");return NextResponse.json(await shaped(id,await StudyProfile.findById(id).lean() as never));} else if (b.action === "settings") {
      const set:Record<string,unknown> = {};
      if (b.theme !== undefined) { if (!themeValid(b.theme)) return fail("Invalid theme"); const rewards=await getRewards(id);if(!themeIsUnlocked(b.theme,rewards.xp))return fail("This theme is still locked. Keep focusing to unlock it.",403);set.theme=b.theme; }
      if (b.goal !== undefined) { if (!integer(b.goal,5,720)) return fail("Invalid goal"); set.goal=b.goal; }
      if (b.durations !== undefined) { const d=b.durations; if(!d || !integer(d.focus,1,180)||!integer(d.short,1,60)||!integer(d.long,1,60)) return fail("Invalid duration"); set.durations={focus:d.focus,short:d.short,long:d.long}; }
      if (!Object.keys(set).length) return fail("No settings"); if(b.theme!==undefined){if(!await changePlantTheme(id,set))return fail("Could not save theme",409);return NextResponse.json(await shaped(id,await StudyProfile.findById(id).lean() as never));} update={$set:set};
    } else if (b.action === "session") {
      return fail("Focus sessions are recorded through the shared timer.",400);
    } else if (b.action === "room") {
      const r=b.room;
      if(!r||!text(r.id,80)||!text(r.name,80)||!r.name.trim()||!text(r.notes,15000)||!Array.isArray(r.tasks)||r.tasks.length>200||!r.tasks.every((t: {id:unknown;text:unknown;done:unknown})=>t&&text(t.id,80)&&text(t.text,500)&&typeof t.done==="boolean")) return fail("Invalid room");
      const clean={id:r.id,name:r.name.trim(),notes:r.notes,tasks:r.tasks.map((t:{id:string;text:string;done:boolean})=>({id:t.id,text:t.text,done:t.done}))};
      const existing=await StudyProfile.exists({_id:id,"rooms.id":r.id});
      if(existing){query={"_id":id,"rooms.id":r.id};update={$set:{"rooms.$":clean}};}
      else { query={"_id":id,"rooms.id":{$ne:r.id},"rooms.49":{$exists:false}};update={$push:{rooms:clean}}; }
    } else if (b.action === "card") {
      const c=b.card;
      if(!c||!text(c.id,80)||!text(c.question,1500)||!c.question.trim()||!text(c.answer,4000)||!c.answer.trim()||!text(c.roomId,80)||!integer(c.level,0,5)||!text(c.due,40)||!Number.isFinite(Date.parse(c.due))) return fail("Invalid card");
      const clean={id:c.id,question:c.question,answer:c.answer,roomId:c.roomId,level:c.level,due:c.due};
      const existing=await StudyProfile.exists({_id:id,"cards.id":c.id});
      if(existing){query={"_id":id,"cards.id":c.id};update={$set:{"cards.$":clean}};}
      else { query={"_id":id,"cards.id":{$ne:c.id},"cards.499":{$exists:false}};update={$push:{cards:clean}}; }
    } else if (b.action === "deleteRoom" || b.action === "deleteCard") {
      if(!text(b.id,80)) return fail("Invalid ID");
      update={$pull:{[b.action==="deleteRoom"?"rooms":"cards"]:{id:b.id}}};
    } else return fail("Unknown action");
    const result=await StudyProfile.updateOne(query,update);
    if(!result.matchedCount) return fail("Limit reached or item missing",409);
    return NextResponse.json(await shaped(id,await StudyProfile.findById(id).lean() as never));
  } catch { return fail("Could not save study data",500); }
}
