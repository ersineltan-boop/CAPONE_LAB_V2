import { normalizeProductImageUrls } from "../images/resolveImageQuality";
import { detectNewBadgeInText } from "../newArrivals/detectNewness";
import { defaultOnboardingHttp, type OnboardingHttp } from "../onboarding/http";
import type { ProbeResult } from "../onboarding/types";
import type { CollectionAttemptResult } from "./collectWithFallback";
import type { FootwearCategory, PilotProduct, PilotSourceConfig } from "./types";

export const BOBBIES_ORIGIN = "https://www.bobbies.com";
export const BOBBIES_WOMENS_SHOES_PATH = "/en/30011797-view-all";
const COLLECTION_URL = `${BOBBIES_ORIGIN}${BOBBIES_WOMENS_SHOES_PATH}`;
const COLLECTION_NAME = "Women's Shoes";
const PAGE_CAP = 60;
const CATEGORY: ReadonlyMap<string, FootwearCategory> = new Map([
  ["Loafers", "LOAFER"], ["Knee-High Boots", "BOOT"], ["Pumps", "PUMP"],
  ["Heeled Slingbacks", "SLINGBACK"], ["Flat Slingbacks", "SLINGBACK"],
  ["Heeled Ankle Boots", "ANKLE_BOOT"], ["Flat Ankle Boots", "ANKLE_BOOT"],
  ["Mary Janes", "MARY_JANE"], ["Slingback Mary Janes", "SLINGBACK"],
  ["Ballet Flats", "BALLERINA"], ["Heeled Ballerinas", "BALLERINA"],
  ["Boat Shoes", "OTHER_FOOTWEAR"], ["Derbies", "OTHER_FOOTWEAR"],
  ["Heeled Sandals", "SANDAL"], ["Flat Sandals", "SANDAL"],
  ["Sneakers", "SNEAKER"], ["Wedge Espadrilles", "WEDGE"],
]);

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ",
};

function decode(value: string): string {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|quot|apos|lt|gt|nbsp);/gi, (entity, name: string) => {
    if (!name.startsWith("#")) return ENTITIES[name.toLowerCase()] ?? entity;
    const code = /^#x/i.test(name) ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  }).trim();
}

