import { assessAquazzuraCatalog } from "./coverage";
import { mapAquazzuraListingItem, parseAquazzuraListing } from "./parse";
import {
  AQUAZZURA_PAGE_CAP,
  AQUAZZURA_PAGE_SIZE,
  AQUAZZURA_REQUEST_TIMEOUT_MS,
  AQUAZZURA_SCOPE,
  aquazzuraCategoryListingUrl,
  aquazzuraListingUrl,
  isOfficialAquazzuraListingUrl,
} from "./scope";
import type { AquazzuraCatalog, AquazzuraColorway, AquazzuraExclusion, AquazzuraHttp, AquazzuraHttpResult } from "./types";

const BLOCKED_STATUSES = new Set([401, 403, 429, 503]);

export async function collectAquazzuraWomensShoes(
  http: AquazzuraHttp,
  options: { now?: () => string; pageSize?: number } = {},
): Promise<AquazzuraCatalog> {
  const now = options.now ?? (() => new Date().toISOString());
  const pageSize = options.pageSize ?? AQUAZZURA_PAGE_SIZE;
  const collectedAt = now();
  const errors: string[] = [];
  const seen = new Map<string, unknown>();
  let pagesVisited = 0;
  let paginationExhausted = false;
  let hitPageCap = false;
  let blocked = false;
  let sourceReportedTotal: number | null = null;
  let sourceReportedTotalAtEnd: number | null = null;

  const first = await fetchListing(http, aquazzuraListingUrl(1, pageSize), 0);
  pagesVisited += 1;
  if (isBlocked(first)) {
    blocked = true;
    errors.push(`AQUAZZURA_BLOCKED:${first.status}`);
  } else if (!first.ok || !isOfficialAquazzuraListingUrl(first.url, AQUAZZURA_SCOPE.shoesCategoryId) || !first.page) {
    errors.push(`AQUAZZURA_PAGE_INVALID:1:${first.status}`);
  } else {
    sourceReportedTotal = first.page.totalCount;
    if (sourceReportedTotal === null) errors.push("AQUAZZURA_TOTAL_MISSING:1");
    else absorbPage(first.page.items, 1, pageSize, seen, errors);
  }

  if (!blocked && sourceReportedTotal !== null && errors.length === 0) {
    let page = 1;
    let itemsOnPage = first.page?.items.length ?? 0;
    while (itemsOnPage === pageSize && page < AQUAZZURA_PAGE_CAP) {
      page += 1;
      const next = await fetchListing(http, aquazzuraListingUrl(page, pageSize), 120);
      pagesVisited += 1;
      if (isBlocked(next)) {
        blocked = true;
        errors.push(`AQUAZZURA_BLOCKED:${next.status}`);
        break;
      }
      if (!next.ok || !isOfficialAquazzuraListingUrl(next.url, AQUAZZURA_SCOPE.shoesCategoryId) || !next.page) {
        errors.push(`AQUAZZURA_PAGE_INVALID:${page}:${next.status}`);
        break;
      }
      if (next.page.totalCount !== sourceReportedTotal) {
        errors.push(`AQUAZZURA_TOTAL_CHANGED_MID_PAGINATION:${next.page.totalCount ?? "null"}`);
        break;
      }
      itemsOnPage = next.page.items.length;
      if (itemsOnPage === 0) {
        paginationExhausted = true;
        break;
      }
      const added = absorbPage(next.page.items, page, pageSize, seen, errors);
      if (added === null) break;
      if (itemsOnPage < pageSize) paginationExhausted = true;
    }
    if (itemsOnPage < pageSize && errors.length === 0) paginationExhausted = true;
    if (!paginationExhausted && page >= AQUAZZURA_PAGE_CAP && errors.length === 0) {
      hitPageCap = true;
      errors.push("AQUAZZURA_PAGE_CAP");
    }
  }

  if (!blocked && sourceReportedTotal !== null) {
    const end = await fetchListing(http, aquazzuraListingUrl(1, pageSize), 120);
    if (isBlocked(end)) {
      blocked = true;
      errors.push(`AQUAZZURA_BLOCKED_AT_END:${end.status}`);
    } else if (!end.ok || !isOfficialAquazzuraListingUrl(end.url, AQUAZZURA_SCOPE.shoesCategoryId) || !end.page) {
      errors.push(`AQUAZZURA_END_TOTAL_INVALID:${end.status}`);
    } else {
      sourceReportedTotalAtEnd = end.page.totalCount;
    }
  }

  const accepted: AquazzuraColorway[] = [];
  const excluded: AquazzuraExclusion[] = [];
  const urls = new Set<string>();
  const skus = new Set<string>();
  if (!blocked) {
    for (const raw of seen.values()) {
      const mapped = mapAquazzuraListingItem(raw);
      if (mapped.kind === "excluded") {
        excluded.push(mapped.exclusion);
        continue;
      }
      if (urls.has(mapped.colorway.productUrl) || skus.has(mapped.colorway.sku)) {
        errors.push(`AQUAZZURA_DUPLICATE_IDENTITY:${mapped.colorway.sku}`);
        excluded.push({
          productId: mapped.colorway.productId,
          sku: mapped.colorway.sku,
          productName: mapped.colorway.productName,
          productUrl: mapped.colorway.productUrl,
          reason: "ambiguous-product-type",
          detail: "Duplicate official URL or colorway SKU",
        });
        continue;
      }
      urls.add(mapped.colorway.productUrl);
      skus.add(mapped.colorway.sku);
      accepted.push(mapped.colorway);
    }
  }

  const assessment = assessAquazzuraCatalog({
    blocked,
    sourceReportedTotal,
    sourceReportedTotalAtEnd,
    listedCount: seen.size,
    accepted,
    excluded,
    paginationExhausted,
    hitPageCap,
    errors,
  });

  const catalog: AquazzuraCatalog = {
    scope: AQUAZZURA_SCOPE,
    collectedAt,
    status: assessment.status,
    blocker: assessment.blocker,
    sourceReportedTotal,
    sourceReportedTotalAtEnd,
    pagesVisited,
    paginationExhausted,
    hitPageCap,
    listedCount: seen.size,
    accepted,
    excluded,
    errors,
    families: assessment.families,
    newProducts: assessment.newProducts,
    listedInNewArrivalsShoes: assessment.listedInNewArrivalsShoes,
    categoryCounts: assessment.categoryCounts,
  };
  console.log("[aquazzura]", JSON.stringify({
    status: catalog.status,
    blocker: catalog.blocker,
    sourceReportedTotal,
    sourceReportedTotalAtEnd,
    listed: catalog.listedCount,
    accepted: accepted.length,
    excluded: excluded.length,
    families: catalog.families,
    newProducts: catalog.newProducts,
    pagesVisited,
    paginationExhausted,
  }));
  return catalog;
}

