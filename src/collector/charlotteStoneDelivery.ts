/** Charlotte Stone: one official US article per colour; exact platform size identifiers retained even without SKU. */
import { imageDedupeKey, looksLikeLowResolutionShopifyUrl } from "../images/resolveImageQuality";
import type { ModelFamily, ModelFamilyVariant, ModelFamilySourceSize } from "../modelFamily/types";
import { evaluateFootwearProduct } from "./footwearGate";
import { CHARLOTTE_STONE_ROOT, charlotteCategory, type CharlotteStoneProduct } from "./charlotteStone";
import type { PremiumCatalog } from "./premiumDelivery";
import type { PilotProduct } from "./types";

const slug = "charlotte-stone", brand = "CHARLOTTE STONE", path = "/collections/all-shoes";
const origin = "https://charlotte-stone.com";
const cdn = "https://cdn.shopify.com/s/files/1/0019/8036/6914/";
const id = /^[1-9]\d{5,17}$/;
const normalize = (s:string) => s.trim().toLowerCase().replace(/\s+/g," ");
function check(value:unknown, why:string): asserts value {
  if (!value) throw Error("CHARLOTTE STONE delivery blocked: " + why);
}
const label = (s:unknown): s is string => typeof s==="string" && s.trim()===s && !!s && s.length<100 && !/^(?:unknown|undefined|null|n\/a|default title)$/i.test(s);
const modelCode = (name:string) => normalize(name).replace(/ /g,"-");
const identities = () => ({ urls:new Set<string>(), articles:new Set<string>(), sizes:new Set<string>(), skus:new Set<string>(), photos:new Set<string>(),
  colors:new Set<string>(), models:new Map<string,string>() });
