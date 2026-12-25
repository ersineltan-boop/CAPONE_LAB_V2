/** Charlotte Stone's US All Shoes listing and its independent Shopify feed.
 * The two representations must agree, including every visible colour article.
 * No catalog/registry write is made by this adapter. */
import type { OnboardingHttp } from "../onboarding/http";
import type { FootwearCategory, PilotProduct } from "./types";

const origin = "https://charlotte-stone.com";
const path = "/collections/all-shoes";
export const CHARLOTTE_STONE_ROOT = origin + path;
const cdn = "https://cdn.shopify.com/s/files/1/0019/8036/6914/";
const pageSize = 48;
const maxPages = 12;
const maxFeedPages = 4;
const maxProducts = pageSize * maxPages;

interface Image {
  id: number; product_id: number; src: string; variant_ids: number[];
}
interface SizeVariant {
  id: number; product_id: number; title: string; option1: string; option2: string; option3: string;
  sku: string | null; available: boolean; featured_image?: Image | null;
}
interface Row {
  id: number; title: string; handle: string; product_type: string; vendor: string;
  tags: string[]; body_html: string;
  options: { name: string; position: number; values: string[] }[];
  variants: SizeVariant[]; images: Image[];
}
interface ListedArticle {
  id: string; name: string; brand: string; category: string; variant: string;
  productId: string; variantId: string; handle: string; image: string;
}
export interface CharlotteStoneProduct extends PilotProduct {
  sourceArticleCode: string;
  sourceModelCode: string;
  // Source variant IDs are retained in the stage evidence even if SKU is absent.
  sourceSizeIds: string[];
}
export interface CharlotteStoneCatalog {
  slug: "charlotte-stone"; brand: "CHARLOTTE STONE"; root: string; collectedAt: string;
  total: number; endTotal: number; paginationExhausted: boolean;
  products: CharlotteStoneProduct[]; excluded: Array<{ url: string; reason: string }>; errors: string[];
}

function check(ok: unknown, why: string): asserts ok {
  if (!ok) throw new Error("Charlotte Stone: " + why);
}
const normalized = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const id = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x > 0;
const strId = (x: unknown): x is string => typeof x === "string" && /^[1-9]\d{5,17}$/.test(x);
const handlePattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const sizePattern = /^(?:[4-9]|1[0-5])(?:\.5)?$/;
const vendor = (s: unknown) => typeof s === "string" && ["charlotte stone", "charlotte-stone"].includes(normalized(s));
function label(x: unknown): x is string {
  return typeof x === "string" && x.trim() === x && x.length > 0 && x.length < 100 &&
    !/^(?:unknown|undefined|null|n\/a|default title)$/i.test(x);
}
function unique<T>(seen: Set<T>, v: T, why: string) {
  check(!seen.has(v), "duplicate " + why + ": " + v); seen.add(v);
}
function url(value: string, base = origin) {
  const u = new URL(value, base);
  check(!u.username && !u.password && !u.hash && u.protocol === "https:", "ambiguous URL");
  return u;
}
const pageUrl = (n: number) => CHARLOTTE_STONE_ROOT + (n === 1 ? "" : "?page=" + n);
const feedUrl = (n: number) => CHARLOTTE_STONE_ROOT + "/products.json?limit=250&page=" + n;
function attr(tag: string, name: string) {
  const m = [...tag.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].find(x => x[1].toLowerCase() === name);
  return m ? (m[2] ?? m[3]).replaceAll("&amp;", "&") : "";
}
function markup(html: string) {
  return html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ");
}

