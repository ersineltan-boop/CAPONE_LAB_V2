/** Official Gianvito Rossi women's shoes adapter.
 * Scope is the Malta English storefront category WOMAN_SHOES, not the mixed
 * woman page. Half sizes stay sizes. Heel-height text and heel filters do not.
 * A named silhouette stays specific. Women's footwear with no single silhouette
 * is OTHER_FOOTWEAR, which the shared taxonomy leaves UNCLASSIFIED.
 * A run that cannot prove every row closes publication and keeps last-good.
 */
import { looksLikeBotChallenge } from "../onboarding/platforms";
import { defaultOnboardingHttp, type OnboardingHttp, type OnboardingHttpResult } from "../onboarding/http";
import type { ProbeResult } from "../onboarding/types";
import type { CollectionAttemptResult } from "./collectWithFallback";
import type { FootwearCategory, PilotProduct } from "./types";

export const GIANVITO_ROSSI_SLUG = "gianvito-rossi";
export const GIANVITO_ROSSI_BRAND = "GIANVITO ROSSI";
export const GIANVITO_ROSSI_ORIGIN = "https://www.gianvitorossi.com";
export const GIANVITO_ROSSI_SHOES_PATH = "/mt_en/woman/shoes/";
export const GIANVITO_ROSSI_SHOES_URL = `${GIANVITO_ROSSI_ORIGIN}${GIANVITO_ROSSI_SHOES_PATH}`;
export const GIANVITO_ROSSI_CATEGORY_ID = "WOMAN_SHOES";
export const GIANVITO_ROSSI_PAGE_SIZE = 24;
export const GIANVITO_ROSSI_PAGE_CAP = 40;
export const GIANVITO_ROSSI_PRODUCT_CAP = 800;

const SHOE_SIZE = /^(?:3[3-9]|4[0-3])(?:\.5)?$/;
const ONE_SIZE = /^one size$/i;
const HEEL_FILTER = /^(?:high|mid|low)\s+heel$|^flat$/i;
const PATH_CATEGORY: Record<string, FootwearCategory> = {
  boots: "BOOT",
  booties: "ANKLE_BOOT",
  pumps: "PUMP",
  slingback: "SLINGBACK",
  sneakers: "SNEAKER",
  ballerinas: "BALLERINA",
};

const SILHOUETTE_NOUNS: ReadonlyArray<{ category: FootwearCategory; pattern: RegExp }> = [
  { category: "THONG", pattern: /\bthongs?\b/i },
  { category: "ANKLE_BOOT", pattern: /\bbooties?\b|\bankle boots?\b/i },
  { category: "SLINGBACK", pattern: /\bslingbacks?\b|\bslings?\b/i },
  { category: "MULE", pattern: /\bmules?\b|\bclogs?\b/i },
  { category: "LOAFER", pattern: /\bloafers?\b|\bmoccasins?\b/i },
  { category: "BALLERINA", pattern: /\bballerinas?\b|\bballet flats?\b/i },
  { category: "PUMP", pattern: /\bpumps?\b/i },
  { category: "SANDAL", pattern: /\bsandals?\b|\bslides?\b/i },
  { category: "BOOT", pattern: /\bboots?\b/i },
  { category: "SNEAKER", pattern: /\bsneakers?\b/i },
  { category: "WEDGE", pattern: /\bwedges?\b/i },
];

export interface GianvitoRossiExclusion {
  productId: string;
  url: string;
  reason: string;
}

export interface GianvitoRossiUnproven {
  productId: string;
  name: string;
  reason: string;
}

export interface GianvitoRossiCollectResult extends CollectionAttemptResult {
  categoryTotal: number | null;
  exclusions: GianvitoRossiExclusion[];
  unproven: GianvitoRossiUnproven[];
  provenBeforeClose: number;
  listingCompleted: boolean;
}

interface ListingTile {
  productId: string;
  name: string;
  modelCode: string;
  colorCode: string;
  categoryId: string;
  path: string;
  url: string;
}

interface VariationRecord {
  productId: string;
  name: string;
  url: string;
  modelCode: string | null;
  colorCode: string | null;
  colorName: string | null;
  sizes: Array<{ size: string; displaySize: string; selectable: boolean | null }>;
  images: string[];
  shortDescription: string;
  composition: string | null;
  heelHeight: string | null;
  heelType: string | null;
  badges: unknown;
  sizeChartId: string | null;
  gtmCategory: string | null;
  gtmModel: string | null;
}

