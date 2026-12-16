import {afterEach, describe, expect, it} from 'vitest';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {collectFarfetchCategories, type FarfetchVerifiedBatch} from '../farfetchCategories';
import {collectFarfetchProgress} from '../farfetchProgress';
import {FARFETCH_SHOES_URL, discoverFarfetchFootwearListings, farfetchCategoryKey} from '../farfetch';
import type {fetchText} from '../http';
const dirs:string[]=[];
async function directory() {const dir=await mkdtemp(join(tmpdir(),'farfetch-categories-'));dirs.push(dir);return dir;}
afterEach(async()=>{await Promise.all(dirs.splice(0).map(dir=>rm(dir,{recursive:true,force:true})));});
const mules=FARFETCH_SHOES_URL.replace('shoes-1','mules-1');
const loafers=FARFETCH_SHOES_URL.replace('shoes-1','loafers-1');
function html(ids:number[], total=ids.length, links:string[]=[]) {
 const state={apolloInitialState:{ROOT_QUERY:{'productCatalog:{"first":2}':{totalCount:total,pageInfo:{startCursor:btoa('1'),hasNextPage:total>2}}}}};
 const items=ids.map(id=>({'@type':'Product',name:`Leather mule ${id}`,brand:{name:'Test'},image:`https://cdn-images.farfetch-contents.com/${id}_480.jpg`,offers:{url:`/uk/shopping/women/test-mule-item-${id}.aspx`}}));
 return `<script>window.__HYDRATION_STATE__=${JSON.stringify(JSON.stringify(state))};</script><script type="application/ld+json">${JSON.stringify({'@type':'ItemList',itemListElement:items})}</script>`+links.map(url=>`<a href="${url}">category</a>`).join('');
}
const response=(url:string,text:string)=>({url,text,ok:true,status:200});
describe('Farfetch category completeness',()=>{
 it.each([403,429])('awaits one complete batch and stops immediately on a later HTTP %i',async status=>{
  const slippers=FARFETCH_SHOES_URL.replace('shoes-1','slippers-1');
  const calls:string[]=[], batches:FarfetchVerifiedBatch[]=[];
  const http:typeof fetchText=async url=>{
   calls.push(url);
   if(url===FARFETCH_SHOES_URL)return response(url,html([1,2],6,[slippers,loafers,mules]));
   if(url===mules)return response(url,html([1,2]));
   expect(batches).toHaveLength(1);
   return {url,text:'unavailable',ok:false,status};
  };
  const r=await collectFarfetchCategories({directory:await directory(),http,onVerifiedBatch:async batch=>{
   await new Promise(resolve=>setTimeout(resolve,0));
   expect(calls).toEqual([FARFETCH_SHOES_URL,mules,mules]);
   batches.push(batch);
  }});
  expect(calls).toEqual([FARFETCH_SHOES_URL,mules,mules,loafers]);
  expect(r.blocked).toBe(true);expect(r.products).toEqual([]);
  expect(r.errors.join()).toContain(`HTTP ${status}`);
  expect(r.progress.categories).toHaveLength(2);
  expect(batches).toHaveLength(1);
  expect(batches[0]).toMatchObject({
   coverageStatus:'PARTIAL',blocked:false,paginationExhausted:false,errors:[],
   rawSourceProducts:2,sourceReportedProductCount:6,pagesTraversed:3,
   verifiedScopes:[{url:mules,coverageStatus:'FULL',paginationExhausted:true,sourceTotal:2,rawCollected:2}],
   progress:{strategy:'categories',categories:[{url:mules,status:'FULL',raw:2,errors:[]}]},
  });
  expect(batches[0]!.products.map(product=>product.productUrl)).toEqual(batches[0]!.verifiedScopes[0]!.productUrls);
 });
 it('does not drop earlier category errors to emit a later success',async()=>{
  const batches:FarfetchVerifiedBatch[]=[];
  const r=await collectFarfetchCategories({directory:await directory(),onVerifiedBatch:batch=>{batches.push(batch);},
   http:async url=>response(url,url===mules?'invalid':html([1,2],2,url===FARFETCH_SHOES_URL?[loafers,mules]:[]))});
  expect(r.progress.categories.map(category=>category.status)).toEqual(['FAILED','FULL']);
  expect(r.errors.join()).toContain('mules: Farfetch authoritative');
  expect(batches).toEqual([]);
 });
 it('does not make another request after a failed batch handoff',async()=>{
  const calls:string[]=[];
  await expect(collectFarfetchCategories({directory:await directory(),http:async url=>{
   calls.push(url);return response(url,html([1,2],2,url===FARFETCH_SHOES_URL?[loafers,mules]:[]));
  },onVerifiedBatch:async()=>{throw new Error('could not save verified batch');}})).rejects.toThrow('could not save verified batch');
  expect(calls).toEqual([FARFETCH_SHOES_URL,mules,mules]);
 });
 it.each([false,true])('does not certify a category epoch which expires during collection (batching %s)',async batching=>{
  const dir=await directory();
  const batches:FarfetchVerifiedBatch[]=[];
  await collectFarfetchProgress({directory:join(dir,'mules'),listingUrl:mules,reconcileCountChanges:true,
   now:()=>0,http:async url=>response(url,html([1,2]))});
  let clock=50*60_000,moved=false;
  const r=await collectFarfetchCategories({directory:dir,budgetMs:20*60_000,now:()=>clock,
   onVerifiedBatch:batching?batch=>{batches.push(batch);}:undefined,http:async url=>{
   if(url===loafers&&!moved){clock+=15*60_000;moved=true;}
   return response(url,html([1,2],2,url===FARFETCH_SHOES_URL?[loafers,mules]:[]));
  }});
  expect(r.coverageStatus).toBe('PARTIAL');
  expect(r.errors.join()).toContain(batching?'collection epoch is stale':'epoch became stale');
  expect(batches.map(batch=>batch.verifiedScopes.map(scope=>scope.url))).toEqual(batching?[[mules]]:[]);
 });
 it('reconciles a moving root count only against the final count and complete category union',async()=>{
  let roots=0;
  const r=await collectFarfetchCategories({directory:await directory(),http:async url=>response(url,
   html([1,2],url===FARFETCH_SHOES_URL&&++roots===1?3:2,url===FARFETCH_SHOES_URL?[mules]:[]))});
  expect(r.coverageStatus).toBe('FULL');expect(r.sourceReportedProductCount).toBe(2);expect(r.products).toHaveLength(2);
 });
 it('keeps a changing root PARTIAL when its final count does not match the collected union',async()=>{
  let roots=0;
  const r=await collectFarfetchCategories({directory:await directory(),http:async url=>response(url,
   html([1,2],url===FARFETCH_SHOES_URL&&++roots===2?3:2,url===FARFETCH_SHOES_URL?[mules]:[]))});
  expect(r.coverageStatus).toBe('PARTIAL');expect(r.sourceReportedProductCount).toBe(3);expect(r.errors.join()).toContain('2/3');
 });
 it('stops the entire source at an HTTP 200 human-verification page',async()=>{
  const calls:string[]=[];
  const r=await collectFarfetchCategories({directory:await directory(),http:async url=>{calls.push(url);return response(url,'<h1>Verify you are human</h1>');}});
  expect(r.blocked).toBe(true);expect(r.products).toEqual([]);expect(calls).toEqual([FARFETCH_SHOES_URL]);
 });
 it('includes official Oxford, slide and slipper routes while excluding accessories and brand pages',()=>{
  const routes=['derby-oxford-shoes','flip-flops-slides','slippers'].map(key=>FARFETCH_SHOES_URL.replace('shoes-1',key+'-1'));
  const forbidden=[FARFETCH_SHOES_URL.replace('shoes-1','shoe-accessories-1'),FARFETCH_SHOES_URL.replace('shoes-1','test-brand/shoes-1')];
  const found=discoverFarfetchFootwearListings(html([1,2],2,[...routes,...forbidden]),FARFETCH_SHOES_URL).filter(url=>url!==FARFETCH_SHOES_URL&&farfetchCategoryKey(url));
  expect(found).toEqual(routes);
  for(const url of forbidden)expect(farfetchCategoryKey(url)).toBeNull();
 });
 it('merges overlapping partial batches and only returns FULL after the final root check',async()=>{
  const calls:string[]=[], batches:FarfetchVerifiedBatch[]=[];
  const http:typeof fetchText=async url=>{calls.push(url);return response(url,html([1,2],2,url===FARFETCH_SHOES_URL?[mules,loafers]:[]));};
  const r=await collectFarfetchCategories({directory:await directory(),http,onVerifiedBatch:batch=>{
   expect(calls.filter(url=>url===FARFETCH_SHOES_URL)).toHaveLength(1);
   batches.push(batch);
  }});
  expect(batches.map(batch=>batch.verifiedScopes.length)).toEqual([1,2]);
  expect(batches.map(batch=>batch.progress.categories.length)).toEqual([1,2]);
  for(const batch of batches){
   expect(batch.products).toHaveLength(2);
   expect(batch).toMatchObject({rawSourceProducts:2,coverageStatus:'PARTIAL',paginationExhausted:false,errors:[]});
  }
  expect(r.coverageStatus).toBe('FULL');expect(r.products).toHaveLength(2);expect(r.rawSourceProducts).toBe(2);
  expect(r.progress.categories).toHaveLength(2);expect(calls.at(-1)).toBe(FARFETCH_SHOES_URL);
 });
 it('never treats an exhausted category as complete marketplace coverage',async()=>{
  const http:typeof fetchText=async url=>response(url,html([1,2],url===FARFETCH_SHOES_URL?4:2,url===FARFETCH_SHOES_URL?[mules]:[]));
  const r=await collectFarfetchCategories({directory:await directory(),http});
  expect(r.coverageStatus).toBe('PARTIAL');expect(r.products).toHaveLength(2);expect(r.verifiedScopes).toHaveLength(1);
  expect(r.errors.join()).toContain('2/4');
 });
 it('stops the whole source on access denial without probing another category',async()=>{
  const calls:string[]=[];
  const http:typeof fetchText=async url=>{calls.push(url);return url===FARFETCH_SHOES_URL?response(url,html([1,2],2,[loafers,mules])):{url,text:'access denied',ok:false,status:403};};
  const r=await collectFarfetchCategories({directory:await directory(),http});
  expect(r.blocked).toBe(true);expect(r.products).toEqual([]);expect(calls).toEqual([FARFETCH_SHOES_URL,mules]);
 });
 it('rejects a changed root after successful category checks',async()=>{
  let roots=0;
  const http:typeof fetchText=async url=>response(url,html(url===FARFETCH_SHOES_URL&&++roots===2?[8,9]:[1,2],2,url===FARFETCH_SHOES_URL?[mules]:[]));
  const r=await collectFarfetchCategories({directory:await directory(),http});
  expect(r.products).toHaveLength(2);expect(r.coverageStatus).toBe('PARTIAL');expect(r.errors.join()).toContain('final root check failed');
 });
 it('does not guess category routes when official links are missing',async()=>{
  const r=await collectFarfetchCategories({directory:await directory(),http:async url=>response(url,html([1,2]))});
  expect(r.products).toEqual([]);expect(r.errors.join()).toContain('category links missing');
 });
});
