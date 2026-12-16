import {mkdir,writeFile} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';
const targets={chlo:"https://www.chloe.com/en-us/c/shoes","miu-miu":"https://www.miumiu.com/us/en/shoes/c/10207US",prada:"https://www.prada.com/us/en/womens/shoes/c/10070US"};
const results={};
for(const [slug,root] of Object.entries(targets)){
 const base=new URL(root);
 const col=results[slug]={root,at:new Date().toISOString(),pages:[],complete:false};
 async function read(url){
  await wait(1650);
  const r=await fetch(url,{redirect:"manual",signal:AbortSignal.timeout(25000)});
  if(!r.ok||r.status!==200||r.url!==url)throw Error('HTTP '+r.status);
  const html=await r.text();
  if(!html.trim()||/<title[^>]*>\s*(?:just a moment|security check|verify|maintenance|access denied|attention required|pardon our interruption)|cf-chl-|cf-challenge|verify (?:that )?you are (?:a )?human|captcha-delivery/i.test(html))throw Error('stop on unclear or restricted source');
  return html;
 }
 async function listing(url,n) {
  const html=await read(url);
  const markup=html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi," ");
  const plain=markup.replace(/<[^>]*>|&nbsp;/g," ").replace(/\s+/g," ");
  const total=Number(slug==='chlo'?plain.match(/\d+ products of (\d+)/i)?.[1]:html.match(/"numberOfItems"\s*:\s*"?(\d+)/)?.[1]);
  if(!total||total>600)throw Error("missing count on page "+n);
  const products=new Set(),next=new Set();
  for (const [,href] of markup.matchAll(/<(?:a|link)\b[^>]*?\shref\s*=\s*["']([^"']+)["']/gi)){
   let u;try{u=new URL(href.replaceAll("&amp;","&"),url)}catch{continue}
   if(u.origin!==base.origin||u.username||u.password)continue;
   if(slug==="chlo"?u.pathname.startsWith("/en-us/p/shoes/"):u.pathname.startsWith("/us/en/p/"))products.add(u.pathname);
   if(slug==="chlo"?u.pathname===base.pathname&&/^\?page=\d+&start=0&sz=\d+$/.test(u.search)&&Number(u.searchParams.get("page"))===n+1:u.href===root+"/page/"+(n+1))next.add(u.href);
  }
  if(!products.size||next.size>1)throw Error("unreconciled pagination");
  return {url,total,products:[...products],next:[...next][0]??null};
 }
 try {
  const unique=new Set();
  let url=root;
  for(let i=1;url;i++){
    if(i>20)throw Error("listing page limit");
    const page=await listing(url,i);
    if(!col.total)col.total=page.total;
    if(col.total!==page.total)throw Error("total changed "+page.total);
    const before=unique.size;
    page.products.forEach(h=>unique.add(h));
    if(before===unique.size)throw Error("repeated page");
    col.pages.push(page);
    col.unique=unique.size;
    url=page.next;
  }
  const end=await listing(root,1);
  col.end=end.total;
  if(JSON.stringify(col.pages[0])!==JSON.stringify(end)||col.unique!==col.total)throw Error("listing did not reconcile");
  col.complete=true;
  const html=await read(base.origin+col.pages[0].products[0]);
  const schema=[...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].flatMap(m=>{try{return [JSON.parse(m[1])].flat()}catch{return []}});
  const sample=schema.find(s=>s?.["@type"]==="Product"||s?.["@type"]==="ProductGroup");
  col.example=sample?{type:sample["@type"],keys:Object.keys(sample),imageCount:[sample.image].flat().filter(Boolean).length,offers:[sample.offers].flat().filter(Boolean).length,offerKeys:Object.keys([sample.offers].flat()[0]??{}),variantCount:sample.hasVariant?.length}:null;
 }catch(e){col.stop=e.message.slice(0,155)}
 console.log(slug,col.total,col.pages.length,col.unique,col.end,col.complete,col.stop);
}
await mkdir("evidence",{recursive:true});
await writeFile("evidence/listings.json",JSON.stringify(results));
