/** Official Hispanitas women shoes collector.
 * The public pager ends with an empty page before the displayed total.
 * The English sitemap supplies the missing identities in the listing's own categories.
 * Sandal, outlet, and men's listings are separate and are not part of this total.
 */
import { evaluateFootwearProduct } from "./footwearGate";
import type { CollectionAttemptResult } from "./collectWithFallback";
import type { FootwearCategory, PilotProduct } from "./types";

export const HISPANITAS_ORIGIN = "https://www.hispanitas.com";
export const HISPANITAS_LISTING_URL = `${HISPANITAS_ORIGIN}/en/shoes/ladies`;
export const HISPANITAS_SITEMAP_URL = `${HISPANITAS_ORIGIN}/sitemap_en.xml`;
export const HISPANITAS_PAGE_SIZE = 24;
export const HISPANITAS_PAGE_CAP = 40;
/** Listing pages, sitemap, product pages, and the closing first-page recheck. */
export const HISPANITAS_REQUEST_CAP = 450;
export const HISPANITAS_BUDGET_MS = 180_000;

/** Official Women Shoes menu. Sandal, outlet, and men's paths are separate listings. */
export const HISPANITAS_CATEGORY_MAP = {
  "ankle-boot": "ANKLE_BOOT",
  "sport-ankle-boot": "ANKLE_BOOT",
  bootie: "ANKLE_BOOT",
  boot: "BOOT",
  sneaker: "SNEAKER",
  ballerina: "BALLERINA",
  "flat-shoe": "BALLERINA",
  pump: "PUMP",
  heel: "PUMP",
  "slingback-pumps": "SLINGBACK",
  "mary-jane": "MARY_JANE",
  "t-strap": "MARY_JANE",
  moccasin: "LOAFER",
  "moccasin-sport": "LOAFER",
  "boat-shoes": "LOAFER",
  wallabee: "LOAFER",
  derby: "OTHER_FOOTWEAR",
  "transitional-barefoot": "OTHER_FOOTWEAR",
} as const satisfies Record<string, FootwearCategory>;

export type HispanitasCategorySlug = keyof typeof HISPANITAS_CATEGORY_MAP;

export interface HispanitasHttpResponse {
  ok: boolean;
  status: number;
  url: string;
  text: string;
  headers?: Record<string, string>;
}

export interface HispanitasHttp {
  fetchText(url: string, init?: { headers?: Record<string, string> }): Promise<HispanitasHttpResponse>;
}

export interface HispanitasListingCategory {
  slug: string;
  label: string;
  url: string;
}

export interface HispanitasListingCard {
  url: string;
  slug: string;
  model: string;
  variantId: string;
  itemId: string;
  gender: string;
  sourceCategory: string;
  color: string;
  name: string;
}

export interface HispanitasListingParse {
  displayedTotal: number | null;
  categories: HispanitasListingCategory[];
  cards: HispanitasListingCard[];
  errors: string[];
}

export interface HispanitasCollectResult extends CollectionAttemptResult {
  listingIdentities: number;
  omittedFromListing: string[];
  officialCategories: HispanitasListingCategory[];
  paginationTermination: "empty-body" | "x-has-more" | "not-terminated";
  xHasMoreObserved: boolean;
  pages: Array<{ page: number; cards: number; bytes: number; hasMore: string | null }>;
  accessStopped: boolean;
  requests: number;
  firstPageConfirmed: boolean;
  orderedFirstPageIds: string[];
}

/** A catalog page can load a recaptcha script. That is not an interstitial challenge. */
export function hispanitasAccessStopped(status: number, text: string): boolean {
  if (status === 401 || status === 403 || status === 429) return true;
  const challenge = /access denied|attention required|cf-challenge|verify you are human|errors\.edgesuite\.net/i.test(text);
  if (!challenge) return false;
  return !/products in Women Shoes|id="fotosFichaD"|item_id\s*:/i.test(text);
}

export function hispanitasRefreshDecision(input: {
  coverageFull: boolean;
  qualityOk: boolean;
  qualityCompleteness: string | null;
  firstPageConfirmed: boolean;
  accessStopped: boolean;
}): "accept" | "retain-last-good" {
  if (
    input.accessStopped ||
    !input.firstPageConfirmed ||
    !input.coverageFull ||
    !input.qualityOk ||
    input.qualityCompleteness !== "FULL"
  ) {
    return "retain-last-good";
  }
  return "accept";
}

const PRODUCT_URL =
  /https:\/\/www\.hispanitas\.com\/en\/shoes\/ladies\/([a-z0-9-]+)\/([a-z0-9]+)-(\d+)/gi;

