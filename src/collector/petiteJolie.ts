import { looksLikeBotChallenge } from "../onboarding/platforms";
import { defaultOnboardingHttp, type OnboardingHttp, type OnboardingHttpResult } from "../onboarding/http";
import type { ProbeResult } from "../onboarding/types";
import type { CollectionAttemptResult } from "./collectWithFallback";
import type { FootwearCategory, PilotProduct } from "./types";

export const PETITE_JOLIE_SLUG = "petite-jolie";
export const PETITE_JOLIE_BRAND = "PETITE JOLIE";
export const PETITE_JOLIE_ORIGIN = "https://www.petitejolie.com.br";
export const PETITE_JOLIE_FOOTWEAR_PATH = "/calcados";
export const PETITE_JOLIE_PRODUCT_CAP = 1_500;

const LISTING_URL = `${PETITE_JOLIE_ORIGIN}${PETITE_JOLIE_FOOTWEAR_PATH}?map=c%2CproductClusterSearchableIds%2CspecificationFilter_75`;
const PAGE_SIZE = 50;

interface VtexImage {
  imageId?: string;
  imageLabel?: string;
  imageUrl?: string;
}

interface VtexItem {
  itemId?: string;
  name?: string;
  referenceId?: Array<{ Key?: string; Value?: string }>;
  images?: VtexImage[];
  Tamanho?: string[];
  sellers?: Array<{ commertialOffer?: { IsAvailable?: boolean } }>;
}

interface VtexProduct {
  productId?: string;
  productName?: string;
  productReference?: string;
  brand?: string;
  link?: string;
  categories?: string[];
  categoryId?: string;
  items?: VtexItem[];
  description?: string;
  Cor?: string[];
  Material?: string[];
  "Tipo de calçados"?: string[];
  Gênero?: string[];
}

function sameOfficialOrigin(url: string): boolean {
  try {
    return new URL(url).origin === PETITE_JOLIE_ORIGIN;
  } catch {
    return false;
  }
}

function assertReadable(response: OnboardingHttpResult, context: string): string {
  if (response.status === 401 || response.status === 403 || response.status === 429) {
    throw new Error(`PETITE_JOLIE_ACCESS_DENIED:${response.status}`);
  }
  if (response.status === 0) {
    throw new Error(/timeout|timed out|aborted/i.test(response.error ?? "")
      ? "PETITE_JOLIE_TIMEOUT"
      : "PETITE_JOLIE_HTTP:0");
  }
  if (looksLikeBotChallenge(response.text.slice(0, 5_000), response.status)) {
    throw new Error("PETITE_JOLIE_ACCESS_DENIED:challenge");
  }
  if (!response.ok) throw new Error(`PETITE_JOLIE_HTTP:${response.status}`);
  if (!sameOfficialOrigin(response.url)) throw new Error(`PETITE_JOLIE_REDIRECT:${context}`);
  return response.text;
}

function sourceTotal(html: string): number {
  const totals = [
    ...[...html.matchAll(/"recordsFiltered"\s*:\s*(\d+)/g)].map((match) => Number(match[1])),
    ...[...html.matchAll(/Mostrando\s+\d+\s+de\s+(\d+)/gi)].map((match) => Number(match[1])),
  ].filter((value) => Number.isSafeInteger(value) && value > 0);
  const unique = [...new Set(totals)];
  if (unique.length !== 1) throw new Error("PETITE_JOLIE_SOURCE_TOTAL_MISSING");
  if (unique[0]! > PETITE_JOLIE_PRODUCT_CAP) throw new Error(`PETITE_JOLIE_PAGE_CAP:${unique[0]}`);
  return unique[0]!;
}

function apiUrl(from: number, to: number): string {
  return `${PETITE_JOLIE_ORIGIN}/api/catalog_system/pub/products/search/calcados?_from=${from}&_to=${to}`;
}

