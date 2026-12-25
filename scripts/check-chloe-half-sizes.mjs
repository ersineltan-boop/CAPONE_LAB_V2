const source="https://www.chloe.com/en-us/p/shoes/ballerinas/CH27S22V3J105.html";
const r=await fetch(source,{redirect:"manual",signal:AbortSignal.timeout(25000)});
if(r.status!==200||r.url!==source)throw Error("HTTP "+r.status+" or redirect "+source+" "+new Date().toISOString());
const html=await r.text();
if(r.headers.has("x-vercel-mitigated")||/<title[^>]*>\s*(?:just a moment|attention required|security check|verify|maintenance|access denied|pardon our interruption)|cf-chl-|cf-challenge|verify (?:that )?you are (?:a )?human|captcha-delivery|checking your browser|unusual traffic/i.test(html))throw Error("Access control "+source+" "+new Date().toISOString());
for(const m of html.matchAll(/<input\b(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)){
 if(!/\bname=["']attribute-radio-size["']/.test(m[0]))continue;
 const value=m[0].match(/\bvalue=["']([^"']+)["']/)?.[1];
 if(!["35","365","395","405"].includes(value))continue;
 console.log("SIZEPROOF",JSON.stringify({value,markup:html.slice(Math.max(0,m.index-350),m.index+m[0].length+1300)}));
}
