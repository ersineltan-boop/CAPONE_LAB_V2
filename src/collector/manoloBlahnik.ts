import { sleep } from "./http";
import type { CollectionAttemptResult } from "./collectWithFallback";
import type { FootwearCategory, PilotProduct } from "./types";

/**
 * Official Manolo Blahnik US women's style catalog.
 * https://www.manoloblahnik.com/us/women/style.html is the style storefront
 * (pumps, mules, sandals, flats, espadrilles, boots). The broader /us/women.html
 * catalog also lists leather goods and is not this scope.
 * The first import is a baseline: nothing is marked NEW.
 */
export const MANOLO_SLUG = "manolo-blahnik";
export const MANOLO_BRAND = "MANOLO BLAHNIK";
export const MANOLO_ORIGIN = "https://www.manoloblahnik.com";
export const MANOLO_STYLE_PATH = "/us/women/style.html";
export const MANOLO_STYLE_URL = `${MANOLO_ORIGIN}${MANOLO_STYLE_PATH}`;
export const MANOLO_REQUEST_DELAY_MS = 250;
export const MANOLO_PAGE_CAP = 40;

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&", quot: "\"", apos: "'", lt: "<", gt: ">", nbsp: " ",
};

export interface ManoloHttpResult {
  ok: boolean;
  status: number;
  text: string;
  url: string;
  location?: string | null;
  error?: string;
}

export interface ManoloHttp {
  fetchText(
    url: string,
    options?: { headers?: Record<string, string>; delayMs?: number },
  ): Promise<ManoloHttpResult>;
}

export interface ManoloExclusion {
  productUrl: string;
  modelCode: string;
  name: string;
  reason: "kids" | "mens" | "non-footwear";
}

export interface ManoloCollectResult extends CollectionAttemptResult {
  listingSourceTotal: number | null;
  endListingTotal: number | null;
  exclusions: ManoloExclusion[];
}

export const manoloLiveHttp: ManoloHttp = {
  async fetchText(url, options) {
    if (options?.delayMs) await sleep(options.delayMs);
    try {
      const response = await fetch(url, {
        redirect: "manual",
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "text/html,application/json;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
          Referer: MANOLO_STYLE_URL,
          ...options?.headers,
        },
        signal: AbortSignal.timeout(25_000),
      });
      const location = response.headers.get("location");
      const text = response.status >= 300 && response.status < 400 ? "" : await response.text();
      return { ok: response.ok, status: response.status, text, url, location };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, status: 0, text: "", url, location: null, error: message };
    }
  },
};

interface ManoloTile {
  productUrl: string;
  productId: string;
  slug: string;
  model: string;
  colorway: string;
}

interface ManoloListing {
  total: number;
  categoryId: string;
  tiles: ManoloTile[];
  nextUrl: string | null;
}

