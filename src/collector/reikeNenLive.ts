import { looksLikeBotChallenge } from "../onboarding/platforms";
import { defaultOnboardingHttp, type OnboardingHttp } from "../onboarding/http";
import { collectReikeNen, REIKE_NEN_ORIGIN, REIKE_NEN_SHOES_PATH, REIKE_NEN_SHOES_TITLE, REIKE_NEN_VIEW_ALL_PATH, REIKE_NEN_VIEW_ALL_TITLE, readReikeNenListingPage } from "./reikeNen";
import {
  assembleReikeNenCatalog,
  type ReikeNenCatalog,
  type ReikeNenPageCensus,
} from "./reikeNenCatalog";

const CATALOG_HEADERS = {
  Accept: "text/html",
  "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
};

function pageUrl(path: string, page: number): string {
  const url = new URL(path, REIKE_NEN_ORIGIN);
  if (page > 1) url.searchParams.set("page", String(page));
  return url.toString();
}

async function fetchOfficial(http: OnboardingHttp, url: string): Promise<string> {
  const response = await http.fetchText(url, { delayMs: 120, timeoutMs: 45000, headers: CATALOG_HEADERS });
  if (response.status === 401 || response.status === 403 || response.status === 429) {
    throw new Error(`REIKE_NEN_ACCESS_DENIED:${response.status}`);
  }
  if (response.status === 0) throw new Error("REIKE_NEN_HTTP:0");
  if (looksLikeBotChallenge(response.text.slice(0, 5_000), response.status)) {
    throw new Error("REIKE_NEN_ACCESS_DENIED:challenge");
  }
  if (!response.ok) throw new Error(`REIKE_NEN_HTTP:${response.status}`);
  let origin = "";
  try {
    origin = new URL(response.url).origin;
  } catch {
    origin = "";
  }
  if (origin !== REIKE_NEN_ORIGIN) throw new Error("REIKE_NEN_REDIRECT");
  return response.text;
}

async function readPage(http: OnboardingHttp, path: string, title: string, page: number): Promise<ReikeNenPageCensus> {
  const html = await fetchOfficial(http, pageUrl(path, page));
  const census = readReikeNenListingPage(html, title);
  return page === 1
    ? { total: census.total, cards: census.cards, page2Cards: null }
    : { total: census.total, cards: null, page2Cards: census.cards };
}

export async function fetchReikeNenCensusPair(http: OnboardingHttp): Promise<{
  shoes: ReikeNenPageCensus;
  viewAll: ReikeNenPageCensus;
}> {
  const shoesPage = await readPage(http, REIKE_NEN_SHOES_PATH, REIKE_NEN_SHOES_TITLE, 1);
  const shoesPage2 = await readPage(http, REIKE_NEN_SHOES_PATH, REIKE_NEN_SHOES_TITLE, 2);
  const viewPage = await readPage(http, REIKE_NEN_VIEW_ALL_PATH, REIKE_NEN_VIEW_ALL_TITLE, 1);
  const viewPage2 = await readPage(http, REIKE_NEN_VIEW_ALL_PATH, REIKE_NEN_VIEW_ALL_TITLE, 2);
  if (shoesPage2.total !== shoesPage.total || viewPage2.total !== viewPage.total || shoesPage.total !== viewPage.total) {
    throw new Error("REIKE_NEN_STOREFRONT_CHANGED");
  }
  return {
    shoes: { total: shoesPage.total, cards: shoesPage.cards, page2Cards: shoesPage2.page2Cards },
    viewAll: { total: viewPage.total, cards: viewPage.cards, page2Cards: viewPage2.page2Cards },
  };
}

/** Live official collect plus a start and end census. Does not write the production shard. */
export async function collectReikeNenCatalog(http: OnboardingHttp = defaultOnboardingHttp): Promise<ReikeNenCatalog> {
  const collectedAt = new Date().toISOString();
  let start: Awaited<ReturnType<typeof fetchReikeNenCensusPair>> | null = null;
  let end: Awaited<ReturnType<typeof fetchReikeNenCensusPair>> | null = null;
  let failure: string | null = null;
  try {
    start = await fetchReikeNenCensusPair(http);
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
  }
  const result = failure?.includes("ACCESS_DENIED") ? null : await collectReikeNen(http);
  if (!failure) {
    try {
      end = await fetchReikeNenCensusPair(http);
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
    }
  }
  return assembleReikeNenCatalog({ collectedAt, start, end, result, failure });
}
