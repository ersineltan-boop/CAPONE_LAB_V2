/** LABUCQ's Shop All includes accessories. Read the storefront and its collection
 * feed independently and only return a complete, reconciled snapshot. */
import type { OnboardingHttp } from "../onboarding/http";
import type { FootwearCategory, PilotProduct } from "./types";

const origin = "https://labucq.com";
const path = "/collections/shop-all-1";
export const LABUCQ_ROOT = origin + path;
const cdn = "https://cdn.shopify.com/s/files/1/0042/6596/7734/files/";

interface Row {
  id: number; vendor: string; title: string; handle: string; product_type: string; tags: string[];
  options: { name: string; position: number; values: string[] }[];
  variants: {
    id: number; title: string; option1: string; option2: string | null; option3: string | null;
    sku: string; available: boolean; featured_image?: { src: string } | null;
  }[];
  images: { id: number; product_id: number; src: string; variant_ids: number[] }[];
}

export interface LabucqProduct extends PilotProduct {
  sourceModelCode: string;
  sourceArticleCode: string;
}

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error("LABUCQ: " + message);
}

// Vendor product_type, exact style prefix, silhouette and reviewed commercial
// labels by SKU stem. FBC contains two different models. TS, IV etc. have
// different meanings across styles, so never decode a colour from a suffix alone.
type Style = [string, string, FootwearCategory, Record<string, string>];
const styles: Record<string, Style> = {
  LB2602: ["Arcata", "Arcata Chelsea Boot", "ANKLE_BOOT", { BL: "Black", BR: "Brown", TN: "Tan" }],
  LB2601: ["Sierra", "Sierra Boot", "BOOT", { BL: "Black", BS: "Black Shearling", TS: "Tan Shearling" }],
  LB14212: ["Tankie", "Tankie II", "BOOT", { BL: "Black" }],
  LB07202: ["Joan High", "Joan High Boot", "BOOT", { BL: "Black" }],
  LB19205: ["Hugo High", "Hugo High Boot", "BOOT", { BL: "Black", BR: "Brown" }],
  LB07201: ["Joan", "Joan Boot", "ANKLE_BOOT", { BL: "Black", BT: "Tumbled Black", BR: "Antique Brown", CA: "Camel" }],
  LB19208: ["Leni", "Leni Boot", "ANKLE_BOOT", { BL: "Black", MK: "Moka Suede" }],
  LB19204: ["Hugo", "Hugo Boot", "BOOT", { BL: "Black", BR: "Brown", CS: "Charcoal Suede" }],
  LB11208: ["Janis", "Janis Boot", "BOOT", { BL: "Black", MK: "Moka Suede" }],
  LB11207: ["Waymore", "Waymore Boot", "BOOT", { BL: "Black" }],
  LB11209: ["Fortune Boot", "Fortune Boot", "BOOT", { BL: "Black" }],
  LB05203: ["Caro", "Caro Boot", "ANKLE_BOOT", { BK: "Black", TS: "Tan Suede" }],
  LB11206: ["Mara", "Mara Boot", "ANKLE_BOOT", { BL: "Black" }],
  LB19202: ["Harvey", "Harvey Loafer", "LOAFER", { AV: "Aviator", SS: "Saffron Suede" }],
  LB19203: ["Trentino", "Trentino Chukka", "ANKLE_BOOT", { BL: "Black", BR: "Brown", TS: "Tan Spot" }],
  LB11202: ["Norman", "Norman Maryjane", "MARY_JANE", { BL: "Black", RD: "Red Patent", NV: "Navy Patent" }],
  LB11201: ["Olivia", "Olivia Maryjane", "MARY_JANE", { RD: "Red Patent", BR: "Brown Patent" }],
  LB03206: ["Kitty", "Kitty Loafer", "LOAFER", { CP: "Tan Patent" }],
  LB19201: ["Fusion", "Fusion Sneaker", "SNEAKER", { BL: "Black", WN: "Navy", OL: "Olive" }],
  LB16208: ["Stoner", "Stoner Mule", "MULE", { TN: "Tan", BL: "Black" }],
  LB19211: ["Milo", "Milo Clog", "OTHER_FOOTWEAR", { BL: "Black", CW: "Cow Haircalf", MK: "Moka Suede" }],
  LB19207: ["Lucca", "Lucca Clog", "MULE", { BL: "Black", MK: "Moka Suede" }],
  LB15207: ["FBC", "Gambler Loafer", "LOAFER", { RD: "Red" }],
  LB15205: ["FBC", "Lucky Loafer", "LOAFER", { BN: "Black/Navy" }],
  LB17202: ["Lowmer", "Lowmer Sandal", "SANDAL", { BL: "Black", WT: "Walnut", CR: "Cream", PT: "Python", TN: "Tan" }],
  LB17205: ["Siri", "Siri Sandal", "SANDAL", { BL: "Black", TN: "Tan" }],
  LB16204: ["Ida", "Ida Sandal", "SANDAL", { BL: "Black", TN: "Tan" }],
  LB04203: ["Boomer", "Boomer", "SANDAL", { BK: "Black", TS: "Tan Suede", TN: "Tan", CR: "Cream", SP: "Sport" }],
  LB15203: ["Nonna", "Nonna Clog", "OTHER_FOOTWEAR", { BL: "Black", WA: "Walnut", ZE: "Zebra", SV: "Silver" }],
  LB08201: ["Atlas Sandal", "Atlas Sandal", "SANDAL", { BL: "Black", TN: "Tan", TS: "Tan Suede" }],
  LB14207: ["Sonny", "Sonny Fisherman", "SANDAL", { BL: "Black", BI: "Biscotti Suede", IV: "Ivory", SV: "Silver" }],
  LB15204: ["Sway", "Ballet Lace Up Shoe", "BALLERINA", { BL: "Black", IV: "White" }],
  LB13202: ["Panama", "Panama Sandal", "SANDAL", { BL: "Black", NT: "Natural" }],
  LB16207: ["Studio", "Studio Maryjane", "MARY_JANE", { IV: "Ivory Sport", RD: "Red Sport", BT: "Tumbled Black" }],
  LB11204: ["Saddle", "Saddle Shoe", "OTHER_FOOTWEAR", { BL: "Black White" }],
  LB16206: ["Soft Runner", "Soft Runner", "SNEAKER", { IV: "Ivory" }],
};

