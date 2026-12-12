import { looksLikeBotChallenge } from "../onboarding/platforms";
import { defaultOnboardingHttp, type OnboardingHttp, type OnboardingHttpResult } from "../onboarding/http";
import type { ProbeResult } from "../onboarding/types";
import type { CollectionAttemptResult } from "./collectWithFallback";
import type { FootwearCategory, PilotProduct, PilotSourceConfig } from "./types";

/**
 * Official Vagabond women's footwear for one locale.
 * US and TR publish different totals, so this scope is only
 * https://www.vagabond.com/us/women/footwear/. The first import is a baseline:
 * merchandising labels such as "New in" are not verified New Arrivals.
 */
export const VAGABOND_SLUG = "vagabond-shoemakers";
export const VAGABOND_CATALOG_BRAND = "VAGABOND SHOEMAKERS";
export const VAGABOND_ORIGIN = "https://www.vagabond.com";
export const VAGABOND_LOCALE = "us";
export const VAGABOND_WOMENS_FOOTWEAR_PATH = "/us/women/footwear/";
export const VAGABOND_PRODUCT_CAP = 400;
export const VAGABOND_CRAWL_DELAY_MS = 10_000;

const COLLECTION_URL = `${VAGABOND_ORIGIN}${VAGABOND_WOMENS_FOOTWEAR_PATH}`;
const COLLECTION_LABEL = "Women's Footwear";
const GALLERY_WIDTH = 2048;
const SKU = /^(\d{4})-(\d{3})-(\d{2})$/;

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ",
};

export function vagabondOfficialScope(slug: string): { officialUrl: string; path: string } | null {
  if (slug !== VAGABOND_SLUG) return null;
  return { officialUrl: VAGABOND_ORIGIN, path: VAGABOND_WOMENS_FOOTWEAR_PATH };
}

function decode(value: string): string {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|quot|apos|lt|gt|nbsp);/gi, (entity, name: string) => {
    if (!name.startsWith("#")) return ENTITIES[name.toLowerCase()] ?? entity;
    const code = /^#x/i.test(name) ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  }).trim();
}

function attrs(tag: string, name: string): string[] {
  const pattern = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|([^\\s>]+))`, "gi");
  return [...tag.matchAll(pattern)].map((match) => decode(match[1] ?? match[2] ?? "")).filter(Boolean);
}

function attr(tag: string, name: string): string {
  return attrs(tag, name)[0] ?? "";
}

function same(values: readonly string[]): string {
  return values.length > 0 && values.every((value) => value === values[0]) ? values[0]! : "";
}

function tokens(value: string): Set<string> {
  return new Set(value.split(";").map((token) => token.trim()).filter(Boolean));
}

export function vagabondFootwearCategory(model1: string, model2: string, model3: string): {
  category: FootwearCategory;
  label: string;
} {
  const traits = tokens(`${model2};${model3}`);
  if (traits.has("MARY_JANES") || traits.has("T-BARS")) return { category: "MARY_JANE", label: "Mary Janes" };
  if (model1 === "BOOTS") {
    return traits.has("ANKLE_BOOTS")
      ? { category: "ANKLE_BOOT", label: "Ankle Boots" }
      : { category: "BOOT", label: "Boots" };
  }
  if (model1 === "TALL_BOOTS") return { category: "BOOT", label: "Boots" };
  if (model1 === "LOAFERS") return { category: "LOAFER", label: "Loafers" };
  if (model1 === "BALLET_FLATS") return { category: "BALLERINA", label: "Ballet Flats" };
  if (model1 === "SNEAKERS") return { category: "SNEAKER", label: "Sneakers" };
  if (model1 === "PUMPS") {
    return traits.has("SLINGBACK")
      ? { category: "SLINGBACK", label: "Slingback" }
      : { category: "PUMP", label: "Pumps" };
  }
  if (model1 === "SANDALS" || model1 === "HEELED_SANDALS") {
    return traits.has("THONGS")
      ? { category: "THONG", label: "Thong" }
      : { category: "SANDAL", label: "Sandals" };
  }
  if (model1 === "MULES") return { category: "MULE", label: "Mules" };
  if (model1 === "SHOES") return { category: "OTHER_FOOTWEAR", label: "Shoes" };
  throw new Error(`VAGABOND_UNPROVEN_FOOTWEAR:${model1 || "missing"}`);
}

function publishedImage(text: string, id: string, position: string): string | null {
  const matches = [...text.matchAll(new RegExp(
    `https://cdn\\.vagabond\\.com/thumbnails/${GALLERY_WIDTH}/auto/resize/productimages/${position}/list/${id}\\.jpg(?:\\?v=\\d+)?(?=\\s+${GALLERY_WIDTH}w\\b)`,
    "g",
  ))].map((match) => match[0]);
  const unique = [...new Set(matches)];
  return unique.length === 1 ? unique[0]! : null;
}