export async function fetchAquazzuraCategoryTotal(
  http: AquazzuraHttp,
  categoryId: string,
): Promise<{ total: number | null; status: number; url: string }> {
  const requested = aquazzuraCategoryListingUrl(categoryId, 1, 1);
  const result = await fetchListing(http, requested, 0);
  if (!result.ok || !isOfficialAquazzuraListingUrl(result.url, categoryId) || !result.page) {
    return { total: null, status: result.status, url: result.url };
  }
  return { total: result.page.totalCount, status: result.status, url: result.url };
}

function absorbPage(
  items: unknown[],
  page: number,
  pageSize: number,
  seen: Map<string, unknown>,
  errors: string[],
): number | null {
  if (items.length > pageSize) {
    errors.push(`AQUAZZURA_PAGE_LARGER_THAN_REQUESTED:${page}:${items.length}`);
    return null;
  }
  let added = 0;
  for (const item of items) {
    const record = item !== null && typeof item === "object" ? (item as { id?: unknown }) : null;
    const id = typeof record?.id === "number" && Number.isSafeInteger(record.id) ? String(record.id) : "";
    if (!id) {
      errors.push(`AQUAZZURA_IDENTITY_MISSING:${page}`);
      return null;
    }
    if (seen.has(id)) {
      errors.push(`AQUAZZURA_REPEATED_PAGE:${page}`);
      return null;
    }
    seen.set(id, item);
    added += 1;
  }
  return added;
}

async function fetchListing(
  http: AquazzuraHttp,
  url: string,
  delayMs: number,
): Promise<AquazzuraHttpResult & { page: ReturnType<typeof parseAquazzuraListing> }> {
  const result = await http.fetchText(url, { delayMs, timeoutMs: AQUAZZURA_REQUEST_TIMEOUT_MS });
  const page = result.ok ? parseAquazzuraListing(result.text) : null;
  return { ...result, page };
}

function isBlocked(result: AquazzuraHttpResult): boolean {
  return result.status === 0 || BLOCKED_STATUSES.has(result.status);
}
