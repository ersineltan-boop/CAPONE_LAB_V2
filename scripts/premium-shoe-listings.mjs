const url="https://www.prada.com/us/en/p/nappa-leather-platform-sandals/1XP48B_038_F0304_F_E115";
const response=await fetch(url,{redirect:"manual",signal:AbortSignal.timeout(25000)});
if(!response.ok||response.status!==200||response.url!==url)throw Error("STOP HTTP "+response.status);
const html=await response.text();
if(!html.trim()||/<title[^>]*>\s*(?:just a moment|security check|verify|maintenance|access denied|attention required|pardon our interruption)|cf-chl-|cf-challenge|verify (?:that )?you are (?:a )?human|captcha-delivery/i.test(html))throw Error("stop on unclear source");
const pages=[...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].flatMap(m=>{try{return [JSON.parse(m[1])].flat()}catch{return []}});
const {brand,audience,name,color,sku,mpn,category}=pages.find(p=>p?.["@type"]==="Product");
const plain=html.replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/ig,' ').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ');
console.log('Official details',JSON.stringify({brand,audience,name,color,sku,mpn,category,context:plain.match(/Prada \/ Womens .{0,78}/g)?.slice(0,1)}));
