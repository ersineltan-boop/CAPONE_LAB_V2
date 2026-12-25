import { looksLikeBotChallenge } from "../onboarding/platforms";
import { sleep } from "./http";
import type { CollectionAttemptResult } from "./collectWithFallback";
import type { FootwearCategory, PilotProduct } from "./types";
import type { ProbeResult } from "../onboarding/types";

/**
 * Official GANNI women's shoes on one European storefront: Germany, English.
 * The public country selector on Sites-ganni-Site uses countryCode=DE and
 * locale=en_DE, which opens https://www.ganni.com/en-de/home. Listing pages,
 * pagination, product pages, galleries and sizes stay on /en-de/. The x-default
 * /en/ catalog and en-dk are different storefronts and are not collected.
 * The first import is a baseline: nothing is marked NEW.
 */
export const GANNI_SLUG = "ganni";
export const GANNI_BRAND = "GANNI";
export const GANNI_ORIGIN = "https://www.ganni.com";
export const GANNI_LOCALE = "en-de";
export const GANNI_SITE_LOCALE = "en_DE";
export const GANNI_COUNTRY = "DE";
export const GANNI_SHOES_PATH = "/en-de/shoes/";
export const GANNI_SHOES_URL = `${GANNI_ORIGIN}${GANNI_SHOES_PATH}`;
export const GANNI_HOME_URL = `${GANNI_ORIGIN}/en-de/home`;
export const GANNI_SESSION_URL =
  `${GANNI_ORIGIN}/on/demandware.store/Sites-ganni-Site/en_DE/Home-SetSessionCountry?countryCode=DE&locale=en_DE`;
export const GANNI_REQUEST_DELAY_MS = 200;
export const GANNI_PRODUCT_CAP = 2_000;

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&", quot: "\"", apos: "'", lt: "<", gt: ">", nbsp: " ",
};

export interface GanniHttpResult {
  ok: boolean;
  status: number;
  text: string;
  url: string;
  location?: string | null;
  setCookie?: string[];
  error?: string;
}

export interface GanniHttp {
  fetchText(
    url: string,
    options?: { headers?: Record<string, string>; delayMs?: number },
  ): Promise<GanniHttpResult>;
}

export interface GanniExclusion {
  productUrl: string;
  modelCode: string;
  name: string;
  reason: "kids" | "mens" | "non-footwear" | "non-shoe-collaboration";
}

export interface GanniCollectResult extends CollectionAttemptResult {
  listingSourceTotal: number | null;
  endListingTotal: number | null;
  exclusions: GanniExclusion[];
}

export const ganniLiveHttp: GanniHttp = {
  async fetchText(url, options) {
    if (options?.delayMs) await sleep(options.delayMs);
    try {
      const response = await fetch(url, {
        redirect: "manual",
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "text/html,application/json;q=0.9,*/*;q=0.8",
          ...options?.headers,
        },
        signal: AbortSignal.timeout(25_000),
      });
      const location = response.headers.get("location");
      const setCookie = typeof response.headers.getSetCookie === "function"
        ? response.headers.getSetCookie()
        : [];
      const text = response.status >= 300 && response.status < 400 ? "" : await response.text();
      return {
        ok: response.ok,
        status: response.status,
        text,
        url,
        location,
        setCookie,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        ok: false,
        status: 0,
        text: "",
        url,
        location: null,
        setCookie: [],
        error: message,
      };
    }
  },
};

interface GanniTile {
  variantId: string;
  modelCode: string;
  name: string;
  color: string;
  productUrl: string;
  images: string[];
  colorCode: string;
  material: string | null;
}

interface GanniListing {
  total: number;
  pageSize: number;
  pageNumber: number;
  tiles: GanniTile[];
  starts: number[];
}

function decode(value: string): string {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|quot|apos|lt|gt|nbsp);/gi, (entity, name: string) => {
    const key = name.toLowerCase();
    if (!key.startsWith("#")) return ENTITIES[key] ?? entity;
    const code = key.startsWith("#x") ? Number.parseInt(key.slice(2), 16) : Number(key.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  });
}

function officialUrl(value: string): URL | null {
  try {
    const url = new URL(value, GANNI_ORIGIN);
    if (url.origin !== GANNI_ORIGIN) return null;
    url.hash = "";
    return url;
  } catch {
    return null;
  }
}

function sameShoesUrl(value: string): boolean {
  const url = officialUrl(value);
  return url !== null && url.pathname.replace(/\/$/, "") === "/en-de/shoes" && url.search === "";
}

function isPinnedHome(value: string): boolean {
  const url = officialUrl(value);
  return url !== null && `${url.origin}${url.pathname.replace(/\/$/, "")}` === GANNI_HOME_URL && url.search === "";
}

function samePinnedProduct(canonical: string, productUrl: string): boolean {
  const left = officialUrl(canonical);
  const right = officialUrl(productUrl);
  if (!left || !right) return false;
  return left.pathname === right.pathname
    && left.pathname.startsWith("/en-de/")
    && left.search === "";
}

function assertReadable(response: GanniHttpResult, context: string): void {
  if (response.status === 401 || response.status === 403 || response.status === 429) {
    throw new Error(`GANNI_ACCESS_DENIED:${response.status}`);
  }
  if (response.status === 0) {
    throw new Error(/timeout|timed out|aborted/i.test(response.error ?? "")
      ? "GANNI_TIMEOUT"
      : `GANNI_HTTP:0:${context}`);
  }
  const head = response.text.slice(0, 5_000);
  if (response.status === 200 && looksLikeBotChallenge(head, response.status) && !/b-search-bar__count|productGroupID/.test(head)) {
    throw new Error("GANNI_ACCESS_DENIED:challenge");
  }
}

