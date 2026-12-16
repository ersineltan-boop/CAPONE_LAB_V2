// Read-only public detail check for #287. Never writes or activates a catalog.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

const origin = "https://www.chiemihara.com";
let requests = 0;
async function load(url) {
  assert.equal(new URL(url).origin, origin);
  if (requests++) await delay(1250);
  const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(22000) });
  console.log("GET", response.status, url, new Date().toISOString());
  if (response.status !== 200) throw new Error("STOP_HTTP_" + response.status);
  const html = await response.text();
  if (/<title[^>]*>\s*(?:Just a moment|Access denied|Attention required|Security check|Verify|Vercel security checkpoint)|cf-chl-|verify (?:that )?you are (?:a )?human/i.test(html)) throw new Error("STOP_HUMAN_VERIFICATION");
  return html;
}
// Inspection pass uses only five previously verified public product URLs.
const samples = [
  "https://www.chiemihara.com/en/chie-mihara-sandals/15257-182198-lorvina-lavender-top-10.html",
  "https://www.chiemihara.com/en/chie-mihara-shoes/14549-195642-quesin-black-and-grape.html",
  "https://www.chiemihara.com/en/see-full-collection/17740-214564-bri-dedua_off_white.html",
  "https://www.chiemihara.com/en/chie-mihara-sandals/16943-206195-utrile-yellow.html",
  "https://www.chiemihara.com/en/see-full-collection/17676-213910-ryejo_off_white.html"
];

const decode = s => (s??"").replace(/&quot;|&#34;/g,'"').replace(/&#039;|&apos;/g,"'").replace(/&amp;/g,'&');
const text = s => decode(s).replace(/<[^>]+>/g," ").replace(/\s+/g," ").trim();
for(const url of samples) {
 const html=await load(url);
 const tags=[...html.matchAll(/<[^<>]+?\sdata-product\s*=\s*(["'])(.*?)\1[^>]*>/gis)];
 const id=url.match(/\/(\d+)-\d+-/)[1];
 const products=tags.flatMap(m=>{try {const p=JSON.parse(decode(m[2]));return p.id_product==id||p.id==id?[p]:[]}catch{return[]}});
 const p=products[0]??{};
 const details=Object.fromEntries(['id','id_product','id_product_attribute','reference','name','category','category_name','attributes','main_variants','variants','images','cover','link_rewrite','features','quantity_all_versions','attributes_small','product_url','canonical_url','minimal_quantity'].filter(k=>p[k]!=null).map(k=>[k,Array.isArray(p[k])?p[k].slice(0,1):p[k]]));
 console.log("PUBLIC_FIELDS",id,tags.length,products.length,Object.keys(p).join(","),JSON.stringify(details).slice(0,3400));
 const visible=html.replace(/<script\b[\s\S]*?<\/script>/gi," ").replace(/<style\b[\s\S]*?<\/style>/gi," ");
 console.log("H1",text(visible.match(/<h1[^>]*>[\s\S]*?<\/h1>/i)?.[0]));
 console.log("FORM",JSON.stringify([...visible.matchAll(/<(?:select|input|option)\b[^>]*(?:group\[|data-product-attribute|title=|id_product|data-quantity)[^>]*>/gi)].slice(0,5).map(m=>m[0].replace(/\s+/g,' ').slice(0,230))));
 console.log("SIZES",JSON.stringify([...visible.matchAll(/<select[^>]*group\[[\s\S]*?<\/select>/gi)].slice(0,2).map(m=>m[0].replace(/\s+/g,' ').slice(0,550))));
 console.log("IMG",JSON.stringify([...visible.matchAll(/<img\b[^>]*\/\d+-large_default\/[^>]*>/gi)].slice(0,2).map(m=>m[0].replace(/\s+/g,' ').slice(0,540))));
 const pos=visible.indexOf('name="group[');
 if(pos>0)console.log("VARIANT",visible.slice(pos-280,pos+670).replace(/\s+/g," "));
 console.log("PUBLIC_LABELS",text(visible.match(/<h1.*?<\/h1>([\s\S]{1,9500})/i)?.[1]).slice(0,450));
}
