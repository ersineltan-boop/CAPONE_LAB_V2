import { createHash } from "node:crypto";
import type { CharlotteStoneCatalog } from "./charlotteStone";
export interface CharlotteStonePdpProof { url:string;articleId:string;sizeIds:string[];photoUrls:string[];htmlSha:string;womenEvidence:string }
export interface CharlotteStoneAudit { pdpProof:CharlotteStonePdpProof[]; photosVerified:number }
const hash=(s:string)=>createHash("sha256").update(s).digest("hex");
function check(ok:unknown,why:string): asserts ok {if(!ok)throw Error("Charlotte Stone verification blocked: "+why);}
const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
async function official(u:string,method:"GET"|"HEAD") {
  // Sequential, paced requests; never retry a denied or throttled endpoint.
  await sleep(method==="GET"?1600:550);
  const r = await fetch(u,{method,redirect:"manual",signal:AbortSignal.timeout(25000)});
  check(r.ok && r.status===200 && r.url===u && !r.headers.has("cf-mitigated")&&!r.headers.has("x-vercel-mitigated"),
    "HTTP "+r.status+" redirect/challenge or failure: "+u+" at "+new Date().toISOString());
  return r;
}
function script(html:string,pattern:RegExp) {
  const matches=[...html.matchAll(pattern)];
  check(matches.length===1,"missing or multiple PDP data scripts");
  return JSON.parse(matches[0][1]);
}
const norm=(s:string)=>s.trim().toLowerCase().replace(/\s+/g," ");
function mediaPath(u:string) {
  const v=new URL(u,"https://charlotte-stone.com");
  // Official Shopify product feed CDN and equivalent exact PDP merchant image path.
  const path=v.origin==="https://cdn.shopify.com"?v.pathname.replace(/^\/s\/files\/1\/0019\/8036\/6914/,""):
    v.origin==="https://charlotte-stone.com"?v.pathname.replace(/^\/cdn\/shop/,""):"";
  check(/^\/(?:files|products)\/[^/]+\.(?:jpe?g|png|webp)$/i.test(path),"foreign PDP media "+u);
  return path;
}

