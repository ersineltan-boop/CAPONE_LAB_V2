import { looksLikeBotChallenge } from "../onboarding/platforms";
import { defaultOnboardingHttp, type OnboardingHttp, type OnboardingHttpResult } from "../onboarding/http";
import type { ProbeResult } from "../onboarding/types";
import type { CollectionAttemptResult } from "./collectWithFallback";

/**
 * Official MANGO women's footwear for Turkey / Turkish.
 * The only catalog URL is
 * https://shop.mango.com/tr/tr/c/kadin/ayakkabı/826dba0a
 * (locale tr/tr, category id 826dba0a).
 *
 * On 15 Dec 2026 that URL returned HTTP 429 with a Vercel Security Checkpoint
 * (`x-vercel-mitigated: challenge`). Chrome rendered "Tarayıcınız doğrulanamadı
 * Kod 21" and the checkpoint call returned HTTP 708. This adapter does not
 * solve that checkpoint, does not call another host, and does not turn an
 * unproven response into products. Publication stays closed and last-good
 * data is left untouched.
 */
export const MANGO_SLUG = "mango";
export const MANGO_BRAND = "MANGO";
export const MANGO_ORIGIN = "https://shop.mango.com";
export const MANGO_COUNTRY = "TR";
export const MANGO_LANGUAGE = "tr";
export const MANGO_LOCALE = "tr/tr";
export const MANGO_CATEGORY_ID = "826dba0a";
export const MANGO_WOMENS_FOOTWEAR_PATH = "/tr/tr/c/kadin/ayakkab%C4%B1/826dba0a";
export const MANGO_LISTING_URL = `${MANGO_ORIGIN}${MANGO_WOMENS_FOOTWEAR_PATH}`;

const OFFICIAL_PATH = "/tr/tr/c/kadin/ayakkabı/826dba0a";

export interface MangoCollectionResult extends CollectionAttemptResult {
  accessStopped: boolean;
  catalogProven: boolean;
}

export function mangoOfficialListingUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.origin !== MANGO_ORIGIN || url.search !== "" || url.hash !== "") return false;
    return decodeURIComponent(url.pathname).replace(/\/+$/, "") === OFFICIAL_PATH;
  } catch {
    return false;
  }
}

export function mangoAccessBlocked(status: number, text: string): boolean {
  if (status === 401 || status === 403 || status === 429 || status === 708) return true;
  const head = text.slice(0, 8_000);
  if (looksLikeBotChallenge(head, status)) return true;
  return /vercel security checkpoint|request-challenge|tarayıcınız doğrulanamadı/i.test(head);
}

function closed(
  errors: string[],
  pagesTraversed: number,
  accessStopped: boolean,
): MangoCollectionResult {
  return {
    products: [],
    discoveredLinks: new Set(),
    errors,
    method: "custom-adapter",
    pagesTraversed,
    rawProductUrlsDiscovered: 0,
    duplicateCount: 0,
    paginationExhausted: false,
    sourceReportedProductCount: null,
    hitCollectionCrawlCap: false,
    collectionsCrawled: [],
    accessStopped,
    catalogProven: false,
  };
}

function classify(response: OnboardingHttpResult): string {
  if (response.status === 0) {
    return /timeout|timed out|aborted/i.test(response.error ?? "") ? "MANGO_TIMEOUT" : "MANGO_HTTP:0";
  }
  if (mangoAccessBlocked(response.status, response.text)) return `MANGO_ACCESS:${response.status}`;
  if (!mangoOfficialListingUrl(response.url)) return "MANGO_SCOPE";
  return "MANGO_CATALOG_UNPROVEN";
}

export async function collectMango(
  http: OnboardingHttp = defaultOnboardingHttp,
): Promise<MangoCollectionResult> {
  const response = await http.fetchText(MANGO_LISTING_URL, {
    headers: { Accept: "text/html,application/json;q=0.9,*/*;q=0.8", "Accept-Language": "tr-TR,tr;q=0.9" },
  });
  const error = classify(response);
  const accessStopped = error.startsWith("MANGO_ACCESS:") || error === "MANGO_TIMEOUT" || error === "MANGO_HTTP:0";
  return closed([error], 1, accessStopped);
}

export function mangoRefreshDecision(input: {
  accessStopped: boolean;
  catalogProven: boolean;
  coverageFull: boolean;
}): "accept" | "retain-last-good" {
  if (input.catalogProven && input.coverageFull && !input.accessStopped) return "accept";
  return "retain-last-good";
}

export function mangoPublishedProducts<T>(
  decision: "accept" | "retain-last-good",
  incoming: readonly T[],
  lastGood: readonly T[],
): readonly T[] {
  return decision === "accept" ? incoming : lastGood;
}

export async function probeMango(http: OnboardingHttp = defaultOnboardingHttp): Promise<ProbeResult> {
  const result = await collectMango(http);
  return {
    platform: "UNKNOWN",
    strategy: "none",
    status: "PRIORITY_BLOCKED",
    sourceUrl: MANGO_ORIGIN,
    locale: MANGO_LOCALE,
    collectionPaths: [],
    footwearPaths: [],
    products: [],
    blocker: result.errors[0] ?? "MANGO_CATALOG_UNPROVEN",
    notes: "Pinned official tr/tr women's footwear category 826dba0a. The live response is not a proven catalog, so no product, color, size, gallery, or NEW flag is accepted.",
  };
}
