/** Read-only EU footwear scope. The collection links include colour swatches from
 * adjacent pages, so compare their union to the independently paginated feed. */
import type { OnboardingHttp } from "../onboarding/http";
import type { FootwearCategory, PilotProduct } from "./types";

const origin = "https://www.agl.com";
const path = "/collections/shoes";
export const AGL_ROOT = origin + path;
const articlePattern = /-(d\d{6}[a-z]{2}[a-z0-9]{9})$/;
const sizePattern = /^(?:3[3-9]|4[0-4])(?:\.5)?$/;
const maxPages = 40;
const maxFeedPages = 8;
const maxDetails = 320;

interface AglRow {
  id: number;
  title: string;
  handle: string;
  vendor: string;
  product_type: string;
  tags: string[];
  options: Array<{ name: string; position: number; values: string[] }>;
  variants: Array<{
    id: number; title: string; option1: string; option2: string | null; option3: string | null;
    sku: string; available: boolean;
  }>;
  images: Array<{ id: number; product_id: number; src: string; variant_ids: number[] }>;
}

export interface AglProduct extends PilotProduct {
  sourceArticleCode: string;
  sourceModelCode: string;
}

export interface AglCatalog {
  slug: "agl";
  brand: "AGL";
  root: string;
  collectedAt: string;
  total: number;
  endTotal: number;
  paginationExhausted: boolean;
  detailLabelsVerified: boolean;
  products: AglProduct[];
  excluded: Array<{ url: string; reason: string }>;
  errors: string[];
}

function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Error("AGL: " + reason);
}

const publicHttp: OnboardingHttp = {
  async fetchText(url, options) {
    if (options?.delayMs) await new Promise(resolve => setTimeout(resolve, options.delayMs));
    const r = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(25_000) });
    return { ok: r.ok, status: r.status, url: r.url, text: r.ok ? await r.text() : "" };
  },
};

function reader(http: OnboardingHttp) {
  let calls = 0;
  return async (url: string) => {
    check(new URL(url).origin === origin, "foreign URL");
    const r = await http.fetchText(url, { delayMs: calls++ ? 1250 : 0, timeoutMs: 25_000 });
    check(r.ok && r.status === 200 && r.url === url, "HTTP " + r.status + " or redirect: " + url);
    check(r.text.trim() && !/<title[^>]*>\s*(?:just a moment|security check|verify|maintenance|vercel security checkpoint)|cf-chl-|cf-challenge|access denied|attention required|verify (?:that )?you are (?:a )?human/i.test(r.text),
      "empty or restricted response: " + url);
    return r.text;
  };
}

function clean(html: string) {
  return html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ");
}

function attr(tag: string, name: string) {
  const match = [...tag.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)]
    .find(m => m[1].toLowerCase() === name);
  return match ? (match[2] ?? match[3]).replaceAll("&amp;", "&") : "";
}

function detailArticle(productUrl: string) {
  const url = new URL(productUrl);
  const article = url.pathname.match(articlePattern)?.[1].toUpperCase();
  check(article && productUrl === origin + url.pathname && /^\/products\/[a-z0-9-]+$/.test(url.pathname),
    "invalid detail URL");
  return article;
}

/** Verify a supplied product page separately from the size feed. AGL's colour
 * selector can differ from its marketing copy. The article in the Details block
 * must agree with the official product URL; do not use a suffix-to-colour map. */
