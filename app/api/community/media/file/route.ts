import {activeAccount,authorizedRoom,blobs,errorResponse,fail,isModerator,media,mediaBlobLength,openMediaRange,readMediaRange,rooms,validMediaId,validRoom} from "@/lib/roomMedia";
export const runtime="nodejs";
export async function GET(req:Request){
 try{
  const me=await activeAccount();if(!me)return fail("Sign in first.",401);
  const q=new URL(req.url).searchParams,roomId=q.get("roomId"),id=q.get("id");
  if(!validRoom(roomId)||!validMediaId(id))return fail("Invalid media.");
  const joined=await authorizedRoom(me,roomId);
  const moderator=!joined||joined.owner!==me?await isModerator(me):false;
  const room=joined??await rooms().findOne({_id:roomId});if(!room)return fail("Media no longer available.",404);
  if(!joined&&!moderator)return fail("Join this room first.",403);
  const d=await media().findOne({_id:roomId,owner:room.owner});
  const item=d?.approved?.id===id?d.approved:(room.owner===me&&joined||moderator)&&d?.pending?.id===id&&d.pending.state==="pending"?d.pending:null;
  if(!item)return fail("Media no longer available.",404);
  const b=await blobs().findOne({_id:id,roomId,owner:room.owner});if(!b||b.mime!==item.mime)return fail("Media no longer available.",404);
  const length=mediaBlobLength(b);if(!length)return fail("Media no longer available.",404);
  const headers:Record<string,string>={"Content-Type":item.mime,"Content-Length":String(length),"Content-Disposition":"inline","X-Content-Type-Options":"nosniff","Cache-Control":"private, no-store, max-age=0","Cross-Origin-Resource-Policy":"same-origin","Content-Security-Policy":"default-src 'none'; sandbox","Accept-Ranges":item.kind==="video"?"bytes":"none"};
  const range=req.headers.get("range");
  if(range&&item.kind==="video"){
   const match=/^bytes=(\d*)-(\d*)$/.exec(range);let start=0,end=length-1;
   if(match&&(match[1]||match[2])){
    if(match[1]){start=Number(match[1]);if(match[2])end=Math.min(Number(match[2]),end);}
    else start=Math.max(0,length-Number(match[2]));
    if(Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&start<=end&&start<length){
     headers["Content-Range"]="bytes "+start+"-"+end+"/"+length;headers["Content-Length"]=String(end-start+1);
     const bytes=await openMediaRange(b,start,end);if(!bytes)return fail("Media no longer available.",404);
     return new Response(bytes instanceof ReadableStream?bytes:new Uint8Array(bytes),{status:206,headers});
    }
   }
   return new Response(null,{status:416,headers:{"Content-Range":"bytes */"+length,"Cache-Control":"private, no-store"}});
  }
  const bytes=item.kind==="video"?await openMediaRange(b,0,length-1):await readMediaRange(b,0,length-1);if(!bytes)return fail("Media no longer available.",404);
  return new Response(bytes instanceof ReadableStream?bytes:new Uint8Array(bytes),{headers});
 }catch(e){return errorResponse(e);}
}