function decodeHtml(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function sameOfficialOrigin(url: string): boolean {
  try {
    return new URL(url).origin === GIANVITO_ROSSI_ORIGIN;
  } catch {
    return false;
  }
}

function absoluteUrl(value: string): string {
  const url = new URL(value, GIANVITO_ROSSI_ORIGIN);
  url.hash = "";
  return url.toString();
}

export function gianvitoRossiAccessStopped(status: number, text: string): boolean {
  // Status 0 is transport failure. 401/403/429 and challenge pages are access stops.
  if (status === 0) return false;
  return looksLikeBotChallenge(text.slice(0, 5_000), status);
}

function assertReadable(response: OnboardingHttpResult, context: string): string {
  if (response.status === 0) {
    throw new Error(/timeout|timed out|aborted/i.test(response.error ?? "")
      ? `GIANVITO_ROSSI_TIMEOUT:${context}`
      : `GIANVITO_ROSSI_HTTP:0:${context}`);
  }
  if (gianvitoRossiAccessStopped(response.status, response.text)) {
    const code = response.status === 401 || response.status === 403 || response.status === 429
      ? String(response.status)
      : "challenge";
    throw new Error(`GIANVITO_ROSSI_ACCESS_DENIED:${code}`);
  }
  if (!response.ok && response.status !== 204) throw new Error(`GIANVITO_ROSSI_HTTP:${context}:${response.status}`);
  if (!sameOfficialOrigin(response.url)) throw new Error(`GIANVITO_ROSSI_REDIRECT:${context}`);
  return response.text;
}

export function parseGianvitoRossiTotal(html: string): number | null {
  const totals = [
    ...html.matchAll(/(\d+)\s+products found/gi),
    ...html.matchAll(/viewed\s+\d+\s+of\s+(\d+)/gi),
  ].map((match) => Number(match[1]));
  const unique = [...new Set(totals.filter((value) => Number.isSafeInteger(value) && value > 0))];
  if (unique.length !== 1) return null;
  return unique[0] ?? null;
}

function viewedCount(html: string): number | null {
  const values = [...html.matchAll(/viewed\s+(\d+)\s+of\s+\d+/gi)].map((match) => Number(match[1]));
  const unique = [...new Set(values)];
  return unique.length === 1 ? unique[0] ?? null : null;
}

export function gianvitoRossiAjaxTemplate(html: string): string {
  const candidates = [...html.matchAll(/data-show-ajax-url="([^"]+)"/gi)].map((match) => decodeHtml(match[1] ?? ""));
  const official = candidates.find((value) => /[?&]cgid=WOMAN_SHOES(?:&|$)/.test(value));
  if (!official) throw new Error("GIANVITO_ROSSI_LISTING_URL_MISSING");
  const url = new URL(official, GIANVITO_ROSSI_ORIGIN);
  if (url.origin !== GIANVITO_ROSSI_ORIGIN) throw new Error("GIANVITO_ROSSI_REDIRECT:listing");
  if (url.searchParams.get("cgid") !== GIANVITO_ROSSI_CATEGORY_ID) throw new Error("GIANVITO_ROSSI_SCOPE_MISMATCH");
  return url.toString();
}

export function gianvitoRossiPageUrl(template: string, start: number): string {
  const url = new URL(template);
  url.searchParams.set("sz", String(GIANVITO_ROSSI_PAGE_SIZE));
  url.searchParams.set("start", String(start));
  url.searchParams.delete("history");
  if (url.origin !== GIANVITO_ROSSI_ORIGIN || url.searchParams.get("cgid") !== GIANVITO_ROSSI_CATEGORY_ID) {
    throw new Error("GIANVITO_ROSSI_SCOPE_MISMATCH");
  }
  return url.toString();
}

function shoesScope(html: string): void {
  const category = html.match(/data-category="([^"]+)"/i)?.[1] ?? "";
  const query = html.match(/data-querystring="([^"]+)"/i)?.[1] ?? "";
  if (category !== GIANVITO_ROSSI_CATEGORY_ID || !/(?:^|&)cgid=WOMAN_SHOES(?:&|$)/.test(decodeHtml(query))) {
    throw new Error("GIANVITO_ROSSI_SCOPE_MISMATCH");
  }
}

