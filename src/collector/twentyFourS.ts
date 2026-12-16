import { fetchText } from './http';
import { evaluateFootwearProduct } from './footwearGate';
import type { PilotProduct } from './types';
import {withExplicitMarketplaceTaxonomy} from './marketplaceTaxonomy';
import type {SourceNativeCategory} from '../source/types';
import type {MarketplaceRefreshCandidate} from '../marketplaces/automation';
import type {VerifiedCategoryScope} from '../marketplaces/verifiedCategoryScopes';
import {isExcludedMarketplaceBrand} from '../marketplaces/marketplacePolicy';
import {mergeProductCatalog} from './mergeProducts';

const SOURCE = 'https://www.24s.com/en-us/women/shoes';
// Native IDs differ from the storefront slugs. Only advertise scopes when both
// identifiers and the link appear on the official women's footwear page.
const CATEGORY_IDS = new Map([
  ['ballet-pumps','women_shoes_ballet_pumps'], ['boots-ankle-boots','women_shoes_boots_and_booties'],
  ['oxfords-derbies','women_shoes_brogues'], ['espadrilles','women_shoes_espadrilles'],
  ['loafers','women_shoes_loafers_slippers'], ['mary-janes','women_shoes_mary_janes'],
  ['pumps','women_shoes_pumps'], ['sandals-slides','women_shoes_sandals'], ['sneakers','women_shoes_sneakers'],
]);
export const VERIFIED_24S_URLS = new Set([...CATEGORY_IDS.keys()].map(slug=>SOURCE+'/'+slug));

export function has24SCategoryIdentity(product:PilotProduct, url:string):boolean {
  const sku=product.productUrl.match(/^https:\/\/www\.24s\.com\/en-us\/[a-zA-Z0-9-]+_([A-Z0-9]{11})$/)?.[1];
  const slug=url.slice(SOURCE.length+1);
  return !!sku && product.variants?.some(variant=>variant.sku===sku)===true &&
    !product.hasNewBadge && !product.isNewArrivalsCollection &&
    (product.sourceCategories??[]).some(c=>c.categoryId===slug && c.categoryUrl===url);
}
type Listing = {sorted?:boolean; category?:SourceNativeCategory};
interface Hit {
  objectID: string; title: string; brand: string; productSlug: string;
  color?: string; images: Record<string, string>;
}

const DETAIL_REQUEST_LIMIT=50;
const ACCESS_CHALLENGE=/captcha|cloudflare|verify you are human|security verification/i;
const DETAIL_CATEGORY_LEGACY:Record<string,PilotProduct['category']>={
  'ankle-boots':'ANKLE_BOOT',
  'ballet-pumps':'BALLERINA',
  loafers:'LOAFER',
  sneakers:'SNEAKER',
  'oxfords-derbies':'OTHER_FOOTWEAR',
};

/** Read only the product's own breadcrumb, not the navigation menu. */
export function parse24SProductCategory(html:string):SourceNativeCategory|null {
  const breadcrumb=html.match(/<div class="breadcrumb">([\s\S]*?)<\/div>/)?.[1]??'';
  for(const match of breadcrumb.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)) {
    let url: URL;
    try {url=new URL(match[1].replaceAll('&amp;','&'),SOURCE);} catch {continue;}
    if(url.origin!=='https://www.24s.com' || url.username || url.password)continue;
    const path=url.pathname;
    const categoryId=path==='/en-us/women/shoes/boots-ankle-boots/ankle-boots' ?
      'ankle-boots':path.match(/^\/en-us\/women\/shoes\/([^/]+)$/)?.[1];
    if(!categoryId||!Object.hasOwn(DETAIL_CATEGORY_LEGACY,categoryId))continue;
    return {categoryId,categoryName:match[2].replaceAll('&amp;','&'),categoryPath:path,
      categoryUrl:url.toString()};
  }
  return null;
}

