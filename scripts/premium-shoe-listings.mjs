import {mkdir,writeFile} from 'node:fs/promises';
const rows=[];
for(const path of ["/us/en/p/downtown-bold-re-nylon-and-suede-sneakers/1E792M_ZJM_F0304_F_BC50", "/us/en/p/downtown-bold-re-nylon-and-suede-sneakers/1E792M_ZJM_F0216_F_BC50", "/us/en/p/downtown-bold-re-nylon-and-suede-sneakers/1E792M_D7C_F0C63_F_BC50", "/us/en/p/downtown-bold-re-nylon-and-suede-sneakers/1E792M_ZJM_F0BR5_F_BC50", "/us/en/p/downtown-bold-re-nylon-and-suede-sneakers/1E792M_ZJM_F0003_F_BC50", "/us/en/p/downtown-bold-re-nylon-and-suede-sneakers/1E792M_ZJM_F0007_F_BC50", "/us/en/p/downtown-bold-nappa-leather-and-suede-sneakers/1E792M_MLO_F0324_F_D050", "/us/en/p/downtown-bold-leather-sneakers/1E792M_3LPH_F0009_F_D050", "/us/en/p/court-leather-high-top-sneakers/1T531O_070_F0009_F_030", "/us/en/p/court-leather-sneakers/1E530O_070_F0009_F_030", "/us/en/p/court-re-nylon-sneakers/1E530O_3LFV_F0164_F_D030", "/us/en/p/court-leather-sneakers/1E530O_070_F0201_F_030", "/us/en/p/downtown-bold-re-nylon-and-suede-sneakers/1E792M_ZJM_F0002_F_BC50", "/us/en/p/prada-americas-cup-biker-fabric-sneakers/3E6420_ASZ_F0E18_F_B025", "/us/en/p/prada-americas-cup-biker-fabric-sneakers/3E6420_ASZ_F0007_F_B025", "/us/en/p/prada-americas-cup-biker-fabric-sneakers/3E6420_ASZ_F0011_F_B025", "/us/en/p/prada-americas-cup-biker-fabric-sneakers/3E6420_ASZ_F0030_F_B025", "/us/en/p/prada-americas-cup-biker-fabric-sneakers/3E6420_ASZ_F0089_F_B025", "/us/en/p/prada-americas-cup-biker-fabric-sneakers/3E6420_ASZ_F0164_F_B025", "/us/en/p/prada-americas-cup-biker-fabric-sneakers/3E6420_ASZ_F0505_F_B025", "/us/en/p/prada-americas-cup-soft-rubber-and-bike-fabric-sneakers/3E6500_3LLJ_F0002_F_025", "/us/en/p/prada-americas-cup-soft-rubber-and-bike-fabric-sneakers/3E6500_3LLJ_F0076_F_025"]){
 await new Promise(r=>setTimeout(r,1750));
 const url='https://www.prada.com'+path;
const response=await fetch(url,{redirect:"manual",signal:AbortSignal.timeout(25000)});
if(!response.ok||response.status!==200||response.url!==url)throw Error("STOP HTTP "+response.status);
const html=await response.text();
if(!html.trim()||/<title[^>]*>\s*(?:just a moment|security check|verify|maintenance|access denied|attention required|pardon our interruption)|cf-chl-|cf-challenge|verify (?:that )?you are (?:a )?human|captcha-delivery/i.test(html))throw Error("stop on unclear source");
const pages=[...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].flatMap(m=>{try{return [JSON.parse(m[1])].flat()}catch{return []}});
const {brand,audience,name,color,sku,mpn,category,size,image,url:source}=pages.find(p=>p?.["@type"]==="Product");
const labels=[...html.matchAll(/aria-label=["']Select size ([^"']{1,30})["']/gi)].map(m=>m[1]);
const canonical=html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
rows.push({brand,audience,name,color,sku,mpn,category,source,url,canonical,size,image,labels});
console.log(sku,category,audience.suggestedGender,size.length,labels.length,image.length);
}
await mkdir("evidence",{recursive:true});await writeFile("evidence/sneakers.json",JSON.stringify(rows));
