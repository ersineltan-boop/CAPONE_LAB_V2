import { normalizeProductImageUrls } from "../images/resolveImageQuality";
import { evaluateFootwearProduct } from "./footwearGate";
import { sleep } from "./http";
import { extractJsonLdBlocks } from "./schemaOrg";
import type { PilotProduct } from "./types";

const ORIGIN = "https://www.net-a-porter.com";
const SCOPES = {
  espadrilles: { path: "/en-gb/shop/shoes/espadrilles", name: "Espadrilles", limit: 120 },
  "ballet-flats": { path: "/en-gb/shop/shoes/flat-shoes/ballet-flats", name: "Ballet Flats", limit: 350 },
  loafers: { path: "/en-gb/shop/shoes/flat-shoes/loafers", name: "Loafers", limit: 350 },
} as const;
export type NetAPorterScope = keyof typeof SCOPES;
export const NET_A_PORTER_ESPADRILLES_URL = `${ORIGIN}${SCOPES.espadrilles.path}`;
export const NET_A_PORTER_VERIFIED_CATEGORY_URLS = new Set(
  Object.values(SCOPES).map(scope => ORIGIN + scope.path),
);
const SOURCE = "net-a-porter";
const MAX_PAGES = 4;
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_BUDGET_MS = 10 * 60_000;

interface ListingProduct {
  id: string;
  url: string;
  brand: string;
}

export interface NetAPorterScopeReport {
  sourceId: typeof SOURCE;
  scope: string;
  status: "FULL" | "PARTIAL" | "FAILED";
  checkedAt: string;
  sourceTotal: number | null;
  rawCollected: number;
  pagesTraversed: number;
  paginationExhausted: boolean;
  products: PilotProduct[];
  errors: string[];
}

type FetchPage = (url: string, signal: AbortSignal) => Promise<{
  status: number;
  url: string;
  html: string;
}>;

type JsonObject = Record<string, unknown>;

function asObject(value: unknown): JsonObject | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : null;
}

function asText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function sourceUrl(value: unknown): URL | null {
  if (typeof value !== "string" || !value) return null;
  try {
    const parsed = new URL(value, ORIGIN);
    return parsed.origin === ORIGIN && !parsed.username && !parsed.password && !parsed.hash ? parsed : null;
  } catch {
    return null;
  }
}

function productId(url: URL, scope: NetAPorterScope): string | null {
  if (url.search) return null;
  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (pathname.split("/").length !== url.pathname.split("/").length) return null;
  const parts = pathname.match(/^\/en-gb\/shop\/product\/[a-z0-9-]+\/shoes\/([a-z0-9-]+)(?:\/[\p{L}\p{M}0-9-]+)?\/(\d+)$/u);
  const categories = scope === "espadrilles"
    ? ["espadrilles", "flat", "wedges"]
    : ["ballet-flats", "pointed-toe-flats", "loafers", "moccasins", "brogues"];
  return parts && categories.includes(parts[1]!) ? parts[2]! : null;
}

function jsonLdOfType(html: string, type: string): JsonObject[] {
  return extractJsonLdBlocks(html).flatMap(block => {
    const object = asObject(block);
    if (object?.["@type"] === type) return [object];
    return [];
  });
}

function brandName(value: unknown): string {
  const brand = asObject(value);
  return brand?.["@type"] === "Brand" ? asText(brand.name) : "";
}

function normalizedLabel(value: string): string {
  return value.normalize("NFKC").replace(/\s+/g, " ").toLocaleLowerCase("en-GB");
}

function linksWithRelation(html: string, relation: string): string[] {
  return [...html.matchAll(/<link\s[^>]*>/gi)].flatMap(([tag]) => {
    const rel = tag.match(/\srel=["']([^"']+)["']/i)?.[1];
    const href = tag.match(/\shref=["']([^"']+)["']/i)?.[1];
    return rel?.toLowerCase() === relation && href ? [href.replace(/&amp;/g, "&")] : [];
  });
}

function listingUrl(page: number, scope: NetAPorterScope): string {
  const url = ORIGIN + SCOPES[scope].path;
  return page === 1 ? url : `${url}?pageNumber=${page}`;
}