function attr(tag: string, name: string): string {
  const value = tag.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(["'])([\\s\\S]*?)\\1`, "i"))?.[2];
  return value ? decode(value) : "";
}

function text(value: string): string {
  return decode(value.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ");
}

function pageUrl(page: number): string {
  return page === 1 ? COLLECTION_URL : `${COLLECTION_URL}?page=${page}`;
}

type Card = { id: string; url: string; product: PilotProduct | null };
type CatalogPage = { cards: Card[]; next: string | null; exclusiveEnd: number; pageSize: number };

function parseCard(openTag: string, markup: string, brand: string, now: string): Card {
  const id = attr(openTag, "data-id-product");
  const listing = markup.match(/<div\b[^>]*\bdata-gtm-item-id\s*=[^>]*>/i)?.[0] ?? "";
  const title = markup.match(/<h2\b[^>]*class=["'][^"']*\bproduct-title\b[^"']*["'][^>]*>([\s\S]*?)<\/h2>/i)?.[1] ?? "";
  const url = attr(title.match(/<a\b[^>]*>/i)?.[0] ?? "", "href");
  if (!/^\d+$/.test(id) || attr(openTag, "id") !== id || attr(listing, "data-gtm-item-id") !== id ||
      attr(listing, "data-gtm-item-item-list-id") !== "30011797" ||
      !new RegExp(`^https://www\\.bobbies\\.com/en/${id}-[a-z0-9-]+\\.html$`).test(url)) {
    throw new Error(`BOBBIES_CARD_IDENTITY:${id || "missing"}`);
  }

  const sourceType = attr(listing, "data-gtm-item-category");
  const gender = attr(listing, "data-gtm-item-category2");
  const kind = attr(listing, "data-gtm-item-category3");
  if (gender === "UNISEX" && kind === "Accessories" && ["Perfumes", "Candles"].includes(sourceType)) {
    return { id, url, product: null };
  }
  const category = CATEGORY.get(sourceType);
  if (gender !== "Woman" || kind !== "Shoe" || !category) {
    throw new Error(`BOBBIES_UNPROVEN_FOOTWEAR:${id}:${gender}:${kind}:${sourceType}`);
  }

  // The two thumbnails link to the same product identity as the card's title.
  const images = normalizeProductImageUrls([...markup.matchAll(/(<a\b[^>]*>)([\s\S]*?)<\/a>/gi)]
    .filter(([, anchor]) => attr(anchor!, "href") === url)
    .flatMap(([, , content]) => (content?.match(/<img\b[^>]*>/gi) ?? []).map(image => attr(image, "data-src") || attr(image, "src")))
    .filter(image => /^https:\/\/images\.bobbies\.com\/(?!CATEGORY\/)[^?#]+\.(?:jpe?g|png|webp)(?:\?[^#]*)?$/i.test(image)));
  const model = text(title.match(/<span\b[^>]*class=["'][^"']*\bproduct_modele\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/i)?.[1] ?? "");
  const color = attr(listing, "data-gtm-item-variant");
  if (!model || !color || !images.length) throw new Error(`BOBBIES_INCOMPLETE_PRODUCT:${id}`);
  // The family normalizer expects the official model before its category.
  const modelName = model.startsWith(`${sourceType} `) ? model.slice(sourceType.length + 1) : model;
  const categoryLabel = sourceType === "Derbies" ? "Derby Shoes" : sourceType;
  const productName = `${modelName} ${categoryLabel} - ${color}`;
  const hasNewBadge = [...markup.matchAll(/(<li\b[^>]*>)([\s\S]*?)<\/li>/gi)]
    .some(([, tag, label]) => attr(tag!, "class").split(/\s+/).includes("product-flag") && detectNewBadgeInText(text(label ?? "")));

  return {
    id,
    url,
    product: {
      source: "bobbies", brand, productName, productUrl: url, imageUrl: images[0]!, images, category, color,
      sourceProductType: `${sourceType} (Women's footwear)`, sourceProductTags: [gender, kind],
      sourceCategoryId: sourceType.toLowerCase().replace(/[^a-z0-9]+/g, "-"), sourceCategoryName: sourceType,
      collectionPath: BOBBIES_WOMENS_SHOES_PATH, collectionLabel: COLLECTION_NAME,
      material: null, toeShape: null, heelType: null, heelHeight: null, details: null,
      discoveredAt: now, hasNewBadge, variants: [],
    },
  };
}

async function fetchPage(page: number, brand: string, now: string, http: OnboardingHttp): Promise<CatalogPage> {
  const url = pageUrl(page);
  const response = await http.fetchText(url, { delayMs: 200 });
  if (!response.ok || response.url !== url) throw new Error(`BOBBIES_SCOPE_OR_HTTP:${page}:${response.status}`);
  const head = response.text.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1] ?? "";
  const links = head.match(/<link\b[^>]*>/gi) ?? [];
  const canonical = links.filter(tag => attr(tag, "rel") === "canonical").map(tag => attr(tag, "href"));
  const next = links.filter(tag => attr(tag, "rel") === "next").map(tag => attr(tag, "href"));
  const section = response.text.match(/<section\b[^>]*id=["']products["'][^>]*>([\s\S]*?)<\/section>/i)?.[1];
  const exclusiveEnd = Number(head.match(/\bvar totalPages\s*=\s*(\d+)\s*;/)?.[1]);
  const pageSize = Number(head.match(/\bvar products_per_page\s*=\s*(\d+)\s*;/)?.[1]);
  if (canonical.length !== 1 || canonical[0] !== url || !section || next.length > 1 ||
      !Number.isSafeInteger(exclusiveEnd) || exclusiveEnd < 2 || !Number.isSafeInteger(pageSize) || pageSize < 1) {
    throw new Error(`BOBBIES_PAGE_EVIDENCE_MISSING:${page}`);
  }
  const listing = section.match(/<div\b[^>]*id=["']js-product-list["'][^>]*>([\s\S]*)/i)?.[1] ?? "";
  const cards = [...listing.matchAll(/(<article\b[^>]*>)([\s\S]*?)<\/article>/gi)]
    .filter(([, tag]) => attr(tag!, "class").split(/\s+/).includes("product-miniature"))
    .map(([, tag, content]) => parseCard(tag!, content!, brand, now));
  return { cards, next: next[0] ?? null, exclusiveEnd, pageSize };
}

export async function collectBobbies(config: PilotSourceConfig, http: OnboardingHttp = defaultOnboardingHttp): Promise<CollectionAttemptResult> {
  if (config.id !== "bobbies" || new URL(config.baseUrl).origin !== BOBBIES_ORIGIN) {
    throw new Error("Unregistered Bobbies official source");
  }
  const now = new Date().toISOString();
  const products: PilotProduct[] = [];
  const seen = new Set<string>();
  const discoveredLinks = new Set<string>();
  const errors: string[] = [];
  let pagesTraversed = 0;
  let duplicateCount = 0;
  let hitCollectionCrawlCap = false;
  let expectedCatalogCount = 0;
  let explicitExclusions = 0;

  try {
    const first = await fetchPage(1, config.brand, now, http);
    pagesTraversed++;
    hitCollectionCrawlCap = first.exclusiveEnd >= PAGE_CAP;
    if (hitCollectionCrawlCap) throw new Error(`BOBBIES_PAGE_CAP:${first.exclusiveEnd}`);

    for (let page = 1; page <= first.exclusiveEnd; page++) {
      const result = page === 1 ? first : await fetchPage(page, config.brand, now, http);
      if (page !== 1) pagesTraversed++;
      const expectedNext = page < first.exclusiveEnd - 1 ? pageUrl(page + 1) : null;
      const size = result.cards.length;
      const validSize = expectedNext ? size === first.pageSize : page < first.exclusiveEnd ? size > 0 && size <= first.pageSize : size === 0;
      if (result.exclusiveEnd !== first.exclusiveEnd || result.pageSize !== first.pageSize || result.next !== expectedNext || !validSize) {
        throw new Error(`BOBBIES_PAGINATION_MISMATCH:${page}`);
      }
      if (page === first.exclusiveEnd - 1) expectedCatalogCount = first.pageSize * (page - 1) + size;
      for (const card of result.cards) {
        if (seen.has(card.id) || discoveredLinks.has(card.url)) {
          duplicateCount++;
          throw new Error(`BOBBIES_DUPLICATE_PRODUCT:${card.id}`);
        }
        seen.add(card.id);
        discoveredLinks.add(card.url);
        if (card.product) products.push(card.product);
        else explicitExclusions++;
      }
    }

    if (discoveredLinks.size !== expectedCatalogCount) throw new Error("BOBBIES_SOURCE_TOTAL_MISMATCH");

    const repeated = await fetchPage(1, config.brand, now, http);
    pagesTraversed++;
    if (repeated.exclusiveEnd !== first.exclusiveEnd || repeated.pageSize !== first.pageSize || repeated.next !== first.next ||
        repeated.cards.map(card => card.url).join("\n") !== first.cards.map(card => card.url).join("\n")) {
      throw new Error("BOBBIES_STOREFRONT_CHANGED");
    }
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }
  return {
    products, discoveredLinks, errors, method: "html-listing", pagesTraversed, duplicateCount,
    rawProductUrlsDiscovered: discoveredLinks.size, paginationExhausted: errors.length === 0,
    sourceReportedProductCount: errors.length ? null : expectedCatalogCount - explicitExclusions,
    hitCollectionCrawlCap, collectionsCrawled: [BOBBIES_WOMENS_SHOES_PATH],
  };
}

export async function probeBobbies(http: OnboardingHttp = defaultOnboardingHttp): Promise<ProbeResult> {
  const base = { platform: "STRUCTURED-DATA CATALOG", strategy: "html-listing", sourceUrl: BOBBIES_ORIGIN, notes: null } as const;
  try {
    const page = await fetchPage(1, "BOBBIES", new Date().toISOString(), http);
    const products = page.cards.flatMap(({ product }) => product ? [{
      productUrl: product.productUrl, productName: product.productName, imageUrl: product.imageUrl,
      images: product.images ?? [], color: product.color, sku: null, sourceCategoryName: product.sourceCategoryName ?? null,
    }] : []);
    if (!products.length) throw new Error("BOBBIES_NO_WOMENS_FOOTWEAR");
    return {
      ...base, status: "VALIDATING", products, blocker: null,
      collectionPaths: [BOBBIES_WOMENS_SHOES_PATH], footwearPaths: [BOBBIES_WOMENS_SHOES_PATH],
    };
  } catch (error) {
    const blocker = error instanceof Error ? error.message : String(error);
    return { ...base, status: "PRIORITY_BLOCKED", collectionPaths: [], footwearPaths: [], products: [], blocker };
  }
}
