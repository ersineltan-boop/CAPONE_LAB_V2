import { collectGanni, ganniLiveHttp } from "../src/collector/ganni";
import { collectManoloBlahnik, manoloLiveHttp } from "../src/collector/manoloBlahnik";
import { assertChieResponse, parseChieMiharaProduct } from "../src/collector/chieMihara";
import { listChieMihara } from "../src/collector/chieMiharaListing";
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
    return res;
  }};
}
async function check(slug,collect,api,origin,max) {
  const r=await collect(pace(api,origin,max));
  summary(slug,r);
  if(!r.errors.length&&r.products.length&&r.paginationExhausted&&r.listingSourceTotal===r.endListingTotal&&r.endListingTotal===r.products.length+r.exclusions.length) {
    await writeFile('evidence-'+slug+'.json',JSON.stringify({head:process.env.GITHUB_SHA,...r,discoveredLinks:[...r.discoveredLinks]}));
  }
}
async function checkChie(){
  let calls=0;
  const get=async url=>{
    if(++calls>40||new URL(url).origin!=='https://www.chiemihara.com')throw Error("request boundary");
    await pause(1250);
    const r=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(22000)});
    return assertChieResponse(url,{ok:r.ok,status:r.status,url:r.url,text:r.ok?await r.text():''});
  };
  const {items,total,pages}=await listChieMihara(get);
  const test=Array.from(new Map([items[0],...items.filter(i=>!i.paired),items[Math.floor(items.length/2)],items.at(-1)].map(x=>[x.id,x])).values());
  console.log('CAPONE_LIST chie-mihara',JSON.stringify({total,pages,urls:new Set(items.map(i=>i.url)).size,unpaired:items.filter(i=>!i.paired).length}));
  for(const item of test) {
    const p=parseChieMiharaProduct(item,await get(item.url),new Date().toISOString());
    console.log("CAPONE_DETAIL chie-mihara",item.id,p.officialReference,p.category,p.images.length,p.sourceSizes?.length);
  }
}
const checks={
  'ganni':()=>check("ganni",collectGanni,ganniLiveHttp,"https://www.ganni.com",165),
  'manolo-blahnik':()=>check("manolo-blahnik",collectManoloBlahnik,manoloLiveHttp,"https://www.manoloblahnik.com",475),
  'chie-mihara':checkChie
};
await Promise.all(Object.entries(checks).map(async([slug,fn])=>{try{await fn()}catch(e){console.log('CAPONE_STOP',slug,e.message)}}));