const publicHttp: OnboardingHttp = {
  async fetchText(u, options) {
    if (options?.delayMs) await new Promise(resolve => setTimeout(resolve, options.delayMs));
    const r = await fetch(u, { redirect: "manual", signal: AbortSignal.timeout(25_000) });
    const challenged = r.headers.has("cf-mitigated") || r.headers.has("x-vercel-mitigated");
    return { ok: r.ok && !challenged, status: r.status, url: r.url,
      text: r.ok ? await r.text() : "", error: challenged ? "human verification" : undefined };
  },
};
function reader(http: OnboardingHttp) {
  let calls = 0;
  return async (u: string) => {
    check(url(u).origin === origin && calls < 2 * (maxPages + maxFeedPages), "request cap or foreign URL");
    const r = await http.fetchText(u, { delayMs: calls++ ? 1600 : 0, timeoutMs: 25_000 });
    check(r.ok && r.status === 200 && r.url === u, "HTTP " + r.status + " or redirect " + (r.error ?? "") + ": " + u);
    check(r.text.trim() && !/<title[^>]*>\s*(?:just a moment|attention required|security check|verify|maintenance|access denied|pardon our interruption|vercel security checkpoint)|cf-chl-|cf-challenge|verify (?:that )?you are (?:a )?human|captcha-delivery|checking your browser|unusual traffic/i.test(r.text),
      "human verification or empty response: " + u);
    return r.text;
  };
}

