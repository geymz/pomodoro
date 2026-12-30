import {randomUUID} from "node:crypto";
import {activeAccount,authorizedRoom,blobs,mediaBlobLength,readMediaRange,deleteMediaVersions,errorResponse,fail,json,media,MediaError,moderateImage,parseMultipart,profiles,roomMetadata,rooms,sanitize,storeMediaBlob,transaction,validMediaId,validOrigin,validRoom,type Media} from "@/lib/roomMedia";
export const runtime="nodejs";

export async function GET(req:Request){
 try{const me=await activeAccount();if(!me)return fail("Sign in first.",401);
  const room=await authorizedRoom(me,new URL(req.url).searchParams.get("roomId"));if(!room)return fail("Join this room first.",403);
  return json(await roomMetadata(room,me));
 }catch(e){return errorResponse(e);}
}
export async function POST(req:Request){
 try{
  if(!validOrigin(req))return fail("Invalid origin.",403);
  const me=await activeAccount();if(!me)return fail("Sign in first.",401);
  const form=await parseMultipart(req),roomId=form.get("roomId"),file=form.get("file");
  if(!validRoom(roomId)||!file||typeof file==="string"||form.get("acknowledge")!=="yes")return fail("Confirm automated moderation and choose a file.");
  if(form.getAll("file").length!==1)return fail("Choose just one file.");
  const room=await authorizedRoom(me,roomId);if(!room||room.owner!==me)return fail("Only the room host may upload media.",403);
  const p=await profiles().findOne({_id:me},{projection:{mediaUploadsBlocked:1}});if(p?.mediaUploadsBlocked)return fail("Your upload access is restricted.",403);
  const normalized=await sanitize(file);
  const now=Date.now(),gate=await profiles().updateOne({_id:me,enabled:true,mediaUploadsBlocked:{$ne:true},$or:[{lastMediaUploadAt:{$exists:false}},{lastMediaUploadAt:{$lte:now-5000}}]},{$set:{lastMediaUploadAt:now}});
  if(!gate.matchedCount)return fail("Please wait a few seconds before uploading again.",429);
  const decision=await moderateImage(normalized.kind,normalized.bytes);
  const item:Media={id:randomUUID(),kind:normalized.kind,mime:normalized.mime,createdAt:Date.now(),...decision};
  await transaction(async session=>{
   const r=await authorizedRoom(me,roomId,session);if(!r||r.owner!==me)throw new MediaError("Only the room host may upload media.",403);
   await rooms().updateOne({_id:roomId,owner:me},{$set:{mediaUpdatedAt:Date.now()}},{session});
   const owner=await profiles().findOne({_id:me},{session,projection:{mediaUploadsBlocked:1}});if(owner?.mediaUploadsBlocked)throw new MediaError("Your upload access is restricted.",403);
   const old=await media().findOne({_id:roomId,owner:me},{session});if(old?.blocked)throw new MediaError("Your upload access is restricted.",403);
   await storeMediaBlob({id:item.id,roomId,owner:me,mime:item.mime,bytes:normalized.bytes},session);
   if(item.state==="approved"){
    await media().updateOne({_id:roomId,owner:me},{$set:{approved:item},$unset:{pending:""}},{session,upsert:true});
    const ids=[old?.pending?.id,old?.approved?.id].filter((v):v is string=>!!v);
    await deleteMediaVersions(roomId,me,ids,session);
   }else{
    await media().updateOne({_id:roomId,owner:me},{$set:{pending:item}},{session,upsert:true});
    if(old?.pending?.id)await deleteMediaVersions(roomId,me,[old.pending.id],session);
   }
  });
  return json(await roomMetadata(room,me),201);
 }catch(e){return errorResponse(e);}
}
export async function DELETE(req:Request){
 try{
  if(!validOrigin(req))return fail("Invalid origin.",403);
  const me=await activeAccount();if(!me)return fail("Sign in first.",401);
  if(!req.headers.get("content-type")?.startsWith("application/json"))return fail("Invalid request.",415);
  const body=await req.json();const {roomId,id}=body??{};
  if(!validRoom(roomId)||!validMediaId(id))return fail("Invalid media.");
  const room=await authorizedRoom(me,roomId);if(!room||room.owner!==me)return fail("Only the room host may remove media.",403);
  await transaction(async session=>{
   const r=await authorizedRoom(me,roomId,session);if(!r||r.owner!==me)throw new MediaError("Only the room host may remove media.",403);
   await rooms().updateOne({_id:roomId,owner:me},{$set:{mediaUpdatedAt:Date.now()}},{session});
   const old=await media().findOne({_id:roomId,owner:me},{session});
   const slot=old?.pending?.id===id?"pending":old?.approved?.id===id?"approved":null;
   if(!slot)throw new MediaError("Media no longer available.",404);
   await media().updateOne({_id:roomId,owner:me,[slot+".id"]:id},{$unset:{[slot]:""}},{session});
   await deleteMediaVersions(roomId,me,[id],session);
  });
  return json(await roomMetadata(room,me));
 }catch(e){return errorResponse(e);}
}
export async function PATCH(req:Request){
 try{
  if(!validOrigin(req))return fail("Invalid origin.",403);
  const me=await activeAccount();if(!me)return fail("Sign in first.",401);
  if(!req.headers.get("content-type")?.startsWith("application/json"))return fail("Invalid request.",415);
  const {roomId,id}=await req.json()??{};if(!validRoom(roomId)||!validMediaId(id))return fail("Invalid media.");
  const room=await authorizedRoom(me,roomId);if(!room||room.owner!==me)return fail("Only the room host may upload media.",403);
  const current=await media().findOne({_id:roomId,owner:me,"pending.id":id,"pending.kind":"video","pending.state":"pending"});
  if(!current?.pending||current.blocked)return fail("Media no longer available.",404);
  const now=Date.now(),gate=await profiles().updateOne({_id:me,enabled:true,mediaUploadsBlocked:{$ne:true},$or:[{lastVideoReviewAt:{$exists:false}},{lastVideoReviewAt:{$lte:now-10000}}]},{$set:{lastVideoReviewAt:now}});
  if(!gate.matchedCount)return fail("Please wait a few seconds before uploading again.",429);
  const header=await blobs().findOne({_id:id,roomId,owner:me,mime:current.pending.mime});
  const length=header?mediaBlobLength(header):0;if(!header||!length)return fail("Media no longer available.",404);
  const bytes=await readMediaRange(header,0,length-1);if(!bytes)return fail("Media no longer available.",404);
  const decision=await moderateImage("video",bytes);
  await transaction(async session=>{
    const active=await authorizedRoom(me,roomId,session);if(!active||active.owner!==me)throw new MediaError("Media no longer available.",404);
    const owner=await profiles().findOne({_id:me,enabled:true,mediaUploadsBlocked:{$ne:true}},{session,projection:{_id:1}});if(!owner)throw new MediaError("Your upload access is restricted.",403);
    await rooms().updateOne({_id:roomId,owner:me},{$set:{mediaUpdatedAt:Date.now()}},{session});
    const old=await media().findOne({_id:roomId,owner:me,"pending.id":id,"pending.state":"pending"},{session});
    if(!old?.pending||old.blocked)throw new MediaError("Media no longer available.",404);
    if(decision.state==="approved"){
      const approved={...old.pending,state:"approved" as const};delete approved.reason;
      await media().updateOne({_id:roomId,owner:me,"pending.id":id},{$set:{approved},$unset:{pending:""}},{session});
      if(old.approved?.id)await deleteMediaVersions(roomId,me,[old.approved.id],session);
    }else await media().updateOne({_id:roomId,owner:me,"pending.id":id},{$set:{pending:{...old.pending,...decision}}},{session});
  });
  return json(await roomMetadata(room,me));
 }catch(e){return errorResponse(e);}
}