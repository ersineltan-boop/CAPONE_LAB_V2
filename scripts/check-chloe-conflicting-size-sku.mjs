const source="https://www.chloe.com/en-us/p/shoes/ballerinas/CH27S22Z4D9DL.html";
const r=await fetch(source,{redirect:"manual",signal:AbortSignal.timeout(25000)});
if(r.status!==200||r.url!==source)throw Error("HTTP "+r.status+" or redirect "+source+" "+new Date().toISOString());
const html=await r.text();
if(r.headers.has("x-vercel-mitigated")||/<title[^>]*>\s*(?:just a moment|attention required|security check|verify|maintenance|access denied|pardon our interruption)|cf-chl-|cf-challenge|verify (?:that )?you are (?:a )?human|captcha-delivery|checking your browser|unusual traffic/i.test(html))throw Error("Access control "+source+" "+new Date().toISOString());
const products=[...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map(x=>JSON.parse(x[1])).filter(x=>x["@type"]==="Product");
console.log("PRODUCT",JSON.stringify(products.map(x=>({sku:x.sku,url:x.url,name:x.name,color:x.color}))));
const labels=[...html.matchAll(/<label\b(?:[^<>"']|"[^"]*"|'[^']*')*>[\s\S]*?<\/label>/gi)].map(m=>m[0]).filter(t=>/name=["']attribute-radio-size["']/.test(t));
for(const label of labels)console.log("SIZE",JSON.stringify(label.slice(0,2500)));
