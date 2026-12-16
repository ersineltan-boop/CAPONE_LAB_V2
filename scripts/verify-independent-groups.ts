import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {spawnSync} from "node:child_process";
import {buildRefreshCyclePlan} from "../src/refresh/refreshCycle";
import {cycleCatalogSnapshot} from "../src/refresh/cycleCatalogSnapshot";
import {stageRefreshArchive} from "../src/refresh/refreshArchiveHandoff";
import {transactionalRefreshLane} from "../src/refresh/transactionalLane";
const root=process.cwd(), plan=await buildRefreshCyclePlan(root);
const before=await cycleCatalogSnapshot(root);
const excluded=new Set(["bobbies","jil-sander","coperni","sergio-rossi","casadei","hispanitas","alexandre-birman","simone-rocha"]);
const products=async()=>JSON.parse(await readFile('data/multibrand/products.json','utf8'));
const prior=new Set((await products()).map(p=>p.productUrl));
const all=[];
for(const lane of plan.lanes.filter(l=>l.id.startsWith('cloud-brands'))){
 const ids=lane.brands.filter(b=>!excluded.has(b));
 assert.ok(ids.length>0&&ids.length<=6);
 const start=Date.now();
 const completed=await transactionalRefreshLane(root,["data/multibrand","data/registry"],async()=>{
   console.log('Isolated group',ids.join(','));
   const result=spawnSync(process.execPath,["--import","tsx","scripts/refresh-cloud.ts","--only",ids.join(",")],{stdio:"inherit",timeout:650000});
   if(result.status!==0){console.log("Group failed",result.status,result.error?.message);return false;}
   const current=JSON.parse(await readFile("logs/cloud-collection-report.json","utf8"));
   const confirmed=current.sources.filter(s=>ids.includes(s.brandId)&&Date.parse(s.checkedAt)>=start&&s.checkedAt===s.verifiedAt&&s.status==="success"&&s.parsedProducts&&!s.errors.length);
   console.log('Verified sources',JSON.stringify(confirmed.map(s=>[s.brandId,s.parsedProducts,s.checkedAt])));
   console.log('Other outcomes',JSON.stringify(current.sources.filter(s=>s.verifiedAt!==s.checkedAt).map(s=>[s.brandId,s.status,s.errors?.[0]?.slice(0,80)])));
   if(!confirmed.length)return false;
   const currentUrls=new Set((await products()).map(p=>p.productUrl));
   assert.ok([...prior].every(url=>currentUrls.has(url)));
   all.push(...confirmed.map(s=>s.brandId));
   return true;
 });
 console.log('Group outcome',lane.id,completed);
}
assert.ok(all.length);
const after=await cycleCatalogSnapshot(root);
const retained=new Set(after.modelIds);
assert.ok(before.modelIds.every(id=>retained.has(id)));
console.log("Confirmed brands",all.join(","));
console.log('Catalog before and after',before.totalModels,after.totalModels,'NEW',before.verifiedNewModels,after.verifiedNewModels);
await stageRefreshArchive(root);