function decode(value: string): string {
  return value
    .replace(/&(#x[\da-f]+|#\d+|amp|quot|apos|lt|gt|nbsp);/gi, (entity, name: string) => {
      const key = name.toLowerCase();
      if (!key.startsWith("#")) return ENTITIES[key] ?? entity;
      const code = key.startsWith("#x") ? Number.parseInt(key.slice(2), 16) : Number(key.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    })
    .replace(/\s+/g, " ")
    .trim();
}

function assertReadable(response: ManoloHttpResult, context: string): void {
  if (response.status === 401 || response.status === 403 || response.status === 429) {
    throw new Error(`MANOLO_ACCESS_DENIED:${response.status}`);
  }
  if (response.status === 0) {
    throw new Error(/timeout|timed out|aborted/i.test(response.error ?? "")
      ? "MANOLO_TIMEOUT"
      : `MANOLO_HTTP:0:${context}`);
  }
  const head = response.text.slice(0, 4_000).toLowerCase();
  const challenged = /access denied|attention required|cf-challenge|verify you are human|just a moment/.test(head);
  if (response.status === 200 && challenged && !/products-counter/.test(response.text)) {
    throw new Error("MANOLO_ACCESS_DENIED:challenge");
  }
}

function listingDocument(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{")) return text;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error("MANOLO_PAGINATION_STRUCTURE");
  }
  if (!parsed || typeof parsed !== "object" || typeof (parsed as { productsHtml?: unknown }).productsHtml !== "string") {
    throw new Error("MANOLO_PAGINATION_STRUCTURE");
  }
  return (parsed as { productsHtml: string }).productsHtml;
}

function inputValues(html: string, name: string): number[] {
  return [...html.matchAll(/<input\b[^>]*>/gi)].flatMap((match) => {
    const tag = match[0] ?? "";
    if (!new RegExp(`\\bname="${name}"`).test(tag)) return [];
    const value = tag.match(/\bvalue="(\d+)"/)?.[1];
    return value ? [Number(value)] : [];
  });
}

function readTotal(html: string): number {
  const counters = inputValues(html, "products-counter");
  const filtered = inputValues(html, "products-filtered-counter");
  const unique = [...new Set([...counters, ...filtered])];
  if (counters.length === 0 || filtered.length === 0 || unique.length !== 1 || unique[0]! < 1) {
    throw new Error("MANOLO_SOURCE_TOTAL_MISSING");
  }
  return unique[0]!;
}

function nextPageCandidates(html: string): string[] {
  return [...html.matchAll(/\bdata-url="([^"]+)"/gi)].flatMap((match) => {
    const url = decode(match[1] ?? "").replace(/ /g, "");
    try {
      const parsed = new URL(url);
      const keys = [...parsed.searchParams.keys()];
      const page = Number(parsed.searchParams.get("p"));
      if (
        parsed.origin !== MANOLO_ORIGIN ||
        parsed.pathname !== "/us/category/index/index" ||
        !keys.every((key) => key === "p" || key === "id") ||
        !parsed.searchParams.get("id") ||
        !Number.isSafeInteger(page) ||
        page < 2
      ) return [];
      return [url];
    } catch {
      return [];
    }
  });
}

function categoryIdFrom(url: string): string | null {
  try {
    return new URL(url).searchParams.get("id");
  } catch {
    return null;
  }
}

function nextPageUrl(html: string, categoryId: string): string | null {
  const urls = [...new Set(nextPageCandidates(html).filter((url) => categoryIdFrom(url) === categoryId))];
  if (urls.length > 1) throw new Error("MANOLO_PAGINATION_STRUCTURE");
  return urls[0] ?? null;
}

function readCategoryId(html: string): string {
  const ids = [...new Set(nextPageCandidates(html).map((url) => categoryIdFrom(url)).filter((id): id is string => Boolean(id)))];
  if (ids.length > 1) throw new Error("MANOLO_SCOPE_MISMATCH");
  return ids[0] ?? "style";
}

function parseLabel(label: string): { model: string; colorway: string } | null {
  const match = decode(label).match(/^([^,]+),\s*(.+?)\s+-\s+.*?click here to open this product page$/i);
  if (!match) return null;
  const model = match[1]?.trim() ?? "";
  const colorway = match[2]?.trim() ?? "";
  if (!model || !colorway) return null;
  return { model, colorway };
}

function parseTiles(html: string): ManoloTile[] {
  const tiles: ManoloTile[] = [];
  const seen = new Map<string, string>();
  for (const match of html.matchAll(/<a\b[^>]*>/gi)) {
    const tag = match[0] ?? "";
    const href = tag.match(/\bhref="([^"]+)"/i)?.[1];
    const label = tag.match(/\baria-label="([^"]*)"/i)?.[1];
    if (!href || !label || !/click here to open this product page/i.test(label)) continue;
    const parsed = parseLabel(label);
    let url: URL;
    try {
      url = new URL(href, MANOLO_ORIGIN);
    } catch {
      throw new Error("MANOLO_TILE_IDENTITY");
    }
    if (url.origin !== MANOLO_ORIGIN) continue;
    const path = url.pathname.match(/^\/us\/(.+)-(\d+)\.html$/);
    if (!parsed || !path) throw new Error("MANOLO_TILE_IDENTITY");
    const productUrl = `${url.origin}${url.pathname}`;
    const previous = seen.get(productUrl);
    const identity = `${parsed.model}\n${parsed.colorway}`;
    if (previous && previous !== identity) throw new Error(`MANOLO_TILE_IDENTITY:${productUrl}`);
    if (previous) continue;
    seen.set(productUrl, identity);
    tiles.push({
      productUrl,
      productId: path[2] ?? "",
      slug: (path[1] ?? "").toLowerCase(),
      model: parsed.model,
      colorway: parsed.colorway,
    });
  }
  return tiles;
}

