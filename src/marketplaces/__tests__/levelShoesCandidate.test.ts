import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchText } from "../../collector/http";
import { LEVEL_SHOES_BASE, LEVEL_SHOES_FOOTWEAR_ROOT } from "../../collector/levelShoes";
import { evaluateMarketplaceCandidate, type MarketplaceRefreshCandidate } from "../automation";
import { collectLevelShoesCandidate, LEVEL_SHOES_VERIFIED_CATEGORY_URLS } from "../levelShoesCandidate";

vi.mock("../../collector/http", () => ({ fetchText: vi.fn() }));
const urls = [...LEVEL_SHOES_VERIFIED_CATEGORY_URLS];
const get = vi.mocked(fetchText);

function listing(path: string, id: number) {
  const urlPath = `aeyde-boots-women-boots-sku${id}.html`;
  const sku = `EXACT-${id}`;
  return {
    urlPath: `${path}.html`,
    analytics: { categoryPath: path },
    pagination: { page: 0, size: 1, totalCount: 1 },
    products: [{
      id, vpn: sku, name: "Leather ankle boots", brandName: "Aeyde",
      analytics: { productGroupID: String(id), category1: "Shoes", category2: "Boots", gender: "Women", sku },
      action: { type: "pdp", url: `${LEVEL_SHOES_BASE}/${urlPath}`, urlPath, vpn: sku },
      imagePreviewGallery: [1, 2].map(angle => ({
        url: `https://assets.levelshoes.com/media/catalog/product/${id}_${angle}.jpg`,
      })),
      bottomBadges: [{ text: "NEW" }],
    }],
  };
}

function mockWindows(mutate?: (window: ReturnType<typeof listing>, index: number, replay: boolean) => number | void) {
  const visited = new Set<string>();
  get.mockImplementation(async url => {
    const canonical = url.split("?")[0]!;
    const index = urls.indexOf(canonical);
    const root = canonical === LEVEL_SHOES_FOOTWEAR_ROOT;
    if (!root && index < 0) throw new Error("Unexpected collection outside the public www storefront");
    const path = new URL(canonical).pathname.slice(1).replace(/\.html$/, "");
    const state = listing(path, index + 2);
    if (root) state.pagination.totalCount = 7933;
    const status = mutate?.(state, index, visited.has(canonical)) || 200;
    visited.add(canonical);
    const pageProps = { __APOLLO_STATE__: { ROOT_QUERY: { "_productList:{}": state } } };
    const text = status === -1 ? "<title>Cloudflare challenge</title>" :
      status === 503 ? "<title>Just a moment...</title>" + " ".repeat(10000) :
      `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps } })}</script>`;
    return { url, ok: status === 200 || status === -1, status: status === -1 ? 200 : status, text };
  });
}

function gate(candidate: MarketplaceRefreshCandidate) {
  return evaluateMarketplaceCandidate({ candidate, previousLastGood: [], preserveMissing: true }).report;
}

describe("Level Shoes verified public categories", () => {
  beforeEach(() => { get.mockReset(); });

  it("keeps the marketplace partial when the public root repeats page zero, admitting only replayed complete categories", async () => {
    mockWindows();
    const candidate = await collectLevelShoesCandidate();
    expect(candidate).toMatchObject({
      sourceTotal: 7933, coverageStatus: "PARTIAL", publicationMode: "verified-categories",
      paginationExhausted: false, newnessVerified: false, rawCollected: urls.length,
    });
    expect(get).toHaveBeenCalledTimes(2 + 2 * urls.length);
    expect(candidate.verifiedScopes?.map(scope => scope.url)).toEqual(urls);
    expect(candidate.products.every(p => !p.hasNewBadge && !p.isNewArrivalsCollection)).toBe(true);
    expect(candidate.products[0]?.variants[0]).toMatchObject({ sku: "EXACT-2", images: candidate.products[0]?.images });
    expect(gate(candidate)).toMatchObject({ accepted: true, publicationCoverage: "PARTIAL" });
    candidate.verifiedScopes![0]!.url = LEVEL_SHOES_FOOTWEAR_ROOT;
    expect(gate(candidate).accepted).toBe(false);
  });

  it("does not carry short, changed, foreign, mismatched or repeated windows into the union", async () => {
    mockWindows((state, index, replay) => {
      const item = state.products[0]!;
      if (index === 0) state.pagination.totalCount++;
      if (index === 1 && replay) item.name = "Different boots";
      if (index === 2) item.action.url = "https://other.example/foreign.html";
      if (index === 3) item.analytics.gender = "Men";
      if (index === 4) {
        state.pagination.totalCount = state.pagination.size = 2;
        state.products.push(item);
      }
    });
    const candidate = await collectLevelShoesCandidate();
    expect(candidate.verifiedScopes?.map(scope => scope.url)).toEqual(urls.slice(5));
    expect(gate(candidate).accepted).toBe(true);
    candidate.products[0]!.hasNewBadge = true;
    expect(gate(candidate).accepted).toBe(false);
  });

  it.each([401, 403, 429, 503, -1])("stops all further reads and rejects prior windows on a block (%s)", async status => {
    mockWindows((_state, index) => index === 1 ? status : undefined);
    const candidate = await collectLevelShoesCandidate();
    expect(get).toHaveBeenCalledTimes(5);
    expect(candidate.products).toEqual([]);
    expect(gate(candidate).accepted).toBe(false);
    expect(candidate.errors.at(-1)).toContain(status === -1 || status === 503 ? "access blocked" : `HTTP ${status}`);
  });

  it("never attempts category fallback after a root access denial", async () => {
    mockWindows(() => 403);
    expect(gate(await collectLevelShoesCandidate()).accepted).toBe(false);
    expect(get).toHaveBeenCalledTimes(1);
  });
});