// Historic handles can reference a previous name. Require the current title
// and the exact legacy address on the same article.
const handles: Record<string, string> = {
  LB14212BL: "tankie-black-2-black", LB05203BK: "caro-black-nappa",
  LB03206CP: "kitty-loafer-cognac-patent", LB19211CW: "milo-clog-cow",
  LB15207RD: "gambler-loafer-red-x-fashion-brand-company", LB15205BN: "lucky-loafer-black-navy-x-fashion-brand-company",
  LB15204BL: "sway-oxford-black", LB15204IV: "sway-oxford-ivory", LB11204BL: "saddle-shoe",
};
const shortTitles: Record<string, string> = { LB07201BR: "Joan", LB05203TS: "Caro" };

export function labucqIdentity(article: string) {
  const match = article.match(/^(LB\d{4,5})([A-Z]{2})$/);
  check(match && styles[match[1]], "unreviewed style: " + article);
  const [, model, suffix] = match;
  const [type, style, category, labels] = styles[model];
  const color = labels[suffix];
  check(color, "unreviewed commercial finish: " + article);
  const title = (shortTitles[article] ?? style) + " " + color;
  const handle = handles[article] ?? title.toLowerCase().replace(/[ /]/g, "-");
  return { type, style, category, color, title, handle };
}

export function labucqExclusion({ product_type: type, title, handle }: Pick<Row, "product_type" | "title" | "handle">) {
  if (type === "Insole" && title === "Leather Insole" && handle === "insole-1") return "insole";
  if (type === "GC" && title === "Labucq Gift Card" && handle === "labucq-gift-card-1") return "gift-card";
  if (type === "Crew" && /^(?:Combo|Solid) Crew /.test(title) && /^(?:combo|solid)-crew-/.test(handle)) return "knitwear";
  if (/^(?:Classic|School|Sparkle|Wool Rib|Cashmere) Sock$/.test(type) && /\bSocks? /.test(title) && /-socks?-/.test(handle)) return "sock";
  if (/^(?:Everyday|Slim|Wide|Lungo) Belt$/.test(type) && /\bBelt /.test(title) && /-belt-/.test(handle)) return "belt";
  return null;
}

function unique(ids: Set<number>, value: number, kind: string) {
  check(Number.isSafeInteger(value) && value > 0 && !ids.has(value), "invalid or duplicate " + kind + " ID");
  ids.add(value);
}

