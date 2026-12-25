import { collectGanni, ganniLiveHttp } from "../src/collector/ganni";
import { collectManoloBlahnik, manoloLiveHttp } from "../src/collector/manoloBlahnik";


import { setTimeout as pause } from "node:timers/promises";
import { writeFile } from 'node:fs/promises';

const summary = (slug,r) => {
  const rows=r.products;
  console.log("CAPONE_CHECK",slug,JSON.stringify({
    errors:r.errors,start:r.listingSourceTotal,end:r.endListingTotal,accepted:rows.length,
    excluded:r.exclusions.length,exhausted:r.paginationExhausted,pages:r.pagesTraversed,
    urls:new Set(rows.map(p=>p.productUrl)).size,models:new Set(rows.map(p=>p.sourceModelCode)).size,
    colors:new Set(rows.map(p=>[p.sourceModelCode,p.color].join(':'))).size,
    galleries:rows.filter(p=>p.images?.length>=2).length,
    sizes:rows.filter(p=>p.sourceSizes?.length>0).length,
    new:rows.filter(p=>p.isNewArrivalsCollection||p.hasNewBadge).length,
    categories:[...new Set(rows.map(p=>p.category))],
    conflicts:rows.filter(p=>p.details?.includes('breadcrumb')).map(p=>[p.sourceModelCode,p.color,p.productName,p.details]),
    sample:rows.length?rows[0]:null
  }));
};
function pace(api,origin,max) {
  let i=0,stop=false;
  return {async fetchText(url,options) {
    if(stop || ++i>max || new URL(url).origin!==origin)throw Error('request boundary');
    const res=await api.fetchText(url,{...options,delayMs:Math.max(options?.delayMs??0,850)});
    if([401,403,429].includes(res.status)||/<title[^>]*>\s*(?:just a moment|security check|verify|maintenance|access denied|attention required|pardon our interruption)|cf-chl-|cf-challenge|verify (?:that )?you are (?:a )?human|captcha-delivery|checking your browser|unusual traffic/i.test(res.text)){
      stop=true; throw Error('Stopped, access restricted HTTP '+res.status);
    }
    if(origin.includes("ganni")) {
      const packs=[...new Set([...res.text.matchAll(/\/packshots\/([^"'\\\s?&#]+)/gi)].map(m=>m[1]))];
      const own=[...new Set([...res.text.matchAll(/https:\/\/www\.ganni\.com\/[^\s"'\\?<]+\/packshots\/[\w-]+\.jpg/gi)].map(m=>m[0]))];
      trace[origin]={url,i,packs:packs.slice(0,6),own:own.slice(0,3),title:res.text.match(/<title[^>]*>([^<]{1,120})<\/title>/i)?.[1]};
    }else{
      const shots=[...new Set([...res.text.matchAll(/https:\/\/www\.manoloblahnik\.com\/media\/catalog\/product\/cache\/[^"'\\\s]+/gi)].map(m=>m[0].split("/").at(-1)))];
      trace[origin]={url,i,shots:shots.slice(0,9),title:res.text.match(/<title[^>]*>([^<]{1,120})<\/title>/i)?.[1]};
    }
    return res;
  }};
}
async function check(slug,collect,api,origin,max) {
  const r=await collect(pace(api,origin,max));
  summary(slug,r); if(r.errors.length)console.log("SHOE_ERROR",slug,JSON.stringify(trace[origin]));
  if(!r.errors.length&&r.products.length&&r.paginationExhausted&&r.listingSourceTotal===r.endListingTotal&&r.endListingTotal===r.products.length+r.exclusions.length) {
    await writeFile('evidence-'+slug+'.json',JSON.stringify({head:process.env.GITHUB_SHA,...r,discoveredLinks:[...r.discoveredLinks]}));
  }
}
const trace={};
const example="https://www.manoloblahnik.com/us/sulaltrosa-fmc-110000.html";
const resp=await pace(manoloLiveHttp,"https://www.manoloblahnik.com",1).fetchText(example,{});
if(resp.ok) {
  const h=resp.text;
  const imgs=[...h.matchAll(/<[^<>]+(?:sulaltrosa_5[0-9]|sulaltra_55)\.(?:webp|jpg)[^<>]*>/ig)].map(x=>x[0].slice(0,300));
  const pics=[...h.matchAll(/(?:sulaltrosa_5[0-9]|sulaltra_55)\.(?:webp|jpg)/ig)].map(x=>h.slice(x.index-207,x.index+120));
  console.log("MANOLO_EVIDENCE",JSON.stringify({start:h.slice(h.indexOf('sulaltrosa_50')-300,h.indexOf('sulaltrosa_50')+120),imgs:imgs.slice(0,4),urls:[...new Set(pics)].slice(-4),gallery:h.match(/.{0,20}(?:gallery-images|galleryImages|gallery-wrapper|gallery-container|product-media|product-gallery).{0,75}/gi)?.slice(0,8)}));
}
const checks={
  'ganni':()=>check("ganni",collectGanni,ganniLiveHttp,"https://www.ganni.com",165),


};
await Promise.all(Object.entries(checks).map(async([slug,fn])=>{try{await fn()}catch(e){console.log('CAPONE_STOP',slug,e.message)}}));
