const url="https://www.prada.com/us/en/p/shearling-apres-ski-boots/1T634O_173_F0002_F_G040";
const response=await fetch(url,{redirect:"manual",signal:AbortSignal.timeout(25000)});
if(!response.ok||response.status!==200||response.url!==url)throw Error("STOP HTTP "+response.status);
const html=await response.text();
if(!html.trim()||/<title[^>]*>\s*(?:just a moment|security check|verify|maintenance|access denied|attention required|pardon our interruption)|cf-chl-|cf-challenge|verify (?:that )?you are (?:a )?human|captcha-delivery/i.test(html))throw Error("stop on unclear source");
console.log("Size controls",JSON.stringify([...html.matchAll(/aria-label=["'](Select size [^"']{1,35})["']/gi)].map(m=>m[1])));
