/** Official US women's shoes. Publish no rows unless both storefront passes agree. */
import type { OnboardingHttp } from "../onboarding/http";
import type { FootwearCategory, PilotProduct } from "./types";

const origin = "https://www.miumiu.com";
const path = "/us/en/shoes/c/10207US";
export const MIU_ROOT = origin + path;
export const MIU_CDN = origin + "/content/dam/miumiubkg_products/";
// Use the exact EU size labels. A product-wide offer is not per-size stock evidence.
export const MIU_SIZE = /^(?:(?:3[3-9]|4[0-6])(?:\.5)?|35\/36|37\/38|39\/40|41\/42|43\/44|45\/46)$/;
const pageSize = 12;
const maxProducts = 360;
const articlePattern = /^([A-Z0-9]{6})_([A-Z0-9]{3,4})_(F[A-Z0-9]{4})_F_([A-Z0-9]{3,5})$/;

export interface MiuMiuProduct extends PilotProduct {
  sourceArticleCode: string;
  sourceModelCode: string;
}

export interface MiuMiuCatalog {
  slug: "miu-miu";
  brand: "MIU MIU";
  root: string;
  collectedAt: string;
  total: number;
  endTotal: number;
  paginationExhausted: boolean;
  products: MiuMiuProduct[];
  excluded: Array<{ url: string; reason: string }>;
  errors: string[];
}

function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Error("Miu Miu: " + reason);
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
    const r = await http.fetchText(url, { delayMs: calls++ ? 1550 : 0, timeoutMs: 25_000 });
    check(r.ok && r.status === 200 && r.url === url, "HTTP " + r.status + " or redirect: " + url);
    check(r.text.trim() && !/<title[^>]*>\s*(?:just a moment|security check|verify|maintenance|access denied|attention required|pardon our interruption|vercel security checkpoint)|cf-chl-|cf-challenge|verify (?:that )?you are (?:a )?human|captcha-delivery|checking your browser|unusual traffic/i.test(r.text),
      "empty or restricted response: " + url);
    return r.text;
  };
}

export function miuIdentity(url: string) {
  const parts = url.slice(origin.length).match(/^\/us\/en\/p\/([a-z0-9-]+)\/([A-Z0-9_]+)$/);
  check(url.startsWith(origin) && parts, "invalid product URL: " + url);
  const [, handle, article] = parts;
  const fields = article.match(articlePattern);
  check(fields, "invalid article: " + article);
  // Only the third field varies by colour. Preserve the material and final suffix.
  const model = [fields[1], fields[2], "F", fields[4]].join("_");
  return { article, model, handle, group: fields[1] + '_' + fields[2] };
}

export function miuCategoryOf(handle: string): FootwearCategory {
  check(!/\b(?:mens?|boys?|girls?|kids?|children|bags?|socks|wallets?|belts?|accessories|shoe-care)\b/i.test(handle),
    "out of scope: " + handle);
  if (/\bsneakers?\b/.test(handle)) return "SNEAKER";
  if (/\b(?:ankle-boots?|booties|bootie)\b/.test(handle)) return "ANKLE_BOOT";
  if (/\bboots?\b/.test(handle)) return "BOOT";
  if (/\b(?:ballerinas?|ballet-flats?)\b/.test(handle)) return "BALLERINA";
  if (/\bslingbacks?\b/.test(handle)) return "SLINGBACK";
  if (/\bpumps?\b/.test(handle)) return "PUMP";
  if (/\b(?:loafers?|moccasins?)\b/.test(handle)) return "LOAFER";
  if (/\bmules?\b/.test(handle)) return "MULE";
  if (/\bthong-sandals?\b/.test(handle)) return "THONG";
  if (/\bwedge-sandals?\b/.test(handle)) return "WEDGE";
  if (/\b(?:sandals?|slides?)\b/.test(handle)) return "SANDAL";
  check(/\b(?:lace-up-shoes?|slippers?|boat-shoes?|deck-shoes?|oxfords?|derbies|mary-janes?)\b/.test(handle), "unverified footwear: " + handle);
  return "OTHER_FOOTWEAR";
}

export function miuGallery(article: string, images: unknown): string[] {
  const parts = article.match(articlePattern);
  check(parts && Array.isArray(images) && images.length >= 2 && new Set(images).size === images.length,
    "missing or duplicate gallery: " + article);
  const [, style, fabric, shade] = parts;
  const prefix = MIU_CDN + [style[0], style.slice(0, 3), style, fabric + shade, article].join("/") + "_";
  for (const url of images) {
    check(typeof url === "string" && url.startsWith(prefix) && /^[A-Z0-9]{2,8}\.jpg$/.test(url.slice(prefix.length)) &&
      !/swatch|noimage/i.test(url), "unverified gallery photo: " + article);
  }
  return images;
}

function attr(tag: string, key: string) {
  const pair = [...tag.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)]
    .find(m => m[1].toLowerCase() === key);
  return pair ? (pair[2] ?? pair[3]).replaceAll("&amp;", "&") : "";
}