interface Exclusion {
  url: string;
  reason: string;
  title: string;
  productType: string;
}

function convert(rows: Row[], now: string) {
  const products: LabucqProduct[] = [], excluded: Exclusion[] = [];
  const itemIds = new Set<number>(), variantIds = new Set<number>(), articles = new Set<string>();
  const imageIds = new Set<number>(), imagePaths = new Set<string>();
  for (const r of rows) {
    unique(itemIds, r.id, "product");
    check(r.vendor === "Labucq" && /^[a-z0-9-]+$/.test(r.handle), "unverified vendor or handle");
    const productUrl = origin + "/products/" + r.handle;
    const reason = labucqExclusion(r);
    if (reason) {
      excluded.push({ url: productUrl, reason, title: r.title, productType: r.product_type });
      continue;
    }
    const article = r.variants[0]?.sku?.split("-")[0];
    check(article, "missing article: " + r.handle);
    const { type, style, category, color, title, handle } = labucqIdentity(article);
    const model = article.slice(0, -2);
    check(r.product_type === type && r.title === title && r.handle === handle &&
      Array.isArray(r.tags) && !/\b(?:mens?|boys?|kids?|girls?|children|accessories|bags?|socks?|belts?)\b/i.test(r.tags.join(" ")),
      "unverified model or commercial finish: " + r.handle);
    check(!articles.has(article), "duplicate article: " + article);
    articles.add(article);

    const option = r.options[0];
    check(r.options.length === 1 && option.name === "Size" && option.position === 1 &&
      Array.isArray(option.values) && option.values.length === 9 && option.values.length === r.variants.length, "size layout: " + article);
    const sizes = new Set(option.values), own = new Set<number>();
    const sourceSizes = r.variants.map(v => {
      unique(variantIds, v.id, "variant");
      own.add(v.id);
      const size = v.option1;
      check(typeof size === "string" && /^(?:3[5-9]|4[0-3])$/.test(size) && sizes.delete(size) &&
        v.title === size && v.option2 == null && v.option3 == null && v.sku === article + "-" + size &&
        typeof v.available === "boolean", "inconsistent size, SKU or availability: " + article);
      return { size, displaySize: size, sku: v.sku, selectable: v.available };
    });

    // The Shopify gallery belongs to one finish. Size-only variants usually
    // have no separate image IDs. Never infer the finish from a filename.
    check(r.images.length >= 2, "missing gallery: " + article);
    const family = (type === "FBC" ? style : type).split(" ")[0].toLowerCase();
    const images = r.images.map(i => {
      unique(imageIds, i.id, "image");
      const name = i.src.slice(cdn.length).split("?")[0].toLowerCase();
      check(i.product_id === r.id && Array.isArray(i.variant_ids) && i.variant_ids.every(id => own.has(id)) &&
        i.src.startsWith(cdn) && /^[\w.+-]+\.(?:jpe?g|png)(?:\?v=\d+)?$/i.test(i.src.slice(cdn.length)) &&
        name.startsWith(family) && !/placeholder|swatch|no[-_]?image|_(?:thumb|small|compact|\d{2,3}x\d*)\./.test(name) &&
        !imagePaths.has(name), "foreign or duplicate image: " + article);
      imagePaths.add(name);
      return i.src;
    });
    check(r.variants.every(v => !v.featured_image || images.includes(v.featured_image.src)), "foreign variant gallery");
    products.push({
      source: "labucq", brand: "LABUCQ", sourceModelCode: model, sourceArticleCode: article, productUrl,
      productName: r.title, sourceProductType: type, sourceProductTags: r.tags, sourceSizes, color, category,
      imageUrl: images[0], images, material: null, toeShape: null, heelType: null, heelHeight: null, details: null,
      collectionPath: path, collectionLabel: "Shop All", sourceCategoryName: "Shop All", sourceCategoryId: "shop-all-1",
      sourceCategoryUrl: LABUCQ_ROOT, sourceCategoryPath: path, sourceVerifiedAt: now, discoveredAt: now,
      hasNewBadge: false, isNewArrivalsCollection: false,
      variants: sourceSizes.map(s => ({ title: r.title + " " + s.size, sku: s.sku, color, imageUrl: images[0] })),
    });
  }
  check(products.length, "no verified footwear");
  return { products, excluded };
}