function redirectTarget(response: GanniHttpResult): string | null {
  if (response.location) return new URL(response.location, GANNI_ORIGIN).toString();
  if (response.url && response.status >= 200 && response.status < 300 && response.url !== "") return null;
  return null;
}

function readTotal(html: string): number {
  const bars = [...html.matchAll(/class="[^"]*\bb-search-bar__count\b[^"]*"[^>]*>\s*(\d+)\s+Products\s*</gi)]
    .map((match) => Number(match[1]));
  const counters = [...html.matchAll(/class="[^"]*\bb-search__counter\b[^"]*"[^>]*>\s*\d+\s+of\s+(\d+)\s+products\s*</gi)]
    .map((match) => Number(match[1]));
  const totals = [...bars, ...counters].filter((value) => Number.isSafeInteger(value) && value > 0);
  const unique = [...new Set(totals)];
  if (unique.length !== 1) throw new Error("GANNI_SOURCE_TOTAL_MISSING");
  if (unique[0]! > GANNI_PRODUCT_CAP) throw new Error(`GANNI_PAGE_CAP:${unique[0]}`);
  return unique[0]!;
}

function paginationStarts(html: string): { pageSize: number; starts: number[] } | null {
  let pageSize: number | null = null;
  const starts = new Set<number>();
  for (const match of html.matchAll(/href="(https:\/\/www\.ganni\.com\/en-de\/shoes\/\?[^"]+)"/gi)) {
    const url = officialUrl(decode(match[1] ?? ""));
    if (!url || url.pathname !== "/en-de/shoes/") continue;
    if ([...url.searchParams.keys()].some((key) => key !== "start" && key !== "sz")) continue;
    const start = Number(url.searchParams.get("start"));
    const size = Number(url.searchParams.get("sz"));
    if (!Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(size) || size < 1) {
      throw new Error("GANNI_PAGINATION_STRUCTURE");
    }
    if (pageSize === null) pageSize = size;
    else if (pageSize !== size) throw new Error("GANNI_PAGINATION_STRUCTURE");
    starts.add(start);
  }
  if (pageSize === null) return null;
  return { pageSize, starts: [...starts].sort((left, right) => left - right) };
}

function currentPage(html: string): number | null {
  const pages = [...html.matchAll(/b-pagination__link_current[^>]*>\s*(\d+)\s*</gi)]
    .map((match) => Number(match[1]));
  const unique = [...new Set(pages)];
  if (unique.length > 1) throw new Error("GANNI_PAGINATION_STRUCTURE");
  return unique[0] ?? null;
}

