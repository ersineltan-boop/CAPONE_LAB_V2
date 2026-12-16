import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {loadModelFamilies} from "../src/modelFamily/dataset";
import {isVerifiedNew} from "../src/newArrivals/newness";
import {createShardedProductCatalogStore} from "../src/collector/sourceProductArchive";
import {filterGenuineGalleryImages} from "../src/images/galleryImages";
import {imageDedupeKey} from "../src/images/resolveImageQuality";

const before='before/data/multibrand',after='data/multibrand';
const confirmed=new Set<string>(JSON.parse(process.env.SOURCES!));
const problem=new Map<string,number>();
const bad=(label:string)=>problem.set(label,(problem.get(label)||0)+1);
const archive=async(root:string)=>createShardedProductCatalogStore(root+'/source-archive').read<any>('products');
const prior=await archive(before),now=await archive(after);
const key=(p:any)=>p.source+'|'+p.productUrl;
const ids=new Set(now.map(key));
for(const p of prior)if(!ids.has(key(p)))bad(p.source+' product URL');
const rows=JSON.parse(await readFile(after+'/collection-report.json','utf8')).sources;
for(const id of confirmed) {
  const report=rows.find((r:any)=>r.brandId===id);
  assert.ok(report?.checkedAt===report?.verifiedAt&&report?.status==='success'&&report?.parsedProducts&&report?.errors?.length===0);
  const fresh=now.filter(p=>p.source===id);
  const previous=prior.filter(p=>p.source===id);
  const prev=new Map(previous.map(p=>[p.productUrl,JSON.stringify(p)]));
  const changed=fresh.filter(p=>prev.get(p.productUrl)!==JSON.stringify(p)).length;
  const updated=fresh.filter(p=>Date.parse(p.discoveredAt)>=Date.parse('2026-12-16T17:07:00Z')).length;
  assert.ok(fresh.length);
  console.log('Source audit',id,'old',previous.length,'after',fresh.length,'changed',changed,'recent',updated,'parsed',report.parsedProducts,'verified',report.verifiedAt);
}
const families=async(rootDir:string)=>loadModelFamilies({rootDir,allowMonolithFallback:false});
const old=await families(before),next=await families(after);
const index=new Map(next.map(f=>[f.modelFamilyId,f]));
assert.ok(old.length&&next.length>=old.length&&index.size===next.length);
const gallery=(images:string[])=>filterGenuineGalleryImages(images??[]).map(imageDedupeKey);
const sizes=(v:any)=>[...v.sizes??[],...v.sourceSizes??[]].map(item=>String(item.size)+'|'+(item.sku??''));
const evidence=(f:any)=>new Set<string>((f?.sourceSightings??[]).filter((s:any)=>isVerifiedNew(s.newness)).map((s:any)=>s.sourceId));
const news={},exits={};
let links=0,frames=0,skus=0;
for(const f of old) {
  const n=index.get(f.modelFamilyId);
  if(!n||n.brand!==f.brand){bad(f.brand+' family');continue}
  const imgs=new Set(gallery(n.allImages));
  for(const im of gallery(f.allImages)) {frames++;if(!imgs.has(im))bad(f.brand+' image')}
  const urls=new Map(n.variants.map(v=>[v.url,v]));
  for(const v of f.variants){
    links++;
    const w=urls.get(v.url);
    if(!w){bad(f.brand+' variant');continue}
    const photos=new Set(gallery(w.images));
    for(const img of gallery(v.images))if(!photos.has(img))bad(f.brand+' variant image');
    if(v.sku&&w.sku!==v.sku)bad(f.brand+' SKU');
    const current=new Set(sizes(w));
    for(const size of sizes(v)){skus++;if(!current.has(size))bad(f.brand+' size/SKU')}
  }
  const e=evidence(n);
  for(const id of evidence(f))if(!e.has(id))exits[id]=(exits[id]??0)+1;
}
const original=new Map(old.map(f=>[f.modelFamilyId,f]));
for(const f of next) {
  const was=evidence(original.get(f.modelFamilyId));
  for(const id of evidence(f))if(!was.has(id))news[id]=(news[id]??0)+1;
}
console.log('Archive totals',JSON.stringify({old:old.length,now:next.length,links,frames,skus,news,exits,problems:[...problem]}));
if(confirmed.has('4ccccees')){
  const source=now.filter(p=>p.source==='4ccccees');
  const official=source.filter(p=>p.isNewArrivalsCollection||p.hasNewBadge).map(p=>p.productUrl);
  const shown=next.filter(f=>evidence(f).has('4ccccees')).flatMap(f=>f.variants.map(v=>v.url));
  console.log('4C memberships',official.length,shown.length,'unmatched',official.filter(u=>!shown.includes(u)).length);
}
assert.equal(problem.size,0);