type Node = Record<string, unknown>;

function pageData(html: string) {
  const nodes: Node[] = [];
  function visit(value: unknown) {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!value || typeof value !== "object") return;
    const node = value as Node;
    nodes.push(node);
    visit(node["@graph"]);
    visit(node.mainEntity);
  }
  const markup = html.replace(/<!--[\s\S]*?-->|<(style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/(<script\b[^>]*>)([\s\S]*?)<\/script\s*>/gi, (_, tag: string, raw: string) => {
      if (attr(tag, "type").toLowerCase() === "application/ld+json") visit(JSON.parse(raw));
      return " ";
    });
  return { nodes, markup };
}

const listingUrl = (page: number) => page === 1 ? MIU_ROOT : MIU_ROOT + "/page/" + page;

function listing(html: string, page: number) {
  const { nodes, markup } = pageData(html);
  const lists = nodes.filter(n => n["@type"] === "ItemList");
  const list = lists[0];
  check(lists.length === 1 && list.name === "Shoes" &&
    (list.url === MIU_ROOT || list.url === listingUrl(page)), "wrong shoe listing " + page);
  const total = Number(list.numberOfItems);
  const rows = list.itemListElement as Node[];
  check(Number.isSafeInteger(total) && total > 0 && total <= maxProducts && Array.isArray(rows) &&
    rows.length === Math.min(pageSize, total - (page - 1) * pageSize), "inconsistent count " + page);
  const last = Math.ceil(total / pageSize);
  const links = new Set<string>();
  let next = false;
  for (const [tag] of markup.matchAll(/<(?:a|link)\s(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)) {
    const href = attr(tag, "href");
    if (!href.includes("/us/en/p/") && !href.includes(path + "/page/")) continue;
    const url = new URL(href, MIU_ROOT);
    check(url.origin === origin && !url.username && !url.password, "foreign listing link");
    if (url.pathname.startsWith("/us/en/p/")) links.add(origin + url.pathname);
    else if (url.pathname.startsWith(path + "/page/")) {
      const n = Number(url.pathname.slice((path + "/page/").length));
      check(Number.isInteger(n) && n >= 2 && n <= last && url.href === listingUrl(n), "wrong pagination");
      if (n === page + 1) next = true;
    }
  }
  check(next === (page < last) && links.size === rows.length, "missing card or pagination " + page);
  const urls = rows.map(row => {
    check(row["@type"] === "ListItem" && typeof row.url === "string" && links.has(row.url), "unverified listing URL");
    return row.url;
  });
  return { total, urls };
}

async function storefront(get: ReturnType<typeof reader>, start?: { pages: string[][]; total: number }) {
  const pages: string[][] = [];
  const articles = new Set<string>();
  const handles = new Map<string, string>();
  let total = 0;
  for (let page = 1; page === 1 || articles.size < total; page++) {
    const result = listing(await get(listingUrl(page)), page);
    if (page === 1) total = result.total;
    check(total === result.total && (!start || total === start.total), "total changed on page " + page);
    if (start) check(JSON.stringify(start.pages[page - 1]) === JSON.stringify(result.urls), "listing changed on page " + page);
    for (const url of result.urls) {
      const { article, model, handle } = miuIdentity(url);
      miuCategoryOf(handle);
      check(!articles.has(article), "repeated article: " + article);
      check(!handles.has(model) || handles.get(model) === handle, "conflicting model URLs: " + model);
      articles.add(article);
      handles.set(model, handle);
    }
    pages.push(result.urls);
  }
  check(articles.size === total && (!start || start.pages.length === pages.length), "incomplete storefront");
  return { pages, total };
}

function sizesFor(sizes: unknown, markup: string, article: string) {
  const labels: string[] = [];
  for (const [tag] of markup.matchAll(/<button\s(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)) {
    const label = attr(tag, "aria-label");
    if (label !== "Select size (IT):" && /^Select size\s+\S/i.test(label)) labels.push(label.replace(/^Select size\s+/i, ""));
  }
  // Both desktop and mobile can render their own complete selector.
  check(Array.isArray(sizes) && sizes.length, "missing sizes " + article);
  check((labels.length === sizes.length || labels.length === 2 * sizes.length) &&
    labels.every((label, i) => label === sizes[i % sizes.length]), "size selectors disagree: " + article);
  return sizes.map((displaySize, i) => {
    const size = String(displaySize).replace(",", ".");
    if (size === "NC") {
      // This is a separate literal source option on 530 SL collaborations.
      // Keep it verbatim, with no numeric conversion, availability or SKU.
      check(miuNonNumericSize(article, sizes, i) && labels.length === 52, "unverified NC option " + article);
    } else {
      check(typeof displaySize === "string" && MIU_SIZE.test(size) && size.replace(".", ",") === displaySize &&
        (!i || Number(size.split("/")[0]) > Number(String(sizes[i - 1]).replace(",", ".").split("/").at(-1))),
        "invalid EU size: " + article);
    }
    return { size, displaySize, sku: null, selectable: null };
  });
}

export function miuNonNumericSize(article: string, labels: unknown[], i: number): boolean {
  return /^(?:5E165E|5F846E)_/.test(article) && i === 25 && labels.length === 26 && labels[i] === "NC" &&
    labels.slice(0,i).every((s,j) => s === String(34 + j / 2).replace(".", ","));
}

export function miuName(name: unknown, color: unknown): string {
  check(typeof name === "string" && name.trim() === name && name.length > 0 &&
    typeof color === "string" && color.trim() === color && color.length > 0 &&
    !/^(?:unknown|undefined|null|n\/a|not available)$/i.test(color) &&
    !/[<>\r\n]|\b(?:mens?|kids?|boys?|girls?|children|bags?|socks|wallets?|belts?|accessories)\b/i.test(name),
    "invalid name or colour");
  return name;
}

export function miuShoeCategory(value: unknown): value is string {
  return typeof value === "string" &&
    /^Shoes > (?:Ballerinas|Sneakers|Loafers and Lace-Ups|Pumps|Boots and Ankle Boots|Sandals and Mules)$/.test(value);
}

function product(html: string, url: string, now: string, titles: Map<string,string>): MiuMiuProduct {
  const { nodes, markup } = pageData(html);
  const { article, handle, model, group } = miuIdentity(url);
  const products = nodes.filter(n => n["@type"] === "ProductGroup" || n["@type"] === "Product");
  const p = products[0];
  check(products.length === 1 && p["@type"] === "ProductGroup" && p.url === url && p.productGroupID === group &&
    Array.isArray(p.hasVariant) && Array.isArray(p.variesBy) && p.variesBy.includes("https://schema.org/color"),
    "ambiguous group: " + article);
  for (const [tag] of markup.matchAll(/<link\s(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)) {
    if (/\bcanonical\b/i.test(attr(tag, "rel"))) check(new URL(attr(tag, "href"), origin).href === url, "canonical mismatch");
  }
  const brand = p.brand as Node;
  const type = Array.isArray(p.category) ? p.category.join(" > ") : "";
  check(brand?.["@type"] === "Brand" && brand.name === "Miu Miu" && miuShoeCategory(type), "unverified shoe category " + article);
  const rows = (p.hasVariant as Node[]).filter(v => v.sku === article || v.mpn === article || (v.offers as Node)?.url === url);
  const selected = rows[0];
  check(rows.length === 1 && selected["@type"] === "Product" && selected.sku === article && selected.mpn === article &&
    (selected.offers as Node)?.url === url && selected.name === p.name, "wrong or duplicate selected colour " + article);
  const color = selected.color as string, productName = miuName(p.name, color);
  check(!titles.has(model) || titles.get(model) === productName, "conflicting model names " + model);
  titles.set(model, productName);
  const images = miuGallery(article, selected.image);
  const sourceSizes = sizesFor(selected.size, markup, article);
  return {
    source: "miu-miu", brand: "MIU MIU", sourceModelCode: model, sourceArticleCode: article,
    productName, productUrl: url, color, category: miuCategoryOf(handle), sourceProductType: type,
    sourceProductTags: [], sourceSizes, images, imageUrl: images[0], material: null, toeShape: null,
    heelHeight: null, heelType: null, details: null, sourceVerifiedAt: now, discoveredAt: now,
    collectionPath: path, collectionLabel: "Shoes", sourceCategoryName: "Shoes", sourceCategoryId: "10207US",
    sourceCategoryPath: path, sourceCategoryUrl: MIU_ROOT, hasNewBadge: false, isNewArrivalsCollection: false,
    variants: sourceSizes.map(s => ({ title: productName + " " + s.size, color, sku: null, imageUrl: images[0] })),
  };
}

export async function collectMiuMiu(http: OnboardingHttp = publicHttp): Promise<MiuMiuCatalog> {
  const collectedAt = new Date().toISOString();
  const result: MiuMiuCatalog = {
    slug: "miu-miu", brand: "MIU MIU", root: MIU_ROOT, collectedAt, total: 0, endTotal: 0,
    paginationExhausted: false, products: [], excluded: [], errors: [],
  };
  const get = reader(http);
  try {
    const start = await storefront(get);
    result.total = start.total;
    const products: MiuMiuProduct[] = [];
    const titles = new Map<string, string>();
    for (const url of start.pages.flat()) {
      products.push(product(await get(url), url, collectedAt, titles));
    }
    check(new Set(products.flatMap(p => p.images!)).size === products.reduce((n,p) => n + p.images!.length, 0), "reused photo");
    const end = await storefront(get, start);
    result.endTotal = end.total;
    check(end.total === start.total && products.length === end.total, "storefront total changed");
    result.paginationExhausted = true;
    result.products = products;
  } catch (error) {
    result.errors.push(error instanceof Error ? error.message : "Miu Miu collection failed");
  }
  return result;
}