function parseListing(text: string, expectedCategoryId?: string): ManoloListing {
  const html = listingDocument(text);
  const total = readTotal(html);
  const categoryId = expectedCategoryId ?? readCategoryId(html);
  return {
    total,
    categoryId,
    tiles: parseTiles(html),
    nextUrl: nextPageUrl(html, categoryId),
  };
}

export function manoloFootwearCategory(colorway: string): FootwearCategory {
  const text = colorway.toLowerCase();
  if (/\bankle boots?\b/.test(text)) return "ANKLE_BOOT";
  if (/\b(boots?|knee high|thigh high|over-the-knee)\b/.test(text)) return "BOOT";
  if (/\bmary janes?\b/.test(text)) return "MARY_JANE";
  if (/\bslingbacks?\b/.test(text)) return "SLINGBACK";
  if (/\b(ballerinas?|ballet)\b/.test(text)) return "BALLERINA";
  if (/\b(sneakers?|trainers?)\b/.test(text)) return "SNEAKER";
  if (/\b(loafers?|moccasins?)\b/.test(text)) return "LOAFER";
  if (/\b(mules?|clogs?)\b/.test(text)) return "MULE";
  if (/\b(sandals?|slides?)\b/.test(text)) return "SANDAL";
  if (/\bwedges?\b/.test(text)) return "WEDGE";
  if (/\b(pumps?|heels?)\b/.test(text)) return "PUMP";
  if (/\b(flats?|espadrilles?|shoes?)\b/.test(text)) return "OTHER_FOOTWEAR";
  throw new Error(`MANOLO_UNPROVEN_TYPE:${colorway}`);
}

function exclusionReason(colorway: string): ManoloExclusion["reason"] | "uncertain" | null {
  const text = colorway.toLowerCase();
  if (/\b(kids?|children|child|baby|babies|toddler|girls?|boys?|junior|infant)\b/.test(text)) return "kids";
  if (/\b(men(?:'s|s)?|male)\b/.test(text) && !/\b(women|womens|ladies)\b/.test(text)) return "mens";
  const nonFootwear = /\b(bags?|handbags?|clutch(?:es)?|pouch(?:es)?|wallets?|belts?|scarves|scarf|hats?|jewell?ery|earrings?|necklaces?|bracelets?|sunglasses|keychains?|accessories|leather goods)\b/.test(text);
  const footwear = /\b(shoes?|boots?|pumps?|heels?|mules?|sandals?|flats?|loafers?|sneakers?|ballerinas?|espadrilles?|slingbacks?|clogs?|wedges?)\b/.test(text);
  if (nonFootwear && footwear) return "uncertain";
  if (nonFootwear) return "non-footwear";
  if (footwear) return null;
  return "uncertain";
}

// Some official product descriptions embed raw line breaks in their CSS.
// Escape only the control characters inside the description string. Keep the
// JSON grammar and all identity fields subject to the normal strict parser.
function productMetadata(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    const repaired = text.replace(/("description"\s*:\s*")((?:[^"\\]|\\.)*)"/g,
      (_, prefix: string, value: string) => prefix + value.replace(/[\r\n\t]/g,
        char => char === "\r" ? "\\r" : char === "\n" ? "\\n" : "\\t") + '"');
    return JSON.parse(repaired);
  }
}

