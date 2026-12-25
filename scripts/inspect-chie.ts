import { setTimeout as wait } from "node:timers/promises";
import { CHIE_ORIGIN, listChieMihara } from "../src/collector/chieMiharaListing";
import { assertChieResponse } from "../src/collector/chieMihara";
let calls=0;
async function get(url){
 if(++calls>37||new URL(url).origin!==CHIE_ORIGIN)throw Error('Request limit');
 if(calls>1)await wait(1250);
 const r=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(22000)});
 return assertChieResponse(url,{url:r.url,status:r.status,ok:r.ok,text:r.ok?await r.text():''});
}
async function describe(url){
 const id=new URL(url).pathname.split('/').at(-1).split('-')[0];
 const html=await get(url);
 const rows=[...html.matchAll(/\sdata-product\s*=\s*(["'])([\s\S]*?)\1/gi)].flatMap(m=>{
    try{return [JSON.parse(m[2].replaceAll("&quot;",'"').replaceAll("&amp;","&").replaceAll("&#039;","'"))]}catch{return []}
 }).filter(p=>String(p.id_product)===id);
 for (const p of rows){
   const {id_product,reference,name,category,category_name,link_rewrite,attributes}=p;
   console.log("CHIE_CASE",JSON.stringify({id_product,reference,name,category,category_name,link_rewrite,attributes:Object.values(attributes).map(a=>[a.group,a.name,a.id_attribute])}));
 }
}
for(const url of ["https://www.chiemihara.com/en/see-full-collection/17745-214609-bri-opita_multi.html","https://www.chiemihara.com/en/boots/17607-213355-fronda-grape.html","https://www.chiemihara.com/en/boots/17619-213460-yukan-black.html"]) await describe(url);
const {items}=await listChieMihara(get);
const cats=new Map();
for(const i of items){const k=new URL(i.url).pathname.split('/')[2]; if(!cats.has(k))cats.set(k,[]); cats.get(k).push(i.url)}
console.log("CHIE_SCOPE",JSON.stringify([...cats].map(([c,v])=>[c,v.length])));
for (const [name,v] of cats)if (!['see-full-collection','boots','chie-mihara-sandals','chie-mihara-boots','chie-mihara-shoes','chie-mihara-ankle-boots'].includes(name))await describe(v[0]);