function parsePage(text: string): VtexProduct[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("PETITE_JOLIE_INVALID_JSON");
  }
  if (!Array.isArray(parsed)) throw new Error("PETITE_JOLIE_INVALID_JSON");
  return parsed as VtexProduct[];
}

function cleanText(value: string | undefined): string {
  return (value ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function first(values: string[] | undefined): string | null {
  return values?.map((value) => value.trim()).find(Boolean) ?? null;
}

function isFemaleGender(values: string[] | undefined): boolean {
  return (values ?? []).flatMap((value) => value.split(",")).some((part) => {
    const normalized = part.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    return /^feminin[ao]$/.test(normalized) || normalized === "femino";
  });
}

export function petiteJolieFootwearCategory(product: VtexProduct): FootwearCategory {
  const haystack = [
    product.productName,
    ...(product["Tipo de calçados"] ?? []),
    ...(product.categories ?? []),
  ].join(" ").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  if (/mary jane|boneca/.test(haystack)) return "MARY_JANE";
  if (/slingback/.test(haystack)) return "SLINGBACK";
  if (/coturno|bota/.test(haystack)) return "BOOT";
  if (/loafer|mocassim/.test(haystack)) return "LOAFER";
  if (/sapatilha|bailarina/.test(haystack)) return "BALLERINA";
  if (/tenis|sneaker/.test(haystack)) return "SNEAKER";
  if (/scarpin|pump/.test(haystack)) return "PUMP";
  if (/anabela|wedge/.test(haystack)) return "WEDGE";
  if (/chinelo|rasteira/.test(haystack)) return "THONG";
  if (/mule|tamanco/.test(haystack)) return "MULE";
  if (/clog/.test(haystack)) return "MULE";
  if (/sandalia/.test(haystack)) return "SANDAL";
  throw new Error(`PETITE_JOLIE_UNPROVEN_FOOTWEAR:${product.productId ?? "missing"}`);
}

function inOfficialWomenFootwearScope(product: VtexProduct): boolean {
  const female = isFemaleGender(product.Gênero);
  const specificFootwearCategory = product.categories?.some((category) => /^\/Calçados\/[^/]+\//i.test(category)) === true;
  if (!female || !specificFootwearCategory || /\b(?:infantil|kids?|menina)\b/i.test(product.productName ?? "")) return false;
  try {
    petiteJolieFootwearCategory(product);
    return true;
  } catch {
    return false;
  }
}

function exactImages(product: VtexProduct): string[] {
  const images = (product.items ?? []).flatMap((item) => item.images ?? [])
    .map((image) => image.imageUrl?.trim() ?? "")
    .filter((url) => /^https:\/\/petitejolie\.(?:vteximg\.com\.br|vtexassets\.com)\/arquivos\/ids\/\d+\//i.test(url));
  return [...new Set(images)];
}

function modelCode(product: VtexProduct): string {
  const values = [product.productReference, product.productName]
    .map((value) => value?.match(/\bPJ\d+[A-Z]*\b/i)?.[0]?.toUpperCase())
    .filter((value): value is string => Boolean(value));
  const unique = [...new Set(values)];
  if (unique.length !== 1) throw new Error(`PETITE_JOLIE_MODEL_IDENTITY:${product.productId ?? "missing"}`);
  return unique[0]!;
}

function mapProduct(product: VtexProduct, now: string): PilotProduct {
  const id = product.productId?.trim() ?? "";
  const name = product.productName?.trim() ?? "";
  const link = product.link?.trim() ?? "";
  const categories = product.categories ?? [];
  const items = product.items ?? [];
  if (!/^\d+$/.test(id) || !name || product.brand?.trim().toLowerCase() !== "petite jolie" ||
      !sameOfficialOrigin(link) || new URL(link).pathname.split("/").filter(Boolean).at(-1) !== "p" ||
      !categories.some((category) => /^\/Calçados\//i.test(category)) ||
      !isFemaleGender(product.Gênero) ||
      items.length === 0) {
    throw new Error(`PETITE_JOLIE_PRODUCT_IDENTITY:${id || "missing"}`);
  }

  const images = exactImages(product);
  if (images.length < 2) throw new Error(`PETITE_JOLIE_GALLERY_MISSING:${id}`);
  const code = modelCode(product);
  const color = first(product.Cor);
  const material = first(product.Material);
  const type = first(product["Tipo de calçados"]) ?? categories[0]!.split("/").filter(Boolean).at(-1)!;
  const category = petiteJolieFootwearCategory(product);
  const sizes = items.flatMap((item) => (item.Tamanho ?? (item.name ? [item.name] : [])).map((size) => ({
    size,
    displaySize: size,
    sku: item.referenceId?.find((reference) => reference.Key === "RefId")?.Value ?? item.itemId ?? null,
    selectable: item.sellers?.some((seller) => seller.commertialOffer?.IsAvailable === true) ?? null,
  })));
  if (!sizes.length) throw new Error(`PETITE_JOLIE_SIZE_IDENTITY:${id}`);

  return {
    source: PETITE_JOLIE_SLUG,
    sourceVerifiedAt: now,
    sourceModelCode: code,
    sourceSizes: sizes,
    sourceProductType: category.replaceAll("_", " "),
    sourceProductTags: ["Feminino", "Calçados"],
    brand: PETITE_JOLIE_BRAND,
    productName: name,
    productUrl: link,
    imageUrl: images[0]!,
    images,
    category,
    color,
    material,
    toeShape: null,
    heelType: null,
    heelHeight: null,
    details: cleanText(product.description) || null,
    discoveredAt: now,
    collectionPath: categories[0]!,
    collectionLabel: "Calçados femininos",
    sourceCategoryId: product.categoryId ?? null,
    sourceCategoryName: type,
    sourceCategoryPath: categories[0] ?? null,
    sourceCategoryUrl: LISTING_URL,
    isNewArrivalsCollection: false,
    hasNewBadge: false,
    variants: items.map((item) => {
      const itemImages = [...new Set((item.images ?? []).map((image) => image.imageUrl?.trim() ?? "").filter(Boolean))];
      return {
        title: item.name ? `${name} ${item.name}` : name,
        color,
        sku: item.referenceId?.find((reference) => reference.Key === "RefId")?.Value ?? item.itemId ?? null,
        imageUrl: itemImages[0] ?? images[0]!,
        images: itemImages.length ? itemImages : images,
      };
    }),
  };
}

async function fetchOfficial(http: OnboardingHttp, url: string, context: string, delayMs = 0): Promise<string> {
  return assertReadable(await http.fetchText(url, { delayMs, headers: { Accept: "application/json,text/html;q=0.9" } }), context);
}

export async function collectPetiteJolie(
  http: OnboardingHttp = defaultOnboardingHttp,
): Promise<CollectionAttemptResult> {
  const products: PilotProduct[] = [];
  const discoveredLinks = new Set<string>();
  const errors: string[] = [];
  let pagesTraversed = 0;
  let reported: number | null = null;
  let firstPageIds: string[] = [];
  let hitCollectionCrawlCap = false;
  let excludedOutOfScopeCount = 0;
  const now = new Date().toISOString();

  try {
    const firstListing = await fetchOfficial(http, LISTING_URL, "listing");
    pagesTraversed += 1;
    try {
      reported = sourceTotal(firstListing);
    } catch (error) {
      hitCollectionCrawlCap = error instanceof Error && error.message.startsWith("PETITE_JOLIE_PAGE_CAP:");
      throw error;
    }

    const raw: VtexProduct[] = [];
    for (let from = 0; from < reported; from += PAGE_SIZE) {
      const page = parsePage(await fetchOfficial(http, apiUrl(from, Math.min(reported - 1, from + PAGE_SIZE - 1)), `page-${from}`, from === 0 ? 0 : 150));
      pagesTraversed += 1;
      const expected = Math.min(PAGE_SIZE, reported - from);
      if (page.length !== expected) throw new Error(`PETITE_JOLIE_PAGE_COUNT:${from}:${page.length}/${expected}`);
      if (from === 0) firstPageIds = page.map((item) => item.productId ?? "");
      raw.push(...page);
    }
    const ids = raw.map((item) => item.productId ?? "");
    const links = raw.map((item) => item.link ?? "");
    if (new Set(ids).size !== reported || new Set(links).size !== reported) throw new Error("PETITE_JOLIE_DUPLICATE_IDENTITY");
    const officialFootwear = raw.filter((item) => {
      const inScope = inOfficialWomenFootwearScope(item);
      if (!inScope) excludedOutOfScopeCount += 1;
      return inScope;
    });
    if (!officialFootwear.length) throw new Error("PETITE_JOLIE_EMPTY_FOOTWEAR_CATALOG");
    for (const item of officialFootwear) {
      const mapped = mapProduct(item, now);
      products.push(mapped);
      discoveredLinks.add(mapped.productUrl);
    }
    const footwearTotal = reported - excludedOutOfScopeCount;
    if (products.length !== footwearTotal || discoveredLinks.size !== footwearTotal) {
      throw new Error(`PETITE_JOLIE_SOURCE_TOTAL_MISMATCH:${products.length}/${footwearTotal}`);
    }

    const repeatedListing = await fetchOfficial(http, LISTING_URL, "listing-recheck", 150);
    pagesTraversed += 1;
    if (sourceTotal(repeatedListing) !== reported) throw new Error("PETITE_JOLIE_STOREFRONT_CHANGED");
    const repeatedFirst = parsePage(await fetchOfficial(http, apiUrl(0, Math.min(reported - 1, PAGE_SIZE - 1)), "page-recheck", 150));
    pagesTraversed += 1;
    if (repeatedFirst.map((item) => item.productId ?? "").join("\n") !== firstPageIds.join("\n")) {
      throw new Error("PETITE_JOLIE_STOREFRONT_CHANGED");
    }
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }

  return {
    products,
    discoveredLinks,
    errors,
    method: "custom-adapter",
    pagesTraversed,
    rawProductUrlsDiscovered: discoveredLinks.size,
    duplicateCount: 0,
    paginationExhausted: errors.length === 0,
    sourceReportedProductCount: errors.length === 0 && reported !== null ? reported - excludedOutOfScopeCount : null,
    hitCollectionCrawlCap,
    collectionsCrawled: [PETITE_JOLIE_FOOTWEAR_PATH],
    excludedOutOfScopeCount,
  };
}

export async function probePetiteJolie(http: OnboardingHttp = defaultOnboardingHttp): Promise<ProbeResult> {
  const base = {
    platform: "STRUCTURED-DATA CATALOG" as const,
    strategy: "html-listing" as const,
    sourceUrl: PETITE_JOLIE_ORIGIN,
    locale: "pt-BR",
    notes: "Official VTEX public women's footwear catalog. First import is baseline, never bulk NEW.",
  };
  try {
    const listing = await fetchOfficial(http, LISTING_URL, "listing");
    const total = sourceTotal(listing);
    const page = parsePage(await fetchOfficial(http, apiUrl(0, Math.min(total - 1, 19)), "probe"));
    if (!page.length) throw new Error("PETITE_JOLIE_EMPTY_CATALOG");
    const products = page.map((product) => mapProduct(product, new Date().toISOString()));
    return {
      ...base,
      status: "VALIDATING",
      collectionPaths: [PETITE_JOLIE_FOOTWEAR_PATH],
      footwearPaths: [PETITE_JOLIE_FOOTWEAR_PATH],
      products: products.map((product) => ({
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