export function with24SProductBreadcrumb(product:PilotProduct,html:string):PilotProduct {
  const category=parse24SProductCategory(html);
  if(!category || product.category!=='OTHER_FOOTWEAR') return product;
  return {...product,category:DETAIL_CATEGORY_LEGACY[category.categoryId]??product.category,
    sourceCategoryId:category.categoryId,sourceCategoryName:category.categoryName,
    sourceCategoryPath:category.categoryPath,sourceCategoryUrl:category.categoryUrl,
    sourceCategories:[category]};
}
export function parse24SPage(html: string, discoveredAt = new Date().toISOString(), listing:Listing={}) {
  const match = html.match(/<script\b[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!match) throw new Error('24S storefront state missing');
  const plp = JSON.parse(match[1]).props?.pageProps?.initialState?.plp;
  const native=listing.category;
  const expectedId=native ? CATEGORY_IDS.get(native.categoryId) : 'women_shoes';
  if (!expectedId || plp?.universe !== 'women' || plp?.idCategory !== expectedId || !Array.isArray(plp.hits)) {
    throw new Error('24S response is not the women shoes catalog');
  }
  if (listing.sorted && plp.currentActiveFilters?.orderBy!=='date_desc') throw new Error('24S listing sort changed');
  const advertised:SourceNativeCategory[]=[];
  if (!native && plp.page===0 && Array.isArray(plp.hierarchy)) {
    const children=plp.hierarchy.find((item:{id:string})=>item.id==='women_shoes')?.children;
    for (const child of Array.isArray(children)?children:[]) {
      const {slug,id,label}=child;
      const path='/en-us/women/shoes/'+slug;
      if (!CATEGORY_IDS.has(slug) || CATEGORY_IDS.get(slug)!==id || child.treePaths?.en!=='women/shoes/'+slug ||
          typeof label!=='string' || !label || !html.includes('href="'+path+'"') ||
          advertised.some(entry=>entry.categoryId===slug)) continue;
      advertised.push({categoryId:slug,categoryName:label,categoryPath:path,categoryUrl:SOURCE+'/'+slug});
    }
  }
  if (!Number.isInteger(plp.page) || !Number.isInteger(plp.nbPages) || plp.nbPages < 1 || !Number.isInteger(plp.nbHits)) {
    throw new Error('24S pagination metadata missing');
  }
  // Keep only actual signed image URLs present in the source HTML.
  const imageUrls = [...html.matchAll(/https:\/\/www\.24s\.com\/static\/images\/[^"\s<>]+/g)]
    .map(m => m[0].replaceAll('&amp;', '&'));
  const products: PilotProduct[] = [];
  const rejected: string[] = [];
  const excluded: string[] = [];
  for (const hit of plp.hits as Hit[]) {
    if (!hit.objectID || !hit.brand || !hit.title || !hit.productSlug) throw new Error('24S malformed product');
    const gate = evaluateFootwearProduct({title: hit.title, productType: '', handle: hit.productSlug,
      collectionPath: '/women/shoes', fromVerifiedFootwearCollection: true});
    if (gate.decision === 'EXCLUDE_NON_FOOTWEAR') { excluded.push(hit.objectID); continue; }
    const images = Object.values(hit.images ?? {}).flatMap(hash => {
      const url = imageUrls.find(url => url.includes('/' + hash));
      return url ? [url] : [];
    });
    if (gate.decision !== 'ACCEPT_FOOTWEAR' || !gate.category || images.length === 0) {
      rejected.push(hit.objectID); continue;
    }
    products.push(withExplicitMarketplaceTaxonomy({source: '24s', brand: hit.brand, productName: hit.title,
      productUrl: `https://www.24s.com/en-us/${hit.productSlug}_${hit.objectID}`,
      imageUrl: images[0], images, category: gate.category, color: hit.color ?? null,
      material: null, toeShape: null, heelType: null, heelHeight: null, details: null,
      discoveredAt, collectionPath: '/women/shoes', collectionLabel: 'Shoes',
      sourceCategoryId: 'women_shoes', sourceCategoryName: 'Shoes',
      sourceCategoryPath: '/women/shoes', sourceCategoryUrl: SOURCE,
      isNewArrivalsCollection: false, hasNewBadge: false,
      variants: [{title: hit.title, color: hit.color ?? null, sku: hit.objectID, images}],
    }));
  }
  if(native) for(const product of products) {
    if(product.category==='OTHER_FOOTWEAR') product.category=DETAIL_CATEGORY_LEGACY[native.categoryId]??product.category;
    Object.assign(product, {sourceCategoryId:native.categoryId, sourceCategoryName:native.categoryName,
      sourceCategoryPath:native.categoryPath, sourceCategoryUrl:native.categoryUrl, sourceCategories:[native]});
  }
  return {advertised, page: plp.page as number, pages: plp.nbPages as number, total: plp.nbHits as number,
    products, rejected, excluded, rawIds: (plp.hits as Hit[]).map(hit => hit.objectID)};
}

export async function collect24S(http = fetchText, maxPages = 100, listing:Listing={}) {
  const products = new Map<string, PilotProduct>();
  const ids = new Set<string>();
  const errors: string[] = [];
  const rejected: string[] = [];
  const excluded = new Set<string>();
  let total = 0, pages = 1, traversed = 0;
  let accessStopped = false;
  let advertised: SourceNativeCategory[]=[];
  const base=listing.category?.categoryUrl ?? SOURCE;
  if (listing.category && (!VERIFIED_24S_URLS.has(base) || base!==SOURCE+'/'+listing.category.categoryId)) throw new Error('Invalid 24S category URL');
  for (let page = 0; page < pages && page < maxPages; page++) {
    const url=new URL(base);
    if(listing.sorted) url.searchParams.set('orderBy','date_desc');
    if(page>0) url.searchParams.set('page',String(page+1));
    const response = await http(url.href);
    if ([401, 403, 429].includes(response.status)) {
      accessStopped = true;
      errors.push(`page ${page + 1}: HTTP ${response.status}`);
      break;
    }
    if (!response.text.includes('__NEXT_DATA__') && ACCESS_CHALLENGE.test(response.text)) {
      accessStopped = true;
      errors.push(`page ${page + 1}: 24S access blocked by a challenge (HTTP ${response.status})`);
      break;
    }
    if (!response.ok) { errors.push(`page ${page + 1}: HTTP ${response.status}`); break; }
    try {
      if (response.url!==url.href) throw new Error('24S listing redirected');
      const parsed = parse24SPage(response.text,undefined,listing);
      if (page===0) advertised=parsed.advertised;
      if (parsed.page !== page) throw new Error('pagination returned the wrong page');
      if (page > 0 && (parsed.total !== total || parsed.pages !== pages)) throw new Error('catalog changed during pagination');
      total = parsed.total; pages = parsed.pages; traversed++;
      const fresh = parsed.rawIds.filter(id => !ids.has(id));
      if (!fresh.length) throw new Error('empty or repeated page');
      parsed.rawIds.forEach(id => ids.add(id));
      rejected.push(...parsed.rejected);
      parsed.excluded.forEach(id => excluded.add(id));
      parsed.products.forEach(product => products.set(product.productUrl, product));
    } catch (error) { errors.push(String(error)); break; }
  }
  const listingComplete=errors.length===0 && rejected.length===0 && traversed===pages &&
    ids.size===total && products.size+excluded.size===total;
  const unresolved=!listingComplete || listing.category ? [] : [...products.values()].filter(product=>product.category==='OTHER_FOOTWEAR');
  if(!accessStopped && unresolved.length>DETAIL_REQUEST_LIMIT)errors.push(`unresolved detail review exceeds request limit: ${unresolved.length}/${DETAIL_REQUEST_LIMIT}`);
  else for(const product of accessStopped ? [] : unresolved){
    const response=await http(product.productUrl);
    if([401,403,429].includes(response.status)||ACCESS_CHALLENGE.test(response.text)){
      errors.push(`24S detail access blocked (HTTP ${response.status})`);break;
    }
    if(!response.ok){errors.push(`detail ${product.productUrl}: HTTP ${response.status}`);break;}
    if(response.url!==product.productUrl){errors.push(`detail ${product.productUrl}: redirected`);break;}
    products.set(product.productUrl,with24SProductBreadcrumb(product,response.text));
  }
  const full=listingComplete && errors.length===0;
  return {advertised, products: [...products.values()], coverage: {source: '24s', status: full ? 'FULL' : products.size ? 'PARTIAL' : 'FAILED',
    sourceReportedProductCount: total, pagesTraversed: traversed, expectedPages: pages,
    rawProductCount: ids.size, acceptedProductCount: products.size, excluded: [...excluded], rejected, errors}};
}

/** The default "Recommended" order can repeat products across pages. The
 * storefront's chronological order is for pagination only, never NEW evidence. */
export async function collect24SCandidate(http=fetchText):Promise<MarketplaceRefreshCandidate> {
  const request:typeof fetchText=url=>http(url,{delayMs:1000});
  const root=await collect24S(request,100,{sorted:true});
  const {coverage:c}=root;
  const eligible=(rows:PilotProduct[])=>rows.filter(p=>!isExcludedMarketplaceBrand(p.brand)).length;
  const candidate:MarketplaceRefreshCandidate={
    sourceId:'24s',products:root.products,coverageStatus:c.status as MarketplaceRefreshCandidate['coverageStatus'],
    sourceTotal:c.sourceReportedProductCount,rawCollected:c.rawProductCount,eligibleTotal:eligible(root.products),
    paginationExhausted:c.pagesTraversed===c.expectedPages,errors:[...c.errors],
  };
  // Only a clean, exhausted but overlapping root warrants a second traversal.
  // Never retry a block, failed parser, missing image or incomplete request here.
  if(c.status!=='PARTIAL' || c.errors.length || c.rejected.length || !candidate.paginationExhausted ||
      c.rawProductCount>=c.sourceReportedProductCount || !root.advertised.length) return candidate;
  const scopes:VerifiedCategoryScope[]=[];
  const rows:PilotProduct[]=[];
  const categories:Record<string,unknown>[]=[];
  candidate.collectionProgress={rootUnique:c.rawProductCount,rootTotal:c.sourceReportedProductCount,categories};
  for(const category of root.advertised) {
    const startedAt=new Date().toISOString();
    const result=await collect24S(request,6,{sorted:true,category});
    const {coverage,products}=result;
    const url=category.categoryUrl!;
    const complete=coverage.status==='FULL' && products.length>0 && products.length===coverage.sourceReportedProductCount &&
      products.every(product=>has24SCategoryIdentity(product,url));
    categories.push({url,status:coverage.status,complete,raw:coverage.rawProductCount,total:coverage.sourceReportedProductCount});
    if(coverage.errors.length) {
      candidate.errors.push(...coverage.errors.map(error=>url+' '+error));
      return candidate;
    }
    if(!complete) continue;
    scopes.push({url,sourceTotal:coverage.sourceReportedProductCount,rawCollected:coverage.rawProductCount,
      productUrls:products.map(p=>p.productUrl),checkedAt:new Date().toISOString(),epochStartedAt:startedAt,
      coverageStatus:'FULL',paginationExhausted:true});
    rows.push(...products);
  }
  if(!scopes.length) return candidate;
  const products=mergeProductCatalog([],rows);
  return {...candidate,publicationMode:'verified-categories',verifiedScopes:scopes,products,rawCollected:products.length,
    eligibleTotal:eligible(products),paginationExhausted:false};
}
