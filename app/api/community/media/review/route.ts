import {activeAccount,blobs,deleteMediaVersions,errorResponse,exposed,fail,isModerator,json,media,MediaError,profiles,rooms,transaction,validMediaId,validOrigin,validRoom} from "@/lib/roomMedia";
export const runtime="nodejs";
export async function GET(){
 try{
  const me=await activeAccount();if(!me)return fail("Sign in first.",401);
  if(!await isModerator(me))return json({canReview:false,items:[]});
  const pending=await media().find({"pending.state":"pending"},{projection:{_id:1,owner:1,pending:1}}).sort({"pending.createdAt":1}).limit(100).toArray();
  const people=await profiles().find({_id:{$in:pending.map(d=>d.owner)}},{projection:{name:1}}).toArray();
  const activeRooms=await rooms().find({_id:{$in:pending.map(d=>d._id)}},{projection:{_id:1,owner:1}}).toArray();
  const names=new Map(people.map(p=>[p._id,p.name]));
  return json({canReview:true,items:pending.flatMap(d=>{const item=exposed(d._id,d.pending);return item&&activeRooms.some(r=>r._id===d._id&&r.owner===d.owner)?[{...item,roomId:d._id,ownerName:names.get(d.owner)||"Bloomora member"}]:[];})});
 }catch(e){return errorResponse(e);}
}
export async function POST(req:Request){
 try{
  if(!validOrigin(req))return fail("Invalid origin.",403);
  const me=await activeAccount();if(!me||!await isModerator(me))return fail("Moderator access required.",403);
  if(!req.headers.get("content-type")?.startsWith("application/json"))return fail("Invalid request.",415);
  const {roomId,id,decision,reason,blockUploads}=await req.json()??{};
  if(!validRoom(roomId)||!validMediaId(id)||!["approve","reject"].includes(decision)||typeof reason!=="undefined"&&typeof reason!=="string"||typeof reason==="string"&&reason.length>300||blockUploads===true&&decision!=="reject")return fail("Invalid review.");
  await transaction(async session=>{
   const room=await rooms().findOne({_id:roomId},{session});if(!room)throw new MediaError("Room no longer available.",404);
   await rooms().updateOne({_id:roomId,owner:room.owner},{$set:{mediaUpdatedAt:Date.now()}},{session});
   const d=await media().findOne({_id:roomId,owner:room.owner,"pending.id":id,"pending.state":"pending"},{session});
   if(!d?.pending)throw new MediaError("Media no longer available.",404);
   const pending=d.pending;
   if(decision==="approve"){
    const blob=await blobs().findOne({_id:id,roomId,owner:room.owner},{session,projection:{_id:1}});if(!blob)throw new MediaError("Media no longer available.",404);
    const approved={...pending,state:"approved" as const};delete approved.reason;
    await media().updateOne({_id:roomId,owner:room.owner,"pending.id":id},{$set:{approved},$unset:{pending:""}},{session});
    if(d.approved?.id)await deleteMediaVersions(roomId,room.owner,[d.approved.id],session);
   }else{
    await media().updateOne({_id:roomId,owner:room.owner,"pending.id":id},{$set:{pending:{...pending,state:"rejected",reason:typeof reason==="string"&&reason.trim()?reason.trim():"The upload was not approved."}}},{session});
    await deleteMediaVersions(roomId,room.owner,[id],session);
    if(blockUploads===true)await profiles().updateOne({_id:room.owner},{$set:{mediaUploadsBlocked:true}},{session});
   }
  });
  return json({ok:true});
 }catch(e){return errorResponse(e);}
}