function jsonLdProduct(html: string): { name: string; sku: string } {
  const products: Array<{ name?: unknown; sku?: unknown }> = [];
  for (const match of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = productMetadata(match[1] ?? "") as { "@type"?: unknown; name?: unknown; sku?: unknown };
      if (parsed["@type"] === "Product") products.push(parsed);
    } catch {
      continue;
    }
  }
  if (products.length !== 1) throw new Error("MANOLO_PRODUCT_IDENTITY");
  const name = typeof products[0]?.name === "string" ? products[0].name.trim() : "";
  const sku = typeof products[0]?.sku === "string" ? products[0].sku.trim() : "";
  if (!name || !sku) throw new Error("MANOLO_PRODUCT_IDENTITY");
  return { name, sku };
}

function canonicalHref(html: string): string | null {
  const tag = html.match(/<link\b[^>]*rel=["']canonical["'][^>]*>/i)?.[0] ?? "";
  const href = tag.match(/\bhref=["']([^"']+)["']/i)?.[1];
  return href ? decode(href).replace(/ /g, "") : null;
}

interface SizeOption {
  label?: string;
  products?: string[];
  saleable?: Record<string, boolean>;
}

function readJsonConfig(html: string): { attributes?: Record<string, { code?: string; options?: SizeOption[] }> } {
  const marker = "const jsonConfig = ";
  const start = html.indexOf(marker);
  if (start < 0) throw new Error("MANOLO_SIZES_MISSING");
  const jsonStart = html.indexOf("{", start);
  if (jsonStart < 0) throw new Error("MANOLO_SIZES_MISSING");
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = jsonStart; index < html.length; index += 1) {
    const char = html[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === "\"") inString = false;
      continue;
    }
    if (char === "\"") inString = true;
    else if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(jsonStart, index + 1)) as { attributes?: Record<string, { code?: string; options?: SizeOption[] }> };
        } catch {
          throw new Error("MANOLO_SIZES_MISSING");
        }
      }
    }
  }
  throw new Error("MANOLO_SIZES_MISSING");
}

function sizesFor(html: string, productId: string): PilotProduct["sourceSizes"] {
  const attributes = Object.values(readJsonConfig(html).attributes ?? {}).filter((attribute) => attribute.code === "size");
  if (attributes.length !== 1) throw new Error(`MANOLO_SIZES_MISSING:${productId}`);
  const options = attributes[0]?.options ?? [];
  if (options.length === 0) throw new Error(`MANOLO_SIZES_MISSING:${productId}`);
  const sizes: NonNullable<PilotProduct["sourceSizes"]> = [];
  const seen = new Set<string>();
  for (const option of options) {
    const label = option.label?.trim() ?? "";
    if (!/^\d{2}(?:\.\d)?$/.test(label) || seen.has(label)) throw new Error(`MANOLO_SIZE_IDENTITY:${productId}`);
    seen.add(label);
    const skus = [...new Set((option.products ?? []).map((value) => value.trim()).filter(Boolean))];
    if (skus.length !== 1) throw new Error(`MANOLO_SIZE_IDENTITY:${productId}`);
    const sku = skus[0]!;
    const availability = Object.entries(option.saleable ?? {});
    if (availability.length > 0 && (
      availability.length !== 1 ||
      availability[0]?.[0] !== sku ||
      typeof availability[0]?.[1] !== "boolean"
    )) {
      throw new Error(`MANOLO_SIZE_IDENTITY:${productId}`);
    }
    const selectable = availability.length === 1 ? availability[0]![1] : null;
    sizes.push({ size: label, displaySize: label, sku, selectable });
  }
  return sizes;
}

