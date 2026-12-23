import { expectedHttpError } from "./httpErrors";

export async function readBoundedJson(request:Request,maxBodyBytes=500_000):Promise<unknown> {
  if(Number(request.headers.get("content-length"))>maxBodyBytes) throw expectedHttpError("payload_too_large");
  const reader=request.body?.getReader();
  if(!reader) throw expectedHttpError("invalid_request");
  const decoder=new TextDecoder();
  let size=0,text="";
  try {
    while(true) {
      const next=await reader.read();
      if(next.done) break;
      size+=next.value.byteLength;
      if(size>maxBodyBytes) {await reader.cancel();throw expectedHttpError("payload_too_large");}
      text+=decoder.decode(next.value,{stream:true});
    }
    text+=decoder.decode();
  } finally {reader.releaseLock();}
  try {return JSON.parse(text) as unknown;}
  catch {throw expectedHttpError("invalid_request");}
}
