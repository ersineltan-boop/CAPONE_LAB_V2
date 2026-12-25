/** Charlotte Stone official US isolated refresh. No write until FULL source+PDP+gallery proof and checkout match. */
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { collectCharlotteStone, type CharlotteStoneCatalog } from "../src/collector/charlotteStone";
import { verifyCharlotteStonePdp, validateCharlotteStoneAudit, type CharlotteStoneAudit } from "../src/collector/charlotteStoneVerification";
import { assertCharlotteStoneRetryDue, charlotteRetryEvent, persistCharlotteStoneRetry } from "../src/collector/charlotteStoneRetry";
import { applyPremiumDelivery, evaluatePremiumCatalog, premiumDigest } from "../src/collector/premiumDelivery";

const hash = (value:unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const json = (value:unknown) => JSON.stringify(value,null,2)+"\n";
function revisions(root:string) {
  const git=(...args:string[])=>execFileSync("git",args,{cwd:root,encoding:"utf8"}).trim();
  return {gitHead:git("rev-parse","--verify","HEAD"),mainSha:git("ls-remote","origin","refs/heads/main").split(/\s+/)[0]!};
}
async function atomic(path:string,body:string) {
  await mkdir(dirname(path),{recursive:true});
  const tmp=path+"."+randomUUID()+".tmp";
  try{await writeFile(tmp,body,{flag:"wx"});await rename(tmp,path);}finally{await rm(tmp,{force:true});}
}
export async function refreshCharlotteStone(input:{
  root:string;args:string[];collect?:()=>Promise<CharlotteStoneCatalog>;
  audit?:(catalog:CharlotteStoneCatalog)=>Promise<CharlotteStoneAudit>;
  revisions?:typeof revisions;
}) {
  const {root,args,collect=collectCharlotteStone,audit=verifyCharlotteStonePdp}=input;
  const [mode,directory]=args;
  if(args.length&&(args.length!==2||!directory||!["--stage-only","--publish-staged"].includes(mode)))throw Error("Expected --stage-only DIR or --publish-staged DIR");
  const checkout=()=> (input.revisions??revisions)(root);
  const start=checkout(),dir=resolve(root,directory??"."),staged=mode==="--publish-staged";
  if(![start.gitHead,start.mainSha].every(s=>/^[a-f0-9]{40}$/.test(s)))throw Error("Invalid checkout");
  const guard=()=>{
    const now=checkout();
    if(now.gitHead!==start.gitHead||now.mainSha!==start.mainSha)throw Error("Checkout changed");
  };
  let c:CharlotteStoneCatalog,proof:CharlotteStoneAudit;
  if(!staged)await assertCharlotteStoneRetryDue(root);
  try {
    c=staged?JSON.parse(await readFile(join(dir,"catalog.json"),"utf8")):await collect();
    if(c.slug!=="charlotte-stone"||c.errors.length)throw Error("Incomplete CHARLOTTE STONE collection: "+c.errors.join(", "));
    evaluatePremiumCatalog(c);
    proof=staged?JSON.parse(await readFile(join(dir,"audit.json"),"utf8")):await audit(c);
  }catch(error){
    const event=staged?undefined:charlotteRetryEvent(error);
    if(event)await persistCharlotteStoneRetry(root,event);
    throw error;
  }
  validateCharlotteStoneAudit(c,proof);
  const age=Date.now()-Date.parse(c.collectedAt);
  if(!Number.isFinite(age)||age<0||age>60*60_000)throw Error("Stale collection");
  const evidence={...start,collectedAt:c.collectedAt,catalogDigest:premiumDigest(c)};
  const report={...evidence,pdpProofDigest:hash(proof),status:"FULL",source:c.root,startTotal:c.total,endTotal:c.endTotal,
    paginationExhausted:c.paginationExhausted,accepted:c.products.length,excluded:c.excluded.length,models:new Set(c.products.map(p=>p.sourceModelCode)).size,
    articleIds:new Set(c.products.map(p=>p.sourceArticleCode)).size,sizeIds:c.products.flatMap(p=>p.sourceSizeIds).length,
    sizeSkus:c.products.flatMap(p=>p.sourceSizes??[]).filter(s=>s.sku!==null).length,
    sizes:c.products.reduce((n,p)=>n+(p.sourceSizes?.length??0),0),galleries:c.products.filter(p=>(p.images?.length??0)>=2).length,
    photos:c.products.reduce((n,p)=>n+(p.images?.length??0),0),pdpVerified:proof.pdpProof.length,photosVerified:proof.photosVerified};
  if(staged&&await readFile(join(dir,"report.json"),"utf8")!==json(report))throw Error("Catalog, PDP proof, report or checkout changed after staging");
  guard();
  if(mode==="--stage-only"){
    await atomic(join(dir,"catalog.json"),JSON.stringify(c));
    await atomic(join(dir,"audit.json"),JSON.stringify(proof));
    await atomic(join(dir,"report.json"),json(report));
    return report;
  }
  let summary: typeof report & {familyCount:number;colorwayCount:number;verifiedNew:number;generatedAt:string;published:true} | undefined;
  await applyPremiumDelivery({root,catalog:c,evidence,...start,beforeWrite:guard,
    finalize:async result=>{
      guard();
      summary={...report,...result,generatedAt:new Date().toISOString(),published:true};
      if(result.verifiedNew!==0)throw Error("Invented NEW");
      await atomic(join(root,"data/registry/charlotte-stone-staging-report.json"),json(summary));
    }});
  if(!summary)throw Error("Delivery report not committed");
  return summary;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  console.log(json(await refreshCharlotteStone({root:process.cwd(),args:process.argv.slice(2)})));
}
