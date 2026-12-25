import {setTimeout as delay} from 'node:timers/promises';
const targets={
  'marion-parke':'https://marionparke.com/collections/all',
  'wandler':'https://wandler.com/en-us/collections/shoes',
  'chie-mihara':'https://www.chiemihara.com/en/footwear-57',
  'manolo-blahnik':'https://www.manoloblahnik.com/us/women/style.html',
  'jacquemus':'https://www.jacquemus.com/en-us/',
  'ganni':'https://www.ganni.com/en-de/shoes/'
};
for (const [slug,root] of Object.entries(targets)){
  const out = (...args)=>console.log('CAPONE_PROBE',slug,JSON.stringify(args));
  let n=0;
  async function read(url) {
    if(++n>7||new URL(url).origin!==new URL(root).origin) throw Error('source bound');
    if(n>1) await delay(1600);
    const r = await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(20000)});
    if(r.status!==200) throw Error('HTTP '+r.status+' '+new URL(url).pathname);
    const text=await r.text();
    if(!text.trim()||/<title[^>]*>\s*(?:just a moment|security check|verify|maintenance|access denied|attention required|pardon our interruption)|cf-chl-|cf-challenge|verify (?:that )?you are (?:a )?human|captcha-delivery|checking your browser|unusual traffic/i.test(text))throw Error('unclear or restricted page');
    return text;
  }
  try {
    const html=await read(root);
    const plain=html.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/ig,' ').replace(/<[^>]*>|&nbsp;|&#160;/g,' ').replace(/\s+/g,' ');
    const links=[...new Set([...html.matchAll(/<a\b[^>]*?\shref=["'][^"']*?\/products\/([\w-]+)/gi)].map(m=>m[1]))];
    const parseList=(text)=>[...new Set([...text.matchAll(/(?:page=|page%3D)(\d{1,3})/gi)].map(m=>+m[1]))];
    const counts=[...new Set(plain.match(/(?:Showing\s+[\d,]+\s*[-–]\s*[\d,]+\s+of\s+[\d,]+|[\d,]+\s+(?:products?|items?|results?|articles?)\b|no products found)/ig)??[])].slice(0,8);
    out('listing',{title:html.match(/<title[^>]*>([^<]{1,130})<\/title>/i)?.[1]?.trim(),counts,pages:parseList(html).slice(0,15),productLinks:links.length,first:links.slice(0,2),htmlLength:html.length});
    if(slug==='manolo-blahnik')out('counter',html.match(/products-(?:filtered-)?counter.{0,90}/gi)?.slice(0,4));
    if(!['wandler','marion-parke'].includes(slug)||(!links.length&&counts.includes('0 products'))) continue;
    out('source count',html.match(/(?:products?[_-]?count|collection[_-]?size|total[_-]?products?|products?[_-]?total|data-count|total[_-]?count|collection-count|productcount)[^<>{}\n]{0,75}/gi)?.slice(0,12));
    const rows=[];
    for(let p=1;p<=5;p++){
      const data=JSON.parse(await read(root+'/products.json?limit=250&page='+p));
      if(!Array.isArray(data.products))throw Error('No list');
      out('page',p,data.products.length);
      if(!data.products.length)break;
      rows.push(...data.products);
      if(new Set(rows.map(x=>x.id)).size!==rows.length) throw Error('Duplicate ID');
    }
    if(!rows.length)continue;
    const types={};
    for(const x of rows) types[x.product_type]=(types[x.product_type]??0)+1;
    out('summary',{total:rows.length,types,options:[...new Set(rows.map(x=>x.options.map(o=>o.name).join(',')))].slice(0,15),minImages:Math.min(...rows.map(x=>x.images.length)),vendors:[...new Set(rows.map(x=>x.vendor))].slice(0,7)});
    const sample=x=>[x.id,x.handle,x.title,x.product_type,x.options,x.variants[0]?.sku,x.images[0]?.src,x.images[0]?.product_id,x.tags?.slice(0,15)];
    out('sample',rows.slice(0,2).map(sample));
    out('representatives',[...new Set(rows.map(x=>x.product_type))].slice(0,30).map(t=>rows.find(x=>x.product_type===t)).map(x=>[x.title,x.handle,x.variants[0]?.sku]));
  } catch(e){out('stop',e.message.slice(0,110));}
}
