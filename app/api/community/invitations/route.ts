import {NextResponse} from "next/server";
import {getActiveUserId} from "@/lib/accountAuth";
import {InviteError,invitationSettings,invitationSnapshot,respondRoomInvitation,sendRoomInvitation,validFriendId,validInvitationId} from "@/lib/roomInvitations";
export const runtime="nodejs";
const json=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:{"Cache-Control":"private, no-store, max-age=0"}});
const fail=(message:string,status=400)=>json({message},status);
function error(e:unknown){return e instanceof InviteError?fail(e.message,e.status):fail("Room invitations unavailable.",500);}
export async function GET(){
 const id=await getActiveUserId();if(!id)return fail("Sign in first.",401);
 try{return json(await invitationSnapshot(id));}catch(e){return error(e);}
}
export async function POST(req:Request){
 try{
  if(req.headers.get("sec-fetch-site")==="cross-site")return fail("Invalid origin.",403);
  const origin=req.headers.get("origin");if(origin){try{if(new URL(origin).host!==(req.headers.get("host")||new URL(req.url).host))return fail("Invalid origin.",403);}catch{return fail("Invalid origin.",403);}}
  if(!req.headers.get("content-type")?.startsWith("application/json"))return fail("Invalid request.",415);
  const id=await getActiveUserId();if(!id)return fail("Sign in first.",401);
  const raw=await req.text();if(raw.length>1024)return fail("Invalid request.",413);
  let body:Record<string,unknown>;try{body=JSON.parse(raw);}catch{return fail("Invalid request.");}
  if(!body||typeof body!=="object"||Array.isArray(body))return fail("Invalid request.");
  let roomId:string|null=null;
  if(body.action==="settings"&&typeof body.enabled==="boolean")await invitationSettings(id,body.enabled);
  else if(body.action==="invite"&&validFriendId(body.friendId)&&body.friendId!==id)await sendRoomInvitation(id,body.friendId);
  else if((body.action==="accept"||body.action==="decline")&&validInvitationId(body.id))roomId=await respondRoomInvitation(id,body.id,body.action==="accept");
  else return fail("Invalid invitation action.");
  return json({...await invitationSnapshot(id),...(roomId?{roomId}:{})});
 }catch(e){return error(e);}
}