function unique(seen:Set<string>, v:string, why:string) { check(!seen.has(v),"duplicate "+why+": "+v); seen.add(v); }
function validateVariant(v:ModelFamilyVariant, category:ModelFamily["category"], seen:ReturnType<typeof identities>, archive:boolean) {
  const model=v.modelCode, title=v.title, article=v.styleCode, color=v.color;
  check(label(title)&&/^[A-Za-z][A-Za-z0-9 -]{0,70}$/.test(title)&&label(color)&&
    !/\b(?:men|mens|kids|boys|girls|children|junior|unisex|bags?|socks?|accessor(?:y|ies))\b/i.test(title) &&
    model===modelCode(title)&&category&&["BOOT","ANKLE_BOOT","PUMP","SLINGBACK","BALLERINA","MARY_JANE","LOAFER","MULE","SANDAL","THONG","WEDGE","SNEAKER","OTHER_FOOTWEAR"].includes(category),
    "model/title/category/color identity");
  check(typeof v.url==="string" && v.url.startsWith(origin) && /^\/products\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v.url.slice(origin.length))&&
    v.productId===v.url&&typeof article==="string"&&id.test(article)&&v.sku===undefined,"article identity");
  unique(seen.urls,v.url,"URL"); unique(seen.articles,article,"article");
  unique(seen.colors,model+"|"+normalize(color),"model color");
  const key=category+"|"+normalize(title);
  check(!seen.models.has(model!)||seen.models.get(model!)===key,"model silhouette conflict");
  seen.models.set(model!,key);
  check(Array.isArray(v.images)&&v.images.length>=2&&v.images.length<=(archive?1000:24),"missing own gallery");
  for(const image of v.images) {
    check(typeof image==="string"&&image.startsWith(cdn)&&/^(?:files|products)\/[A-Za-z0-9_.-]+\.(?:jpe?g|png|webp)(?:\?v=\d+)?$/i.test(image.slice(cdn.length))&&
      !/placeholder|swatch|no[-_]?image/i.test(image.slice(cdn.length))&&!looksLikeLowResolutionShopifyUrl(image),"invalid gallery URL "+image);
    unique(seen.photos,imageDedupeKey(image),"gallery photo");
  }
  check(v.sourceSizes?.length&&v.sizes===undefined&&v.soldOut===undefined,"missing source sizes");
  const sizes=new Set<string>();
  for (const s of v.sourceSizes) {
    check(typeof s.size==="string"&&/^(?:[4-9]|1[0-5])(?:\.5)?$/.test(s.size)&&s.displaySize===s.size&&
      typeof s.sourceVariantId==="string"&&id.test(s.sourceVariantId)&&(typeof s.selectable==="boolean"||(archive&&s.selectable===null))&&
      (s.sku===null||(typeof s.sku==="string"&&/^[A-Za-z0-9_-]+$/.test(s.sku))),"invalid size identity");
    unique(sizes,s.size,"size"); unique(seen.sizes,s.sourceVariantId,"size platform ID");
    if(s.sku!==null)unique(seen.skus,s.sku,"SKU");
  }
}
export function charlotteStoneVariant(p:PilotProduct):ModelFamilyVariant {
  const cs=p as CharlotteStoneProduct;
  check(Array.isArray(cs.sourceSizeIds)&&p.sourceSizes?.length===cs.sourceSizeIds.length,"missing exact size platform IDs");
  return { productId:p.productUrl,url:p.productUrl,title:p.productName,color:p.color,material:p.material,styleCode:cs.sourceArticleCode,
    modelCode:p.sourceModelCode,images:p.images??[],sourceSizes:p.sourceSizes!.map((s,i)=>({...s,sourceVariantId:cs.sourceSizeIds[i]!})) };
}
export function validateCharlotteStoneCatalog(c:PremiumCatalog) {
  check(c.slug===slug&&c.brand===brand&&c.root===CHARLOTTE_STONE_ROOT&&!c.excluded.length,"unapproved collection");
  const seen=identities();
  for(const p of c.products) {
    check(p.source===slug&&p.brand===brand&&p.collectionPath===path&&p.collectionLabel==="All Shoes"&&p.sourceCategoryPath===path&&
      p.sourceCategoryName==="All Shoes"&&p.sourceCategoryId==="all-shoes"&&p.sourceCategoryUrl===c.root&&
      p.sourceVerifiedAt===c.collectedAt&&p.discoveredAt===c.collectedAt&&p.hasNewBadge===false&&p.isNewArrivalsCollection===false,
      "scope, timestamp or invented NEW");
    check(p.sourceProductType&&Array.isArray(p.sourceProductTags)&&typeof p.details==="string"&&
      charlotteCategory(p.sourceProductType,p.sourceProductTags,p.details)===p.category,"contradictory footwear category");
    const gate=evaluateFootwearProduct({title:p.productName,productType:p.sourceProductType,tags:p.sourceProductTags,handle:p.productUrl,
      collectionPath:path,fromVerifiedFootwearCollection:true});
    check(gate.decision==="ACCEPT_FOOTWEAR","non-footwear gate: "+p.productUrl);
    const v=charlotteStoneVariant(p);
    validateVariant(v,p.category,seen,false);
    check(p.imageUrl===v.images[0]&&Array.isArray(p.variants)&&p.variants.length===v.sourceSizes!.length&&
      p.variants.every((x,i)=>x.title===p.productName+" "+v.sourceSizes![i]!.size&&x.color===p.color&&x.sku===v.sourceSizes![i]!.sku&&
        x.imageUrl===p.imageUrl&&(x.images??[]).every(photo=>v.images.includes(photo))),"size/gallery ownership conflict");
  }
}
export function validateCharlotteStoneArchive(families:ModelFamily[]) {
  const seen=identities(),ids=new Set<string>();
  for(const f of families) {
    check(f.brand===brand&&f.variantCount===f.variants.length&&f.variantCount>0,"archive family");
    unique(ids,f.modelFamilyId,"family");
    for(const v of f.variants) {
      validateVariant(v,f.category,seen,true);
      check(f.modelFamilyId===slug+"--"+v.modelCode&&normalize(f.canonicalName)===normalize(v.title),"archive model identity");
    }
  }
}
export function mergeCharlotteStoneSize(current:ModelFamilySourceSize, old:ModelFamilySourceSize):ModelFamilySourceSize {
  check(current.sourceVariantId===old.sourceVariantId,"previous platform size ID changed");
  check(!old.sku||current.sku===null||old.sku===current.sku,"previous size SKU changed");
  // Preserve an earlier explicitly known SKU if Shopify currently omits it.
  return {...current,sku:current.sku??old.sku};
}