export function aglDetailColor(productUrl: string, html: string): string {
  const article = detailArticle(productUrl);
  const markup = clean(html);
  for (const [tag] of markup.matchAll(/<link\b[^>]*>/gi)) {
    if (attr(tag, "rel").toLowerCase() !== "canonical") continue;
    const href = attr(tag, "href");
    check(href && new URL(href, productUrl).href === productUrl, "conflicting canonical: " + article);
  }
  const text = markup.replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/gi, " ").replace(/\s+/g, " ");
  const details = [...text.matchAll(/\bDetails\b(.+?)(?:Product care|Fitting guide|Order information|$)/gi)];
  const codes = new Set(details.flatMap(m => m[1].match(/\bD\d{6}[A-Z]{2}[A-Z0-9]{9}\b/g) ?? []));
  check(codes.size === 1 && codes.has(article), "article missing or inconsistent in product details: " + article);
  const labels = [...text.matchAll(/\bColou?r\s*:\s*([^:]{1,75}?)\s+Size\s*:/gi)]
    .map(m => m[1].replace(/&amp;|&#38;/g, "&").replace(/&#0*39;|&apos;/g, "'").trim());
  check(labels.length > 0 && new Set(labels).size === 1 && /^[\p{L}][\p{L} '’&.\/-]*$/u.test(labels[0]) &&
    !/^(?:select|choose|unknown|undefined|null|not available|sold out|n\/a)\b/i.test(labels[0]),
    "unverified detail colour: " + article);
  return labels[0];
}

function listing(html: string) {
  const pages = new Set<number>();
  const links = new Set<string>();
  for (const [tag] of clean(html).matchAll(/<(?:a|link)\s(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)) {
    const value = attr(tag, "href");
    if (!value.includes("/products/") && !value.includes("page=")) continue;
    const link = new URL(value, AGL_ROOT);
    if (link.origin !== origin || link.username || link.password) continue;
    if (link.pathname === path && /^\?page=[1-9]\d*$/.test(link.search)) {
      pages.add(Number(link.searchParams.get("page")));
    }
    const match = link.pathname.match(/^\/(?:collections\/shoes\/)?products\/([a-z0-9-]+)\/?$/);
    if (match && /^<a\s/i.test(tag)) links.add(match[1]);
  }
  check(links.size, "missing footwear links");
  return { pages, links };
}

async function storefront(get: ReturnType<typeof reader>) {
  const handles = new Set<string>();
  const perPage: string[][] = [];
  let last = 1;
  for (let number = 1; number <= last; number++) {
    const { pages, links } = listing(await get(number === 1 ? AGL_ROOT : AGL_ROOT + "?page=" + number));
    if (number === 1) last = Math.max(1, ...pages);
    check(last <= maxPages && Math.max(number, ...pages) === last, "inconsistent pagination");
    check(number === last || pages.has(number + 1), "missing next page");
    const before = handles.size;
    for (const handle of links) handles.add(handle);
    check(handles.size > before, "repeated listing page");
    perPage.push([...links]);
  }
  return { handles, perPage };
}

export function aglCategoryOf(row: Pick<AglRow, "handle" | "title" | "product_type" | "tags">): FootwearCategory {
  const scope = [row.handle, row.title, row.product_type, ...row.tags].join(" ");
  check(!/\b(?:bags?|handbags?|wallets?|belts?|socks|shoe-care|accessories|clothing|gift-card|men|mens|boys?|kids?|children)\b/i.test(scope),
    "non-footwear or out of scope: " + row.handle);
  const name = row.handle;
  if (/\bslingbacks?\b/.test(name)) return "SLINGBACK";
  if (/\b(?:sneakers?|sneakerina)\b/.test(name)) return "SNEAKER";
  if (/\b(?:loafer|moccasin)s?\b/.test(name)) return "LOAFER";
  if (/\bballet\b/.test(name)) return "BALLERINA";
  if (/\b(?:ankle-boot|bootie|low-boot|chelsea-boot|beatle-boot)s?\b/.test(name)) return "ANKLE_BOOT";
  if (/\bboots?\b/.test(name)) return "BOOT";
  if (/\bpumps?\b/.test(name)) return "PUMP";
  if (/\bsandals?\b/.test(name)) return "SANDAL";
  if (/\bmules?\b/.test(name)) return "MULE";
  check(/\b(?:slipper|shoe|flat)s?\b/.test(name), "unverified footwear: " + name);
  return "OTHER_FOOTWEAR";
}

function uniqueId(ids: Set<number>, id: number, kind: string) {
  check(Number.isSafeInteger(id) && id > 0 && !ids.has(id), "missing or duplicate " + kind + " ID");
  ids.add(id);
}

function identitySets() {
  return {
    productIds: new Set<number>(), variantIds: new Set<number>(), imageIds: new Set<number>(),
    imagePaths: new Set<string>(), articles: new Set<string>(), modelNames: new Map<string, string>(),
  };
}

function product(row: AglRow, ids: ReturnType<typeof identitySets>, now: string): AglProduct {
  uniqueId(ids.productIds, row.id, "product");
  check(["AGL STORE", "AGL Shoes"].includes(row.vendor) && row.title?.trim() &&
    Array.isArray(row.tags) && row.tags.includes("EU"), "unverified vendor or market");
  const category = aglCategoryOf(row);
  const article = row.handle.match(articlePattern)?.[1]?.toUpperCase();
  check(article && !ids.articles.has(article), "missing or duplicate article: " + row.handle);
  ids.articles.add(article);
  // Nine-character style stem is also present in every size SKU. Reject conflicting
  // names within a style; the reverse is not unique (e.g. several Vibe Lace Ups).
  const model = article.slice(0, 9);
  const name = row.title.normalize("NFD").replace(/[\p{M}'’]/gu, "").trim().replace(/\s+/g, " ").toLowerCase();
  check(!ids.modelNames.has(model) || ids.modelNames.get(model) === name, "conflicting model identity: " + model);
  ids.modelNames.set(model, name);
  const option = row.options[0];
  check(row.options.length === 1 && option.name === "Size" && option.position === 1 &&
    Array.isArray(option.values) && option.values.length === row.variants.length && row.variants.length > 0,
    "missing or mixed options: " + article);
  const sizes = new Set(option.values);
  const here = new Set<number>();
  const sourceSizes = row.variants.map(v => {
    uniqueId(ids.variantIds, v.id, "variant");
    here.add(v.id);
    const size = v.option1;
    check(typeof size === "string" && sizePattern.test(size) && sizes.delete(size) &&
      v.title === size && v.option2 == null && v.option3 == null && typeof v.available === "boolean" &&
      v.sku === article + "-" + size.replace(".5", "M"), "size/SKU mismatch: " + article);
    return { size, displaySize: size, sku: v.sku, selectable: v.available };
  });
  check(row.images.length >= 2, "missing gallery: " + article);
  const images = row.images.map(image => {
    uniqueId(ids.imageIds, image.id, "gallery");
    const url = new URL(image.src);
    // The store occasionally abbreviates filenames. Shopify's product_id is the
    // owner, cross-checked against the AGL store path, style and variant IDs.
    const filename = url.pathname.split("/").pop()?.toUpperCase() ?? "";
    const explicitCode = filename.match(/^D\d{6}[A-Z]{2}[A-Z0-9]{9}/)?.[0];
    check(image.product_id === row.id && image.variant_ids.every(id => here.has(id)) &&
      url.origin === "https://cdn.shopify.com" && !url.username && !url.password && !url.hash &&
      /^(?:\?v=\d+)?$/.test(url.search) && /^\/s\/files\/1\/1009\/9140\/2371\/files\/[\w.-]+\.jpg$/i.test(url.pathname) &&
      filename.startsWith(model) && (!explicitCode || explicitCode === article) && !ids.imagePaths.has(url.pathname),
      "unverified or duplicate image: " + article);
    ids.imagePaths.add(url.pathname);
    return image.src;
  });
  // Feed is size-only. Keep the full article as a colourway ID; its final four
  // characters alone can represent different materials/colours. Never infer a name.
  return {
    source: "agl", brand: "AGL", sourceArticleCode: article, sourceModelCode: model, productName: row.title.trim(),
    productUrl: origin + "/products/" + row.handle, color: article,
    sourceSizes, images, imageUrl: images[0], category, material: null, toeShape: null,
    heelType: null, heelHeight: null, details: null, sourceProductType: row.product_type || category.replaceAll("_", " "),
    sourceProductTags: row.tags, sourceVerifiedAt: now, discoveredAt: now,
    collectionPath: path, collectionLabel: "Shoes", sourceCategoryName: "Shoes", sourceCategoryId: "shoes",
    sourceCategoryPath: path, sourceCategoryUrl: AGL_ROOT, hasNewBadge: false, isNewArrivalsCollection: false,
    variants: sourceSizes.map(s => ({ title: row.title + " " + s.size, sku: s.sku, color: article, imageUrl: images[0] })),
  };
}

async function verifyDetail(p: AglProduct, get: ReturnType<typeof reader>): Promise<AglProduct> {
  const article = detailArticle(p.productUrl);
  check(article === p.sourceArticleCode && article.slice(0, 9) === p.sourceModelCode &&
    p.sourceSizes?.length && p.sourceSizes.every(s => s.sku === article + "-" + s.size.replace(".5", "M")),
    "detail and size SKU mismatch: " + article);
  const color = aglDetailColor(p.productUrl, await get(p.productUrl));
  const productName = p.productName + " - " + color;
  return {
    ...p, productName, color,
    variants: p.variants.map((v, i) => ({ ...v, color, title: productName + " " + p.sourceSizes![i].size })),
  };
}

/** The default is a diagnostic. Only detail mode provides display colours. */
export async function collectAgl(
  http: OnboardingHttp = publicHttp,
  options: { details?: boolean } = {},
): Promise<AglCatalog> {
  const collectedAt = new Date().toISOString();
  const get = reader(http);
  const result: AglCatalog = {
    slug: "agl", brand: "AGL", root: AGL_ROOT, collectedAt, products: [], excluded: [], detailLabelsVerified: false,
    paginationExhausted: false, total: 0, endTotal: 0, errors: [],
  };
  try {
    const start = await storefront(get);
    result.total = start.handles.size;
    check(!options.details || result.total <= maxDetails, "detail page limit");
    const ids = identitySets();
    const missing = new Set(start.handles);
    const products: AglProduct[] = [];
    for (let page = 1; ; page++) {
      check(page <= maxFeedPages, "product feed page limit");
      const data = JSON.parse(await get(AGL_ROOT + "/products.json?limit=250&page=" + page)) as { products: AglRow[] };
      check(Array.isArray(data.products) && data.products.length <= 250, "malformed feed");
      if (!data.products.length) break;
      for (const row of data.products) {
        check(missing.delete(row.handle), "unexpected or repeated handle: " + row.handle);
        products.push(product(row, ids, collectedAt));
      }
    }
    check(!missing.size, "incomplete feed: " + missing.size + " missing handles");
    // Keep the same serial reader for the entire run, including the listing recheck.
    if (options.details) {
      for (const [i, p] of products.entries()) products[i] = await verifyDetail(p, get);
    }
    const end = await storefront(get);
    result.endTotal = end.handles.size;
    check(JSON.stringify(start.perPage) === JSON.stringify(end.perPage), "storefront changed during collection");
    result.paginationExhausted = true;
    result.detailLabelsVerified = options.details === true;
    result.products = products;
  } catch (e) {
    result.errors.push(e instanceof Error ? e.message : "AGL collection failed");
  }
  return result;
}

export function collectAglWithDetails(http: OnboardingHttp = publicHttp) {
  return collectAgl(http, { details: true });
}