function header(headers: Record<string, string> | undefined, name: string): string | null {
  if (!headers) return null;
  const wanted = name.toLowerCase();
  const key = Object.keys(headers).find((item) => item.toLowerCase() === wanted);
  return key ? headers[key] ?? null : null;
}

export function hispanitasCategory(slug: string): FootwearCategory | null {
  const category = HISPANITAS_CATEGORY_MAP[slug.toLowerCase() as HispanitasCategorySlug];
  return category ?? null;
}

export function parseHispanitasListing(html: string): HispanitasListingParse {
  const errors: string[] = [];
  const totalMatch = html.match(/<h2>\s*(\d+)\s+products in Women Shoes\s*<\/h2>/i);
  const displayedTotal = totalMatch ? Number(totalMatch[1]) : null;
  const categories = new Map<string, HispanitasListingCategory>();
  for (const match of html.matchAll(
    /<a[^>]*href="(https:\/\/www\.hispanitas\.com\/en\/shoes\/ladies\/([a-z0-9-]+))"[^>]*>([^<]*)</gi,
  )) {
    const slug = match[2]?.toLowerCase() ?? "";
    const label = (match[3] ?? "").replace(/\s+/g, " ").trim();
    const current = categories.get(slug);
    if (!current || (!current.label && label)) {
      categories.set(slug, { slug, label: label || current?.label || slug, url: match[1] ?? "" });
    }
  }

  const clicks = new Map<string, string[]>();
  for (const match of html.matchAll(/itemListClick\(([^)]*)\)/g)) {
    const args = [...(match[1] ?? "").matchAll(/'((?:\\'|[^'])*)'/g)].map((item) =>
      item[1]?.replace(/\\'/g, "'") ?? "",
    );
    if (args.length < 8 || !args[0]) {
      errors.push("HISPANITAS_LISTING_CLICK_UNREADABLE");
      continue;
    }
    clicks.set(args[0].toLowerCase(), args);
  }

  const cards: HispanitasListingCard[] = [];
  const seen = new Set<string>();
  for (const match of html.matchAll(PRODUCT_URL)) {
    const slug = match[1]?.toLowerCase() ?? "";
    const model = match[2] ?? "";
    const variantId = match[3] ?? "";
    const url = match[0];
    const itemId = `${model}-${variantId}`.toLowerCase();
    if (seen.has(itemId)) continue;
    seen.add(itemId);
    const args = clicks.get(itemId);
    if (!args) {
      errors.push(`HISPANITAS_LISTING_IDENTITY_MISSING:${url}`);
      continue;
    }
    const [clickId, name, , gender, sourceCategory, clickModel, , color] = args;
    if (clickId?.toLowerCase() !== itemId || clickModel?.toLowerCase() !== model.toLowerCase()) {
      errors.push(`HISPANITAS_LISTING_IDENTITY_MISMATCH:${url}`);
      continue;
    }
    if (!/^mujer$/i.test(gender ?? "")) errors.push(`HISPANITAS_LISTING_NOT_WOMENS:${url}`);
    cards.push({
      url,
      slug,
      model: model.toUpperCase(),
      variantId,
      itemId: clickId.toUpperCase(),
      gender,
      sourceCategory,
      color,
      name,
    });
  }
  return { displayedTotal, categories: [...categories.values()], cards, errors };
}

export function parseHispanitasSitemap(xml: string, allowedSlugs: ReadonlySet<string>): string[] {
  const urls = new Set<string>();
  for (const match of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) {
    const url = match[1] ?? "";
    const parsed = new RegExp(PRODUCT_URL.source, "i").exec(url);
    if (!parsed) continue;
    const slug = parsed[1]?.toLowerCase() ?? "";
    if (!allowedSlugs.has(slug)) continue;
    urls.add(url.split("?")[0] ?? url);
  }
  return [...urls].sort();
}

function galleryUrls(html: string, model: string): string[] {
  const start = html.indexOf('id="fotosFichaD"');
  if (start < 0) return [];
  const slice = html.slice(start, start + 100_000);
  const urls: string[] = [];
  const seen = new Set<string>();
  for (const match of slice.matchAll(
    /<a href="(https:\/\/cdn\.hispanitas\.com\/images\/([^/]+)\/[^"]+)" class="pdp-galeria-enlace"/g,
  )) {
    const imageId = match[2] ?? "";
    if (!imageId.toLowerCase().startsWith(`${model.toLowerCase()}-`)) continue;
    if (seen.has(imageId.toLowerCase())) continue;
    seen.add(imageId.toLowerCase());
    urls.push(match[1] ?? "");
  }
  return urls;
}

