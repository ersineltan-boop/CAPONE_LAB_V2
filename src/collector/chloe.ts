/** Official Chloé US women’s footwear. No partial rows are returned. */
import type { OnboardingHttp } from "../onboarding/http";
import type { FootwearCategory, PilotProduct } from "./types";

const origin = "https://www.chloe.com";
const path = "/en-us/c/shoes";
export const CHLOE_ROOT = origin + path;
const maxProducts = 360;
const pageSize = 24;
type Json = Record<string, any>;
type Identity = { url: string; article: string; category: string };

export interface ChloeProduct extends PilotProduct {
  sourceArticleCode: string;
  sourceModelCode: string;
}
export interface ChloeCatalog {
  slug: "chlo";
  brand: "CHLOÉ";
  root: string;
  collectedAt: string;
  total: number;
  endTotal: number;
  paginationExhausted: boolean;
  products: ChloeProduct[];
  excluded: Array<{ url: string; reason: string }>;
  errors: string[];
}

function check(value: unknown, reason: string): asserts value {
  if (!value) throw new Error("Chloé: " + reason);
}
function decode(s: string) {
  return s.replace(/&(?:amp|quot|apos|nbsp|#39|#34);/gi, value =>
    ({ "&amp;":"&", "&quot;":'"', "&apos;":"'", "&nbsp;":" ", "&#39;":"'", "&#34;":'"' })[value.toLowerCase()] ?? value);
}
function attr(tag: string, key: string) {
  const pair = [...tag.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].find(m => m[1].toLowerCase() === key);
  return pair ? decode(pair[2] ?? pair[3]) : "";
}
function url(value: string) {
  const u = new URL(decode(value), origin);
  check(u.origin === origin && !u.username && !u.password && !u.hash, "foreign or ambiguous URL: " + value);
  return u;
}
function pageData(html: string) {
  const nodes: Json[] = [];
  function visit(value: unknown) {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!value || typeof value !== "object") return;
    const n = value as Json;
    nodes.push(n);
    visit(n["@graph"]);
    visit(n.mainEntity);
  }
  const markup = html.replace(/<!--[\s\S]*?-->|<(style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/(<script\b[^>]*>)([\s\S]*?)<\/script\s*>/gi, (_, tag: string, raw: string) => {
      if (attr(tag,"type").toLowerCase() === "application/ld+json") visit(JSON.parse(raw));
      return " ";
    });
  return { nodes, markup };
}
const categoryMap: Record<string, FootwearCategory> = {
  ballerinas:"BALLERINA", pumps:"PUMP", sneakers:"SNEAKER", sandals:"SANDAL", "flat-sandals":"SANDAL",
  mules:"MULE", "ankle-boots":"ANKLE_BOOT", boots:"BOOT", "over-the-knee-boots":"BOOT",
  // These source footwear categories do not prove one narrow construction.
  flats:"OTHER_FOOTWEAR", slides:"OTHER_FOOTWEAR", clogs:"OTHER_FOOTWEAR",
};
export function chloeIdentity(value: string): Identity {
  const u = url(value);
  const m = u.pathname.match(/^\/en-us\/p\/shoes\/([a-z0-9-]+)\/([A-Z0-9]+)\.html$/);
  check(m && !u.search && Object.hasOwn(categoryMap, m[1]), "unverified footwear URL " + value);
  return { url:u.href, category:m[1], article:m[2] };
}

const publicHttp: OnboardingHttp = {
  async fetchText(u, options) {
    if (options?.delayMs) await new Promise(resolve => setTimeout(resolve, options.delayMs));
    const r = await fetch(u, { redirect:"manual", signal:AbortSignal.timeout(25000) });
    return { ok:r.ok && !r.headers.has("x-vercel-mitigated"), status:r.status, url:r.url,
      text:r.ok ? await r.text() : "", error:r.headers.has("x-vercel-mitigated") ? "access challenge" : undefined };
  },
};
function reader(http: OnboardingHttp) {
  let calls=0;
  return async (u: string) => {
    url(u);
    check(calls < maxProducts + 2 * Math.ceil(maxProducts/pageSize), "request cap");
    const r=await http.fetchText(u,{delayMs:calls++ ? 1550 : 0,timeoutMs:25000});
    check(r.ok && r.status===200 && r.url===u, "HTTP "+r.status+" or redirect/challenge: "+u);
    check(r.text.trim()&&!/<title[^>]*>\s*(?:just a moment|attention required|security check|verify|maintenance|access denied|pardon our interruption)|cf-chl-|cf-challenge|verify (?:that )?you are (?:a )?human|captcha-delivery|checking your browser|unusual traffic/i.test(r.text), "access challenge: "+u);
    return r.text;
  };
}
function listing(html:string,page:number) {
  const {nodes,markup}=pageData(html);
  const title=decode(markup.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]??"");
  check(/\b(?:shoes for women|women(?:'s|’s) [^<]{0,45}shoes)\b/i.test(title),"not official women's shoe listing");
  const plain=decode(markup.replace(/<[^>]*>/g," ")).replace(/\s+/g," ");
  const viewed=[...plain.matchAll(/\bviewed\s+([\d,]+)\s+products?\s+of\s+([\d,]+)\b/gi)];
  const show=[...plain.matchAll(/\bShow\s+([\d,]+)\s+Results\b/gi)];
  const count=(s:string)=>Number(s.replaceAll(",",""));
  const counts=[...viewed.map(m=>count(m[2])),...show.map(m=>count(m[1]))];
  check(counts.length>0&&new Set(counts).size===1&&Number.isSafeInteger(counts[0])&&counts[0]>0&&counts[0]<=maxProducts,"missing or conflicting source total");
  const total=counts[0]!;
  check(viewed.every(m=>count(m[1])===Math.min(total,page*pageSize)),"viewed count disagrees");
  const lists=nodes.filter(n=>n["@type"]==="ItemList");
  check(lists.length===1&&Array.isArray(lists[0].itemListElement),"missing authoritative ItemList");
  const rows=(lists[0].itemListElement as Json[]).map((n,i)=>{
    check(n["@type"]==="ListItem"&&n.position===i+1&&n.item?.["@type"]==="Product"&&typeof n.item.url==="string","invalid list item");
    return chloeIdentity(n.item.url);
  });
  const expected=Math.min(total,page*pageSize);
  check(rows.length===expected&&new Set(rows.map(x=>x.url)).size===expected&&new Set(rows.map(x=>x.article)).size===expected,"cumulative count or duplicate identity");
  const hrefs=new Set<string>();
  for(const [tag] of markup.matchAll(/<(?:a|link)\b(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)){
    const href=attr(tag,"href");
    if((href.startsWith("/en-us/p/shoes/")||href.startsWith(origin+"/en-us/p/shoes/")||href.startsWith(path+"?")||href.startsWith(origin+path+"?"))) {
      const u=url(href.split("#")[0]);
      if(u.pathname.startsWith("/en-us/p/shoes/")&&!u.search)hrefs.add(u.href);
      else if(u.pathname===path)hrefs.add(u.href);
    }
  }
  check(rows.every(x=>hrefs.has(x.url)),"ItemList contains product not linked in listing");
  const next=[...hrefs].filter(h=>{
    const u=url(h);
    return u.pathname===path&&u.searchParams.get("page")===String(page+1)&&u.searchParams.get("start")==="0"&&u.searchParams.get("sz")===String((page+1)*pageSize)&&[...u.searchParams.keys()].length===3;
  });
  check(next.length===(expected<total?1:0),"missing or ambiguous pagination link");
  return {total,rows,next:next[0]??null};
}
async function storefront(get:ReturnType<typeof reader>,start?:{total:number;rows:Identity[];pages:string[]}) {
  let current=CHLOE_ROOT,rows:Identity[]=[],total=0;
  const pages:string[]=[];
  for(let page=1;page<=Math.ceil(maxProducts/pageSize);page++){
    const data=listing(await get(current),page);
    if(page===1)total=data.total;
    check(total===data.total&&(!start||total===start.total),"source total changed");
    check(rows.every((x,i)=>x.url===data.rows[i]?.url),"cumulative prefix drift");
    if(start)check(start.pages[page-1]===current,"pagination changed");
    pages.push(current);rows=data.rows;
    if(!data.next){
      check(rows.length===total&&(!start||start.pages.length===pages.length&&start.rows.every((x,i)=>x.url===rows[i]?.url)),"closing traversal disagrees");
      return {total,rows,pages};
    }
    current=data.next;
  }
  throw Error("Chloé: pagination cap");
}
function mediaIdentity(value:string,article:string,kind:"images"|"videos") {
  const u=url(value);
  const prefix="/dw/image/v2/BLMX_PRD/on/demandware.static/-/Sites-chloe-master/default/";
  const pattern=kind==="images"?"/images/all-images/":"/videos/all-videos/";
  const parts=u.pathname.slice(prefix.length).split(pattern);
  check(u.pathname.startsWith(prefix)&&parts.length===2&&/^dw[a-f0-9]+$/i.test(parts[0])&&parts[1].startsWith(article+"/"),"foreign gallery asset: "+article);
  const file=parts[1].slice(article.length+1);
  check(/^[A-Za-z0-9_-]+\.(?:jpe?g|png|webp)$/i.test(file)&&!/(?:noimage|placeholder|swatch)/i.test(file),"invalid asset: "+article);
  return u;
}
/** Only remove a proven MP4 in the product's own JSON-LD image list, never an unknown/foreign photo. */
export function chloeGallery(article:string,values:unknown,markup:string) {
  check(Array.isArray(values)&&values.length&&new Set(values).size===values.length,"missing/duplicate gallery: "+article);
  const videos=[...markup.matchAll(/<source\b(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)].map(m=>m[0]).filter(t=>attr(t,"type")==="video/mp4").map(t=>attr(t,"src"));
  const images:string[]=[];const identities=new Set<string>();
  for(const value of values){
    check(typeof value==="string","non-URL gallery item");
    const u=url(value);
    if(u.searchParams.get("sfrm")==="mp4"){
      mediaIdentity(value,article,"videos");
      const original=u.pathname.slice("/dw/image/v2/BLMX_PRD".length).replace(/\.(?:jpe?g|png|webp)$/i,".mp4");
      check(videos.some(v=>{try{return url(v).pathname===original}catch{return false}}),"unproven video masquerading as photo: "+article);
      continue;
    }
    mediaIdentity(value,article,"images");
    check(/^(?:png|jpe?g|webp)$/i.test(u.searchParams.get("sfrm")??"png")&&!identities.has(u.pathname),"duplicate or non-photo format");
    identities.add(u.pathname);images.push(value);
  }
  check(images.length>=2,"missing own still-image gallery: "+article);
  return images;
}

export function chloeSizes(markup:string,article:string) {
  const all=[...markup.matchAll(/<input\b(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)].map(m=>m[0]).filter(t=>attr(t,"name")==="attribute-radio-size");
  const rows:Array<{size:string;displaySize:string;sku:string|null;selectable:null}>=[];const seen=new Set<string>();
  for(const [label] of markup.matchAll(/<label\b(?:[^<>"']|"[^"]*"|'[^']*')*>[\s\S]*?<\/label>/gi)) {
    const inputs=[...label.matchAll(/<input\b(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)].map(m=>m[0]).filter(t=>attr(t,"name")==="attribute-radio-size");
    if(!inputs.length)continue;
    check(inputs.length===1,"ambiguous size radio: "+article);
    const input=inputs[0],raw=attr(input,"value"),id=attr(input,"id");
    check(attr(input,"type")==="radio"&&/\bradio-size__input\b/.test(attr(input,"class"))&&id==="attribute-item-"+raw&&attr(input,"data-attr-value")===raw&&/^(?:3[0-9]|4[0-9])5?$/.test(raw),"unverified size radio: "+article);
    const spans=[...label.matchAll(/(<span\b(?:[^<>"']|"[^"]*"|'[^']*')*>)([\s\S]*?)<\/span>/gi)].filter(m=>attr(m[1],"for")===id&&/\bradio-size__label\b/.test(attr(m[1],"class")));
    check(spans.length===1,"size display label missing: "+article);
    const displaySize=decode(spans[0][2]).trim(),size=raw.length===3?raw.slice(0,2)+".5":raw;
    check(displaySize===size&& !seen.has(size)&&(!rows.length||Number(size)>Number(rows.at(-1)!.size)),"size code/display disagreement: "+article);
    // The product-wide offer is not size stock. Preserve only a size SKU that the source explicitly supplies.
    const hints=[...label.matchAll(/<button\b(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)].map(m=>m[0]).filter(t=>/\bnotify-me-size-link\b/.test(attr(t,"class")));
    check(hints.length<=1,"ambiguous size SKU: "+article);
    const observedSku=hints.length?attr(hints[0],"data-pid"):null;
    // The Alma Silver PDP explicitly emits data-pid="null" for Notify me on
    // verified 35.5/38.5/40.5 radios. It is absence, not an article code.
    // Keep the exact size and never invent a SKU; all other foreign values fail.
    const sku=observedSku==="null"?null:observedSku;
    check(sku===null||(sku.startsWith(article)&&sku.slice(article.length).match(new RegExp("^"+raw+"[A-Z]?$"))),"foreign size SKU: "+article);
    seen.add(size);rows.push({size,displaySize,sku,selectable:null});
  }
  check(rows.length>0&&rows.length===all.length&&rows.length<=40,"incomplete/duplicate size picker: "+article);
  return rows;
}
function product(html:string,identity:Identity,now:string):ChloeProduct{
  const {nodes,markup}=pageData(html);const {article,url:productUrl,category}=identity;
  const products=nodes.filter(n=>n["@type"]==="Product");
  const p=products[0];
  check(products.length===1&&p.sku===article&&p.url===productUrl&&p.offers?.url===productUrl&&p.brand?.["@type"]==="Brand"&&String(p.brand.name).normalize("NFD").replace(/\p{Diacritic}/gu,"").toLowerCase()==="chloe","unverified product identity "+article);
  const breadcrumbs=nodes.filter(n=>n["@type"]==="BreadcrumbList");
  const crumbs=breadcrumbs[0]?.itemListElement;
  check(breadcrumbs.length===1&&Array.isArray(crumbs)&&crumbs.some(x=>x.name==="Shoes"&&x.item===CHLOE_ROOT)&&crumbs.some(x=>x.item===productUrl),"unverified shoe breadcrumb: "+article);
  for(const [tag] of markup.matchAll(/<link\b(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)){
    if(/\bcanonical\b/i.test(attr(tag,"rel")))check(url(attr(tag,"href")).href===productUrl,"canonical mismatch "+article);
  }
  check(typeof p.name==="string"&&p.name.trim()===p.name&&p.name.length>0&&typeof p.color==="string"&&p.color.trim()===p.color&&p.color.length>0&&!/^(?:unknown|undefined|null|n\/a)$/i.test(p.color)&&!/\b(?:mens?|boys?|girls?|kids?|children|bags?|socks|wallets?|belts?|shoe-care)\b/i.test(p.name),"invalid name or color "+article);
  const masterTags=[...markup.matchAll(/<div\b(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)].map(m=>m[0]).filter(t=>attr(t,"data-master-id")&&attr(t,"data-pid")===article&&/\bproduct-detail\b/.test(attr(t,"class")));
  const masters=masterTags.map(t=>attr(t,"data-master-id"));
  check(masters.length&&new Set(masters).size===1&&/^[A-Z0-9]+$/.test(masters[0])&&article.startsWith(masters[0])&&article.length===masters[0].length+3,"unverified master model "+article);
  const model=masters[0];
  const selectedColor=[...markup.matchAll(/<a\b(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)].map(m=>m[0]).filter(t=>/\bpdp-swatch__link--selected\b/.test(attr(t,"class"))&&attr(t,"data-vg-id"));
  check(selectedColor.every(t=>attr(t,"data-vg-id")===article&&attr(t,"data-attr-value")===p.color&&url(attr(t,"href")).href===productUrl),"selected color conflicts with product "+article);
  const images=chloeGallery(article,p.image,markup);
  const sourceSizes=chloeSizes(markup,article);
  return { source:"chlo",brand:"CHLOÉ",sourceArticleCode:article,sourceModelCode:model,productName:p.name,productUrl,color:p.color,category:categoryMap[category]!,
    sourceProductType:"Shoes > "+category,sourceProductTags:[],sourceSizes,images,imageUrl:images[0],material:null,toeShape:null,heelHeight:null,heelType:null,details:null,
    sourceVerifiedAt:now,discoveredAt:now,collectionPath:path,collectionLabel:"Shoes",sourceCategoryName:"Shoes",sourceCategoryId:"shoes",sourceCategoryPath:path,sourceCategoryUrl:CHLOE_ROOT,
    hasNewBadge:false,isNewArrivalsCollection:false,
    variants:sourceSizes.map(s=>({title:p.name+" "+s.size,color:p.color,sku:s.sku,imageUrl:images[0]})) };
}

export async function collectChloe(http:OnboardingHttp=publicHttp):Promise<ChloeCatalog>{
  const collectedAt=new Date().toISOString();
  const result:ChloeCatalog={slug:"chlo",brand:"CHLOÉ",root:CHLOE_ROOT,collectedAt,total:0,endTotal:0,paginationExhausted:false,products:[],excluded:[],errors:[]};
  const get=reader(http);
  try{
    const start=await storefront(get);result.total=start.total;
    const products:ChloeProduct[]=[];const names=new Map<string,string>();
    for(const identity of start.rows){
      const p=product(await get(identity.url),identity,collectedAt);
      check(!names.has(p.sourceModelCode)||names.get(p.sourceModelCode)===p.productName,"conflicting master titles "+p.sourceModelCode);
      names.set(p.sourceModelCode,p.productName);products.push(p);
    }
    const assets=products.flatMap(p=>p.images!.map(i=>url(i).pathname));
    check(new Set(assets).size===assets.length,"reused photo");
    const end=await storefront(get,start);
    result.endTotal=end.total;
    check(products.length===end.total,"unreconciled source total");
    result.paginationExhausted=true;result.products=products;
  }catch(error){result.errors.push(error instanceof Error?error.message:"Chloé collection failed");}
  return result;
}
