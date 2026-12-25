import {describe, it, expect} from 'vitest';
import {collect24S, collect24SCandidate, parse24SPage, parse24SProductCategory} from '../twentyFourS';
import {evaluateMarketplaceCandidate} from '../../marketplaces/automation';
function page(index: number, id: string) {
 const state = {props:{pageProps:{initialState:{plp:{universe:'women', idCategory:'women_shoes',page:index,nbPages:2,nbHits:2,hits:[{objectID:id,brand:'ISABEL MARANT',title:'Fersi loafers',productSlug:'fersi-loafers',images:{1:'imagehash'}}]}}}}};
 return `<img src="https://www.24s.com/static/images/signature/fit-in/500x0/imagehash"><script id="__NEXT_DATA__">${JSON.stringify(state)}</script>`;
}
describe('24S collection',()=>{
 it('uses only an exact product breadcrumb as source category evidence',()=>{
  const html='<nav><a href="/en-us/women/shoes/sneakers">Sneakers</a></nav><div class="breadcrumb"><a href="https://www.24s.com/en-us/">Home</a><a href="https://www.24s.com/en-us/women/shoes">Shoes</a><a href="https://www.24s.com/en-us/women/shoes/oxfords-derbies">Oxfords &amp; Derbies</a></div>';
  expect(parse24SProductCategory(html)).toMatchObject({categoryId:'oxfords-derbies',categoryName:'Oxfords & Derbies'});
  expect(parse24SProductCategory('<nav><a href="/en-us/women/shoes/sneakers">Sneakers</a></nav>')).toBeNull();
 });
 it('recovers an ambiguous listing only from its own product breadcrumb',async()=>{
  const listing=page(0,'ABC').replace('"nbPages":2','"nbPages":1').replace('"nbHits":2','"nbHits":1')
    .replace('Fersi loafers','Jazz shoe in leather').replace('fersi-loafers','jazz-shoe');
  const detail='<div class="breadcrumb"><a href="https://www.24s.com/en-us/">Home</a><a href="https://www.24s.com/en-us/women/shoes">Shoes</a><a href="https://www.24s.com/en-us/women/shoes/sneakers">Sneakers</a></div>';
  const result=await collect24S(async url=>({ok:true,status:200,text:url.includes('jazz-shoe')?detail:listing,url}));
  expect(result.coverage.status).toBe('FULL');expect(result.products[0]).toMatchObject({category:'SNEAKER',sourceCategoryId:'sneakers'});
 });
 it('requires the official nested ankle-boot breadcrumb, not a generic shoe link or a foreign path',async()=>{
  const listing=page(0,'CEL5H86WBCK').replace('"nbPages":2','"nbPages":1').replace('"nbHits":2','"nbHits":1')
    .replace('Fersi loafers','Midi booty').replace('fersi-loafers','midi-booty');
  const parent='https://www.24s.com/en-us/women/shoes/boots-ankle-boots';
  const crumb=(href:string)=>`<div class="breadcrumb"><a href="${parent}">Boots &amp; Ankle boots</a><a href="${href}">Ankle boots</a></div>`;
  const detail=crumb(parent+'/ankle-boots');
  const result=await collect24S(async url=>({ok:true,status:200,text:url.includes('midi-booty')?detail:listing,url}));
  expect(result.products[0]).toMatchObject({category:'ANKLE_BOOT',sourceCategoryId:'ankle-boots',sourceCategoryUrl:parent+'/ankle-boots'});
  expect(parse24SProductCategory(crumb(parent))).toBeNull();
  expect(parse24SProductCategory(detail.replaceAll('www.24s.com','unrelated.example'))).toBeNull();
 });
 it('stops unresolved detail enrichment on an access block',async()=>{
  const listing=page(0,'ABC').replace('"nbPages":2','"nbPages":1').replace('"nbHits":2','"nbHits":1')
    .replace('Fersi loafers','Awar lace up').replace('fersi-loafers','awar-lace-up');
  const result=await collect24S(async url=>url.includes('awar-lace-up')
    ? {ok:false,status:403,text:'Forbidden',url}:{ok:true,status:200,text:listing,url});
  expect(result.coverage.status).toBe('PARTIAL');expect(result.coverage.errors[0]).toContain('detail access blocked (HTTP 403)');
 });
 it.each([403, 429, 200])('stops all remaining requests after a listing access block (%i)', async status => {
  const listing = page(0, 'ABC').replace('Fersi loafers', 'Awar lace up').replace('fersi-loafers', 'awar-lace-up');
  const requests: string[] = [];
  const result = await collect24S(async url => {
   requests.push(url);
   return requests.length === 1
    ? {ok:true, status:200, text:listing, url}
    : {ok:status === 200, status, text:'<title>Verify you are human</title>', url};
  });
  expect(result.coverage.status).toBe('PARTIAL');
  expect(result.coverage.errors[0]).toContain(status === 200 ? 'access blocked' : `HTTP ${status}`);
  expect(requests).toEqual(['https://www.24s.com/en-us/women/shoes', 'https://www.24s.com/en-us/women/shoes?page=2']);
 });
 it('requires the women footwear source and preserves real image URLs',()=>{
  const p=parse24SPage(page(0,'ABC'));expect(p.products[0].brand).toBe('ISABEL MARANT');
  expect(p.products[0].images).toEqual(['https://www.24s.com/static/images/signature/fit-in/500x0/imagehash']);
  expect(()=>parse24SPage(page(0,'ABC').replace('women_shoes','women_bags'))).toThrow();
 });
 it('recovers explicit bootie wording but keeps unsupported and opaque silhouettes unresolved',()=>{
  expect(parse24SPage(page(0,'ABC').replace('Fersi loafers','Leather booties')).products[0].category).toBe('BOOT');
  expect(parse24SPage(page(0,'ABC').replace('Fersi loafers','Soft leather Derby')).products[0].category).toBe('OTHER_FOOTWEAR');
  expect(parse24SPage(page(0,'ABC').replace('Fersi loafers','Leather lace-up shoes')).products[0].category).toBe('OTHER_FOOTWEAR');
 });
 it('marks repeated pages partial rather than replacing last-good',async()=>{
  const result=await collect24S(async(url)=>({ok:true,status:200,text:page(0,'ABC'),url}));
  expect(result.coverage.status).toBe('PARTIAL');expect(result.coverage.errors.length).toBe(1);
 });
 it('requires all unique products and pages for full coverage',async()=>{
  const result=await collect24S(async(url)=>({ok:true,status:200,text:page(url.includes('?')?1:0,url.includes('?')?'DEF':'ABC'),url}));
  expect(result.coverage.status).toBe('FULL');expect(result.products.length).toBe(2);
 });
});

