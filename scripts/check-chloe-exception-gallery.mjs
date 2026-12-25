import { writeFile } from "node:fs/promises";
const source="https://www.chloe.com/en-us/p/shoes/slides/CHC22U188Z3101.html";
const report={source,startedAt:new Date().toISOString(),errors:[]};
const check=(v,m)=>{if(!v)throw Error(m)};
try{
 const r=await fetch(source,{redirect:"manual",signal:AbortSignal.timeout(25000)});
 check(r.status===200&&r.url===source,"HTTP "+r.status+" or redirect "+source);
 const html=await r.text();
 check(!r.headers.has("x-vercel-mitigated")&&!/<title[^>]*>\s*(?:just a moment|attention required|security check|verify|maintenance|access denied|pardon our interruption)|cf-chl-|cf-challenge|verify (?:that )?you are (?:a )?human|captcha-delivery|checking your browser|unusual traffic/i.test(html),"Access control "+source);
 const nodes=[...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map(x=>JSON.parse(x[1])).flat().flatMap(x=>[x,...(x?.["@graph"]??[]),x?.mainEntity].filter(Boolean));
 report.products=nodes.filter(x=>x["@type"]==="Product");
 report.breadcrumb=nodes.filter(x=>x["@type"]==="BreadcrumbList");
 report.links=[...html.matchAll(/<link\b(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)].map(x=>x[0]).filter(x=>/rel=["']canonical["']/i.test(x));
 const markup=html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi," ");
 const tags=[...markup.matchAll(/<(?:div|section|figure|picture|source|img|button|input|a|span)\b(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)].map(x=>x[0]);
 report.master=tags.filter(x=>/data-master-id=/.test(x)&&/data-pid=/.test(x)).map(x=>x.slice(0,1800));
 report.galleryContainers=tags.filter(x=>/\bclass=["'][^"']*(?:product-image|product-gallery|pdp-gallery|pdp-image|primary-image|carousel|slider)/i.test(x)).map(x=>x.slice(0,2000)).slice(0,100);
 report.images=tags.filter(x=>/^<(?:img|source)\b/i.test(x)&&/\/images\/all-images\/|CHC22U188Z3/i.test(x)).map(x=>x.slice(0,3000)).slice(0,120);
 report.selectedColor=tags.filter(x=>/\b(?:selected|active|checked)\b/i.test(x)&&/color|colour|swatch/i.test(x)).map(x=>x.slice(0,1500)).slice(0,40);
 report.sizes=tags.filter(x=>/^<input\b/i.test(x)&&/name=["']attribute-radio-size["']/.test(x));
 console.log("PDP",JSON.stringify(report.products));
 console.log("MASTER",JSON.stringify(report.master));
 console.log("GALLERY_CONTAINERS",JSON.stringify(report.galleryContainers.filter(x=>/pdp|product/i.test(x)).slice(0,30)));
 console.log("GALLERY_IMAGES",JSON.stringify(report.images.slice(0,30)));
 console.log("COLOR",JSON.stringify(report.selectedColor));
 console.log("SIZES",JSON.stringify(report.sizes));
}catch(e){report.errors.push(String(e));console.log("BLOCKER",JSON.stringify({error:String(e),at:new Date().toISOString()}));process.exitCode=1}
finally{report.finishedAt=new Date().toISOString();await writeFile("chloe-exception-evidence.json",JSON.stringify(report,null,2))}
