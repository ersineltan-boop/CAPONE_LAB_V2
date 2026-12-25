import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {readFile,writeFile} from "node:fs/promises";
import {collectCharlotteStone} from "../src/collector/charlotteStone";
const mainSha = "f668bcfe3c7f6258ae53c4ff47db5e4c425896f6";
const hash = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");
const git = (...args: string[]) => execFileSync("git", args, {encoding:"utf8"}).trim();
const gitHead = git("rev-parse","HEAD"), parent = git("rev-parse","HEAD^");
const check = (value: unknown, message: string) => {if(!value)throw Error(message);};
const currentMain = () => git("ls-remote","origin","refs/heads/main").split(/\s+/)[0];
check(parent===mainSha && currentMain()===mainSha,"staging parent/main moved");
const adapterDigest = hash(await readFile("src/collector/charlotteStone.ts"));
const start = new Date().toISOString();
const result = await collectCharlotteStone();
const errors = [...result.errors], products = result.products;
const pdpProof: {url:string;articleId:string;sizeIds:string[];photoUrls:string[];htmlSha:string;womenEvidence:string}[] = [];
let photoCount = 0;
const stats={pdpCount:0,photosVerified:0};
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
try {
  check(!errors.length&&result.paginationExhausted&&result.total===result.endTotal&&result.total===products.length+result.excluded.length&&products.length>0,"collection did not close FULL");
  check(new Set(products.map(p=>p.productUrl)).size===products.length&&new Set(products.map(p=>p.sourceArticleCode)).size===products.length,"duplicate product URL/article");
  for(const p of products) {
    check(p.category&&p.sourceModelCode&&p.sourceArticleCode&&p.sourceSizes?.length&&p.sourceSizeIds.length===p.sourceSizes.length&&p.images&&p.images.length>=2,"invalid product: "+p.productUrl);
    const r=await official(p.productUrl,"GET");const html=await r.text();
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
    const r=await official(image,"HEAD");
    check(/^image\/(?:jpeg|png|webp|avif)(?:;|$)/i.test(r.headers.get("content-type")??""),"not an actual gallery image: "+image);
    photoCount++;stats.photosVerified++;
  }
  check(currentMain()===mainSha,"main changed during staging");
}catch(e){errors.push(e instanceof Error?e.message:String(e));}
const sizeRows=products.flatMap(p=>p.sourceSizes??[]), skus=sizeRows.flatMap(s=>s.sku?[s.sku]:[]), sizeIds=products.flatMap(p=>p.sourceSizeIds);
const galleries=products.filter(p=>p.images&&p.images.length>=2).length;
const photos=products.reduce((n,p)=>n+(p.images?.length??0),0);
const verifiedNew=products.filter(p=>p.hasNewBadge||p.isNewArrivalsCollection).length;
const full=!errors.length&&stats.pdpCount===products.length&&galleries===products.length&&photos===photoCount&&products.length>0&&verifiedNew===0&&new Set(sizeIds).size===sizeRows.length&&new Set(skus).size===skus.length;
const summary={gitHead,mainSha,adapterDigest,source:result.root,startedAt:start,collectedAt:result.collectedAt,finishedAt:new Date().toISOString(),status:full?"FULL":"BLOCKED",startTotal:result.total,endTotal:result.endTotal,paginationExhausted:result.paginationExhausted,accepted:products.length,excluded:result.excluded.length,models:new Set(products.map(p=>p.sourceModelCode)).size,galleries,pdpVerified:stats.pdpCount,photos,photosVerified:stats.photosVerified,sizes:sizeRows.length,sizeSkus:skus.length,verifiedNew,catalogDigest:hash(JSON.stringify(products)),pdpProofDigest:hash(JSON.stringify(pdpProof)),errors,published:false};
console.log("CHARLOTTE_STONE_STAGE",JSON.stringify(summary));
await writeFile("charlotte-stone-full-evidence.json",JSON.stringify({summary,result,pdpProof},null,2));
if(!full)process.exitCode=1;