function field(block: string, name: string): string | null {
  const match = block.match(new RegExp(`${name}:\\s*"([^"]*)"`));
  return match?.[1] ?? null;
}

export function parseHispanitasProductPage(
  html: string,
  productUrl: string,
  discoveredAt: string,
  categoryLabel: string,
): { product: PilotProduct | null; error: string | null } {
  const parsed = new RegExp(PRODUCT_URL.source, "i").exec(productUrl);
  if (!parsed) return { product: null, error: `HISPANITAS_PRODUCT_URL:${productUrl}` };
  const slug = parsed[1]?.toLowerCase() ?? "";
  const model = (parsed[2] ?? "").toUpperCase();
  const variantId = parsed[3] ?? "";
  const category = hispanitasCategory(slug);
  if (!category) return { product: null, error: `HISPANITAS_UNMAPPED_CATEGORY:${slug}` };

  const viewAt = html.indexOf("view_item");
  const block = viewAt >= 0 ? html.slice(viewAt, viewAt + 2500) : "";
  const itemId = field(block, "item_id");
  const itemName = field(block, "item_name");
  const itemCategory = field(block, "item_category");
  const audience = field(block, "item_category2");
  const sourceCategory = field(block, "item_category3");
  const sourceModel = field(block, "item_category4");
  const color = field(block, "item_variant");
  const expectedId = `${model}-${variantId}`;
  if (!itemId || itemId.toUpperCase() !== expectedId || sourceModel?.toUpperCase() !== model) {
    return { product: null, error: `HISPANITAS_PRODUCT_IDENTITY:${productUrl}` };
  }
  if (!/^shoes$/i.test(itemCategory ?? "") || !/^ladies$/i.test(audience ?? "")) {
    return { product: null, error: `HISPANITAS_PRODUCT_NOT_WOMENS:${productUrl}` };
  }
  const normalizedSource = (sourceCategory ?? "").trim().toLowerCase().replace(/[\s_]+/g, "-");
  if (normalizedSource !== slug) {
    return { product: null, error: `HISPANITAS_PRODUCT_CATEGORY:${productUrl}` };
  }

  const images = galleryUrls(html, model);
  if (images.length === 0) return { product: null, error: `HISPANITAS_GALLERY:${productUrl}` };
  const heading = html.match(/<h1[^>]*>([^<]+)<\/h1>/i)?.[1]?.replace(/\s+/g, " ").trim();
  const productName = heading || itemName || expectedId;
  const categoryPath = `/en/shoes/ladies/${slug}`;
  const gate = evaluateFootwearProduct({
    title: productName,
    productType: sourceCategory ?? slug,
    tags: ["Ladies", categoryLabel],
    handle: productUrl,
    collectionPath: categoryPath,
    fromVerifiedFootwearCollection: true,
  });
  if (gate.decision !== "ACCEPT_FOOTWEAR") {
    return { product: null, error: `HISPANITAS_FOOTWEAR_GATE:${productUrl}` };
  }

  const product: PilotProduct = {
    source: "hispanitas",
    brand: "HISPANITAS",
    sourceModelCode: model,
    sourceProductType: sourceCategory ?? slug,
    sourceProductTags: ["Ladies", categoryLabel],
    productName,
    productUrl,
    imageUrl: images[0] ?? null,
    images,
    category,
    color,
    material: null,
    toeShape: null,
    heelType: null,
    heelHeight: null,
    details: null,
    discoveredAt,
    collectionPath: categoryPath,
    collectionLabel: categoryLabel,
    sourceCategoryId: slug,
    sourceCategoryName: categoryLabel,
    sourceCategoryPath: categoryPath,
    sourceCategoryUrl: `${HISPANITAS_ORIGIN}${categoryPath}`,
    isNewArrivalsCollection: false,
    hasNewBadge: false,
    variants: [{ title: color ?? variantId, color, sku: expectedId, imageUrl: images[0] ?? null, images }],
  };
  return { product, error: null };
}

async function mapPool<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.max(1, limit) }, async () => {
      while (cursor < items.length) {
        const index = cursor;
        cursor += 1;
        results[index] = await fn(items[index] as T);
      }
    }),
  );
  return results;
}

export function defaultHispanitasHttp(): HispanitasHttp {
  return {
    async fetchText(url, init) {
      const response = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; CAPONE-LAB catalog research)",
          Accept: "text/html,application/xml;q=0.9,*/*;q=0.8",
          ...init?.headers,
        },
        redirect: "follow",
        signal: AbortSignal.timeout(30000),
      });
      const headers: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        headers[key] = value;
      });
      return { ok: response.ok, status: response.status, url: response.url, text: await response.text(), headers };
    },
  };
}