const publicHttp: OnboardingHttp = {
  async fetchText(url, options) {
    if (options?.delayMs) await new Promise(resolve => setTimeout(resolve, options.delayMs));
    const r = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(25_000) });
    return { ok: r.ok, status: r.status, url: r.url, text: r.ok ? await r.text() : "" };
  },
};

async function storefront(read: (url: string) => Promise<string>) {
  const listed = new Set<string>(), groups: string[][] = [];
  const productIds = new Map<string, string>();
  let last = 1;
  for (let page = 1; page <= last; page++) {
    const html = (await read(page === 1 ? LABUCQ_ROOT : LABUCQ_ROOT + "?page=" + page)).replace(/<!--[\s\S]*?-->/g, " ");
    check(/<collection\s[^>]*\bcollection-handle=["']shop-all-1["']/.test(html), "missing Shop All collection");
    for (const [, id, handle] of html.matchAll(/"id"\s*:\s*"(\d+)"\s*,\s*"handle"\s*:\s*"([a-z0-9-]+)"/g)) {
      check(!productIds.has(handle) || productIds.get(handle) === id, "conflicting storefront ID: " + handle);
      productIds.set(handle, id);
    }
    // The storefront renders product links from embedded JSON, not static anchors.
    const group = [...new Set([...html.matchAll(/"handle"\s*:\s*"([a-z0-9-]+)"/g)].map(m => m[1]))];
    const pages = new Set([...html.matchAll(/[?&]page=(\d+)\b/g)].map(m => Number(m[1])));
    if (page === 1) last = Math.max(1, ...pages);
    check(last <= 12 && Math.max(page, ...pages) === last && (page === last || pages.has(page + 1)),
      "inconsistent pagination");
    check(group.length && group.length <= 50, "empty or oversized listing page");
    for (const handle of group) {
      check(!listed.has(handle), "repeated listing handle: " + handle);
      listed.add(handle);
    }
    groups.push(group);
  }
  return { listed, groups, productIds };
}

export async function collectLabucq(http: OnboardingHttp = publicHttp) {
  const collectedAt = new Date().toISOString();
  const result = {
    slug: "labucq", brand: "LABUCQ", root: LABUCQ_ROOT, collectedAt, total: 0, endTotal: 0,
    paginationExhausted: false, products: [] as LabucqProduct[], excluded: [] as Exclusion[],
    errors: [] as string[],
  };
  let requests = 0;
  async function read(url: string) {
    const r = await http.fetchText(url, { delayMs: requests++ ? 1250 : 0, timeoutMs: 25_000 });
    check(r.ok && r.status === 200 && r.url === url, "HTTP " + r.status + " or redirect: " + url);
    check(r.text.trim() && !/<title[^>]*>\s*(?:just a moment|security check|verify|maintenance|vercel security checkpoint)|cf-chl-|cf-challenge|access denied|attention required|verify (?:that )?you are (?:a )?human/i.test(r.text),
      "empty or restricted response: " + url);
    return r.text;
  }
  try {
    const start = await storefront(read);
    result.total = start.listed.size;
    const rows: Row[] = [];
    for (let page = 1; ; page++) {
      check(page <= 4, "feed page limit");
      const { products } = JSON.parse(await read(LABUCQ_ROOT + "/products.json?limit=250&page=" + page)) as { products: Row[] };
      check(Array.isArray(products) && products.length <= 250, "unexpected feed");
      if (!products.length) break;
      for (const row of products) {
        check(start.listed.delete(row.handle), "unlisted or duplicate product: " + row.handle);
        const id = start.productIds.get(row.handle);
        check(!id || id === String(row.id), "storefront product ID mismatch: " + row.handle);
        rows.push(row);
      }
    }
    check(!start.listed.size, "incomplete feed");
    const snapshot = convert(rows, collectedAt);
    const end = await storefront(read);
    result.endTotal = end.listed.size;
    check(JSON.stringify(start.groups) === JSON.stringify(end.groups) && start.productIds.size === end.productIds.size &&
      [...start.productIds].every(([handle, id]) => end.productIds.get(handle) === id), "storefront changed during collection");
    result.products = snapshot.products;
    result.excluded = snapshot.excluded;
    result.paginationExhausted = true;
  } catch (error) {
    result.errors.push(error instanceof Error ? error.message : "LABUCQ collection failed");
  }
  return result;
}
