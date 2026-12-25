import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createShardedProductCatalogStore } from "../src/collector/sourceProductArchive";
import { buildModelFamilies } from "../src/modelFamily/buildFamilies";
import { buildModelFamilies as before } from "../src/modelFamily/benchmarkReference";
import { loadModelFamilies } from "../src/modelFamily/dataset";
import { getVisionEnrichmentMap } from "../src/taxonomy/vision/cache";
import { preserveUnrefreshedModelFamilies } from "../src/refresh/refreshPolicy";

const data = "data/multibrand/";
const store = createShardedProductCatalogStore(data+"source-archive");
const products = await store.read("analyzed-products");
const priorFamilies=await loadModelFamilies();
const read = async (path:string,fallback:unknown)=>JSON.parse(await readFile(data+path,"utf8").catch((err)=>err.code==="ENOENT"?JSON.stringify(fallback):Promise.reject(err)));
const productImageGalleries=await read("product-image-galleries.json",{});
const visionEnrichments=getVisionEnrichmentMap(await read("taxonomy-vision-cache.json",{version:1,promptVersion:"taxonomy-v1-1",records:{}}));
const opts={productImageGalleries,priorFamilies,visionEnrichments};
const hash=(x:unknown)=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
assert(products.length>20000);
const first=performance.now();
const result=buildModelFamilies(products,opts);
const built=performance.now();
const keys=new Set(result.families.map(f=>f.brand.toUpperCase().trim()));
const delivered=preserveUnrefreshedModelFamilies(result.families,priorFamilies,keys,products);
const end=performance.now();
const ids=new Map(delivered.map(f=>[f.modelFamilyId,new Set(f.variants.map(v=>v.url))]));
const missing=priorFamilies.filter(f=>!ids.has(f.modelFamilyId));
const lost=priorFamilies.flatMap(f=>f.variants.filter(v=>!ids.get(f.modelFamilyId)?.has(v.url)));
console.log("CAPONE_BENCH",JSON.stringify({products:products.length,previous:priorFamilies.length,built:result.families.length,processed:delivered.length,missing:missing.length,lost:lost.length,buildSeconds:(built-first)/1000,preserveSeconds:(end-built)/1000}));
assert.equal(missing.length,0);assert.equal(lost.length,0);
const groups=new Map();
for(const p of products){if(!groups.has(p.brand))groups.set(p.brand,[]);groups.get(p.brand).push(p);}
const sample=[...groups.values()].flatMap(group=>group.slice(0,8));
const large=[...groups.values()].sort((a,b)=>b.length-a.length)[0].slice(0,115);
let checked=0;
for(const [kind,rows] of [["all-brand-sample",sample],["large-brand",large],["large-reversed",[...large].reverse()]]){
 const t=performance.now();
 const a=before(rows,opts);
 const t2=performance.now();
 const b=buildModelFamilies(rows,opts);
 const t3=performance.now();
 const equal=hash(a)===hash(b);
 console.log("CAPONE_MATCH",JSON.stringify({kind,rows:rows.length,equal,oldMs:t2-t,newMs:t3-t2,hash:hash(b)}));
 if(!equal){
   const i=a.families.findIndex((x,j)=>hash(x)!==hash(b.families[j]));
   console.log("MISMATCH",i,a.families[i]?.modelFamilyId,b.families[i]?.modelFamilyId,Object.keys(a.families[i]??{}).filter(k=>JSON.stringify(a.families[i][k])!==JSON.stringify(b.families[i][k])));
   throw Error("Baseline mismatch");
 }
 checked+=rows.length;
}
console.log("EVIDENCE_DONE",checked);