export function parseGianvitoRossiTiles(html: string): ListingTile[] {
  const sections = html.split(/<section\b/i).slice(1).filter((section) => /class="[^"]*\bb-product_tile\b/.test(section));
  const tiles: ListingTile[] = [];
  for (const section of sections) {
    const productId = section.match(/data-pid="([^"]+)"/i)?.[1]?.trim() ?? "";
    const href = section.match(/href="(\/[^"]+\.html)"/i)?.[1] ?? "";
    const analyticsRaw = section.match(/data-analytics="([^"]+)"/i)?.[1];
    if (!productId || !href || !analyticsRaw) throw new Error(`GIANVITO_ROSSI_LISTING_IDENTITY:${productId || "missing"}`);
    let analytics: { id?: string; name?: string; category?: string; variant?: string };
    try {
      analytics = JSON.parse(decodeHtml(analyticsRaw)) as typeof analytics;
    } catch {
      throw new Error(`GIANVITO_ROSSI_LISTING_IDENTITY:${productId}`);
    }
    const modelCode = analytics.id?.trim() ?? "";
    const colorCode = analytics.variant?.trim() ?? "";
    const name = (analytics.name ?? section.match(/data-product-name="([^"]+)"/i)?.[1] ?? "").trim();
    if (!modelCode || !colorCode || !name || !productId.startsWith(`${modelCode}.`) || !productId.endsWith(`.${colorCode}`)) {
      throw new Error(`GIANVITO_ROSSI_LISTING_IDENTITY:${productId}`);
    }
    const url = absoluteUrl(href);
    if (!sameOfficialOrigin(url)) throw new Error(`GIANVITO_ROSSI_REDIRECT:${productId}`);
    tiles.push({
      productId,
      name: decodeHtml(name),
      modelCode,
      colorCode,
      categoryId: analytics.category?.trim() || "",
      path: new URL(url).pathname,
      url,
    });
  }
  return tiles;
}

