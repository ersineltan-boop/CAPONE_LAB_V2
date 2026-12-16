import {mkdir,writeFile} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';
const origin="https://www.prada.com";
const results=[];
for(const path of ["/us/en/p/patent-leather-slingback-pumps/1I725O_069_F0304_F_085","/us/en/p/shuffle-antiqued-leather-loafers/1D051O_070_F0002_F_010","/us/en/p/prada-americas-cup-soft-rubber-and-bike-fabric-sneakers/3E6500_3LLJ_F0076_F_025"]){
 await wait(1800);
 const response=await fetch(origin+path,{redirect:"manual",signal:AbortSignal.timeout(25000)});
 if(!response.ok||response.status!==200||response.url!==origin+path)throw Error("STOP HTTP "+response.status);
 const html=await response.text();
 if(!html.trim()||/<title[^>]*>\s*(?:just a moment|security check|verify|maintenance|access denied|attention required|pardon our interruption)|cf-chl-|cf-challenge|verify (?:that )?you are (?:a )?human|captcha-delivery/i.test(html))throw Error("stop on unclear response");
 const product=[...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].flatMap(m=>{try{return [JSON.parse(m[1])].flat()}catch{return []}}).find(r=>r?.["@type"]==="Product");
 if(!product)throw Error("missing product");
 const {name,sku,mpn,color,brand,url,category,size,image,audience}=product;
 const markup=html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi," ");
 const fields=[...new Set([...markup.matchAll(/(?:data-size|data-sku|data-product-code|data-availability|aria-label)=["'][^"']{0,48}\d{2}[^"']{0,32}["']/gi)].map(m=>m[0]))].slice(0,16);
 const plain=markup.replace(/<[^>]*>/g," ").replace(/\s+/g," ");
 const sizeText=plain.match(/Select (?:a )?size.{0,390}/ig)?.slice(0,1);
 results.push({path,name,sku,mpn,color,brand,url,category,size,image,audience,fields,sizeText});
 console.log(path,Array.isArray(size)?size.length:typeof size,fields.length);
}
await mkdir("evidence",{recursive:true});
await writeFile("evidence/listings.json",JSON.stringify(results));