export async function collectHispanitas(options: {
  http?: HispanitasHttp;
  pageCap?: number;
  concurrency?: number;
  requestCap?: number;
  budgetMs?: number;
  now?: () => number;
} = {}): Promise<HispanitasCollectResult> {
  const http = options.http ?? defaultHispanitasHttp();
  const pageCap = options.pageCap ?? HISPANITAS_PAGE_CAP;
  const requestCap = options.requestCap ?? HISPANITAS_REQUEST_CAP;
  const budgetMs = options.budgetMs ?? HISPANITAS_BUDGET_MS;
  const now = options.now ?? Date.now;
  const startedAt = now();
  const errors: string[] = [];
  const discoveredAt = new Date().toISOString();
  const pages: HispanitasCollectResult["pages"] = [];
  const listingCards: HispanitasListingCard[] = [];
  let displayedTotal: number | null = null;
  let categories: HispanitasListingCategory[] = [];
  let paginationTermination: HispanitasCollectResult["paginationTermination"] = "not-terminated";
  let xHasMoreObserved = false;
  let pagesTraversed = 0;
  let requests = 0;
  let accessStopped = false;
  let budgetStopped = false;
  let orderedFirstPageIds: string[] = [];
  let firstPageConfirmed = false;

  const stopForBudget = (url: string): boolean => {
    if (requests >= requestCap) {
      budgetStopped = true;
      errors.push(`HISPANITAS_REQUEST_BUDGET:${requests}/${requestCap}:${url}`);
      return true;
    }
    if (now() - startedAt >= budgetMs) {
      budgetStopped = true;
      errors.push(`HISPANITAS_TIME_BUDGET:${now() - startedAt}/${budgetMs}:${url}`);
      return true;
    }
    return false;
  };

  const fetchSource = async (url: string, init?: { headers?: Record<string, string> }): Promise<HispanitasHttpResponse & { skipped: boolean }> => {
    if (accessStopped || budgetStopped) return { ok: false, status: 0, url, text: "", headers: {}, skipped: true };
    if (stopForBudget(url)) return { ok: false, status: 0, url, text: "", headers: {}, skipped: true };
    requests += 1;
    const response = await http.fetchText(url, init);
    if (hispanitasAccessStopped(response.status, response.text)) {
      accessStopped = true;
      errors.push(`HISPANITAS_ACCESS_STOP:${response.status}:${url}`);
    }
    return { ...response, skipped: false };
  };

  for (let page = 1; page <= pageCap; page += 1) {
    const pageUrl = new URL(HISPANITAS_LISTING_URL);
    const ajax = page > 1;
    if (ajax) {
      pageUrl.searchParams.set("ajax", "1");
      pageUrl.searchParams.set("page", String(page));
      pageUrl.searchParams.set("pageSize", String(HISPANITAS_PAGE_SIZE));
    }
    const response = await fetchSource(pageUrl.toString(), ajax ? { headers: { "X-Requested-With": "XMLHttpRequest" } } : undefined);
    if (response.skipped || accessStopped) break;
    pagesTraversed += 1;
    if (!response.ok || new URL(response.url).origin !== HISPANITAS_ORIGIN) {
      errors.push(`HISPANITAS_HTTP:${response.status}:${pageUrl}`);
      break;
    }
    const hasMore = header(response.headers, "x-has-more");
    if (hasMore != null) xHasMoreObserved = true;
    const parsed = parseHispanitasListing(response.text);
    if (page === 1) {
      displayedTotal = parsed.displayedTotal;
      categories = parsed.categories;
      orderedFirstPageIds = parsed.cards.map((card) => card.itemId);
      if (displayedTotal == null) errors.push("HISPANITAS_TOTAL_MISSING");
    }
    errors.push(...parsed.errors);
    pages.push({ page, cards: parsed.cards.length, bytes: new TextEncoder().encode(response.text).length, hasMore });
    const fresh = parsed.cards.filter((card) => !listingCards.some((current) => current.url === card.url));
    if (parsed.cards.length > 0 && fresh.length === 0) {
      errors.push(`HISPANITAS_REPEATED_PAGE:${page}`);
      break;
    }
    listingCards.push(...fresh);
    if (!response.text.trim()) {
      paginationTermination = "empty-body";
      break;
    }
    if (hasMore === "0") {
      paginationTermination = "x-has-more";
      break;
    }
  }
  const blocked = accessStopped || budgetStopped;
  if (paginationTermination === "not-terminated" && !blocked) errors.push("HISPANITAS_PAGINATION_NOT_EXHAUSTED");

  const allowed = new Set(categories.map((category) => category.slug));
  for (const slug of allowed) {
    if (!hispanitasCategory(slug)) errors.push(`HISPANITAS_UNMAPPED_CATEGORY:${slug}`);
  }
  let officialUrls: string[] = [];
  if (!blocked && paginationTermination !== "not-terminated") {
    const sitemap = await fetchSource(HISPANITAS_SITEMAP_URL);
    if (!sitemap.skipped && !accessStopped) {
      officialUrls = sitemap.ok ? parseHispanitasSitemap(sitemap.text, allowed) : [];
      if (!sitemap.ok) errors.push(`HISPANITAS_SITEMAP:${sitemap.status}`);
      if (displayedTotal != null && officialUrls.length !== displayedTotal) {
        errors.push(`HISPANITAS_SITEMAP_TOTAL_MISMATCH:${officialUrls.length}/${displayedTotal}`);
      }
    }
  }
  const official = new Set(officialUrls);
  for (const card of listingCards) {
    if (officialUrls.length === 0) break;
    if (!official.has(card.url)) errors.push(`HISPANITAS_LISTING_NOT_IN_SITEMAP:${card.url}`);
    if (!allowed.has(card.slug)) errors.push(`HISPANITAS_LISTING_CATEGORY:${card.url}`);
  }
  const listingUrls = new Set(listingCards.map((card) => card.url));
  const omittedFromListing = officialUrls.filter((url) => !listingUrls.has(url));
  const labels = new Map(categories.map((category) => [category.slug, category.label]));
  const fatal = blocked || errors.some((error) =>
    error.startsWith("HISPANITAS_TOTAL") || error.startsWith("HISPANITAS_SITEMAP") || error.startsWith("HISPANITAS_PAGINATION") || error.startsWith("HISPANITAS_UNMAPPED") || error.startsWith("HISPANITAS_REPEATED") || error.startsWith("HISPANITAS_HTTP") || error.startsWith("HISPANITAS_ACCESS") || error.startsWith("HISPANITAS_REQUEST") || error.startsWith("HISPANITAS_TIME"),
  );

  const parsedProducts = fatal
    ? []
    : await mapPool(officialUrls, options.concurrency ?? 4, async (url) => {
        const response = await fetchSource(url);
        if (response.skipped || accessStopped || budgetStopped) return { product: null, error: null };
        if (!response.ok || response.url.split("?")[0] !== url) {
          return { product: null, error: `HISPANITAS_HTTP:${response.status}:${url}` };
        }
        const slug = new URL(url).pathname.split("/")[4] ?? "";
        return parseHispanitasProductPage(response.text, url, discoveredAt, labels.get(slug) ?? slug);
      });
  for (const parsed of parsedProducts) {
    if (parsed.error) errors.push(parsed.error);
  }
  const products = parsedProducts
    .map((parsed) => parsed.product)
    .filter((product): product is PilotProduct => Boolean(product))
    .sort((a, b) => a.productUrl.localeCompare(b.productUrl));

  if (!accessStopped && !budgetStopped && errors.length === 0 && products.length === officialUrls.length && officialUrls.length > 0) {
    const recheck = await fetchSource(HISPANITAS_LISTING_URL);
    if (!recheck.skipped && !accessStopped) {
      const again = parseHispanitasListing(recheck.text);
      const orderedIds = again.cards.map((card) => card.itemId);
      firstPageConfirmed = again.displayedTotal === displayedTotal && orderedIds.join("\n") === orderedFirstPageIds.join("\n");
      if (!firstPageConfirmed) errors.push("HISPANITAS_FIRST_PAGE_CHANGED");
    }
  }

  return {
    products,
    discoveredLinks: new Set(officialUrls),
    errors,
    method: "custom-adapter",
    pagesTraversed,
    rawProductUrlsDiscovered: officialUrls.length,
    duplicateCount: listingCards.length - listingUrls.size,
    paginationExhausted: paginationTermination !== "not-terminated" && !blocked && !errors.some((error) => error.startsWith("HISPANITAS_REPEATED") || error.startsWith("HISPANITAS_FIRST_PAGE")),
    sourceReportedProductCount: displayedTotal,
    hitCollectionCrawlCap: paginationTermination === "not-terminated" && !blocked,
    collectionsCrawled: [new URL(HISPANITAS_LISTING_URL).pathname],
    listingIdentities: listingUrls.size,
    omittedFromListing,
    officialCategories: categories,
    paginationTermination,
    xHasMoreObserved,
    pages,
    accessStopped,
    requests,
    firstPageConfirmed,
    orderedFirstPageIds,
  };
}
