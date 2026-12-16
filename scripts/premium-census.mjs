import {mkdir,writeFile} from "node:fs/promises";
import {setTimeout as sleep} from "node:timers/promises";
await mkdir("evidence",{recursive:true});
const targets={
  wandler:"https://wandler.com/en-us/collections/shoes",
  agl:"https://www.agl.com/collections/shoes",
  essen:"https://essenthelabel.com/collections/shoes",
  labucq:"https://labucq.com/collections/shop-all-1",
};
for(const [slug,root] of Object.entries(targets)){
  const collectedAt=new Date().toISOString();
  let n=0;
  async function get(url){
    if(++n>22||new URL(url).origin!==new URL(root).origin)throw Error("bound");
    if(n>1)await sleep(1250);
    const r=await fetch(url,{redirect:"manual",signal:AbortSignal.timeout(25000)});
    if(r.status!==200)throw Error("HTTP "+r.status+" "+url+" "+(r.headers.get("location")?.split("?")[0]??""));
    const t=await r.text();
    if(!t.trim()||/<title[^>]*>\s*(?:Just a moment|access denied|attention required|security check|verify|maintenance)|cf-chl-|cf-challenge|verify (?:that )?you are (?:a )?human/i.test(t))throw Error("STOP unclear or restricted response");
    return t;
  }
  function parse(t){
    const plain=t.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/ig," ").replace(/<[^>]*>/g," ").replace(/\s+/g," ");
    const count=[...new Set(plain.match(/\d+\s+(?:products?|items?|results?|articles?)/ig)??[])];
    const links=[...new Set([...t.matchAll(/<a\b[^>]*?\shref=["'][^"']*?\/products\/([\w-]+)/gi)].map(m=>m[1]))];
    const pages=[...new Set([...t.matchAll(/[?&]page=(\d+)/g)].map(m=>Number(m[1])))];
    return {count,links,pages};
  }
  try{
    const page=parse(await get(root)); console.log(slug,"HTML",page.count,page.links.length,page.pages.slice(0,20),page.links.slice(0,3));
    if(page.count.includes("0 products")&&!page.links.length)continue;
    const rows=[],handles=new Set();
    let complete=false;
    for(let p=1;p<=8;p++){
      const payload=JSON.parse(await get(root+"/products.json?limit=250&page="+p));
      if(!Array.isArray(payload.products))throw Error("missing products");
      if(!payload.products.length){complete=true;break}
      for(const x of payload.products){
        if(handles.has(x.handle))throw Error("repeated handle");
        handles.add(x.handle);
        const {id,title,handle,product_type,vendor,tags,options,variants,images}=x;
        rows.push({id,title,handle,product_type,vendor,options,variants:variants.map(({id,title,sku,option1,option2,option3,available,featured_image})=>({id,title,sku,option1,option2,option3,available,image:featured_image?.src})),images:images.map(({id,src,variant_ids,product_id})=>({id,src,variant_ids,product_id})),tags});
      }
    }
    if(!complete||!rows.length)throw Error("empty or incomplete collection");
    const types=[...new Set(rows.map(x=>x.product_type))];
    const optionSets=[...new Set(rows.map(x=>x.options.map(o=>o.name).join(",")))];
    console.log(slug,"SUMMARY",JSON.stringify({total:rows.length,types,optionSets,minImgs:Math.min(...rows.map(x=>x.images.length)),minSizes:Math.min(...rows.map(x=>x.variants.length)),vendors:[...new Set(rows.map(x=>x.vendor))].slice(0,8)}));
    console.log(slug,"SAMPLE",JSON.stringify(rows.slice(0,3).map(r=>[r.title,r.handle,r.product_type,r.variants[0],r.images[0]?.src])));
    const pages=[page];
    for(let p=2;p<=12 && pages.at(-1).pages.includes(p);p++)pages.push(parse(await get(root+"?page="+p)));
    const all=new Set(pages.flatMap(p=>p.links));
    const missing=[...handles].filter(h=>!all.has(h));
    const extras=[...all].filter(h=>!handles.has(h));
    const end=parse(await get(root));
    console.log(slug,"RECONCILE",JSON.stringify({pages:pages.length,listed:all.size,missing:missing.length,missingExamples:missing.slice(0,4),extra:extras.length,examples:extras.slice(0,7),stable:JSON.stringify(end)===JSON.stringify(page)}));
    await writeFile("evidence/"+slug+".json",JSON.stringify({root,collectedAt,pages,end,rows}));
  }catch(e){console.log(slug,"STOP",e.message.slice(0,160))}
}
