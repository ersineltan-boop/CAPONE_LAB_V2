import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import { assertChieResponse, parseChieMiharaProduct } from "../src/collector/chieMihara";
import { CHIE_ORIGIN, CHIE_ROOT, listChieMihara } from "../src/collector/chieMiharaListing";

let calls=0;
const collectedAt = new Date().toISOString();
const digest = x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
async function get(url){
  if(++calls>950||new URL(url).origin!==CHIE_ORIGIN) throw Error("Request bound");
  if(calls>1)await wait(1250);
  const response=await fetch(url,{redirect:"manual",signal:AbortSignal.timeout(22000)});
  const res={ok:response.ok,status:response.status,url:response.url,text:response.ok?await response.text():""};
  if(res.status!==200||/captcha-delivery|checking your browser|unusual traffic/i.test(res.text))throw Error("Stop, HTTP "+res.status+" or challenge on request "+calls+" at "+new Date().toISOString());
  return assertChieResponse(url,res);
}
const {items,pages,total}=await listChieMihara(get);
console.log('CHIE_LIST',total,pages,digest(items));
if(items.length!==total || total>850 || total<1 || new Set(items.map(x=>x.url)).size!==total)throw Error("Listing mismatch");
const categories={},seen=new Set(),photos=new Set(),products=[],errors=[];
for(const item of items){
  const html=await get(item.url);
  try{
    const p=parseChieMiharaProduct(item,html,collectedAt);
    if(seen.has(p.officialReference))throw Error("Repeated article "+p.officialReference);
    seen.add(p.officialReference);
    for (const url of p.images) {
      const id=new URL(url).pathname.split("-")[0];
      if(photos.has(id))throw Error("Repeated gallery image "+id);
      photos.add(id);
    }
    categories[p.category]=(categories[p.category]??0)+1;
    products.push(p);
    if(products.length<=2||products.length%50===0)console.log("CHIE_PROGRESS",products.length,JSON.stringify({name:p.productName,article:p.officialReference,colorId:p.colorId,category:p.sourceCategoryId,photos:p.images.length,sizes:p.sourceSizes.length}));
  }catch(e){
    const row=[...html.matchAll(/\sdata-product\s*=\s*(["'])([\s\S]*?)\1/gi)].flatMap(m=>{try{return [JSON.parse(m[2].replaceAll("&quot;",'"').replaceAll("&amp;","&").replaceAll("&#039;","'"))]}catch{return []}}).find(p=>String(p.id_product)===item.id);
    console.log("CHIE_REVIEW",item.url,e.message.slice(0,130),JSON.stringify({name:row?.name,ref:row?.reference,category:row?.category,images:row?.images?.length}));
    errors.push(item.id);
    if(errors.length>=10) break;
  }
}
if(errors.length||products.length!==total)throw Error("Not publishable, unresolved records "+errors.length);
const end=await listChieMihara(get);
if(digest(items)!==digest(end.items)||total!==end.total)throw Error("Listing changed");
const catalog={slug:"chie-mihara",brand:"CHIE MIHARA",root:CHIE_ROOT,collectedAt,total,endTotal:end.total,paginationExhausted:true,products,excluded:[],errors:[]};
const report={head:process.env.GITHUB_SHA,started:collectedAt,completed:new Date().toISOString(),calls,total,pages,uniqueReferences:seen.size,models:new Set(products.map(p=>p.sourceModelCode)).size,colors:new Set(products.map(p=>[p.sourceModelCode,p.colorId].join("/"))).size,photos:photos.size,categories,verifiedNew:products.filter(p=>p.hasNewBadge||p.isNewArrivalsCollection).length,digest:digest(catalog)};
console.log("CHIE_COMPLETE",JSON.stringify(report));
await mkdir("evidence",{recursive:true});
await writeFile("evidence/catalog.json",JSON.stringify(catalog));
await writeFile("evidence/report.json",JSON.stringify(report));