export function parseNetAPorterListing(html: string, page = 1, scope: NetAPorterScope = "espadrilles"): {
  sourceTotal: number;
  products: ListingProduct[];
  nextPage: number | null;
} {
  const lists = jsonLdOfType(html, "ItemList").filter(list => {
    const url = sourceUrl(list.url);
    return list.name === SCOPES[scope].name && url?.pathname === SCOPES[scope].path &&
      (!url.search || url.href === listingUrl(page, scope));
  });
  const list = lists[0];
  if (lists.length !== 1 || !list || typeof list.numberOfItems !== "number" ||
      !Number.isSafeInteger(list.numberOfItems) || list.numberOfItems <= 0 ||
      !Array.isArray(list.itemListElement) || !list.itemListElement.length) {
    throw new Error("Official UK category ItemList or source total is missing");
  }

  const seen = new Set<string>();
  const products = list.itemListElement.map((entry: unknown): ListingProduct => {
    const listItem = asObject(entry);
    const item = asObject(listItem?.item);
    const url = sourceUrl(item?.url);
    const id = url && productId(url, scope);
    const brand = brandName(item?.brand);
    if (listItem?.["@type"] !== "ListItem" || item?.["@type"] !== "Product" || !url || !id ||
        item.productID !== id || !brand) {
      throw new Error(`Listing has missing or mismatched source product identity: ${url?.pathname ?? "unverified URL"}`);
    }
    if (seen.has(id)) throw new Error(`Listing repeated source product identity ${id}`);
    seen.add(id);
    return { id, url: url.href, brand };
  });

  const nextLinks = linksWithRelation(html, "next");
  if (nextLinks.length > 1 || (nextLinks.length === 1 && sourceUrl(nextLinks[0])?.href !== listingUrl(page + 1, scope))) {
    throw new Error("Listing advertised an unexpected next page");
  }
  return { sourceTotal: list.numberOfItems, products, nextPage: nextLinks.length ? page + 1 : null };
}

function exactVariantImages(variant: JsonObject, id: string): string[] {
  if (!Array.isArray(variant.image)) return [];
  const angles = new Map<string, string>();
  for (const value of variant.image) {
    const image = asObject(value);
    const url = sourceUrl(image?.["@type"] === "ImageObject" ? image.url : value);
    const match = url?.pathname.match(/^\/variants\/images\/(\d+)\/([a-z0-9]+)\/[a-z0-9_]+\.(?:jpe?g|webp|png)$/i);
    if (!url || match?.[1] !== id || !match[2]) continue;
    if (!angles.has(match[2])) angles.set(match[2], url.href);
  }
  return normalizeProductImageUrls([...angles.values()]);
}

export function parseNetAPorterProduct(html: string, listed: ListingProduct, checkedAt: string, scope: NetAPorterScope = "espadrilles"): PilotProduct {
  const category = SCOPES[scope];
  const expected = sourceUrl(listed.url);
  const canonical = linksWithRelation(html, "canonical");
  const groups = jsonLdOfType(html, "ProductGroup");
  const group = groups[0];
  const brand = brandName(group?.brand);
  const name = asText(group?.name);
  const description = asText(group?.description);
  if (!expected || productId(expected, scope) !== listed.id || canonical.length !== 1 ||
      sourceUrl(canonical[0])?.href !== expected.href || groups.length !== 1 || !name ||
      !brand || normalizedLabel(brand) !== normalizedLabel(listed.brand) ||
      asObject(group?.audience)?.suggestedGender !== "female" || !Array.isArray(group?.hasVariant)) {
    throw new Error("PDP is missing its exact UK identity, designer or women's product evidence");
  }

  const productCategory = expected.pathname.split("/")[6];
  const productType = scope === "espadrilles" ? category.name
    : productCategory === "ballet-flats" ? "Ballet Flats"
      : productCategory === "loafers" || productCategory === "moccasins" ? "Loafers"
        : productCategory === "brogues" ? "Brogues" : "Pointed-toe flats";
  const footwear = evaluateFootwearProduct({
    title: name,
    productType,
    handle: expected.pathname,
    collectionPath: category.path,
    fromVerifiedFootwearCollection: true,
  });
  if (footwear.decision !== "ACCEPT_FOOTWEAR") throw new Error("PDP failed the women's footwear gate");

  const variants: PilotProduct["variants"] = [];
  const seenSkus = new Set<string>();
  for (const value of group.hasVariant) {
    const variant = asObject(value);
    const offers = asObject(variant?.offers);
    if (!variant || variant["@type"] !== "Product" || sourceUrl(offers?.url)?.href !== expected.href) continue;
    const sku = asText(variant.sku);
    const title = asText(variant.name);
    const color = asText(variant.color);
    const images = exactVariantImages(variant, listed.id);
    if (!sku || !title || !color || seenSkus.has(sku) || images.length < 2 ||
        normalizedLabel(brandName(variant.brand)) !== normalizedLabel(brand)) {
      throw new Error("Exact PDP variant lacks a valid SKU, designer, color or same-product gallery");
    }
    seenSkus.add(sku);
    variants.push({ title, sku, color, imageUrl: images[0]!, images });
  }

  const first = variants[0];
  if (!first || variants.some(variant => normalizedLabel(variant.color ?? "") !== normalizedLabel(first.color ?? ""))) {
    throw new Error("PDP lacks one exact color with a verified same-product gallery");
  }

  return {
    source: SOURCE,
    sourceVerifiedAt: checkedAt,
    sourceModelCode: asText(group.productGroupId) || undefined,
    sourceProductType: productType,
    brand,
    productName: name,
    productUrl: expected.href,
    imageUrl: first.imageUrl ?? null,
    images: first.images,
    category: scope === "espadrilles" ? "OTHER_FOOTWEAR" : footwear.category,
    color: first.color,
    material: asText(group.material) || null,
    toeShape: null,
    heelType: null,
    heelHeight: null,
    details: description || null,
    discoveredAt: checkedAt,
    collectionPath: category.path,
    collectionLabel: category.name,
    sourceCategoryId: scope,
    sourceCategoryName: category.name,
    sourceCategoryPath: category.path,
    sourceCategoryUrl: listingUrl(1, scope),
    isNewArrivalsCollection: false,
    hasNewBadge: false,
    variants,
  };
}

