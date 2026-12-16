import {mkdir,writeFile} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';
const targets={chlo:"https://www.chloe.com/en-us/c/shoes","miu-miu":"https://www.miumiu.com/us/en/shoes/c/10207US",prada:"https://www.prada.com/us/en/womens/shoes/c/10070US"};
const results={};
for (const [key,root] of Object.entries(targets)){
  const result=results[key]={root,checkedAt:new Date().toISOString()};
  try{
    await sleep(1250);
    const r=await fetch(root,{redirect:'manual',signal:AbortSignal.timeout(25_000)});
    result.status=r.status;
    if(!r.ok||r.status!==200||r.url!==root)throw Error("HTTP "+r.status);
    const html=await r.text();
    if(!html.trim()||/<title[^>]*>\s*(?:just a moment|security check|verify|maintenance|access denied|attention required|pardon our interruption)|cf-chl-|cf-challenge|verify (?:that )?you are (?:a )?human|captcha-delivery/i.test(html))throw Error("STOP unclear response or verification");
    const markup=html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi," ");
    const links=[...new Set([...markup.matchAll(/<(a|link)\b[^>]*?\shref\s*=\s*["']([^"']+)["']/gi)].map(m=>{
      try{ const u=new URL(m[2].replaceAll("&amp;","&"),root); if(u.origin===new URL(root).origin)return u; }catch{}
    }).filter(Boolean).map(u=>u.pathname+(u.search&&/^\?(?:(?:page|start|sz|newPageSize|offset)=\d+&?)+$/.test(u.search)?u.search:"")))];
    const plain=markup.replace(/<[^>]*>|&nbsp;/g," ").replace(/\s+/g," ");
    result.counts=[...new Set(plain.match(/\b\d+\s+(?:products?(?: of \d+)?|items?|results?)\b/ig)??[])].slice(0,6);
    result.pages=links.filter(l=>/\/page\/|\?(?:page|start|offset|newPageSize|sz)=/.test(l)).slice(0,16);
    result.products=links.filter(l=>/\/(?:p|product|products)\/|\.html$/i.test(l));
    result.structured=[...new Set(html.match(/"(?:totalProducts|totalCount|totalResults|totalPages|numberOfItems|totalNumberOfResults|totalNumberOfPages|productsCount|pageSize)"\s*:\s*"?\d+/gi)??[])].slice(0,10);
    console.log(key,result.status,result.counts,result.pages,result.products.length,result.products.slice(0,2),result.structured);
  }catch(e){result.stopped=e.message;console.log(key,e.message)}
}
await mkdir("evidence",{recursive:true});
await writeFile("evidence/listings.json",JSON.stringify(results));
