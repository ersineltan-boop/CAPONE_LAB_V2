/** Persist only this official source's access cooldown; a failed lane must not erase it with the catalog rollback. */
import { readFile, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
export const CHARLOTTE_RETRY_PATH="data/registry/charlotte-stone-retry.json";
type Retry={source:"charlotte-stone"; generatedAt:string; retryAt:string; reason:"access"|"rate-limit"};
function valid(x:Retry):boolean {
  const at=Date.parse(x?.generatedAt),until=Date.parse(x?.retryAt);
  return x?.source==="charlotte-stone"&&Number.isFinite(at)&&Number.isFinite(until)&&at<=Date.now()&&
    (x.reason==="access"?until-at===7*86400_000:x.reason==="rate-limit"&&until-at===3600_000);
}
async function read(root:string):Promise<Retry|undefined> {
  const value=await readFile(join(root,CHARLOTTE_RETRY_PATH),"utf8").then(x=>JSON.parse(x) as Retry).catch(e=>{
    if(e.code==="ENOENT")return undefined;throw e;
  });
  if(value&&!valid(value))throw Error("Invalid Charlotte Stone source retry state");
  return value;
}
export async function assertCharlotteStoneRetryDue(root:string,now=Date.now()) {
  const previous=await read(root);
  if(previous&&Date.parse(previous.retryAt)>now)throw Error("Charlotte Stone access cooldown until "+previous.retryAt+"; no source request");
}
export function charlotteRetryEvent(error:unknown, at=new Date()):Retry|undefined {
  const msg=error instanceof Error?error.message:String(error);
  const access=/HTTP\s*(?:401|403)\b|human verification|PDP challenge|HTTP 200 redirect\/challenge/i.test(msg);
  const rate=/HTTP\s*429\b/i.test(msg);
  if(!access&&!rate)return;
  return {source:"charlotte-stone",generatedAt:at.toISOString(),retryAt:new Date(at.getTime()+(access?7*86400_000:3600_000)).toISOString(),reason:access?"access":"rate-limit"};
}
export async function persistCharlotteStoneRetry(root:string,event:Retry) {
  if(!valid(event))throw Error("Invalid Charlotte Stone source retry event");
  const previous=await read(root);
  if(previous&&Date.parse(previous.retryAt)>=Date.parse(event.retryAt))return;
  const path=join(root,CHARLOTTE_RETRY_PATH),tmp=path+"."+randomUUID()+".tmp";
  await mkdir(dirname(path),{recursive:true});
  try{await writeFile(tmp,JSON.stringify(event,null,2)+"\n",{flag:"wx"});await rename(tmp,path);}
  finally{await rm(tmp,{force:true});}
}