function requirePinnedStorefront(html: string): void {
  const decoded = decode(html);
  const onGermanEnglish = /Sites-ganni-Site\/en_DE\//.test(decoded) || /Sites-ganni-Site\/-\/en_DE\//.test(decoded);
  if (!onGermanEnglish || /Sites-ganni_us-Site/.test(decoded)) throw new Error("GANNI_SCOPE_MISMATCH");
  const country = decoded.match(/"selectedCountry":\{"country":\{"selected":true,"countryCode":"([A-Z]{2})"/)?.[1];
  const locale = decoded.match(/"currentLocale":"([^"]+)"/)?.[1];
  if (country !== GANNI_COUNTRY || locale !== GANNI_SITE_LOCALE) throw new Error("GANNI_SCOPE_MISMATCH");
}

function assertSelectedColor(html: string, color: string): void {
  const escaped = color.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tag = html.match(new RegExp(`<[a-z0-9]+\\b[^>]*\\bid=["']${escaped}["'][^>]*>`, "i"));
  if (!tag || !/\bselected\b/.test(tag[0])) throw new Error(`GANNI_COLOR_UNPROVEN:${color}`);
}

function canonicalHref(html: string): string {
  const tag = html.match(/<link\b[^>]*rel=["']canonical["'][^>]*>/i)?.[0] ?? "";
  const href = tag.match(/\bhref=["']([^"']+)["']/i)?.[1] ?? "";
  return decode(href);
}

function packshotFiles(urls: string[], model: string): { colorCode: string; files: string[] } {
  const files: string[] = [];
  let colorCode = "";
  const escaped = model.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`/packshots/${escaped}(?:[-_][A-Za-z0-9]+)*[-_](\\d+)\\.jpg$`, "i");
  for (const raw of urls) {
    const clean = (raw.split("?")[0] ?? raw).trim();
    const file = clean.match(/\/packshots\/([^/?#]+\.jpg)$/i)?.[1] ?? "";
    if (!pattern.test(clean) || !file.toLowerCase().startsWith(model.toLowerCase())) {
      throw new Error(`GANNI_GALLERY_FOREIGN:${model}`);
    }
    const stem = file.replace(/[-_]\d+\.jpg$/i, "");
    if (!colorCode) colorCode = stem;
    else if (colorCode.toLowerCase() !== stem.toLowerCase()) throw new Error(`GANNI_GALLERY_COLOR:${model}`);
    if (!files.includes(clean)) files.push(clean);
  }
  if (!files.length) throw new Error(`GANNI_GALLERY_MISSING:${model}`);
  return { colorCode, files };
}

function tileImageUrls(html: string): string[] {
  const switched = switcherUrls(html);
  if (switched.length) return switched;
  const found = [...html.matchAll(/(?:https:\/\/www\.ganni\.com)?(\/dw\/image\/[^"'\\\s]*\/packshots\/[^"'\\\s?]+)/gi)]
    .map((match) => `${GANNI_ORIGIN}${match[1]}`);
  return [...new Set(found)];
}

function switcherUrls(html: string): string[] {
  const raw = html.match(/\bdata-images-switcher-list-desktop="([^"]*)"/i)?.[1];
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(decode(raw));
  } catch {
    throw new Error("GANNI_GALLERY_MISSING");
  }
  if (!Array.isArray(parsed)) throw new Error("GANNI_GALLERY_MISSING");
  return parsed.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const url = "url" in item && typeof item.url === "string" ? item.url : "";
    return url ? [url] : [];
  });
}

function materialFromAlts(html: string): string | null {
  const raw = html.match(/\bdata-images-switcher-list-desktop="([^"]*)"/i)?.[1];
  if (!raw) return null;
  try {
    const parsed = JSON.parse(decode(raw)) as Array<{ alt?: string }>;
    const materials = parsed.flatMap((item) => {
      const match = item.alt?.match(/,\s*([^,]+?),\s*in colour\s+/i)?.[1]?.trim() ?? "";
      return match ? [match] : [];
    });
    const unique = [...new Set(materials)];
    return unique.length === 1 ? unique[0]! : null;
  } catch {
    return null;
  }
}

const FOOTWEAR_CONSTRUCTION = /\b(?:cleated soles?|elastic panels?|toe caps?|pull tabs?|pointed toes?|angled heels?)\b/i;
const APPAREL_PRODUCT = /\b(?:shorts|trousers|pants|jeans|skirts?|dresses?|shirts?|tops?)\b/i;

function descriptionProvesBootConstruction(description: string): boolean {
  return FOOTWEAR_CONSTRUCTION.test(description) && !APPAREL_PRODUCT.test(description);
}

function shoeSizeChart(html: string): Map<string, { us: string; uk: string; kr: string }> {
  const decoded = decode(html);
  const chart = new Map<string, { us: string; uk: string; kr: string }>();
  const pattern = /\{"GANNI size \(EU\)":"(\d+)","value":"\d+","US":"([^"]+)","IT":"[^"]+","AU":"[^"]+","UK":"([^"]+)","KR":"([^"]+)"\}/g;
  for (const match of decoded.matchAll(pattern)) {
    chart.set(match[1] ?? "", { us: match[2] ?? "", uk: match[3] ?? "", kr: match[4] ?? "" });
  }
  return chart;
}

function shoeChartRowMatches(chart: Map<string, { us: string; uk: string; kr: string }>, size: string): boolean {
  const row = chart.get(size);
  const eu = Number(size);
  return row !== undefined
    && row.us === String(eu - 30)
    && row.uk === String(eu - 33)
    && row.kr === String(eu * 10 - 130);
}

function provenShoeSizes(html: string, sizes: readonly string[]): boolean {
  const chart = shoeSizeChart(html);
  if (!shoeChartRowMatches(chart, "35") || sizes.length < 1) return false;
  let matched = 0;
  for (const size of sizes) {
    if (!/^(3[5-9]|4[0-5])$/.test(size)) return false;
    if (chart.has(size)) {
      if (!shoeChartRowMatches(chart, size)) return false;
      matched += 1;
      continue;
    }
    if (size !== "45" || !shoeChartRowMatches(chart, "44")) return false;
  }
  return matched >= Math.min(8, sizes.length) && matched >= sizes.length - 1;
}

function exclusionReason(name: string): GanniExclusion["reason"] | "uncertain" | null {
  const text = name.toLowerCase();
  if (/\b(kids?|children|child|baby|toddler|girls?|boys?|junior|infant)\b/.test(text)) return "kids";
  if (!/\b(women|womens|ladies|female)\b/.test(text) && /\b(men(?:'s|s)?|male)\b/.test(text)) return "mens";
  const nonFootwear = /\b(bags?|handbags?|totes?|clutch|wallets?|belts?|scarves|scarf|hats?|caps?|jewell?ery|earrings?|necklaces?|bracelets?|sunglasses|eyewear|perfume|fragrance|candles?|dresses?|skirts?|trousers?|shorts|pants|jeans|shirts?|tops?|knits?|sweaters?|hoodies?|jackets?|coats?|blazers?|swimwear|socks?|keychains?|accessories|accessory|home|cushions?|vases?)\b/.test(text);
  const footwear = /\b(shoes?|footwear|boots?|chelsea|ballerinas?|ballet|babies|mules?|sandals?|sneakers?|trainers?|loafers?|moccasins?|pumps?|heels?|clogs?|flats?|slippers?|espadrilles?|mary janes?)\b/.test(text);
  if (nonFootwear && footwear) return "uncertain";
  if (nonFootwear) return /\bx\s+/.test(text) ? "non-shoe-collaboration" : "non-footwear";
  if (footwear) return null;
  return "uncertain";
}

export function ganniFootwearCategory(name: string, description = ""): FootwearCategory {
  const text = name.toLowerCase();
  if (/\bchelsea\b|\bankle boot/.test(text)) return "ANKLE_BOOT";
  if (/\bboots?\b/.test(text)) return "BOOT";
  if (/\bmary janes?\b/.test(text)) return "MARY_JANE";
  if (/\bslingbacks?\b/.test(text)) return "SLINGBACK";
  if (/\bballerinas?\b|\bballet\b/.test(text)) return "BALLERINA";
  if (/\bsneakers?\b|\btrainers?\b/.test(text)) return "SNEAKER";
  if (/\bloafers?\b|\bmoccasins?\b/.test(text)) return "LOAFER";
  if (/\bmules?\b|\bclogs?\b/.test(text)) return "MULE";
  if (/\bsandals?\b|\bslides?\b/.test(text)) return "SANDAL";
  if (/\bwedges?\b/.test(text)) return "WEDGE";
  if (/\bpumps?\b|\bheels?\b/.test(text)) return "PUMP";
  if (/\bflats?\b|\bshoes?\b|\bfootwear\b/.test(text)) return "OTHER_FOOTWEAR";
  if (/\bbabies\b/.test(text) && /\b(sneakers?|trainers?)\b/.test(description.toLowerCase())) return "SNEAKER";
  throw new Error(`GANNI_UNPROVEN_TYPE:${name}`);
}

function tileProductHrefs(body: string): string[] {
  const found = new Set<string>();
  for (const tag of body.matchAll(/<a\b[^>]*>/gi)) {
    const open = tag[0];
    if (!/\bjs-tile-link\b/.test(open)) continue;
    const href = open.match(/\bhref="([^"]+)"/i)?.[1];
    if (href) found.add(decode(href));
  }
  return [...found];
}

function pinnedProductUrl(href: string, model: string, color: string, variantId: string): string {
  const url = officialUrl(href);
  const colorKey = `dwvar_${model}_color`;
  const keys = url ? [...url.searchParams.keys()] : [];
  const colorValue = keys.length === 1 ? url?.searchParams.get(colorKey) ?? "" : "";
  const pathOk = url !== null && url.pathname.startsWith("/en-de/") && url.pathname.endsWith(`-${model}.html`);
  const queryOk = keys.length === 0 || (keys.length === 1 && keys[0] === colorKey && colorValue.toLowerCase() === color.toLowerCase());
  if (!pathOk || !queryOk || !url) throw new Error(`GANNI_LISTING_IDENTITY:${variantId}`);
  url.hash = "";
  return url.toString();
}

// A lifestyle-only tile can establish the article and colour, never the
// product gallery. The detail page must independently supply its packshots.
function listingGallery(urls: string[], model: string, variantId: string) {
  if (urls.length === 1) {
    const url = officialUrl(urls[0]!);
    const match = url?.pathname.match(/\/Sites-ganni-master-catalogue\/default\/[\w-]+\/images\/images\/model\/([A-Z0-9]+)_([A-Z0-9]{3})_\d+\.jpg$/i);
    if (match && match[1] === model && variantId.startsWith(model + match[2])) {
      return { files: [] as string[], colorCode: model + "_" + match[2] };
    }
  }
  return packshotFiles(urls, model);
}

function detailPackshots(html: string, tile: GanniTile, group: Record<string, unknown>): string[] {
  const rows = Array.isArray(group.hasVariant) ? group.hasVariant.map(asRecord) : [];
  const match = rows.find(row => row?.sku === tile.variantId && row.color === tile.color);
  const cover = typeof match?.image === "string" ? officialUrl(match.image) : null;
  const prefix = tile.colorCode + "_";
  const coverFile = cover?.pathname.split("/").pop();
  if (!cover || !coverFile?.startsWith(prefix) || !cover.pathname.includes("/packshots/")) {
    throw new Error("GANNI_GALLERY_MISSING:" + tile.modelCode);
  }
  const shots = new Map<string, string>();
  for (const m of decode(html).matchAll(/https:\/\/www\.ganni\.com\/(?:dw\/image\/[^"'\s\\?<>]+\/)?on\/demandware\.static\/-\/Sites-ganni-master-catalogue\/default\/[\w-]+\/images\/images\/packshots\/[\w-]+\.jpg(?=[?"'\s\\<>#]|$)/gi)) {
    const file = m[0].split("/").pop()!;
    if (file.startsWith(prefix) && /^\d+\.jpg$/i.test(file.slice(prefix.length))) {
      if (!shots.has(file) || m[0].includes(".com/dw/image/")) shots.set(file, m[0]);
    }
  }
  if (shots.size < 2 || !shots.has(coverFile)) throw new Error("GANNI_GALLERY_MISSING:" + tile.modelCode);
  const ordered = [shots.get(coverFile)!, ...[...shots].filter(([k]) => k !== coverFile).map(([, url]) => url)];
  return packshotFiles(ordered, tile.modelCode).files;
}

function parseTiles(articleHtml: string): GanniTile[] {
  const tiles: GanniTile[] = [];
  for (const match of articleHtml.matchAll(/<article\b([^>]*)>([\s\S]*?)<\/article>/gi)) {
    const open = match[1] ?? "";
    const body = match[2] ?? "";
    const variantId = open.match(/\bid="product-tile-([^"]+)"/i)?.[1] ?? "";
    if (!variantId) continue;
    const analyticsRaw = body.match(/\bdata-analytics=(?:"([^"]*)"|'([^']*)')/i);
    const analyticsText = decode(analyticsRaw?.[1] ?? analyticsRaw?.[2] ?? "");
    let analytics: {
      item_id?: string;
      item_name?: string;
      item_variant?: string;
      variant_id?: string;
    };
    try {
      analytics = JSON.parse(analyticsText) as typeof analytics;
    } catch {
      throw new Error(`GANNI_LISTING_IDENTITY:${variantId}`);
    }
    const modelCode = analytics.item_id?.trim() ?? "";
    const name = analytics.item_name?.replace(/\s+/g, " ").trim() ?? "";
    const color = analytics.item_variant?.replace(/\s+/g, " ").trim() ?? "";
    if (!modelCode || !name || !color || analytics.variant_id !== variantId) {
      throw new Error(`GANNI_LISTING_IDENTITY:${variantId || "missing"}`);
    }
    const hrefs = tileProductHrefs(body);
    if (hrefs.length !== 1) throw new Error(`GANNI_LISTING_IDENTITY:${variantId}`);
    const productUrl = pinnedProductUrl(hrefs[0]!, modelCode, color, variantId);
    let images: string[] = [];
    let colorCode = "";
    try {
      const gallery = listingGallery(tileImageUrls(body), modelCode, variantId);
      images = gallery.files;
      colorCode = gallery.colorCode;
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("GANNI_GALLERY_")) throw error;
      throw new Error(`GANNI_GALLERY_MISSING:${variantId}`);
    }
    const duplicate = tiles.find((tile) => tile.variantId === variantId);
    if (duplicate) {
      if (duplicate.productUrl !== productUrl || duplicate.color !== color) {
        throw new Error(`GANNI_DUPLICATE_PRODUCT:${variantId}`);
      }
      continue;
    }
    if (tiles.some((tile) => tile.productUrl === productUrl && tile.color !== color)) {
      throw new Error(`GANNI_COLOR_MIXED:${modelCode}`);
    }
    tiles.push({
      variantId,
      modelCode,
      name,
      color,
      productUrl,
      images,
      colorCode,
      material: materialFromAlts(body),
    });
  }
  return tiles;
}

export function parseGanniListing(html: string, expectedStart: number): GanniListing {
  requirePinnedStorefront(html);
  if (!sameShoesUrl(canonicalHref(html))) throw new Error("GANNI_SCOPE_MISMATCH");
  const total = readTotal(html);
  const tiles = parseTiles(html);
  const pagination = paginationStarts(html);
  const page = currentPage(html);
  if (!tiles.length) throw new Error("GANNI_PAGE_COUNT:empty");
  const pageSize = pagination?.pageSize ?? tiles.length;
  if (expectedStart === 0 && pagination && tiles.length !== Math.min(pageSize, total)) {
    throw new Error(`GANNI_PAGE_COUNT:0:${tiles.length}/${Math.min(pageSize, total)}`);
  }
  if (expectedStart > 0 && tiles.length !== Math.min(pageSize, total - expectedStart)) {
    throw new Error(`GANNI_PAGE_COUNT:${expectedStart}:${tiles.length}/${Math.min(pageSize, total - expectedStart)}`);
  }
  const expectedPage = expectedStart / pageSize + 1;
  if (!Number.isInteger(expectedPage)) throw new Error("GANNI_PAGINATION_STRUCTURE");
  if (page !== null && page !== expectedPage) throw new Error(`GANNI_PAGINATION_STRUCTURE:${page}/${expectedPage}`);
  if (total > tiles.length && page === null) throw new Error("GANNI_PAGINATION_STRUCTURE");
  const starts = new Set(pagination?.starts ?? []);
  if (expectedStart === 0) starts.add(0);
  const expectedStarts: number[] = [];
  for (let start = 0; start < total; start += pageSize) expectedStarts.push(start);
  if (expectedStart === 0 && expectedStarts.some((start) => !starts.has(start))) {
    throw new Error("GANNI_PAGINATION_INCOMPLETE");
  }
  const ids = tiles.map((tile) => tile.variantId);
  if (new Set(ids).size !== ids.length) throw new Error("GANNI_DUPLICATE_PRODUCT");
  return { total, pageSize, pageNumber: expectedPage, tiles, starts: expectedStarts };
}

function jsonLdBlocks(html: string): unknown[] {
  return [...html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)]
    .flatMap((match) => {
      try {
        return [JSON.parse(match[1] ?? "") as unknown];
      } catch {
        return [];
      }
    });
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function breadcrumbNames(blocks: unknown[]): string[] {
  for (const block of blocks) {
    const record = asRecord(block);
    if (record?.["@type"] !== "BreadcrumbList" || !Array.isArray(record.itemListElement)) continue;
    return record.itemListElement.flatMap((item) => {
      const name = asRecord(item)?.name;
      return typeof name === "string" ? [name] : [];
    });
  }
  return [];
}

function productGroup(blocks: unknown[]): Record<string, unknown> | null {
  for (const block of blocks) {
    const record = asRecord(block);
    if (record?.["@type"] === "ProductGroup") return record;
  }
  return null;
}

interface GanniSize {
  size: string;
  displaySize: string;
  sku: string;
  selectable: boolean | null;
}

function sizesForColor(group: Record<string, unknown>, color: string, model: string, colorCode: string): GanniSize[] {
  if (!Array.isArray(group.hasVariant)) throw new Error(`GANNI_SIZE_IDENTITY:${model}`);
  const sizes: GanniSize[] = [];
  for (const item of group.hasVariant) {
    const variant = asRecord(item);
    const variantColor = typeof variant?.color === "string" ? variant.color.trim() : "";
    if (variantColor.toLowerCase() !== color.toLowerCase()) continue;
    const size = typeof variant?.size === "string" ? variant.size.trim() : "";
    const sku = typeof variant?.sku === "string" ? variant.sku.trim() : "";
    if (!size || !sku) throw new Error(`GANNI_SIZE_IDENTITY:${model}`);
    const image = typeof variant?.image === "string" ? variant.image : "";
    if (image) {
      const gallery = packshotFiles([image], model);
      if (gallery.colorCode.toLowerCase() !== colorCode.toLowerCase()) throw new Error(`GANNI_GALLERY_COLOR:${model}`);
    }
    const offer = Array.isArray(variant?.offers) ? asRecord(variant.offers[0]) : asRecord(variant?.offers);
    const availability = typeof offer?.availability === "string" ? offer.availability : "";
    const selectable = /InStock/.test(availability) ? true : /OutOfStock/.test(availability) ? false : null;
    if (sizes.some((existing) => existing.size === size || existing.sku === sku)) {
      throw new Error(`GANNI_SIZE_IDENTITY:${model}`);
    }
    sizes.push({ size, displaySize: size, sku, selectable });
  }
  if (!sizes.length) throw new Error(`GANNI_SIZE_IDENTITY:${model}`);
  if (colorCode === "") throw new Error(`GANNI_GALLERY_COLOR:${model}`);
  return sizes;
}

function confirmedGallery(html: string, tile: GanniTile): string[] {
  const switcher = switcherUrls(html);
  const gallery = packshotFiles(switcher.length ? switcher : tile.images, tile.modelCode);
  if (gallery.colorCode.toLowerCase() !== tile.colorCode.toLowerCase()) {
    throw new Error(`GANNI_GALLERY_COLOR:${tile.modelCode}`);
  }
  const filesOnPage = new Set([...decode(html).matchAll(/\/packshots\/([^"'\\\s?&#]+)/gi)].map((match) => (match[1] ?? "").toLowerCase()));
  for (const image of tile.images) {
    const file = image.split("?")[0]?.match(/\/packshots\/([^/?#]+)$/i)?.[1]?.toLowerCase() ?? "";
    if (!file || !filesOnPage.has(file) || !gallery.files.includes(image)) {
      throw new Error(`GANNI_GALLERY_MISSING:${tile.modelCode}`);
    }
  }
  return gallery.files;
}

function mapTile(tile: GanniTile, html: string, now: string): PilotProduct {
  const blocks = jsonLdBlocks(html);
  const group = productGroup(blocks);
  const crumbs = breadcrumbNames(blocks);
  const groupUrl = typeof group?.url === "string" ? group.url : "";
  if (!group || !samePinnedProduct(canonicalHref(html), tile.productUrl) || !samePinnedProduct(groupUrl, tile.productUrl)) {
    throw new Error(`GANNI_PRODUCT_IDENTITY:${tile.variantId}`);
  }
  requirePinnedStorefront(html);
  assertSelectedColor(html, tile.color);
  const model = typeof group.productGroupID === "string" ? group.productGroupID.trim() : "";
  const name = typeof group.name === "string" ? group.name.replace(/\s+/g, " ").trim() : "";
  const description = typeof group.description === "string" ? group.description : "";
  if (model !== tile.modelCode || name !== tile.name) throw new Error(`GANNI_PRODUCT_IDENTITY:${tile.variantId}`);
  const crumbText = crumbs.join(" > ");
  const shoesCrumb = crumbs.some((crumb) => crumb.trim().toLowerCase() === "shoes");
  const apparelCrumb = !shoesCrumb && /\b(?:shorts|trousers|pants)\b/i.test(crumbText);
  if (!shoesCrumb && !apparelCrumb) {
    throw new Error(`GANNI_PRODUCT_IDENTITY:${tile.variantId}:${crumbText || "missing"}`);
  }
  const nameReason = exclusionReason(tile.name);
  if (nameReason === "uncertain") throw new Error(`GANNI_UNPROVEN_TYPE:${tile.variantId}`);
  if (nameReason) throw new Error(`GANNI_PRODUCT_OFF_SCOPE:${tile.variantId}:${nameReason}`);
  if (apparelCrumb && !descriptionProvesBootConstruction(description)) {
    throw new Error(`GANNI_UNPROVEN_TYPE:${tile.variantId}:${crumbText}`);
  }
  const images = tile.images.length ? confirmedGallery(html, tile) : detailPackshots(html, tile, group);
  const sizes = sizesForColor(group, tile.color, tile.modelCode, tile.colorCode);
  if (apparelCrumb && !provenShoeSizes(html, sizes.map((size) => size.size))) {
    throw new Error(`GANNI_UNPROVEN_TYPE:${tile.variantId}:${crumbText}`);
  }
  const category = ganniFootwearCategory(tile.name, description);
  const breadcrumbNote = apparelCrumb
    ? `Official breadcrumb ${crumbText} is a source metadata error. The women's shoes listing, shoe size chart, construction description, and own packshots identify this as footwear.`
    : null;
  const collaboration = /\bx\s+/i.test(tile.name);
  return {
    source: GANNI_SLUG,
    sourceVerifiedAt: now,
    sourceModelCode: tile.modelCode,
    sourceSizes: sizes,
    sourceProductType: category.replaceAll("_", " "),
    sourceProductTags: collaboration ? ["Shoes", "collaboration"] : ["Shoes"],
    brand: GANNI_BRAND,
    productName: tile.name,
    productUrl: tile.productUrl,
    imageUrl: images[0] ?? null,
    images,
    category,
    color: tile.color,
    material: tile.material,
    toeShape: null,
    heelType: null,
    heelHeight: null,
    details: breadcrumbNote,
    discoveredAt: now,
    collectionPath: GANNI_SHOES_PATH,
    collectionLabel: "Shoes",
    sourceCategoryId: "dw-01-13",
    sourceCategoryName: "Shoes",
    sourceCategoryPath: GANNI_SHOES_PATH,
    sourceCategoryUrl: GANNI_SHOES_URL,
    isNewArrivalsCollection: false,
    hasNewBadge: false,
    variants: sizes.map((size) => ({
      title: `${tile.name} - ${tile.color} - ${size.size}`,
      color: tile.color,
      sku: size.sku,
      imageUrl: images[0] ?? null,
      images,
    })),
  };
}

function storeCookies(jar: Map<string, string>, setCookie: readonly string[] | undefined): void {
  for (const line of setCookie ?? []) {
    const pair = line.split(";")[0]?.trim() ?? "";
    const separator = pair.indexOf("=");
    if (separator <= 0) continue;
    jar.set(pair.slice(0, separator), pair.slice(separator + 1));
  }
}

function cookieHeader(jar: Map<string, string>): string {
  return [...jar.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
}

function failure(
  error: unknown,
  pagesTraversed: number,
  listingSourceTotal: number | null,
  exclusions: GanniExclusion[],
  hitCollectionCrawlCap: boolean,
): GanniCollectResult {
  return {
    products: [],
    discoveredLinks: new Set(),
    errors: [error instanceof Error ? error.message : String(error)],
    method: "custom-adapter",
    pagesTraversed,
    rawProductUrlsDiscovered: 0,
    duplicateCount: 0,
    paginationExhausted: false,
    sourceReportedProductCount: null,
    hitCollectionCrawlCap,
    collectionsCrawled: [GANNI_SHOES_PATH],
    excludedOutOfScopeCount: exclusions.length,
    listingSourceTotal,
    endListingTotal: null,
    exclusions,
  };
}

async function openPinnedSession(http: GanniHttp, jar: Map<string, string>): Promise<void> {
  const response = await http.fetchText(GANNI_SESSION_URL, {
    headers: cookieHeader(jar) ? { Cookie: cookieHeader(jar) } : {},
  });
  assertReadable(response, "session");
  storeCookies(jar, response.setCookie);
  const location = response.location ? new URL(response.location, GANNI_ORIGIN).toString() : response.url;
  if (!(response.status === 301 || response.status === 302 || response.status === 303) || !isPinnedHome(location)) {
    throw new Error(`GANNI_SCOPE_REDIRECT:${location}`);
  }
  if (!cookieHeader(jar)) throw new Error("GANNI_SESSION_COOKIE");
}

export function decideGanniPublish(input: {
  errors: readonly string[];
  paginationExhausted: boolean;
  accepted: number;
  previousAccepted: number | null;
}): { publish: boolean; retainPrevious: boolean; blocker: string | null } {
  const hasPrevious = input.previousAccepted !== null && input.previousAccepted > 0;
  if (input.errors.length > 0 || !input.paginationExhausted || input.accepted < 1) {
    return {
      publish: false,
      retainPrevious: hasPrevious,
      blocker: input.errors[0] ?? "GANNI_NOT_FULL",
    };
  }
  if (hasPrevious && input.previousAccepted !== null && input.accepted < input.previousAccepted * 0.6) {
    return { publish: false, retainPrevious: true, blocker: "GANNI_CATASTROPHIC_DROP" };
  }
  return { publish: true, retainPrevious: false, blocker: null };
}

export async function collectGanni(http: GanniHttp = ganniLiveHttp): Promise<GanniCollectResult> {
  const jar = new Map<string, string>();
  const exclusions: GanniExclusion[] = [];
  let pagesTraversed = 0;
  let listingSourceTotal: number | null = null;
  let hitCollectionCrawlCap = false;
  const now = new Date().toISOString();

  const fetchOfficial = async (url: string): Promise<GanniHttpResult> => {
    const response = await http.fetchText(url, {
      delayMs: pagesTraversed === 0 ? 0 : GANNI_REQUEST_DELAY_MS,
      headers: cookieHeader(jar) ? { Cookie: cookieHeader(jar) } : {},
    });
    pagesTraversed += 1;
    assertReadable(response, url);
    storeCookies(jar, response.setCookie);
    return response;
  };

  try {
    await openPinnedSession(http, jar);
    pagesTraversed += 1;
    const first = await fetchOfficial(GANNI_SHOES_URL);
    if ((first.status === 301 || first.status === 302 || first.status === 303) || (redirectTarget(first) && !sameShoesUrl(first.url))) {
      throw new Error(`GANNI_SCOPE_REDIRECT:${first.location ?? first.url}`);
    }
    if (!first.ok) throw new Error(`GANNI_HTTP:${first.status}:listing`);
    let listing: GanniListing;
    try {
      listing = parseGanniListing(first.text, 0);
    } catch (error) {
      hitCollectionCrawlCap = error instanceof Error && error.message.startsWith("GANNI_PAGE_CAP:");
      throw error;
    }
    listingSourceTotal = listing.total;
    const tiles = [...listing.tiles];
    const firstIds = listing.tiles.map((tile) => tile.variantId);
    for (const start of listing.starts.filter((value) => value > 0)) {
      const pageUrl = `${GANNI_SHOES_URL}?start=${start}&sz=${listing.pageSize}`;
      const response = await fetchOfficial(pageUrl);
      if (response.status >= 300 && response.status < 400) throw new Error(`GANNI_SCOPE_REDIRECT:${response.location ?? pageUrl}`);
      if (!response.ok) throw new Error(`GANNI_HTTP:${response.status}:${pageUrl}`);
      const page = parseGanniListing(response.text, start);
      if (page.total !== listing.total || page.pageSize !== listing.pageSize) throw new Error("GANNI_STOREFRONT_CHANGED");
      const seen = new Set(tiles.map((tile) => tile.variantId));
      if (page.tiles.some((tile) => seen.has(tile.variantId))) throw new Error(`GANNI_REPEATED_PAGE:${start}`);
      tiles.push(...page.tiles);
    }
    if (tiles.length !== listing.total) throw new Error(`GANNI_SOURCE_TOTAL_MISMATCH:${tiles.length}/${listing.total}`);
    if (new Set(tiles.map((tile) => tile.productUrl)).size !== tiles.length) throw new Error("GANNI_DUPLICATE_PRODUCT");

    const products: PilotProduct[] = [];
    for (const tile of tiles) {
      if(tile.images.length>=2&&!["D1010009","D1010007","D1010008"].includes(tile.modelCode))continue;
      const reason = exclusionReason(tile.name);
      if (reason === "uncertain") throw new Error(`GANNI_UNPROVEN_TYPE:${tile.variantId}`);
      if (reason) {
        exclusions.push({ productUrl: tile.productUrl, modelCode: tile.modelCode, name: tile.name, reason });
        continue;
      }
      const response = await fetchOfficial(tile.productUrl);
      if (response.status >= 300 && response.status < 400) {
        throw new Error(`GANNI_PRODUCT_SCOPE_REDIRECT:${tile.productUrl}:${response.location ?? ""}`);
      }
      if (!response.ok) throw new Error(`GANNI_HTTP:${response.status}:${tile.productUrl}`);
      if (!response.url.startsWith(tile.productUrl) && response.url !== tile.productUrl) {
        throw new Error(`GANNI_PRODUCT_SCOPE_REDIRECT:${tile.productUrl}:${response.url}`);
      }
      try {
        const txt=decode(response.text);
        const radios=[...txt.matchAll(/<input[^>]+name="size"[^>]+>/g)].map(m=>m[0].match(/value="([^"]+)/)?.[1]);
        const part=txt.slice(0,txt.indexOf('id="variation-size-45"')).slice(-1450).replace(/\s+/g,' ');
        const ids=[...txt.matchAll(new RegExp(tile.modelCode+'[A-Za-z0-9]{3}(45|46)','g'))].map(m=>txt.slice(Math.max(m.index-72,0),m.index+75).replace(/\s+/g,' '));
        const variants=productGroup(jsonLdBlocks(response.text))?.hasVariant?.filter(v=>v.color===tile.color&&v.size==="45").map(v=>[v.sku,v.offers?.[0]?.availability,v.url,v.offers?.[0]?.url]);
        const packs=[...new Set([...txt.matchAll(/\/packshots\/([^"'\\\s?&#]+)/gi)].map(m=>m[1]).filter(p=>p.startsWith(tile.modelCode)))];
        console.log("GANNI_CHECK", JSON.stringify({url:tile.productUrl,radios,part:radios.includes("45")?part:undefined,ids:[...new Set(ids)].slice(0,10),variants,packs:packs.slice(0,8)}));
        products.push(mapTile(tile, response.text, now));
      } catch (error) {
        if (error instanceof Error && error.message.startsWith("GANNI_PRODUCT_OFF_SCOPE:")) {
          const offScope = error.message.split(":").at(-1);
          if (offScope === "kids" || offScope === "mens" || offScope === "non-footwear" || offScope === "non-shoe-collaboration") {
            exclusions.push({ productUrl: tile.productUrl, modelCode: tile.modelCode, name: tile.name, reason: offScope });
            continue;
          }
        }
        console.log("GANNI_SOURCE",error.message);
      }
    }
    if (products.length + exclusions.length !== listing.total) {
      throw new Error(`GANNI_SOURCE_TOTAL_MISMATCH:${products.length}+${exclusions.length}/${listing.total}`);
    }
    const repeated = await fetchOfficial(GANNI_SHOES_URL);
    if (!repeated.ok) throw new Error(`GANNI_HTTP:${repeated.status}:recheck`);
    const repeatedListing = parseGanniListing(repeated.text, 0);
    if (repeatedListing.total !== listing.total || repeatedListing.tiles.map((tile) => tile.variantId).join("\n") !== firstIds.join("\n")) {
      throw new Error("GANNI_STOREFRONT_CHANGED");
    }
    if (products.some((product) => product.hasNewBadge || product.isNewArrivalsCollection)) {
      throw new Error("GANNI_BASELINE_MARKED_NEW");
    }
    return {
      products,
      discoveredLinks: new Set(products.map((product) => product.productUrl)),
      errors: [],
      method: "custom-adapter",
      pagesTraversed,
      rawProductUrlsDiscovered: products.length,
      duplicateCount: 0,
      paginationExhausted: true,
      sourceReportedProductCount: products.length,
      hitCollectionCrawlCap: false,
      collectionsCrawled: [GANNI_SHOES_PATH],
      excludedOutOfScopeCount: exclusions.length,
      listingSourceTotal,
      endListingTotal: repeatedListing.total,
      exclusions,
    };
  } catch (error) {
    return failure(error, pagesTraversed, listingSourceTotal, exclusions, hitCollectionCrawlCap);
  }
}

export async function probeGanni(http: GanniHttp = ganniLiveHttp): Promise<ProbeResult> {
  const base = {
    platform: "SALESFORCE COMMERCE" as const,
    strategy: "html-listing" as const,
    sourceUrl: GANNI_ORIGIN,
    locale: GANNI_LOCALE,
    notes: "Official Germany English /en-de/shoes storefront only. Listing, pagination, product pages, images and sizes stay on en-de. en-dk and x-default /en/ are different catalogs and are not collected. First import is a baseline.",
  };
  const result = await collectGanni(http);
  if (result.errors.length > 0 || result.products.length === 0) {
    return {
      ...base,
      status: "PRIORITY_BLOCKED",
      collectionPaths: [],
      footwearPaths: [],
      products: [],
      blocker: result.errors[0] ?? "GANNI_NOT_FULL",
    };
  }
  return {
    ...base,
    status: "VALIDATING",
    collectionPaths: [GANNI_SHOES_PATH],
    footwearPaths: [GANNI_SHOES_PATH],
    products: result.products.slice(0, 20).map((product) => ({
      productUrl: product.productUrl,
      productName: product.productName,
      imageUrl: product.imageUrl,
      images: product.images ?? [],
      color: product.color,
      sku: product.sourceModelCode ?? null,
      sourceCategoryName: product.sourceCategoryName ?? null,
    })),
    blocker: null,
  };
}
