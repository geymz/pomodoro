import {cache} from "react";
import {cookies} from "next/headers";
import jwt from "jsonwebtoken";
import type {Collection} from "mongodb";
import {connectMongoDB} from "@/lib/mongodb";
import StudyProfile from "@/models/StudyProfile";
import {initialStudy,themeIsUnlocked,sessionSeconds,type Session} from "@/lib/study";
type ThemeProfile={_id:string;theme?:string;focusSecondsTotal?:number;taskXp?:number;sessions?:Session[]};
const profiles=StudyProfile.collection as unknown as Collection<ThemeProfile>;

// Resolve the authenticated account's palette before generating the HTML.
// React's request-scoped cache shares this result between layout and page.
export const getInitialTheme=cache(async():Promise<string>=>{
 try{
  const token=(await cookies()).get("token")?.value;
  if(!token)return initialStudy.theme;
  const p=jwt.verify(token,process.env.JWT_SECRET!) as {id?:unknown};
  if(typeof p.id!=="string"||!/^[a-f0-9]{24}$/i.test(p.id))return initialStudy.theme;
  await connectMongoDB();
  const profile=await profiles.findOne({_id:p.id},{projection:{theme:1,focusSecondsTotal:1,taskXp:1,sessions:1}});
  const focusSeconds=typeof profile?.focusSecondsTotal==="number"?profile.focusSecondsTotal:(profile?.sessions??[]).reduce((n,s)=>n+Math.max(0,sessionSeconds(s)),0);
  const xp=Math.floor(focusSeconds/60)+(profile?.taskXp??0);
  const theme=profile?.theme??initialStudy.theme;
  return themeIsUnlocked(theme,xp)?theme:initialStudy.theme;
 }catch{return initialStudy.theme;}
});
