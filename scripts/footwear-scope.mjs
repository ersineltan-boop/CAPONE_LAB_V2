import { setTimeout as delay } from "node:timers/promises";
for(const [name, url] of [["chlo","https://www.chloe.com/en-us/c/shoes"],["miu-miu","https://www.miumiu.com/us/en/shoes/c/10207US"]]){
 const {origin}=new URL(url);
 const log=(...args)=>console.log('SCOPE',name,JSON.stringify(args));
 let calls=0;
 async function get(u){
    if (new URL(u).origin!==origin||++calls>4)throw Error("request bound");
    if(calls>1)await delay(1400);
    const r=await fetch(u,{redirect:"manual",signal:AbortSignal.timeout(20000)});
    if(!r.ok||r.url!==u)throw Error("HTTP "+r.status+" "+u+" "+new Date().toISOString());
    const html=await r.text();
    if(/<title[^>]*>\s*(?:just a moment|attention required|security check|verify|maintenance|access denied|pardon our interruption)|cf-chl-|cf-challenge|verify (?:that )?you are (?:a )?human|captcha-delivery|checking your browser|unusual traffic/i.test(html))throw Error("Access control "+new Date().toISOString());
    const ld=[...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map(m=>{try{return JSON.parse(m[1])}catch{return {error:"invalid"}}}).flat().flatMap(x=>[x,...(x?.["@graph"]??[]),x?.mainEntity].filter(Boolean));
    const markup=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>|<!--[\s\S]*?-->/gi," ");
    const plain=markup.replace(/<[^>]*>/g,' ').replace(/(?:&nbsp;|\s)+/g,' ');
    const hrefs=[...new Set([...markup.matchAll(/\bhref=["']([^"']+)["']/gi)].map(m=>m[1].replaceAll('&amp;','&')).filter(s=>s.startsWith("/")||s.startsWith(origin)).map(x=>new URL(x,origin)).filter(u=>u.origin===origin).map(u=>u.href))];
    const products=hrefs.filter(h=>/\/us\/en\/p\/|\/en-us\/(?:p\/|[^/]*?[-_][A-Z\d]{6,}\.html)|\/[A-Z0-9]{6,}\.html/.test(h));
    const more=hrefs.filter(h=>/\/page\/\d+|\bstart=\d+|newPageSize/.test(h));
    const primary=ld.find(x=>x["@type"]==="Product"||x["@type"]==="ProductGroup");
    log('check',u,markup.match(/<title[^>]*>([^<]+)/)?.[1]?.trim()?.slice(0,105),ld.map(x=>[x["@type"],x.numberOfItems,x.itemListElement?.length]).slice(0,10),[...plain.matchAll(/\b(?:[\d,]+ (?:items?|products?|results?|styles?)|viewed [^ ]+ products of [\d,]+)/gi)].map(m=>m[0]).slice(-5),products.length,products.slice(0,2),more.slice(0,3),primary&&{url:primary.url,sku:primary.sku,category:primary.category,name:primary.name,color:primary.color,brand:primary.brand?.name,audience:primary.audience,size:primary.size?.slice?.(0,5),photos:primary.image?.length,cover:primary.image?.[0]});
    if (!primary&&!products.length)log('sample',[...hrefs].filter(h=>h.length>60&&h.includes('en-us/')).slice(-6),[...markup.matchAll(/data-(?:p(?:id|roduct-id)|url)="([^"]{1,190})"/gi)].map(m=>m[0]).slice(-6));
    return {products:[...new Set(products.map(u=>u.split("?")[0]))],more};
 }
 try { const info=await get(url);
   if(info.more.includes(url+'/page/2'))await get(url+'/page/2');
   for(const p of info.products.slice(0,2)){if(!p.startsWith(origin+'/'))throw Error('foreign');await get(p)}
 }catch(e){log("stop",e.message)}
}
