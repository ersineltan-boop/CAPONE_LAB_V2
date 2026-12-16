// Log only the final public product metadata if staging rejects a detail page.
const get = globalThis.fetch;
let count=0, last;
globalThis.fetch = async (...args) => {
  const url = String(args[0]);
  last = undefined;
  const response = await get(...args);
  if (url.startsWith("https://www.prada.com/us/en/p/") && response.status === 200 && url === response.url) {
    const html = await response.clone().text();
    if (!/<title[^>]*>\s*(?:just a moment|security check|verify|maintenance|access denied|attention required|pardon our interruption)|cf-chl-|cf-challenge|verify (?:that )?you are (?:a )?human|captcha-delivery/i.test(html)) {
      const pages = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].flatMap(m=>{try{return [JSON.parse(m[1])].flat()}catch{return []}});
      const item = pages.find(p => p?.["@type"] === "Product");
      const {name,sku,mpn,color,category,size,image}=item??{};
      const labels=[...html.matchAll(/aria-label=["']Select size ([0-9,.\/]+)["']/gi)].map(m=>m[1]);
      last={url,name,sku,mpn,color,category,size,labels,photos:Array.isArray(image)?image.map(p=>String(p).split("/").pop()):[]};
      if(++count%40===0) console.log("Public product pages read",count);
    }
  }
  return response;
};
process.on("exit", code=>{if(code&&last)console.log("Last product",count,JSON.stringify(last).slice(0,1350))});
