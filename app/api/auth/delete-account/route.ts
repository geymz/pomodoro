import {NextResponse} from "next/server";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import type {ObjectId} from "mongodb";
import {getActiveUserId} from "@/lib/accountAuth";
import {connectMongoDB} from "@/lib/mongodb";
import User from "@/models/User";
import {recordRoomLeave,recordRoomLeaveAll} from "@/lib/roomFocus";

const result=(message:string,status:number)=>NextResponse.json({message},{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req:Request){
  if(req.headers.get("sec-fetch-site")==="cross-site")return result("Invalid origin.",403);
  const origin=req.headers.get("origin");
  if(origin){try{if(new URL(origin).host!==(req.headers.get("host")||new URL(req.url).host))return result("Invalid origin.",403);}catch{return result("Invalid origin.",403);}}
  if(!req.headers.get("content-type")?.startsWith("application/json"))return result("Invalid request.",415);
  const id=await getActiveUserId();if(!id)return result("Please sign in again.",401);
  let body:unknown;
  try{const raw=await req.text();if(raw.length>2048)return result("Invalid request.",400);body=JSON.parse(raw);}catch{return result("Invalid request.",400);}
  if(!body||typeof body!=="object")return result("Invalid request.",400);
  const input=body as {password?:unknown;confirm?:unknown};
  if(input.confirm!=="DELETE"||typeof input.password!=="string"||!input.password||input.password.length>1024)return result("Enter your password and type DELETE to confirm.",400);
  try{
    await connectMongoDB();
    const owner=await User.findById(id).select("password").lean() as {password?:string}|null;
    if(!owner?.password||!await bcrypt.compare(input.password,owner.password))return result("Incorrect password.",403);
    const db=mongoose.connection.db!;
    const oid=new mongoose.Types.ObjectId(id) as unknown as ObjectId;
    const session=await mongoose.startSession();
    try{
      await session.withTransaction(async()=>{
        // The re-checked password hash and account id bind this operation to its owner.
        const removed=await db.collection<{_id:ObjectId;password:string}>("users").deleteOne({_id:oid,password:owner.password},{session});
        if(removed.deletedCount!==1)throw Error("Account changed");
        await db.collection<{userId:ObjectId}>("dailylogs").deleteMany({userId:oid},{session});
        await db.collection<{userId:ObjectId}>("tasks").deleteMany({userId:oid},{session});
        for(const name of ["studyprofiles","moodleconnections","spotifyplayers","communityprofiles"]){
          await db.collection<{_id:string}>(name).deleteOne({_id:id},{session});
        }
        await db.collection<{members:string[]}>("communitylinks").deleteMany({members:id},{session});
        await db.collection<{sender:string;recipient:string}>("communityintroductions").deleteMany({$or:[{sender:id},{recipient:id}]},{session});
        await db.collection<{sender:string;recipient:string}>("communityinvitations").deleteMany({$or:[{sender:id},{recipient:id}]},{session});
        await db.collection<{_id:string}>("communitychats").deleteMany({_id:{$regex:"^(?:"+id+":[a-f0-9]{24}|[a-f0-9]{24}:"+id+")$"}},{session});
        const rooms=db.collection<{owner:string;guests?:string[];messages?:{sender:string}[]}>("communityrooms");
        const now=Date.now();await recordRoomLeave("room:"+id,null,now,session);await recordRoomLeaveAll(id,now,session);
        await db.collection<{userId:string}>("roomfocusledger").deleteMany({userId:id},{session});
        await db.collection<{userId:string}>("roomrewardclaims").deleteMany({userId:id},{session});
        await rooms.deleteMany({owner:id},{session});
        await db.collection<{roomId:string;members:string[]}>("communityroomclosures").deleteMany({roomId:"room:"+id},{session});
        await db.collection<{roomId:string;members:string[]}>("communityroomclosures").updateMany({members:id},{$pull:{members:id}},{session});
        await db.collection<{owner:string}>("roommedia").deleteMany({owner:id},{session});
        await db.collection<{owner:string}>("roommediablobs").deleteMany({owner:id},{session});
        await rooms.updateMany({$or:[{guests:id},{"messages.sender":id}]},{$pull:{guests:id,messages:{sender:id}}},{session});
        await db.collection<{_id:string;messages?:{sender:string}[]}>("communitychats").updateOne({_id:"general"},{$pull:{messages:{sender:id}}},{session});
      });
    }finally{await session.endSession();}
    const response=NextResponse.json({ok:true},{headers:{"Cache-Control":"no-store"}});
    response.cookies.set("token","",{path:"/",httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",expires:new Date(0),maxAge:0});
    return response;
  }catch{return result("Account could not be deleted. No partial deletion was committed. Please try again.",503);}
}