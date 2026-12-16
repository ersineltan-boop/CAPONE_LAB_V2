import {setTimeout as wait} from 'node:timers/promises';
const root="https://labucq.com/collections/shop-all-1";
const handles = new Set();
for (const page of [1,2,3]) {
  if(page>1)await wait(1400);
  const url=page===1?root:root+'?page='+page;
  const response=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(25_000)});
  if(response.status!==200||response.url!==url)throw Error('STOP HTTP '+response.status);
  const html=await response.text();
  if(!html.trim()||/<title[^>]*>\s*(?:just a moment|security check|verify|maintenance|access denied|attention required)|cf-chl-|cf-challenge|verify (?:that )?you are (?:a )?human/i.test(html))throw Error('STOP unclear response');
  const found=[...new Set([...html.matchAll(/"handle"\s*:\s*"([a-z0-9-]+)"/g)].map(m=>m[1]))];
  const counts=[...html.matchAll(/(?:products?_?count|productCount|total_?products|totalProducts|allProductsCount).{0,26}/gi)].map(m=>m[0]).slice(0,5);
  for (const h of found)handles.add(h);
  const matches = [...html.matchAll(/.{0,45}(?:arcata-chelsea-boot-black|LB2602BL-35|Arcata Chelsea Boot Black).{0,65}/g)].map(m=>m[0]).slice(0,6);
  const urls=[...new Set([...html.matchAll(/\/products\/([a-z0-9-]+)/g)].map(m=>m[1]))];
  const examples=[...html.matchAll(/.{0,30}(?:collectionProducts|collection-products|"products"\s*:|products\s*=\s*\[|:products\s*=).{0,85}/gi)].map(m=>m[0]).slice(0,5);
  console.log('page',page,JSON.stringify({count:found.length,sample:found.slice(0,3),last:found.slice(-2),counts,urls:urls.length,examples,matches}));
}
console.log('total handles',handles.size);