const fetchPublicPage: FetchPage = async (url, signal) => {
  const response = await fetch(url, { signal, redirect: "manual", headers: { Accept: "text/html" } });
  return { status: response.status, url: response.url, html: response.ok ? await response.text() : "" };
};

export async function collectNetAPorterScope(options: {
  scope?: NetAPorterScope;
  fetchPage?: FetchPage;
  requestDelayMs?: number;
  budgetMs?: number;
} = {}): Promise<NetAPorterScopeReport> {
  const scope = options.scope ?? "espadrilles";
  const report: NetAPorterScopeReport = {
    sourceId: SOURCE,
    scope: listingUrl(1, scope),
    status: "FAILED",
    checkedAt: new Date().toISOString(),
    sourceTotal: null,
    rawCollected: 0,
    pagesTraversed: 0,
    paginationExhausted: false,
    products: [],
    errors: [],
  };
  const budget = options.budgetMs ?? MAX_BUDGET_MS;
  const requestDelay = options.requestDelayMs ?? 900;
  if (!Number.isSafeInteger(budget) || budget <= 0 || !Number.isSafeInteger(requestDelay) || requestDelay < 0) {
    report.errors.push("Invalid collection budget or request delay");
    return report;
  }

  const deadline = Date.now() + Math.min(budget, MAX_BUDGET_MS);
  const fetchPage = options.fetchPage ?? fetchPublicPage;
  let lastRequestStartedAt = 0;
  const load = async <T>(url: string, parse: (html: string) => T): Promise<T> => {
    const earliest = lastRequestStartedAt + requestDelay;
    try {
      if (earliest >= deadline) throw new Error("Collection budget exhausted");
      if (earliest > Date.now()) await sleep(earliest - Date.now());
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error("Collection budget exhausted");
      lastRequestStartedAt = Date.now();
      const response = await fetchPage(url, AbortSignal.timeout(Math.min(REQUEST_TIMEOUT_MS, remaining)));
      if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
      if (response.url !== url) throw new Error("Unexpected response URL");
      if (response.html.length < 15_000 && /captcha|access denied|verify (?:that )?you are human/i.test(response.html)) {
        throw new Error("Source requires access or human verification");
      }
      return parse(response.html);
    } catch (error) {
      throw new Error(`${url}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  try {
    const listed = new Map<string, ListingProduct>();
    const first = await load(listingUrl(1, scope), html => parseNetAPorterListing(html, 1, scope));
    report.sourceTotal = first.sourceTotal;
    if (first.sourceTotal > SCOPES[scope].limit) throw new Error("Official scope exceeds the product budget");

    let current = first;
    for (let page = 1; ; page += 1) {
      if (current.sourceTotal !== first.sourceTotal) throw new Error(`Official total changed on page ${page}`);
      if (current.products.some(item => listed.has(item.id))) throw new Error(`Repeated product identity on page ${page}`);
      for (const item of current.products) listed.set(item.id, item);
      report.pagesTraversed += 1;
      report.rawCollected = listed.size;
      if (listed.size > first.sourceTotal) throw new Error("Unique listing identities exceed the official total");
      if (current.nextPage === null) break;
      if (listed.size === first.sourceTotal) throw new Error("Source advertised more pages after its total was reached");
      if (page >= MAX_PAGES) throw new Error("Official scope exceeds the page budget");
      current = await load(listingUrl(page + 1, scope), html => parseNetAPorterListing(html, page + 1, scope));
    }
    if (listed.size !== first.sourceTotal) throw new Error(`Listing ended at ${listed.size}/${first.sourceTotal} exact identities`);
    report.paginationExhausted = true;

    for (const item of listed.values()) {
      report.products.push(await load(item.url, html => parseNetAPorterProduct(html, item, report.checkedAt, scope)));
    }

    const replay = await load(listingUrl(1, scope), html => parseNetAPorterListing(html, 1, scope));
    if (replay.sourceTotal !== first.sourceTotal || replay.nextPage !== first.nextPage ||
        replay.products.length !== first.products.length || replay.products.some((item, i) =>
          item.id !== first.products[i]?.id || item.url !== first.products[i]?.url || item.brand !== first.products[i]?.brand)) {
      throw new Error("Official total or first-page identity changed during product validation");
    }
    report.status = "FULL";
  } catch (error) {
    report.errors.push(error instanceof Error ? error.message : String(error));
    if (report.rawCollected > 0) report.status = "PARTIAL";
  }
  return report;
}