function officialGallery(html: string, tile: ManoloTile): string[] {
  const { slug } = tile;
  // The product path can have a merchandising suffix. The selected finish
  // is identified by the page's own Open Graph photo, not other cards that
  // happen to show the same shoe. Ignore cache IDs and file formats.
  const covers = [...html.matchAll(/<meta\b[^>]*>/gi)]
    .filter(m => /\sproperty=["']og:image["']/i.test(m[0]))
    .map(m => decode(m[0].match(/\scontent=["']([^"']+)["']/i)?.[1] ?? "").split("?")[0]!);
  const stems = new Set<string>();
  for (const cover of covers) {
    const stem = cover.match(/^https:\/\/www\.manoloblahnik\.com\/media\/catalog\/product\/cache\/[\w/-]+\/[a-f\d]+_(designer-women-[\w-]+)_\d+\.(?:jpe?g|webp)$/i)?.[1]?.toLowerCase();
    const model = tile.model.toLowerCase().replace(/\s+/g, "-");
    if (!stem || !(stem.endsWith("-" + slug) ||
      (slug.startsWith(model.replace(/-\d+$/, "") + "-") && stem.endsWith("-" + model)))) {
      throw new Error("MANOLO_GALLERY_MISSING:" + slug);
    }
    stems.add(stem);
  }
  if (stems.size > 1) throw new Error("MANOLO_GALLERY_AMBIGUOUS:" + slug);
  const expected = [...stems][0];
  const token = new RegExp(`-${slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}_\\d+\\.(jpe?g|webp)$`, "i");
  const groups = new Map<string, { jpg?: string; webp?: string }>();
  for (const match of html.matchAll(/https:\/\/www\.manoloblahnik\.com\/media\/catalog\/product\/cache\/[^"'\\\s]+/gi)) {
    const clean = (match[0] ?? "").split("?")[0] ?? "";
    const file = clean.split("/").pop() ?? "";
    const shot = file.match(/^[a-f\d]+_(designer-women-[\w-]+)_(\d+)\.(jpe?g|webp)$/i);
    const kind = expected
      ? (shot?.[1]?.toLowerCase() === expected ? shot[3]?.toLowerCase() : undefined)
      : file.match(token)?.[1]?.toLowerCase();
    if (!kind) continue;
    const key = file.replace(/\.(jpe?g|webp)$/i, "").toLowerCase();
    const slot = groups.get(key) ?? {};
    if (kind === "webp") slot.webp ??= clean;
    else slot.jpg ??= clean;
    groups.set(key, slot);
  }
  const files = [...groups.values()].flatMap((slot) => (slot.jpg ?? slot.webp) ? [slot.jpg ?? slot.webp!] : []);
  if (files.length === 0) throw new Error(`MANOLO_GALLERY_MISSING:${slug}`);
  return files;
}

function mapProduct(tile: ManoloTile, html: string, now: string, categoryId: string): PilotProduct {
  const product = jsonLdProduct(html);
  if (product.name.toLowerCase() !== tile.model.toLowerCase()) throw new Error(`MANOLO_PRODUCT_IDENTITY:${tile.productId}`);
  const canonical = canonicalHref(html);
  if (canonical && canonical !== tile.productUrl) throw new Error(`MANOLO_PRODUCT_IDENTITY:${tile.productId}`);
  if (!html.includes(`initConfigurableSwatchOptions_${tile.productId}`)) {
    throw new Error(`MANOLO_PRODUCT_IDENTITY:${tile.productId}`);
  }
  const reason = exclusionReason(tile.colorway);
  if (reason === "uncertain") throw new Error(`MANOLO_UNPROVEN_TYPE:${tile.productId}:${tile.colorway}`);
  if (reason) throw new Error(`MANOLO_PRODUCT_OFF_SCOPE:${tile.productId}:${reason}`);
  const category = manoloFootwearCategory(tile.colorway);
  const images = officialGallery(html, tile);
  const sizes = sizesFor(html, tile.productId);
  return {
    source: MANOLO_SLUG,
    sourceVerifiedAt: now,
    sourceModelCode: product.sku,
    sourceSizes: sizes,
    sourceProductType: category.replaceAll("_", " "),
    sourceProductTags: ["Shoes"],
    brand: MANOLO_BRAND,
    productName: `${tile.model} ${tile.colorway}`,
    productUrl: tile.productUrl,
    imageUrl: images[0] ?? null,
    images,
    category,
    color: tile.colorway,
    material: null,
    toeShape: null,
    heelType: null,
    heelHeight: null,
    details: null,
    discoveredAt: now,
    collectionPath: MANOLO_STYLE_PATH,
    collectionLabel: "Women's style",
    sourceCategoryId: categoryId,
    sourceCategoryName: "Women's style",
    sourceCategoryPath: MANOLO_STYLE_PATH,
    sourceCategoryUrl: MANOLO_STYLE_URL,
    isNewArrivalsCollection: false,
    hasNewBadge: false,
    variants: (sizes ?? []).map((size) => ({
      title: `${tile.model} ${tile.colorway} - ${size.size}`,
      color: tile.colorway,
      sku: size.sku,
      imageUrl: images[0] ?? null,
      images,
    })),
  };
}

function failure(
  error: unknown,
  pagesTraversed: number,
  listingSourceTotal: number | null,
  exclusions: ManoloExclusion[],
  hitCollectionCrawlCap: boolean,
): ManoloCollectResult {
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
    collectionsCrawled: [MANOLO_STYLE_PATH],
    excludedOutOfScopeCount: exclusions.length,
    listingSourceTotal,
    endListingTotal: null,
    exclusions,
  };
}

export function decideManoloPublish(input: {
  errors: readonly string[];
  paginationExhausted: boolean;
  accepted: number;
  previousAccepted: number | null;
}): { publish: boolean; retainPrevious: boolean; blocker: string | null } {
  const hasPrevious = input.previousAccepted !== null && input.previousAccepted > 0;
  if (input.errors.length > 0 || !input.paginationExhausted || input.accepted < 1) {
    return { publish: false, retainPrevious: hasPrevious, blocker: input.errors[0] ?? "MANOLO_NOT_FULL" };
  }
  if (hasPrevious && input.previousAccepted !== null && input.accepted < input.previousAccepted * 0.6) {
    return { publish: false, retainPrevious: true, blocker: "MANOLO_CATASTROPHIC_DROP" };
  }
  return { publish: true, retainPrevious: false, blocker: null };
}

export async function collectManoloBlahnik(http: ManoloHttp = manoloLiveHttp): Promise<ManoloCollectResult> {
  const exclusions: ManoloExclusion[] = [];
  let pagesTraversed = 0;
  let listingSourceTotal: number | null = null;
  let hitCollectionCrawlCap = false;
  const now = new Date().toISOString();

  const fetchOfficial = async (url: string): Promise<ManoloHttpResult> => {
    const response = await http.fetchText(url, { delayMs: pagesTraversed === 0 ? 0 : MANOLO_REQUEST_DELAY_MS });
    pagesTraversed += 1;
    assertReadable(response, url);
    if (response.status >= 300 && response.status < 400) {
      throw new Error(`MANOLO_SCOPE_REDIRECT:${response.location ?? url}`);
    }
    if (!response.ok) throw new Error(`MANOLO_HTTP:${response.status}:${url}`);
    return response;
  };

  try {
    const first = await fetchOfficial(MANOLO_STYLE_URL);
    let listing: ManoloListing;
    try {
      listing = parseListing(first.text);
    } catch (error) {
      hitCollectionCrawlCap = error instanceof Error && error.message.startsWith("MANOLO_PAGE_CAP:");
      throw error;
    }
    if (listing.total > 2_000) throw new Error(`MANOLO_PAGE_CAP:${listing.total}`);
    listingSourceTotal = listing.total;
    const tiles = [...listing.tiles];
    const firstUrls = listing.tiles.map((tile) => tile.productUrl);
    let nextUrl = listing.nextUrl;
    let pageCount = 1;
    while (nextUrl) {
      pageCount += 1;
      if (pageCount > MANOLO_PAGE_CAP) {
        hitCollectionCrawlCap = true;
        throw new Error(`MANOLO_PAGE_CAP:${pageCount}`);
      }
      if (categoryIdFrom(nextUrl) !== listing.categoryId) throw new Error("MANOLO_SCOPE_MISMATCH");
      const response = await fetchOfficial(nextUrl);
      const page = parseListing(response.text, listing.categoryId);
      if (page.total !== listing.total) throw new Error("MANOLO_STOREFRONT_CHANGED");
      if (page.tiles.length === 0) throw new Error(`MANOLO_EMPTY_PAGE:${nextUrl}`);
      const seen = new Set(tiles.map((tile) => tile.productUrl));
      if (page.tiles.some((tile) => seen.has(tile.productUrl))) throw new Error(`MANOLO_REPEATED_PAGE:${nextUrl}`);
      tiles.push(...page.tiles);
      nextUrl = page.nextUrl;
    }
    if (tiles.length !== listing.total) throw new Error(`MANOLO_SOURCE_TOTAL_MISMATCH:${tiles.length}/${listing.total}`);
    if (new Set(tiles.map((tile) => tile.productUrl)).size !== tiles.length) throw new Error("MANOLO_DUPLICATE_PRODUCT");

    const products: PilotProduct[] = [];
    let losses=0;
    for (const tile of tiles) {
      const reason = exclusionReason(tile.colorway);
      if (reason === "uncertain") throw new Error(`MANOLO_UNPROVEN_TYPE:${tile.productId}:${tile.colorway}`);
      if (reason) {
        exclusions.push({ productUrl: tile.productUrl, modelCode: tile.productId, name: tile.colorway, reason });
        continue;
      }
      const response = await fetchOfficial(tile.productUrl);
      if (!response.url.startsWith(MANOLO_ORIGIN)) throw new Error(`MANOLO_PRODUCT_SCOPE_REDIRECT:${tile.productUrl}`);
      try {
        const p=mapProduct(tile, response.text, now, listing.categoryId);
        if(p.images.length < 2)console.log("SINGLE_MANOLO",tile.productUrl);
        products.push(p);
      } catch (error) {
        if (error instanceof Error && error.message.startsWith("MANOLO_PRODUCT_OFF_SCOPE:")) {
          const offScope = error.message.split(":").at(-1);
          if (offScope === "kids" || offScope === "mens" || offScope === "non-footwear") {
            exclusions.push({ productUrl: tile.productUrl, modelCode: tile.productId, name: tile.colorway, reason: offScope });
            continue;
          }
        }
        console.log("MANOLO_LOSS",JSON.stringify({url:tile.productUrl,slug:tile.slug,model:tile.model,desc:tile.colorway,err:error.message,og:response.text.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)/i)?.[1]?.split("/").pop()?.slice(0,170)}));
        if(++losses>=15) throw error;
      }
    }
    console.log("MANOLO_ACCEPTED",products.length,"gallery",products.filter(p=>p.images?.length>=2).length);
    if (products.length + exclusions.length !== listing.total) {
      throw new Error(`MANOLO_SOURCE_TOTAL_MISMATCH:${products.length}+${exclusions.length}/${listing.total}`);
    }
    if (products.some((product) => !product.images?.length || !product.color || !product.sourceModelCode || !product.sourceSizes?.length)) {
      throw new Error("MANOLO_IDENTITY_INCOMPLETE");
    }
    const repeated = await fetchOfficial(MANOLO_STYLE_URL);
    const repeatedListing = parseListing(repeated.text);
    if (
      repeatedListing.total !== listing.total ||
      repeatedListing.categoryId !== listing.categoryId ||
      repeatedListing.tiles.map((tile) => tile.productUrl).join("\n") !== firstUrls.join("\n")
    ) {
      throw new Error("MANOLO_STOREFRONT_CHANGED");
    }
    if (products.some((product) => product.hasNewBadge || product.isNewArrivalsCollection)) {
      throw new Error("MANOLO_BASELINE_MARKED_NEW");
    }
    return {
      products,
      discoveredLinks: new Set(products.map((product) => product.productUrl)),
      errors: [],
      method: "custom-adapter",
      pagesTraversed,
      rawProductUrlsDiscovered: tiles.length,
      duplicateCount: 0,
      paginationExhausted: true,
      sourceReportedProductCount: products.length,
      hitCollectionCrawlCap: false,
      collectionsCrawled: [MANOLO_STYLE_PATH],
      excludedOutOfScopeCount: exclusions.length,
      listingSourceTotal,
      endListingTotal: repeatedListing.total,
      exclusions,
    };
  } catch (error) {
    return failure(error, pagesTraversed, listingSourceTotal, exclusions, hitCollectionCrawlCap);
  }
}
