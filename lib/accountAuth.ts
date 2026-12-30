import {cookies} from "next/headers";
import jwt from "jsonwebtoken";
import {connectMongoDB} from "@/lib/mongodb";
import User from "@/models/User";

/** Existing JWTs must no longer authenticate after account removal. */
export async function getActiveUserId():Promise<string|null>{
  try{
    const token=(await cookies()).get("token")?.value;
    if(!token||!process.env.JWT_SECRET)return null;
    const payload=jwt.verify(token,process.env.JWT_SECRET) as {id?:unknown};
    if(typeof payload.id!=="string"||!(/^[a-f0-9]{24}$/i.test(payload.id)))return null;
    await connectMongoDB();
    return await User.exists({_id:payload.id})?payload.id:null;
  }catch{return null;}
}