function stripTags(value: string): string {
  return decodeHtml(value).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function compositionOf(text: string): string | null {
  return text.match(/Composition:\s*(.+?)(?:\s+Heel Height:|\s+Model Code:|$)/i)?.[1]?.trim() || null;
}

function heelHeightOf(text: string): string | null {
  return text.match(/Heel Height:\s*(.+?)(?:\s+Model Code:|$)/i)?.[1]?.trim() || null;
}

function modelCodeOf(text: string): string | null {
  return text.match(/Model Code:\s*([A-Z0-9]+(?:\.[A-Z0-9]+)*)/i)?.[1]?.toUpperCase() ?? null;
}

function heelTypeOf(text: string): string | null {
  const hits = [
    ["stiletto", /\bstiletto\b/i],
    ["chunky", /\bchunky\b/i],
    ["block", /\bblock heel\b/i],
    ["wedge", /\bwedge\b/i],
    ["kitten", /\bkitten\b/i],
  ].filter(([, pattern]) => (pattern as RegExp).test(text)).map(([label]) => label as string);
  return hits.length === 1 ? hits[0]! : null;
}

function explicitNewBadge(badges: unknown): boolean {
  if (!Array.isArray(badges) || badges.length === 0) return false;
  const labels = badges.flatMap((badge) => {
    if (typeof badge === "string") return [badge];
    if (badge && typeof badge === "object") {
      const record = badge as Record<string, unknown>;
      return [record.displayValue, record.label, record.name, record.value].filter((value): value is string => typeof value === "string");
    }
    return [];
  });
  return labels.some((label) => /\bnew\b|\bnew arrival\b/i.test(label));
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export function parseGianvitoRossiVariation(payload: unknown, expectedId: string): VariationRecord {
  const product = asRecord(asRecord(payload)?.product);
  if (!product) throw new Error(`GIANVITO_ROSSI_VARIATION_INVALID:${expectedId}`);
  const productId = typeof product.id === "string" ? product.id.trim() : "";
  const name = typeof product.productName === "string" ? product.productName.trim() : "";
  const link = typeof product.link === "string" ? product.link.trim() : typeof product.selectedProductUrl === "string" ? product.selectedProductUrl.trim() : "";
  if (!productId || !name || !link) throw new Error(`GIANVITO_ROSSI_VARIATION_IDENTITY:${expectedId}`);
  if (productId !== expectedId && !productId.startsWith(`${expectedId}_`)) {
    throw new Error(`GIANVITO_ROSSI_VARIATION_IDENTITY:${expectedId}`);
  }
  const url = absoluteUrl(link);
  if (!sameOfficialOrigin(url)) throw new Error(`GIANVITO_ROSSI_REDIRECT:${expectedId}`);
  const attributes = Array.isArray(product.variationAttributes) ? product.variationAttributes : [];
  const attribute = (id: string) => attributes.map(asRecord).find((item) => item?.id === id || item?.attributeId === id);
  const colorValues = Array.isArray(attribute("color")?.values) ? attribute("color")!.values as unknown[] : [];
  const selected = colorValues.map(asRecord).find((value) => value?.selected === true);
  const colorCode = typeof selected?.value === "string" ? selected.value.trim() : null;
  const colorName = typeof selected?.displayValue === "string" ? selected.displayValue.trim() : null;
  const sizeValues = Array.isArray(attribute("size")?.values) ? attribute("size")!.values as unknown[] : [];
  const sizes = sizeValues.flatMap((value) => {
    const record = asRecord(value);
    const size = typeof record?.displayValue === "string" ? record.displayValue.trim() : typeof record?.value === "string" ? record.value.trim() : "";
    if (!size) return [];
    return [{ size, displaySize: size, selectable: typeof record?.selectable === "boolean" ? record.selectable : null }];
  });
  const large = asRecord(product.images)?.large;
  const images = [...new Set((Array.isArray(large) ? large : []).flatMap((image) => {
    const imageUrl = asRecord(image)?.url;
    return typeof imageUrl === "string" && imageUrl.trim() ? [imageUrl.trim()] : [];
  }))];
  const description = stripTags(typeof product.longDescription === "string" ? product.longDescription : "");
  const shortDescription = stripTags(typeof product.shortDescription === "string" ? product.shortDescription : "");
  const gtm = asRecord(product.gtmInfo);
  return {
    productId,
    name,
    url,
    modelCode: modelCodeOf(description),
    colorCode,
    colorName,
    sizes,
    images,
    shortDescription,
    composition: compositionOf(description),
    heelHeight: heelHeightOf(description),
    heelType: heelTypeOf(`${shortDescription} ${description}`),
    badges: product.badges,
    sizeChartId: typeof product.sizeChartId === "string" ? product.sizeChartId : null,
    gtmCategory: typeof gtm?.category === "string" ? gtm.category : null,
    gtmModel: typeof gtm?.id === "string" ? gtm.id.toUpperCase() : null,
  };
}

function silhouetteHits(text: string): FootwearCategory[] {
  const withoutBootie = text.replace(/\bbooties?\b/gi, " ");
  return SILHOUETTE_NOUNS.flatMap(({ category, pattern }) => {
    const haystack = category === "BOOT" ? withoutBootie : text;
    return pattern.test(haystack) ? [category] : [];
  });
}

function resolveMixed(hits: FootwearCategory[]): FootwearCategory | null {
  const unique = [...new Set(hits)];
  const rest = unique.filter((category) => {
    if (category === "WEDGE" && unique.some((item) => item !== "WEDGE")) return false;
    if (category === "SANDAL" && unique.includes("THONG")) return false;
    return true;
  });
  return rest.length === 1 ? rest[0]! : null;
}

export function gianvitoRossiSilhouette(input: {
  path: string;
  name: string;
  description: string;
  siblingText: string;
}): FootwearCategory | null {
  const segment = input.path.match(/\/woman\/shoes\/([^/]+)\//i)?.[1]?.toLowerCase() ?? "";
  const fromPath = PATH_CATEGORY[segment];
  if (fromPath) return fromPath;
  const own = resolveMixed(silhouetteHits(`${input.name} ${input.description}`));
  if (own) return own;
  return resolveMixed(silhouetteHits(input.siblingText));
}

function provenWomensShoe(input: { path: string; categoryId: string; sizeChartId: string | null }): boolean {
  return /\/woman\/shoes\//i.test(input.path)
    && /^WOMAN_SHOES(?:_|$)/.test(input.categoryId)
    && /^sizechart-women$/i.test(input.sizeChartId ?? "");
}

/** A single official noun wins. Conflicting or missing nouns stay unclassified. */
export function gianvitoRossiFootwearCategory(input: {
  path: string;
  name: string;
  description: string;
  siblingText: string;
  categoryId: string;
  sizeChartId: string | null;
}): FootwearCategory | null {
  return gianvitoRossiSilhouette(input) ?? (provenWomensShoe(input) ? "OTHER_FOOTWEAR" : null);
}

function outOfScopeReason(tile: ListingTile, variation: VariationRecord): string | null {
  const evidence = `${tile.path} ${tile.categoryId} ${variation.gtmCategory ?? ""} ${variation.sizeChartId ?? ""} ${variation.shortDescription}`;
  if (/\/bags\/|\bBAGS\b|bucket bag|\bhandbag\b/i.test(evidence)) return "Official bag outside women's shoes";
  if (/\/accessories\/|ACCESSORIES/i.test(evidence)) return "Official accessory outside women's shoes";
  if (/\/(?:jewelry|jewellery)\b|JEWEL/i.test(evidence)) return "Official jewellery outside women's shoes";
  if (/\/(?:home|lifestyle)\b|\bHOME\b/i.test(evidence)) return "Official home product outside women's shoes";
  if (/\/man(?:\/|$)|\bMEN\b|sizechart-men/i.test(evidence)) return "Official men's product outside women's shoes";
  if (/\/(?:kids?|children|girl|boy)(?:\/|$)|sizechart-(?:kids|children|girl|boy)/i.test(evidence)) {
    return "Official children's product outside women's shoes";
  }
  return null;
}

function productType(category: FootwearCategory): string {
  return category.replaceAll("_", " ");
}

function assertShoeSizes(productId: string, sizes: VariationRecord["sizes"]): void {
  if (sizes.length === 0) throw new Error(`GIANVITO_ROSSI_SIZE_IDENTITY:${productId}`);
  for (const size of sizes) {
    if (SHOE_SIZE.test(size.size) || ONE_SIZE.test(size.size)) continue;
    if (HEEL_FILTER.test(size.size) || /^\d+(?:\.\d+)?$/.test(size.size)) {
      throw new Error(`GIANVITO_ROSSI_HEEL_MISREAD_AS_SIZE:${productId}:${size.size}`);
    }
    throw new Error(`GIANVITO_ROSSI_SIZE_IDENTITY:${productId}:${size.size}`);
  }
}

function assertGallery(productId: string, images: string[]): string[] {
  if (images.length < 2) throw new Error(`GIANVITO_ROSSI_GALLERY_MISSING:${productId}`);
  const canonical: string[] = [];
  for (const image of images) {
    let url: URL;
    try {
      url = new URL(image);
    } catch {
      throw new Error(`GIANVITO_ROSSI_GALLERY_FOREIGN:${productId}`);
    }
    const file = decodeURIComponent(url.pathname.split("/").pop() ?? "");
    if (url.origin !== GIANVITO_ROSSI_ORIGIN || !file.startsWith(`${productId}_`)) {
      throw new Error(`GIANVITO_ROSSI_GALLERY_FOREIGN:${productId}`);
    }
    canonical.push(url.toString());
  }
  const frames = [...new Set(canonical.map((image) => image.split("?")[0] ?? image))];
  if (frames.length < 2 || frames.length !== canonical.length) throw new Error(`GIANVITO_ROSSI_GALLERY_MISSING:${productId}`);
  return canonical;
}

function mapAccepted(tile: ListingTile, variation: VariationRecord, category: FootwearCategory, now: string): PilotProduct {
  if (variation.modelCode !== tile.modelCode || variation.gtmModel !== tile.modelCode) {
    throw new Error(`GIANVITO_ROSSI_MODEL_IDENTITY:${tile.productId}`);
  }
  if (variation.colorCode !== tile.colorCode || !variation.colorName) {
    throw new Error(`GIANVITO_ROSSI_COLOR_IDENTITY:${tile.productId}`);
  }
  if (variation.url !== tile.url && new URL(variation.url).pathname !== tile.path) {
    throw new Error(`GIANVITO_ROSSI_URL_IDENTITY:${tile.productId}`);
  }
  assertShoeSizes(tile.productId, variation.sizes);
  const images = assertGallery(tile.productId, variation.images);
  return {
    source: GIANVITO_ROSSI_SLUG,
    sourceVerifiedAt: now,
    sourceModelCode: tile.modelCode,
    sourceSizes: variation.sizes.map((size) => ({ ...size, sku: null })),
    sourceProductType: productType(category),
    sourceProductTags: ["Woman", "Shoes", tile.categoryId].filter(Boolean),
    brand: GIANVITO_ROSSI_BRAND,
    productName: variation.name,
    productUrl: tile.url,
    imageUrl: images[0] ?? null,
    images,
    category,
    color: variation.colorName,
    material: variation.composition,
    toeShape: null,
    heelType: variation.heelType,
    heelHeight: variation.heelHeight,
    details: variation.shortDescription || null,
    discoveredAt: now,
    collectionPath: GIANVITO_ROSSI_SHOES_PATH,
    collectionLabel: "Women's Shoes",
    sourceCategoryId: GIANVITO_ROSSI_CATEGORY_ID,
    sourceCategoryName: tile.categoryId || null,
    sourceCategoryPath: tile.path.replace(/[^/]+$/, ""),
    sourceCategoryUrl: GIANVITO_ROSSI_SHOES_URL,
    isNewArrivalsCollection: false,
    hasNewBadge: explicitNewBadge(variation.badges),
    variants: variation.sizes.map((size) => ({
      title: `${variation.name} ${size.displaySize}`,
      color: variation.colorName,
      sku: null,
      imageUrl: images[0] ?? null,
      images,
    })),
  };
}

interface FetchState {
  stopFurther: boolean;
  haltError: Error | null;
}

function fetchState(): FetchState {
  return { stopFurther: false, haltError: null };
}

function stopWith(state: FetchState, error: Error): never {
  state.stopFurther = true;
  state.haltError ??= error;
  throw state.haltError;
}

async function fetchOfficial(
  http: OnboardingHttp,
  url: string,
  context: string,
  state: FetchState,
): Promise<OnboardingHttpResult> {
  if (state.stopFurther) throw state.haltError ?? new Error("GIANVITO_ROSSI_ACCESS_STOPPED");
  let response: OnboardingHttpResult | null = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (state.stopFurther) throw state.haltError ?? new Error("GIANVITO_ROSSI_ACCESS_STOPPED");
    response = await http.fetchText(url, {
      delayMs: attempt === 0 ? 0 : 500 * attempt,
      headers: { Accept: "text/html,application/json;q=0.9" },
    });
    // 401/403/429 and challenge pages are not retried. The repair queue owns the later window.
    if (gianvitoRossiAccessStopped(response.status, response.text)) {
      const code = response.status === 401 || response.status === 403 || response.status === 429
        ? String(response.status)
        : "challenge";
      stopWith(state, new Error(`GIANVITO_ROSSI_ACCESS_DENIED:${code}`));
    }
    if (response.status !== 0 && response.status !== 502 && response.status !== 503 && response.status !== 504) break;
  }
  const current = response!;
  if (current.status === 0) {
    const timeout = /timeout|timed out|aborted/i.test(current.error ?? "");
    stopWith(state, new Error(timeout ? `GIANVITO_ROSSI_TIMEOUT:${context}` : `GIANVITO_ROSSI_HTTP:0:${context}`));
  }
  try {
    assertReadable(current, context);
  } catch (error) {
    stopWith(state, error instanceof Error ? error : new Error(String(error)));
  }
  return current;
}

function closedResult(input: {
  errors: string[];
  pagesTraversed: number;
  categoryTotal: number | null;
  exclusions: GianvitoRossiExclusion[];
  unproven: GianvitoRossiUnproven[];
  provenBeforeClose: number;
  listingCompleted: boolean;
  hitCollectionCrawlCap?: boolean;
}): GianvitoRossiCollectResult {
  return {
    products: [],
    discoveredLinks: new Set(),
    errors: input.errors,
    method: "custom-adapter",
    pagesTraversed: input.pagesTraversed,
    rawProductUrlsDiscovered: 0,
    duplicateCount: 0,
    paginationExhausted: false,
    sourceReportedProductCount: null,
    hitCollectionCrawlCap: input.hitCollectionCrawlCap ?? false,
    collectionsCrawled: [GIANVITO_ROSSI_SHOES_PATH],
    excludedOutOfScopeCount: input.exclusions.length,
    categoryTotal: input.categoryTotal,
    exclusions: input.exclusions,
    unproven: input.unproven,
    provenBeforeClose: input.provenBeforeClose,
    listingCompleted: input.listingCompleted,
  };
}

export function gianvitoRossiRefreshDecision(result: Pick<GianvitoRossiCollectResult, "errors" | "paginationExhausted" | "sourceReportedProductCount" | "products">): "accept" | "retain-last-good" {
  if (
    result.errors.length > 0 ||
    result.paginationExhausted !== true ||
    result.sourceReportedProductCount == null ||
    result.products.length !== result.sourceReportedProductCount
  ) {
    return "retain-last-good";
  }
  return "accept";
}

async function mapPool<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<R>,
  stopped: () => boolean,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  let failure: unknown = null;
  async function run(): Promise<void> {
    while (!stopped() && failure === null && cursor < items.length) {
      const index = cursor;
      cursor += 1;
      try {
        results[index] = await worker(items[index]!);
      } catch (error) {
        failure ??= error;
        return;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()));
  if (failure) throw failure;
  return results;
}

export async function collectGianvitoRossi(
  http: OnboardingHttp = defaultOnboardingHttp,
): Promise<GianvitoRossiCollectResult> {
  const errors: string[] = [];
  const exclusions: GianvitoRossiExclusion[] = [];
  const unproven: GianvitoRossiUnproven[] = [];
  let pagesTraversed = 0;
  let categoryTotal: number | null = null;
  let listingCompleted = false;
  let provenBeforeClose = 0;
  let hitCollectionCrawlCap = false;
  const products: PilotProduct[] = [];
  const state = fetchState();

  try {
    const firstPage = await fetchOfficial(http, GIANVITO_ROSSI_SHOES_URL, "listing", state);
    pagesTraversed += 1;
    shoesScope(firstPage.text);
    categoryTotal = parseGianvitoRossiTotal(firstPage.text);
    if (categoryTotal == null) throw new Error("GIANVITO_ROSSI_SOURCE_TOTAL_MISSING");
    if (categoryTotal > GIANVITO_ROSSI_PRODUCT_CAP) {
      hitCollectionCrawlCap = true;
      throw new Error(`GIANVITO_ROSSI_PAGE_CAP:${categoryTotal}`);
    }
    const template = gianvitoRossiAjaxTemplate(firstPage.text);
    const tiles: ListingTile[] = [];
    let previousIds = "";
    let start = 0;
    for (let page = 0; page < GIANVITO_ROSSI_PAGE_CAP && tiles.length < categoryTotal; page += 1) {
      const response = await fetchOfficial(http, gianvitoRossiPageUrl(template, start), `page-${start}`, state);
      pagesTraversed += 1;
      const pageTotal = response.text ? parseGianvitoRossiTotal(response.text) : null;
      const pageTiles = response.text ? parseGianvitoRossiTiles(response.text) : [];
      if (pageTiles.length === 0) throw new Error(`GIANVITO_ROSSI_PAGE_EMPTY:${start}`);
      if (pageTotal !== categoryTotal) throw new Error("GIANVITO_ROSSI_STOREFRONT_CHANGED");
      const expected = Math.min(GIANVITO_ROSSI_PAGE_SIZE, categoryTotal - tiles.length);
      if (pageTiles.length !== expected) throw new Error(`GIANVITO_ROSSI_PAGE_COUNT:${start}:${pageTiles.length}/${expected}`);
      const ids = pageTiles.map((tile) => tile.productId).join("\n");
      if (ids === previousIds) throw new Error(`GIANVITO_ROSSI_REPEATED_PAGE:${start}`);
      previousIds = ids;
      if (viewedCount(response.text) !== tiles.length + pageTiles.length) throw new Error(`GIANVITO_ROSSI_PAGE_PROGRESS:${start}`);
      for (const tile of pageTiles) {
        if (tiles.some((seen) => seen.productId === tile.productId || seen.url === tile.url)) {
          throw new Error(`GIANVITO_ROSSI_DUPLICATE_IDENTITY:${tile.productId}`);
        }
        tiles.push(tile);
      }
      start += pageTiles.length;
    }
    if (tiles.length !== categoryTotal) {
      hitCollectionCrawlCap = tiles.length !== categoryTotal;
      throw new Error(`GIANVITO_ROSSI_PAGINATION_INCOMPLETE:${tiles.length}/${categoryTotal}`);
    }
    const terminal = await fetchOfficial(http, gianvitoRossiPageUrl(template, start), "terminal", state);
    pagesTraversed += 1;
    if (parseGianvitoRossiTiles(terminal.text).length !== 0) throw new Error("GIANVITO_ROSSI_PAGINATION_NOT_EXHAUSTED");
    listingCompleted = true;
    const firstIds = tiles.slice(0, Math.min(GIANVITO_ROSSI_PAGE_SIZE, tiles.length)).map((tile) => tile.productId).join("\n");

    const variations = await mapPool(tiles, 4, async (tile) => {
      try {
        const response = await fetchOfficial(
          http,
          `${GIANVITO_ROSSI_ORIGIN}/on/demandware.store/Sites-gianvitorossi-global-Site/en_MT/Product-Variation?pid=${encodeURIComponent(tile.productId)}&quantity=1`,
          tile.productId,
          state,
        );
        if (response.status !== 200) throw new Error(`GIANVITO_ROSSI_VARIATION_HTTP:${tile.productId}:${response.status}`);
        return parseGianvitoRossiVariation(JSON.parse(response.text) as unknown, tile.productId);
      } catch (error) {
        const wrapped = error instanceof Error ? error : new Error(String(error));
        state.stopFurther = true;
        state.haltError ??= wrapped;
        throw state.haltError;
      }
    }, () => state.stopFurther);
    pagesTraversed += variations.length;
    const byModel = new Map<string, VariationRecord[]>();
    for (const variation of variations) {
      const model = variation.modelCode ?? "";
      byModel.set(model, [...(byModel.get(model) ?? []), variation]);
    }
    const now = new Date().toISOString();
    for (let index = 0; index < tiles.length; index += 1) {
      const tile = tiles[index]!;
      const variation = variations[index]!;
      const excluded = outOfScopeReason(tile, variation);
      if (excluded && (variation.productId === tile.productId || variation.productId.startsWith(`${tile.productId}_`))) {
        exclusions.push({ productId: tile.productId, url: tile.url, reason: excluded });
        continue;
      }
      if (variation.productId !== tile.productId) throw new Error(`GIANVITO_ROSSI_VARIATION_IDENTITY:${tile.productId}`);
      const siblingText = (byModel.get(variation.modelCode ?? "") ?? [])
        .filter((item) => item.productId !== variation.productId)
        .map((item) => `${item.name} ${item.shortDescription}`)
        .join(" ");
      const category = gianvitoRossiFootwearCategory({
        path: tile.path,
        name: `${tile.name} ${variation.name}`,
        description: variation.shortDescription,
        siblingText,
        categoryId: tile.categoryId,
        sizeChartId: variation.sizeChartId,
      });
      if (!category) {
        unproven.push({
          productId: tile.productId,
          name: variation.name,
          reason: "Official text does not name one women's shoe silhouette",
        });
        continue;
      }
      try {
        products.push(mapAccepted(tile, variation, category, now));
      } catch (error) {
        errors.push(error instanceof Error ? error.message : String(error));
      }
    }
    provenBeforeClose = products.length;
    if (unproven.length > 0) {
      errors.push(...unproven.map((item) => `GIANVITO_ROSSI_UNPROVEN_TYPE:${item.productId}:${item.name}`));
    }
    if (errors.length === 0 && exclusions.length + unproven.length + products.length !== categoryTotal) {
      throw new Error(`GIANVITO_ROSSI_SOURCE_TOTAL_MISMATCH:${products.length}/${categoryTotal}`);
    }

    const repeatedPage = await fetchOfficial(http, GIANVITO_ROSSI_SHOES_URL, "listing-recheck", state);
    pagesTraversed += 1;
    shoesScope(repeatedPage.text);
    if (parseGianvitoRossiTotal(repeatedPage.text) !== categoryTotal) throw new Error("GIANVITO_ROSSI_STOREFRONT_CHANGED");
    const repeatedAjax = await fetchOfficial(http, gianvitoRossiPageUrl(gianvitoRossiAjaxTemplate(repeatedPage.text), 0), "page-recheck", state);
    pagesTraversed += 1;
    const repeatedIds = parseGianvitoRossiTiles(repeatedAjax.text).map((tile) => tile.productId).join("\n");
    if (repeatedIds !== firstIds || parseGianvitoRossiTotal(repeatedAjax.text) !== categoryTotal) {
      throw new Error("GIANVITO_ROSSI_STOREFRONT_CHANGED");
    }
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }

  if (errors.length > 0) {
    return closedResult({
      errors,
      pagesTraversed,
      categoryTotal,
      exclusions,
      unproven,
      provenBeforeClose,
      listingCompleted,
      hitCollectionCrawlCap,
    });
  }

  return {
    products,
    discoveredLinks: new Set(products.map((product) => product.productUrl)),
    errors,
    method: "custom-adapter",
    pagesTraversed,
    rawProductUrlsDiscovered: products.length,
    duplicateCount: 0,
    paginationExhausted: true,
    sourceReportedProductCount: products.length,
    hitCollectionCrawlCap: false,
    collectionsCrawled: [GIANVITO_ROSSI_SHOES_PATH],
    excludedOutOfScopeCount: exclusions.length,
    categoryTotal,
    exclusions,
    unproven,
    provenBeforeClose: products.length,
    listingCompleted: true,
  };
}

export async function probeGianvitoRossi(http: OnboardingHttp = defaultOnboardingHttp): Promise<ProbeResult> {
  const base = {
    platform: "SALESFORCE COMMERCE" as const,
    strategy: "salesforce-public" as const,
    sourceUrl: GIANVITO_ROSSI_ORIGIN,
    locale: "en-MT",
    notes: "Official WOMAN_SHOES category only. The mixed woman page is not the shoe total. First import is baseline, never bulk NEW.",
  };
  try {
    const state = fetchState();
    const page = await fetchOfficial(http, GIANVITO_ROSSI_SHOES_URL, "listing", state);
    shoesScope(page.text);
    const total = parseGianvitoRossiTotal(page.text);
    if (total == null) throw new Error("GIANVITO_ROSSI_SOURCE_TOTAL_MISSING");
    const ajax = await fetchOfficial(http, gianvitoRossiPageUrl(gianvitoRossiAjaxTemplate(page.text), 0), "probe", state);
    const tiles = parseGianvitoRossiTiles(ajax.text).slice(0, 2);
    if (!tiles.length) throw new Error("GIANVITO_ROSSI_EMPTY_FOOTWEAR_CATALOG");
    const samples = [];
    for (const tile of tiles) {
      const response = await fetchOfficial(
        http,
        `${GIANVITO_ROSSI_ORIGIN}/on/demandware.store/Sites-gianvitorossi-global-Site/en_MT/Product-Variation?pid=${encodeURIComponent(tile.productId)}&quantity=1`,
        tile.productId,
        state,
      );
      const variation = parseGianvitoRossiVariation(JSON.parse(response.text) as unknown, tile.productId);
      const category = gianvitoRossiFootwearCategory({
        path: tile.path,
        name: variation.name,
        description: variation.shortDescription,
        siblingText: "",
        categoryId: tile.categoryId,
        sizeChartId: variation.sizeChartId,
      });
      if (!category || outOfScopeReason(tile, variation)) throw new Error(`GIANVITO_ROSSI_UNPROVEN_TYPE:${tile.productId}`);
      const product = mapAccepted(tile, variation, category, new Date().toISOString());
      samples.push({
        productUrl: product.productUrl,
        productName: product.productName,
        imageUrl: product.imageUrl,
        images: product.images ?? [],
        color: product.color,
        sku: product.sourceModelCode ?? null,
        sourceCategoryName: product.sourceCategoryName ?? null,
      });
    }
    return {
      ...base,
      status: "VALIDATING",
      collectionPaths: [GIANVITO_ROSSI_SHOES_PATH],
      footwearPaths: [GIANVITO_ROSSI_SHOES_PATH],
      products: samples,
      blocker: null,
    };
  } catch (error) {
    return {
      ...base,
      status: "CUSTOM_ADAPTER_REQUIRED",
      collectionPaths: [],
      footwearPaths: [],
      products: [],
      blocker: error instanceof Error ? error.message : String(error),
    };
  }
}
