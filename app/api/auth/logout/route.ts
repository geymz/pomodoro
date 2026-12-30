import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import jwt from "jsonwebtoken";
import type { Collection } from "mongodb";
import { connectMongoDB } from "@/lib/mongodb";
import StudyProfile from "@/models/StudyProfile";
import {personalFocusWindow,suspendRoomFocus} from "@/lib/roomFocus";
import type { AccountTimer } from "@/lib/study";

type Profile={_id:string;timer?:AccountTimer|null;timerRevision?:number;roomRewardRevision?:number;plantState?:{version?:number}};
const profiles=StudyProfile.collection as unknown as Collection<Profile>;
async function accountId(){
  try{
    const token=(await cookies()).get("token")?.value;
    if(!token||!process.env.JWT_SECRET)return null;
    const payload=jwt.verify(token,process.env.JWT_SECRET) as {id?:unknown};
    return typeof payload.id==="string"&&/^[a-f0-9]{24}$/i.test(payload.id)?payload.id:null;
  }catch{return null;}
}
// Pause on the server using the account's actual timer, even if this tab is stale.
async function pauseActive(id:string,now:number){
  await connectMongoDB();
  for(let attempt=0;attempt<6;attempt++){
    const profile=await profiles.findOne({_id:id},{projection:{timer:1,timerRevision:1,roomRewardRevision:1,"plantState.version":1}});
    const timer=profile?.timer;
    if(!timer||timer.status!=="running"||!timer.endsAt)return true;
    const remaining=Math.max(0,Math.min(timer.durationSeconds,Math.ceil((timer.endsAt-now)/1000)));
    if(remaining===0)return true; // Completed before logout; next timer fetch reconciles exactly once.
    const revision=profile?.timerRevision??0;
    const reward=profile?.roomRewardRevision??0,plant=profile?.plantState?.version??0;
    const query={_id:id,$and:[revision===0?{$or:[{timerRevision:0},{timerRevision:{$exists:false}}]}:{timerRevision:revision},reward===0?{$or:[{roomRewardRevision:0},{roomRewardRevision:{$exists:false}}]}:{roomRewardRevision:reward},plant===0?{$or:[{"plantState.version":0},{"plantState.version":{$exists:false}}]}:{"plantState.version":plant}]};
    const window=personalFocusWindow(timer,now);
    const result=await profiles.updateOne({...query,"timer.id":timer.id,"timer.status":"running"},{$set:{timer:{...timer,status:"paused",endsAt:null,remainingSeconds:remaining}},$inc:{timerRevision:1},...(window?{$push:{focusIntervals:{$each:[window],$slice:-5000}}}:{})} as never);
    if(result.modifiedCount)return true;
  }
  return false;
}

export async function POST(req: Request) {
  // Reject cross-site logout requests; accept same-origin requests only.
  const origin = req.headers.get("origin");
  const host = req.headers.get("host") || new URL(req.url).host;
  if (req.headers.get("sec-fetch-site") === "cross-site")
    return NextResponse.json({message:"Invalid origin"},{status:403});
  if(origin){
    try{
      if(new URL(origin).host!==host)return NextResponse.json({message:"Invalid origin"},{status:403});
    }catch{return NextResponse.json({message:"Invalid origin"},{status:403});}
  }
  const now=Date.now();
  const id=await accountId();
  if(id){
    try{if(!await pauseActive(id,now))throw Error();await suspendRoomFocus(id,now);}
    catch{return NextResponse.json({message:"Could not pause your timer. Please retry logging out."},{status:503});}
  }
  const response=NextResponse.json({ok:true},{headers:{"Cache-Control":"no-store"}});
  response.cookies.set("token","",{path:"/",httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",maxAge:0,expires:new Date(0)});
  return response;
}