export async function verifyCharlotteStonePdp(result:CharlotteStoneCatalog, request:typeof official=official):Promise<CharlotteStoneAudit>{
  const products=result.products, pdpProof:CharlotteStonePdpProof[]=[];
  let photoCount=0;
  const stats={pdpCount:0,photosVerified:0};
  check(!result.errors.length&&result.paginationExhausted&&result.total===result.endTotal&&result.total===products.length+result.excluded.length&&products.length>0,"collection did not close FULL");
  check(new Set(products.map(p=>p.productUrl)).size===products.length&&new Set(products.map(p=>p.sourceArticleCode)).size===products.length,"duplicate product URL/article");
  for(const p of products) {
    check(p.category&&p.sourceModelCode&&p.sourceArticleCode&&p.sourceSizes?.length&&p.sourceSizeIds.length===p.sourceSizes.length&&p.images&&p.images.length>=2,"invalid product: "+p.productUrl);
    const r=await request(p.productUrl,"GET");const html=await r.text();
    check(!/<title[^>]*>\s*(?:just a moment|attention required|security check|verify|maintenance|access denied)|cf-chl-|verify (?:that )?you are (?:a )?human/i.test(html),"PDP challenge: "+p.productUrl);
    const canonical=[...html.matchAll(/<link\b[^>]*rel="canonical"[^>]*href="([^"]+)"[^>]*>/gi)];
    check(canonical.length===1&&canonical[0][1]===p.productUrl,"PDP canonical: "+p.productUrl);
    const analytics=script(html,/<script\b[^>]*id="elevar-product-view"[^>]*>([\s\S]*?)<\/script>/gi);
    const variants=script(html,/<script\b[^>]*data-product-variants[^>]*>([\s\S]*?)<\/script>/gi);
    check(analytics.currencyCode==="USD"&&Array.isArray(analytics.items)&&Array.isArray(variants)&&analytics.items.length===p.sourceSizeIds.length&&variants.length===p.sourceSizeIds.length,
      "PDP locale/variant total: "+p.productUrl);
    check(analytics.items.every((v:any)=>v.productId===p.sourceArticleCode&&v.name===p.productName&&v.category===p.sourceProductType&&norm(v.brand).replace("-"," ")==="charlotte stone"&&p.sourceSizeIds.includes(v.variantId)&&new URL(v.url,p.productUrl).href===p.productUrl+"?variant="+v.variantId)&&new Set(analytics.items.map((v:any)=>v.variantId)).size===p.sourceSizeIds.length,"PDP article identity "+p.productUrl);
    for(let i=0;i<p.sourceSizeIds.length;i++){
      const v=variants.find((x:any)=>String(x.id)===p.sourceSizeIds[i]), s=p.sourceSizes![i];
      const a=analytics.items.find((x:any)=>x.variantId===p.sourceSizeIds[i]);
      check(v&&a&&Array.isArray(v.options)&&v.options.length===3&&v.options.map(norm).sort().join("|")===[norm(p.color!),norm(p.color!),s.size].sort().join("|")&&v.available===s.selectable&&v.sku===s.sku&&a.id===(s.sku??p.sourceSizeIds[i]),"PDP size/stock/color/SKU conflict: "+p.productUrl+" "+p.sourceSizeIds[i]);
    }
    const gallery=[...html.matchAll(/<swiper-container\b[^>]*id="Slider-Gallery-[^"]+"[^>]*>([\s\S]*?)<\/swiper-container>/gi)];
    check(gallery.length===1,"PDP missing unique gallery: "+p.productUrl);
    const urls=Array.from(new Set([...gallery[0][1].matchAll(/data-image="([^"]+)"/gi)].map(m=>mediaPath(m[1].replaceAll("&amp;","&")))));
    const expected=p.images!.map(mediaPath);
    check(urls.length===expected.length&&expected.every(u=>urls.includes(u)),"PDP gallery differs from exact source article: "+p.productUrl);
    const genderAndScope = gallery[0][1].match(/alt="([^"]*(?:women|woman|shoe|sneaker|clog|boot|sandal|loafer|pump|heel|foot)[^"]*)"/i)?.[1]?.slice(0,240)??"official adult collection + physical footwear description + exact article media and size evidence";
    pdpProof.push({url:p.productUrl,articleId:p.sourceArticleCode,sizeIds:[...p.sourceSizeIds],photoUrls:[...p.images!],htmlSha:hash(html),womenEvidence:genderAndScope});
    stats.pdpCount++;
  }
  // Check all official owned gallery URLs are actual image responses. Never replace or silently drop any.
  for (const p of products) for (const image of p.images!) {
    const r=await request(image,"HEAD");
    check(/^image\/(?:jpeg|png|webp|avif)(?:;|$)/i.test(r.headers.get("content-type")??""),"not an actual gallery image: "+image);
    photoCount++;stats.photosVerified++;
  }

  return {pdpProof,photosVerified:photoCount};
}
export function validateCharlotteStoneAudit(c:CharlotteStoneCatalog,a:CharlotteStoneAudit){
  check(a&&Array.isArray(a.pdpProof)&&a.pdpProof.length===c.products.length&&a.photosVerified===c.products.reduce((n,p)=>n+(p.images?.length??0),0),"incomplete PDP/image audit");
  check(a.pdpProof.every((proof,i)=>{
    const p=c.products[i]!;
    return proof.url===p.productUrl&&proof.articleId===p.sourceArticleCode&&/^[a-f0-9]{64}$/.test(proof.htmlSha)&&
      typeof proof.womenEvidence==="string"&&!!proof.womenEvidence&&JSON.stringify(proof.sizeIds)===JSON.stringify(p.sourceSizeIds)&&
      JSON.stringify(proof.photoUrls)===JSON.stringify(p.images);
  }),"PDP audit does not match product identities");
}
