import { setTimeout as wait } from "node:timers/promises";
import { assertChieResponse, parseChieMiharaProduct } from "../src/collector/chieMihara";
for (const url of ["https://www.chiemihara.com/en/chie-mihara-sandals/17190-208761-kelis-black-and-white.html","https://www.chiemihara.com/en/chie-mihara-sandals/14691-171799-bessy-fucsia.html","https://www.chiemihara.com/en/boots/14359-165569-xizel.html"]){
 await wait(1350);
 const r=await fetch(url,{redirect:"manual",signal:AbortSignal.timeout(22000)});
 const html=assertChieResponse(url,{ok:r.ok,status:r.status,url:r.url,text:r.ok?await r.text():""});
 const id=url.match(/\/(\d+)-(\d+)-/)[1];
 const row=[...html.matchAll(/\sdata-product\s*=\s*(["'])([\s\S]*?)\1/gi)].flatMap(m=>{try{return [JSON.parse(m[2].replaceAll("&quot;",'"').replaceAll("&amp;","&").replaceAll("&#039;","'"))]}catch{return []}}).find(p=>String(p.id_product)===id);
 const item={id,url,combination:url.match(/\/(\d+)-(\d+)-/)[2],paired:true};
 try{
  const x=parseChieMiharaProduct(item,html,new Date().toISOString());
  console.log("CHIE_RESOLVED",id,x.officialReference,x.sourceModelCode,x.images.length,x.sourceSizes?.length);
 }catch(e){console.log("CHIE_UNRESOLVED",e.message);throw e;}
}