function assertReadable(response: OnboardingHttpResult, url: string): string {
  if (response.status === 401 || response.status === 403 || response.status === 429) {
    throw new Error(`VAGABOND_ACCESS_DENIED:${response.status}`);
  }
  if (response.status === 0) {
    throw new Error(/timeout|timed out|aborted/i.test(response.error ?? "") ? "VAGABOND_TIMEOUT" : "VAGABOND_HTTP:0");
  }
  const head = response.text.slice(0, 5000).toLowerCase();
  const challenge = looksLikeBotChallenge(head, 200) && response.status === 200;
  const catalog = /rel=["']canonical["']|data-count=|productimagelightbox/.test(head);
  if (challenge && !catalog) throw new Error("VAGABOND_ACCESS_DENIED:challenge");
  if (!response.ok) throw new Error(`VAGABOND_HTTP:${response.status}`);
  if (response.url !== url) throw new Error("VAGABOND_REDIRECT");
  return response.text;
}

interface ListingPage {
  reported: number;
  ids: string[];
  products: PilotProduct[];
}

function parseListing(html: string, brand: string, now: string): ListingPage {
  const canonical = html.match(/<link\b[^>]*rel=["']canonical["'][^>]*>/i)?.[0] ?? "";
  if (attr(canonical, "href") !== COLLECTION_URL) throw new Error("VAGABOND_SCOPE_MISMATCH");
  if (/<link\b[^>]*rel=["'][^"']*\bnext\b/i.test(html)) throw new Error("VAGABOND_UNEXPECTED_PAGINATION");
  const counts = [...html.matchAll(/<span\b[^>]*\bdata-count\s*=\s*"(\d+)"[^>]*>\s*(\d+)\s*<\/span>/gi)];
  if (counts.length !== 1 || counts[0]![1] !== counts[0]![2]) throw new Error("VAGABOND_COUNT_MISSING");
  const reported = Number(counts[0]![1]);
  if (!Number.isSafeInteger(reported) || reported < 1) throw new Error("VAGABOND_COUNT_MISSING");
  if (reported > VAGABOND_PRODUCT_CAP) throw new Error(`VAGABOND_PAGE_CAP:${reported}`);

  const articles = [...html.matchAll(/<article\b([^>]*)>([\s\S]*?)<\/article>/gi)];
  if (articles.length !== reported) throw new Error(`VAGABOND_COUNT_MISMATCH:${articles.length}/${reported}`);
  const products: PilotProduct[] = [];
  const ids: string[] = [];
  for (const [, open, body] of articles) {
    if (!open || body === undefined || attr(open, "data-component") !== "ProductListPageV3") {
      throw new Error("VAGABOND_LISTING_STRUCTURE");
    }
    const id = same(attrs(open, "data-id"));
    const sku = same(attrs(open, "data-sku"));
    const path = attr(open, "data-url");
    const officialName = attr(open, "data-name").replace(/\s+/g, " ");
    const model = SKU.exec(id);
    if (!model || id !== sku || !officialName || attr(open, "data-gender") !== "Woman" ||
        attr(open, "data-category") !== VAGABOND_WOMENS_FOOTWEAR_PATH || attr(open, "data-list") !== "Footwear" ||
        !new RegExp(`^/us/[a-z0-9]+(?:-[a-z0-9]+)*-${id}/$`).test(path)) {
      throw new Error(`VAGABOND_CARD_IDENTITY:${id || "missing"}`);
    }
    const link = body.match(new RegExp(`<a\\b(?=[^>]*\\bjsProductLink\\b)[^>]*href="${path}"[^>]*>([\\s\\S]*?)</a>`, "i"));
    const displayName = decode(link?.[1]?.replace(/<[^>]*>/g, " ") ?? "").replace(/\s+/g, " ").trim();
    if (displayName.toLowerCase() !== officialName.toLowerCase()) throw new Error(`VAGABOND_CARD_IDENTITY:${id}`);
    const colour = attr(open, "data-colour-description");
    const comma = colour.indexOf(",");
    const color = (comma >= 0 ? colour.slice(0, comma) : colour).trim();
    const material = comma >= 0 ? colour.slice(comma + 1).trim() : null;
    if (!color) throw new Error(`VAGABOND_CARD_IDENTITY:${id}`);
    const listed = publishedImage(body, id, "pos1");
    if (!listed) throw new Error(`VAGABOND_LISTING_IMAGE:${id}`);
    const classified = vagabondFootwearCategory(attr(open, "data-Model1"), attr(open, "data-Model2"), attr(open, "data-Model3"));
    const productUrl = `${VAGABOND_ORIGIN}${path}`;
    const productName = `${displayName} - ${color}`;
    ids.push(id);
    products.push({
      source: VAGABOND_SLUG,
      sourceModelCode: model[1],
      sourceProductType: classified.label,
      sourceProductTags: ["Woman", "Footwear"],
      brand,
      productName,
      productUrl,
      imageUrl: listed,
      images: [listed],
      category: classified.category,
      color,
      material,
      toeShape: null,
      heelType: null,
      heelHeight: null,
      details: null,
      discoveredAt: now,
      collectionPath: VAGABOND_WOMENS_FOOTWEAR_PATH,
      collectionLabel: COLLECTION_LABEL,
      sourceCategoryId: classified.label.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      sourceCategoryName: classified.label,
      isNewArrivalsCollection: false,
      hasNewBadge: false,
      variants: [{ title: productName, color, sku: id, imageUrl: listed, images: [listed] }],
    });
  }
  if (new Set(ids).size !== ids.length) throw new Error(`VAGABOND_DUPLICATE_PRODUCT:${ids.find((id, index) => ids.indexOf(id) !== index)}`);
  return { reported, ids, products };
}

function exactGallery(html: string, product: PilotProduct): string[] {
  const id = product.variants[0]?.sku ?? "";
  const canonical = html.match(/<link\b[^>]*rel=["']canonical["'][^>]*>/i)?.[0] ?? "";
  const ld = html.match(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i)?.[1] ?? "";
  const sku = ld.match(/"sku"\s*:\s*"([^"]+)"/)?.[1] ?? "";
  if (attr(canonical, "href") !== product.productUrl || sku !== id) throw new Error(`VAGABOND_PRODUCT_IDENTITY:${id}`);
  const buttons = [...html.matchAll(/<button\b([^>]*\bdata-lightbox\s*=\s*"productImageLightbox"[^>]*)>([\s\S]*?)<\/button>/gi)];
  if (!buttons.length) throw new Error(`VAGABOND_GALLERY_MISSING:${id}`);
  const images: string[] = [];
  const positions = new Set<string>();
  for (const [, open, inner] of buttons) {
    const position = attr(open ?? "", "data-pos");
    if (!/^pos\d+$/.test(position) || positions.has(position)) throw new Error(`VAGABOND_GALLERY_ORDER:${id}`);
    positions.add(position);
    const image = (inner ?? "").match(/<img\b[^>]*>/i)?.[0] ?? "";
    const published = publishedImage(`${attr(image, "srcset")} ${attr(image, "data-srcset")}`, id, position);
    if (!published) throw new Error(`VAGABOND_GALLERY_IMAGE:${id}:${position}`);
    images.push(published);
  }
  return images;
}

async function fetchOfficial(url: string, http: OnboardingHttp, delayMs: number): Promise<string> {
  return assertReadable(await http.fetchText(url, { delayMs }), url);
}

export async function collectVagabond(
  config: PilotSourceConfig,
  http: OnboardingHttp = defaultOnboardingHttp,
): Promise<CollectionAttemptResult> {
  if (config.id !== VAGABOND_SLUG || new URL(config.baseUrl).origin !== VAGABOND_ORIGIN) {
    throw new Error("Unregistered Vagabond official source");
  }
  const now = new Date().toISOString();
  const products: PilotProduct[] = [];
  const errors: string[] = [];
  let pagesTraversed = 0;
  let reported: number | null = null;
  let hitCollectionCrawlCap = false;
  const discovered = new Set<string>();

  try {
    const firstHtml = await fetchOfficial(COLLECTION_URL, http, 0);
    pagesTraversed += 1;
    let listing: ListingPage;
    try {
      // The onboarding queue calls this brand "VAGABOND", while the active
      // catalog registry uses "VAGABOND SHOEMAKERS" for its brand shard.
      listing = parseListing(firstHtml, VAGABOND_CATALOG_BRAND, now);
    } catch (error) {
      hitCollectionCrawlCap = error instanceof Error && error.message.startsWith("VAGABOND_PAGE_CAP:");
      throw error;
    }
    reported = listing.reported;
    for (const product of listing.products) {
      const html = await fetchOfficial(product.productUrl, http, VAGABOND_CRAWL_DELAY_MS);
      pagesTraversed += 1;
      const images = exactGallery(html, product);
      const imageUrl = images[0] ?? null;
      products.push({
        ...product,
        imageUrl,
        images,
        variants: product.variants.map((variant) => ({ ...variant, imageUrl, images })),
      });
      discovered.add(product.productUrl);
    }
    const repeated = parseListing(await fetchOfficial(COLLECTION_URL, http, VAGABOND_CRAWL_DELAY_MS), VAGABOND_CATALOG_BRAND, now);
    pagesTraversed += 1;
    if (repeated.reported !== listing.reported || repeated.ids.join("\n") !== listing.ids.join("\n")) {
      throw new Error("VAGABOND_STOREFRONT_CHANGED");
    }
    if (discovered.size !== reported) throw new Error("VAGABOND_SOURCE_TOTAL_MISMATCH");
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }

  return {
    products,
    discoveredLinks: discovered,
    errors,
    method: "html-listing",
    pagesTraversed,
    duplicateCount: 0,
    rawProductUrlsDiscovered: discovered.size,
    paginationExhausted: errors.length === 0,
    sourceReportedProductCount: errors.length ? null : reported,
    hitCollectionCrawlCap,
    collectionsCrawled: [VAGABOND_WOMENS_FOOTWEAR_PATH],
  };
}

export async function probeVagabond(http: OnboardingHttp = defaultOnboardingHttp): Promise<ProbeResult> {
  const base = {
    platform: "UNKNOWN" as const,
    strategy: "html-listing" as const,
    sourceUrl: VAGABOND_ORIGIN,
    locale: VAGABOND_LOCALE,
    notes: "US women's footwear only. TR is a different catalog and is not collected.",
  };
  try {
    const listing = parseListing(await fetchOfficial(COLLECTION_URL, http, 0), "VAGABOND", new Date().toISOString());
    return {
      ...base,
      status: "VALIDATING",
      products: listing.products.map((product) => ({
        productUrl: product.productUrl,
        productName: product.productName,
        imageUrl: product.imageUrl,
        images: product.images ?? [],
        color: product.color,
        sku: product.variants[0]?.sku ?? null,
        sourceCategoryName: product.sourceCategoryName ?? null,
      })),
      blocker: null,
      collectionPaths: [VAGABOND_WOMENS_FOOTWEAR_PATH],
      footwearPaths: [VAGABOND_WOMENS_FOOTWEAR_PATH],
    };
  } catch (error) {
    return {
      ...base,
      status: "PRIORITY_BLOCKED",
      collectionPaths: [],
      footwearPaths: [],
      products: [],
      blocker: error instanceof Error ? error.message : String(error),
    };
  }
}