describe('24S automated refresh',()=>{
 const root='https://www.24s.com/en-us/women/shoes';
 const children=[
  {slug:'loafers',id:'women_shoes_loafers_slippers',label:'Loafers',treePaths:{en:'women/shoes/loafers'}},
  {slug:'pumps',id:'women_shoes_pumps',label:'Pumps',treePaths:{en:'women/shoes/pumps'}},
  {slug:'bags',id:'women_bags',label:'Bags',treePaths:{en:'women/shoes/bags'}},
 ];
 function listing(url:string,ids:string[],total:number,idCategory='women_shoes'){
  const plp={universe:'women',idCategory,page:0,nbPages:1,nbHits:total,currentActiveFilters:{orderBy:'date_desc'},
   hierarchy:[{id:'women_shoes',children}],
   hits:ids.map(objectID=>({objectID,brand:'ISABEL MARANT',title:'Fersi loafers',productSlug:'fersi-loafers',images:{1:'imagehash'}}))};
  const links=children.map(child=>`<a href="/en-us/${child.treePaths.en}">${child.label}</a>`).join('');
  const text=links+'<img src="https://www.24s.com/static/images/signature/fit-in/500x0/imagehash">'+
    `<script id="__NEXT_DATA__">${JSON.stringify({props:{pageProps:{initialState:{plp}}}})}</script>`;
  return {url,status:200,ok:true,text};
 }
 const sku='ABC12345BCK';
 const overlapping=async (url:string)=>{
  if(url.startsWith(root+'/loafers'))return listing(url,[sku],1,children[0].id);
  if(url.startsWith(root+'/pumps'))return listing(url,[sku],2,children[1].id);
  return listing(url,[sku,sku],2);
 };
 it('uses the public date sort without declaring new arrivals or visiting categories when reconciled',async()=>{
  const calls:string[]=[];
  const candidate=await collect24SCandidate(async url=>{calls.push(url);return listing(url,[sku],1);});
  expect(calls).toEqual([root+'?orderBy=date_desc']);
  expect(candidate).toMatchObject({coverageStatus:'FULL',sourceTotal:1,rawCollected:1,errors:[]});
  expect(candidate.products[0]).toMatchObject({hasNewBadge:false,isNewArrivalsCollection:false});
 });
 it('refuses a response which silently discards stable sorting',async()=>{
  const candidate=await collect24SCandidate(async url=>{
   const page=listing(url,[sku],1);
   return {...page,text:page.text.replace('date_desc','')};
  });
  expect(candidate.errors.join()).toContain('sort changed');
  expect(candidate.products).toEqual([]);
 });
 it('admits only complete advertised scopes when the root repeats IDs, and only with archive preservation',async()=>{
  const calls:string[]=[];
  const candidate=await collect24SCandidate(async url=>{calls.push(url);return overlapping(url);});
  expect(calls).toEqual([root,root+'/loafers',root+'/pumps'].map(url=>url+'?orderBy=date_desc'));
  expect(candidate).toMatchObject({coverageStatus:'PARTIAL',publicationMode:'verified-categories',
    rawCollected:1,sourceTotal:2,paginationExhausted:false,verifiedScopes:[{url:root+'/loafers',sourceTotal:1}]});
  const check=(preserveMissing=true)=>evaluateMarketplaceCandidate({candidate,preserveMissing,previousLastGood:[]}).report;
  expect(check()).toMatchObject({accepted:true,publicationCoverage:'PARTIAL',eligibleProducts:1,newnessVerified:false});
  expect(check(false).accepted).toBe(false);
  candidate.products[0].variants![0].sku='DEF12345BCK';
  expect(check().accepted).toBe(false);
  candidate.products[0].variants![0].sku=sku;
  candidate.products[0].hasNewBadge=true;
  expect(check().accepted).toBe(false);
  candidate.products[0].hasNewBadge=false;
  candidate.verifiedScopes![0].url=root+'/bags';
  expect(check().accepted).toBe(false);
 });
 it.each([401,403,429,200])('stops on a blocked native category (%i)',async status=>{
  const calls:string[]=[];
  const candidate=await collect24SCandidate(async url=>{
   calls.push(url);
   return calls.length===1 ? overlapping(url) : {url,ok:status===200,status,text:'Verify you are human'};
  });
  expect(calls).toHaveLength(2);
  expect(candidate.errors.join()).toContain(status===200?'access blocked':'HTTP '+status);
  expect(candidate.verifiedScopes).toBeUndefined();
  expect(evaluateMarketplaceCandidate({candidate,preserveMissing:true,previousLastGood:[]}).report.accepted).toBe(false);
 });
 it('rejects a different native category despite a matching sort, page and count',async()=>{
  const candidate=await collect24SCandidate(async url=>url.startsWith(root+'/loafers')?
    listing(url,[sku],1,children[1].id):overlapping(url));
  expect(candidate.errors.join()).toContain('not the women shoes catalog');
  expect(candidate.verifiedScopes).toBeUndefined();
 });
});