function listing(html: string, n: number) {
  const raw = html.replace(/<!--[\s\S]*?-->/g, "");
  const clean = markup(raw);
  const title = clean.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
  check(/\ball shoes\b/i.test(title) && /\bcharlotte stone\b/i.test(title), "unapproved collection title");
  const canonical: string[] = [], next: string[] = [];
  for (const [tag] of clean.matchAll(/<link\b(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)) {
    const rel = attr(tag, "rel").toLowerCase();
    if (rel === "canonical") canonical.push(url(attr(tag, "href"), pageUrl(n)).href);
    if (rel === "next") next.push(url(attr(tag, "href"), pageUrl(n)).href);
  }
  check(canonical.length === 1 && canonical[0] === pageUrl(n) && next.length <= 1 &&
    (!next.length || next[0] === pageUrl(n + 1)), "collection canonical or next-page mismatch");
  const scripts = [...raw.matchAll(/(<script\b(?:[^<>"']|"[^"]*"|'[^']*')*>)([\s\S]*?)<\/script\s*>/gi)]
    .filter(m => attr(m[1], "id") === "elevar-collection-view" && attr(m[1], "type") === "application/json");
  check(scripts.length === 1, "missing or duplicated official collection data");
  const data = JSON.parse(scripts[0][2]);
  check(data.currencyCode === "USD" && Array.isArray(data.items) && data.items.length > 0 &&
    data.items.length <= pageSize && (!next.length || data.items.length === pageSize), "empty, partial or foreign-locale listing");
  const main = [...clean.matchAll(/<main\b[^>]*>([\s\S]*?)<\/main\s*>/gi)];
  check(main.length === 1, "missing collection body");
  const handles = new Set<string>();
  for (const [tag] of main[0][1].matchAll(/<a\b(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)) {
    const href = attr(tag, "href");
    if (!href.includes("/products/")) continue;
    const u = url(href);
    const m = u.pathname.match(/^\/collections\/all-shoes\/products\/([a-z0-9-]+)$/);
    check(u.origin === origin && m && !u.search, "foreign/noncollection product link");
    handles.add(m[1]);
  }
  const rows = data.items as ListedArticle[];
  check(rows.every(r => strId(r.productId) && strId(r.variantId) && handlePattern.test(r.handle) &&
    vendor(r.brand) && label(r.name) && label(r.category) && label(r.variant) && typeof r.image === "string" &&
    typeof r.id === "string" && !!r.id && handles.has(r.handle)) &&
    new Set(rows.map(r => r.productId)).size === rows.length && new Set(rows.map(r => r.handle)).size === rows.length &&
    handles.size === rows.length, "visible cards and official article IDs disagree");
  return { rows, next: next[0] ?? null };
}
async function listings(get: ReturnType<typeof reader>) {
  const rows: ListedArticle[] = [], ids = new Set<string>(), handles = new Set<string>();
  for (let n = 1; n <= maxPages; n++) {
    const p = listing(await get(pageUrl(n)), n);
    for (const row of p.rows) {
      unique(ids, row.productId, "article ID"); unique(handles, row.handle, "article URL"); rows.push(row);
    }
    if (!p.next) return rows;
  }
  throw Error("Charlotte Stone: listing pagination cap");
}
async function feed(get: ReturnType<typeof reader>) {
  const rows: Row[] = [], ids = new Set<number>(), handles = new Set<string>();
  for (let n = 1; n <= maxFeedPages; n++) {
    const data = JSON.parse(await get(feedUrl(n)));
    check(Array.isArray(data.products) && data.products.length <= 250, "invalid collection feed");
    if (!data.products.length) {
      check(rows.length > 0 && rows.length <= maxProducts, "empty/oversized feed");
      return rows;
    }
    for (const r of data.products as Row[]) {
      check(id(r.id) && typeof r.handle === "string" && handlePattern.test(r.handle), "invalid feed article identity");
      unique(ids, r.id, "feed article ID"); unique(handles, r.handle, "feed URL"); rows.push(r);
    }
    check(rows.length <= maxProducts, "feed product cap");
  }
  throw Error("Charlotte Stone: feed pagination cap");
}

const footwearTags = new Set(["flat","flats","sneakers","clogs","heels","sandals","loafers","pumps","boots","platforms"]);
const types = new Set(["Sneakers","Clogs","Heels","Low Heels","Sandals","Loafers","Boots","Flats","Sale Shoe"]);
/** Use explicit source product type/tag and physical description, never invent a
 * narrow silhouette for an opaque heel, clog, or hybrid. */
export function charlotteCategory(productType: string, tags: string[], description: string): FootwearCategory {
  check(types.has(productType) && Array.isArray(tags) && tags.every(t => typeof t === "string"), "unverified shoe type");
  check(!tags.some(t => /(?:^|[\s_-])(?:men|mens|menswear|kids|children|childrenswear|boys|girls|junior|unisex)(?:$|[\s_-])/i.test(t)) &&
    !/\b(?:men\x27s|menswear|boys\x27|girls\x27|childrenswear|kids|children|junior|unisex)\b/i.test(description), "non-women product scope");
  const listed = new Set(tags.filter(t => t.startsWith("product-type-")).map(t => t.slice(13)));
  check(listed.size > 0 && [...listed].every(t => footwearTags.has(t)), "foreign or missing footwear tag");
  const t = (s: string) => listed.has(s);
  check((productType === "Sale Shoe" || (productType === "Sneakers" && t("sneakers")) ||
    (productType === "Clogs" && t("clogs")) || (["Heels","Low Heels"].includes(productType) && t("heels")) ||
    (productType === "Sandals" && t("sandals")) || (productType === "Loafers" && t("loafers")) ||
    (productType === "Boots" && t("boots")) || (productType === "Flats" && (t("flat") || t("flats")))) &&
    /\b(?:uppers?|outsoles?|insoles?|soles?|sneakers?|clogs?|boots?|sandals?|loafers?|pumps?|heels?|footbeds?)\b/i.test(description) &&
    !/\b(?:men's|menswear|boys'|girls'|childrenswear|kids'|handbag|wallet|gift card|shoe care|socks?)\b/i.test(description.split(/\.\s/)[0].replace(t("boots") ? /\bsock boot\b/gi : /$^/, "boot")),
    "contradictory footwear evidence");
  if (t("boots")) return "BOOT";
  if (t("sneakers")) return "SNEAKER";
  if (t("loafers")) return "LOAFER";
  if (t("clogs")) return "OTHER_FOOTWEAR";
  if (productType === "Flats" || t("flat") || t("flats")) {
    return /\bballet flat\b/i.test(description) && !/\bopen.back\b/i.test(description) ? "BALLERINA" : "OTHER_FOOTWEAR";
  }
  if (t("pumps")) return "PUMP";
  if (t("sandals")) return "SANDAL";
  return "OTHER_FOOTWEAR";
}
function photo(u: string) {
  check(typeof u === "string" && u.startsWith(cdn) &&
    /^(?:files|products)\/[A-Za-z0-9_.-]+\.(?:jpg|jpeg|png|webp)(?:\?v=\d+)?$/i.test(u.slice(cdn.length)) &&
    !/no[-_]?image|placeholder|swatch/i.test(u.slice(cdn.length)), "foreign/non-photo gallery asset");
  return url(u).pathname;
}
function cover(u: string) {
  const p = url(u);
  check(p.origin === origin && /^\/cdn\/shop\/(?:files|products)\/[^/]+\.(?:jpg|jpeg|png|webp)$/i.test(p.pathname) &&
    /^\?v=\d+$/.test(p.search), "unverified collection cover");
  return p.pathname.split("/").at(-1);
}
function convert(list: ListedArticle[], rows: Row[], now: string): CharlotteStoneProduct[] {
  check(list.length === rows.length && list.length > 0, "source totals disagree");
  const seenVariants = new Set<number>(), seenPhotos = new Set<string>(), seenPhotoIds = new Set<number>(), seenSku = new Set<string>();
  const models = new Map<string, FootwearCategory>(), colors = new Set<string>();
  return rows.map((r,i) => {
    const l = list[i];
    check(String(r.id) === l.productId && r.handle === l.handle && r.title === l.name && r.product_type === l.category &&
      vendor(r.vendor) && /^[A-Za-z][A-Za-z0-9 -]{0,70}$/.test(r.title) && !/\b(?:men|kids|bags?|socks?|accessor(?:y|ies))\b/i.test(r.title) &&
      typeof r.body_html === "string", "visible listing/feed identity or category conflict");
    const detail = markup(r.body_html).replace(/<[^>]+>/g," ").replace(/&nbsp;/g," ").replace(/\s+/g," ").trim();
    const category = charlotteCategory(r.product_type, r.tags, detail);
    const model = normalized(r.title).replace(/ /g,"-");
    check(r.tags.filter(t => /^YGroup_/i.test(t)).every(t => normalized(t.slice(7)) === normalized(r.title)) &&
      (!models.has(model) || models.get(model) === category), "conflicting official model/title/silhouette");
    models.set(model,category);
    check(Array.isArray(r.options) && r.options.length === 3 &&
      r.options.every((o, j) => o.position === j+1 && Array.isArray(o.values) && o.values.length > 0 &&
        o.values.every(label) && new Set(o.values.map(normalized)).size === o.values.length) &&
      new Set(r.options.map(o=>normalized(o.name))).size === 3, "unknown option structure");
    const colorOpt = r.options.find(o => normalized(o.name) === "combine listing color");
    const sizeOpt = r.options.find(o => normalized(o.name) === "size");
    const secondary = r.options.find(o => normalized(o.name) === "color");
    check(colorOpt && sizeOpt && secondary && Array.isArray(r.variants) && r.variants.length > 0, "missing color/size or variants");
    const value = (v: SizeVariant, pos: number) => [v.option1,v.option2,v.option3][pos-1];
    const color = value(r.variants[0],colorOpt.position);
    check(label(color) && !colors.has(model+"|"+normalized(color)), "duplicate or missing model colour");
    colors.add(model+"|"+normalized(color));
    const sizes = new Set<string>(), sourceSizeIds: string[] = [];
    const sourceSizes = r.variants.map(v => {
      const size = value(v,sizeOpt.position);
      check(id(v.id) && v.product_id === r.id && label(size) && sizePattern.test(size) && !sizes.has(size) &&
        typeof v.available === "boolean" && value(v,colorOpt.position) === color &&
        normalized(value(v,secondary.position)) === normalized(color) &&
        r.options.every(o=>o.values.includes(value(v,o.position))) &&
        v.title === [v.option1,v.option2,v.option3].join(" / ") &&
        (v.sku === null || (typeof v.sku === "string" && /^[A-Za-z0-9_-]+$/.test(v.sku))), "unverified size/colour identity " + r.handle);
      unique(seenVariants,v.id,"source variant ID"); sizes.add(size); sourceSizeIds.push(String(v.id));
      if (v.sku !== null) unique(seenSku,v.sku,"size SKU");
      return {size,displaySize:size,sku:v.sku,selectable:v.available};
    });
    check(sizes.size === sizeOpt.values.length && sizeOpt.values.every(s => sizes.has(s)), "incomplete size picker");
    const selected = r.variants.find(v => String(v.id) === l.variantId);
    // Elevar uses the actual platform variant ID, not an invented SKU, when the SKU field is null.
    check(selected && selected.title === l.variant && l.id === (selected.sku ?? String(selected.id)), "listing variant identity conflict");
    check(Array.isArray(r.images) && r.images.length >= 2 && r.images.length <= 24, "missing own gallery");
    const found = new Map<number,Image>(), variantIds = new Set(r.variants.map(v=>v.id));
    for (const im of r.images) {
      check(id(im.id) && im.product_id === r.id && Array.isArray(im.variant_ids) &&
        new Set(im.variant_ids).size === im.variant_ids.length && im.variant_ids.every(vid=>variantIds.has(vid)), "foreign gallery owner or variant");
      unique(seenPhotoIds,im.id,"image ID"); unique(seenPhotos,photo(im.src).toLowerCase(),"gallery photo");
      found.set(im.id,im);
    }
    const c = cover(l.image);
    check(r.images.some(im=>photo(im.src).split("/").at(-1) === c), "collection cover does not belong to article");
    for (const v of r.variants) if (v.featured_image != null) {
      const im = found.get(v.featured_image.id);
      check(im && v.featured_image.product_id === r.id && im.src === v.featured_image.src && im.variant_ids.includes(v.id), "foreign featured image");
    }
    const images = r.images.map(im=>im.src);
    const productUrl = origin+"/products/"+r.handle;
    return {source:"charlotte-stone",brand:"CHARLOTTE STONE",sourceArticleCode:String(r.id),sourceModelCode:model,
      sourceSizeIds,sourceProductType:r.product_type,sourceProductTags:r.tags,productName:r.title,productUrl,color,category,
      imageUrl:images[0],images,sourceSizes,material:null,toeShape:null,heelType:null,heelHeight:null,details:detail,
      discoveredAt:now,sourceVerifiedAt:now,collectionPath:path,collectionLabel:"All Shoes",sourceCategoryId:"all-shoes",
      sourceCategoryName:"All Shoes",sourceCategoryPath:path,sourceCategoryUrl:CHARLOTTE_STONE_ROOT,
      hasNewBadge:false,isNewArrivalsCollection:false,
      variants:sourceSizes.map(s=>({title:r.title+" "+s.size,color,sku:s.sku,imageUrl:images[0]}))};
  });
}

export async function collectCharlotteStone(http: OnboardingHttp = publicHttp): Promise<CharlotteStoneCatalog> {
  const collectedAt = new Date().toISOString();
  let total = 0, endTotal = 0;
  try {
    const get = reader(http);
    const start = await listings(get);
    const source = await feed(get);
    total = start.length;
    const products = convert(start,source,collectedAt);
    const closing = await listings(get);
    const closingSource = await feed(get);
    endTotal = closing.length;
    const confirmed = convert(closing,closingSource,collectedAt);
    check(total === endTotal && JSON.stringify(products) === JSON.stringify(confirmed), "closing collection/identity/gallery/size drift");
    return {slug:"charlotte-stone",brand:"CHARLOTTE STONE",root:CHARLOTTE_STONE_ROOT,collectedAt,total,endTotal,
      paginationExhausted:true,products,excluded:[],errors:[]};
  } catch (e) {
    return {slug:"charlotte-stone",brand:"CHARLOTTE STONE",root:CHARLOTTE_STONE_ROOT,collectedAt,total,endTotal,
      paginationExhausted:false,products:[],excluded:[],errors:[e instanceof Error?e.message:String(e)]};
  }
}
