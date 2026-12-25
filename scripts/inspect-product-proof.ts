import { collectGanni, ganniLiveHttp } from "../src/collector/ganni";
import { collectManoloBlahnik, manoloLiveHttp } from "../src/collector/manoloBlahnik";
import { setTimeout as pause } from "node:timers/promises";


import { inspectTiles } from "../src/collector/ganni";
const check=(origin,api,max)=>{
  let n=0;
  return async (url,opt)=>{
    if(++n>max||new URL(url).origin!==origin) throw Error("request limit");
    const r=await api.fetchText(url,{...opt,delayMs:1200});
    if([401,403,429].includes(r.status)||/<title[^>]*>\s*(?:just a moment|security check|verify|maintenance|access denied|attention required|pardon our interruption)|cf-chl-|cf-challenge|verify (?:that )?you are (?:a )?human|captcha-delivery|checking your browser|unusual traffic/i.test(r.text))throw Error("Stop access HTTP "+r.status);
    return r;
  };
};
async function ganni(){
  const fetchText=check("https://www.ganni.com",ganniLiveHttp,7);
  let tiles=[];
  let opts;
  const result=await collectGanni({async fetchText(url,options){
    const r=await fetchText(url,options);
    if(url.includes("/en-de/shoes/")&&r.status===200){tiles=inspectTiles(r.text);opts=options}
    return r;
  }});
  console.log('SHOE_LIST',result.errors,tiles.length);
  for(const t of tiles.slice(0,3)){
    console.log('SHOE_TILE',JSON.stringify(t));
    const r=await fetchText(t.url,opts);
    const groups=[...r.text.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].flatMap(m=>{try{return [JSON.parse(m[1])]}catch{return []}});
    const group=groups.find(x=>x?.["@type"]==="ProductGroup");
    console.log("SHOE_DETAIL",JSON.stringify({status:r.status,productGroup:group?.productGroupID,name:group?.name,example:group?.hasVariant?.slice(0,1).map(v=>[v.sku,v.color,v.image]),packs:[...new Set([...r.text.matchAll(/\/packshots\/([^"'\\\s?&#]+)/gi)].map(m=>m[1]))].slice(0,14)}));
  }
}
async function manolo(){
  let last;
  const fetchText=check("https://www.manoloblahnik.com",manoloLiveHttp,26);
  const result=await collectManoloBlahnik({async fetchText(url,options){
    const r=await fetchText(url,options);
    const blocks=[...r.text.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map(m=>{
      try{const p=JSON.parse(m[1]);return [p["@type"],p.name,p.sku]}
      catch(e){const pos=Number(e.message.match(/position (\d+)/)?.[1]);return ["badJSON",m[1].slice(0,75),Number.isFinite(pos)?m[1].slice(pos-45,pos+45):""]}});
    last={url,title:r.text.match(/<title[^>]*>([^<]{1,130})<\/title>/i)?.[1],status:r.status,blocks,canonical:r.text.match(/<link[^>]+rel="canonical"[^>]*>/i)?.[0],sku:r.text.match(/"sku"\s*:\s*".{0,50}"/i)?.[0]};
    return r;
  }});
  console.log("SHOE_MANOLO",JSON.stringify([result.pagesTraversed,result.errors,last]));
}
await Promise.all([ganni(),manolo()].map(p=>p.catch(e=>console.log("SHOE_STOP",e.message))));
