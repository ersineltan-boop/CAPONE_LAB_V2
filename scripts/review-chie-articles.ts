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
 }catch(e){
  console.log("CHIE_REMAINING",id,e.message);
  if(id!=="14691")throw e;
  const markup=html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,"");
  const selectors=[...markup.matchAll(/<ul\b[^>]+id="group_\d+"[^>]*>[\s\S]*?<\/ul>/gi)].map(m=>m[0].replace(/\s+/g," "));
  const radio=[...markup.matchAll(/<input\b[^>]*name="group\[\d+\]"[^>]*>/gi)].map(m=>m[0].replace(/\s+/g,' '));
  const sizeLabels=[...markup.matchAll(/class="[^"]*radio-label[^"]*"[^>]*>([^<]{1,18})</gi)].map(m=>m[1]);
  console.log("CHIE_SIZE_CONTROLS",JSON.stringify({selectors:selectors.length,labels:sizeLabels,first:selectors[0]?.slice(0,380),last:selectors[0]?.slice(-400),radio:radio.slice(0,4),summary:markup.match(/.{0,50}\bShoe size\b.{0,50}/gi)?.slice(0,3),combination:row?.id_product_attribute,features:row?.features?.map(f=>f.name),visibleSize:row?.size??row?.size_name,available:row?.available_for_order}));
 }
}
