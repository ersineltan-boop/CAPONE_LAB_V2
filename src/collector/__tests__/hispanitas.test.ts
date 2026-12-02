import { describe, expect, it } from "vitest";
import { prepareFirstBrandBaseline } from "../../onboarding/activate";
import { auditFootwearLeakage, evaluateOfficialSourceCoverage } from "../../onboarding/validate";
import { evaluateStoredPilotProduct } from "../footwearGate";
import { extractStyleIdentity } from "../../modelFamily/styleCode";
import {
  HISPANITAS_LISTING_URL,
  HISPANITAS_SITEMAP_URL,
  collectHispanitas,
  hispanitasAccessStopped,
  hispanitasRefreshDecision,
  parseHispanitasListing,
  parseHispanitasProductPage,
  parseHispanitasSitemap,
  type HispanitasHttp,
} from "../hispanitas";
import { hispanitasListingHtml, hispanitasProductHtml, hispanitasSitemapXml } from "./fixtures/hispanitas";

const secondUrl = "https://www.hispanitas.com/en/shoes/ladies/ankle-boot/hi265178-62217";

function http(overrides: { page2?: string; hasMore?: string | null; productAudience?: string; gallery?: boolean } = {}): {
  http: HispanitasHttp;
  requested: string[];
} {
  const requested: string[] = [];
  return {
    requested,
    http: {
      async fetchText(url) {
        requested.push(url);
        if (url === HISPANITAS_LISTING_URL) return { ok: true, status: 200, url, text: hispanitasListingHtml, headers: {} };
        if (url.includes("ajax=1")) {
          return {
            ok: true,
            status: 200,
            url,
            text: overrides.page2 ?? "",
            headers: overrides.hasMore == null ? {} : { "X-Has-More": overrides.hasMore },
          };
        }
        if (url === HISPANITAS_SITEMAP_URL) return { ok: true, status: 200, url, text: hispanitasSitemapXml, headers: {} };
        const model = url.includes("hi265178") ? "HI265178" : "HI265085";
        const variantId = url.includes("hi265178") ? "62217" : "62172";
        return {
          ok: true,
          status: 200,
          url,
          text: hispanitasProductHtml({
            model,
            variantId,
            audience: overrides.productAudience,
            images: overrides.gallery === false ? [] : undefined,
          }),
          headers: {},
        };
      },
    },
  };
}

describe("Hispanitas women's shoes listing", () => {
  it("reads the displayed total, menu categories, and model-variant identity", () => {
    const listing = parseHispanitasListing(hispanitasListingHtml);
    expect(listing.displayedTotal).toBe(2);
    expect(listing.categories.map((category) => category.slug)).toEqual(["ankle-boot"]);
    expect(listing.cards[0]).toMatchObject({
      model: "HI265085",
      variantId: "62172",
      itemId: "HI265085-62172",
      gender: "Mujer",
    });
    expect(listing.errors).toEqual([]);
  });

  it("keeps sitemap identities inside the listing categories", () => {
    const urls = parseHispanitasSitemap(hispanitasSitemapXml, new Set(["ankle-boot"]));
    expect(urls).toEqual([
      "https://www.hispanitas.com/en/shoes/ladies/ankle-boot/hi265085-62172",
      secondUrl,
    ]);
  });

  it("reconciles an exhausted listing with the sitemap and preserves model and variant ids", async () => {
    const fixture = http();
    const result = await collectHispanitas({ http: fixture.http, concurrency: 2 });
    expect(result.paginationTermination).toBe("empty-body");
    expect(result.xHasMoreObserved).toBe(false);
    expect(result.listingIdentities).toBe(1);
    expect(result.omittedFromListing).toEqual([secondUrl]);
    expect(result.errors).toEqual([]);
    expect(result.firstPageConfirmed).toBe(true);
    expect(result.accessStopped).toBe(false);
    expect(result.products).toHaveLength(2);
    expect(result.products[0]).toMatchObject({
      sourceModelCode: "HI265085",
      category: "ANKLE_BOOT",
      sourceCategoryName: "Ankle boot",
      variants: [{ sku: "HI265085-62172" }],
    });
    expect(result.products[0]?.images).toEqual([
      "https://cdn.hispanitas.com/images/HI265085-C001_1/w=1900,fit=scale-down,format=auto",
      "https://cdn.hispanitas.com/images/HI265085-C001_2/w=1900,fit=scale-down,format=auto",
    ]);
    expect(evaluateOfficialSourceCoverage({ ...result, acceptedProductCount: result.products.length }).full).toBe(true);
    const baseline = prepareFirstBrandBaseline(result.products.map((product) => ({ ...product, hasNewBadge: true, isNewArrivalsCollection: true })));
    expect(baseline.every((product) => product.hasNewBadge === false && product.isNewArrivalsCollection === false)).toBe(true);
    expect(extractStyleIdentity({ source: "hispanitas", sourceModelCode: "HI265085", variants: [{ sku: "HI265085-62173" }] } as never)).toEqual({
      code: "HI265085",
      verified: true,
    });
  });

  it("does not treat the fetched grid as the source total when an identity is missing", async () => {
    const fixture = http();
    const sitemap = hispanitasSitemapXml.replace(secondUrl, "");
    const result = await collectHispanitas({
      http: {
        fetchText: async (url) => {
          if (url === HISPANITAS_SITEMAP_URL) return { ok: true, status: 200, url, text: sitemap, headers: {} };
          return fixture.http.fetchText(url);
        },
      },
    });
    expect(result.errors).toContain("HISPANITAS_SITEMAP_TOTAL_MISMATCH:1/2");
    expect(result.products).toEqual([]);
    expect(evaluateOfficialSourceCoverage({ ...result, acceptedProductCount: 0 }).full).toBe(false);
  });

  it("stops on the storefront has-more header and on a repeated page", async () => {
    const extra = hispanitasListingHtml.replace("hi265085-62172", "hi265178-62217").replaceAll("HI265085", "HI265178").replaceAll("62172", "62217");
    const headerStop = http({ page2: extra, hasMore: "0" });
    const stopped = await collectHispanitas({ http: headerStop.http });
    expect(stopped.paginationTermination).toBe("x-has-more");
    expect(stopped.listingIdentities).toBe(2);
    expect(headerStop.requested.filter((url) => url.includes("page=3"))).toEqual([]);

    const repeated = http({ page2: hispanitasListingHtml });
    const again = await collectHispanitas({ http: repeated.http });
    expect(again.paginationExhausted).toBe(false);
    expect(again.errors.some((error) => error.startsWith("HISPANITAS_REPEATED_PAGE"))).toBe(true);
  });

  it("rejects a product page without its own gallery or without women's shoes evidence", async () => {
    const missingGallery = await collectHispanitas({ http: http({ gallery: false }).http });
    expect(missingGallery.products).toEqual([]);
    expect(missingGallery.errors.some((error) => error.startsWith("HISPANITAS_GALLERY"))).toBe(true);
    expect(evaluateOfficialSourceCoverage({ ...missingGallery, acceptedProductCount: 0 }).full).toBe(false);

    const mens = await collectHispanitas({ http: http({ productAudience: "Men" }).http });
    expect(mens.products).toEqual([]);
    expect(mens.errors.some((error) => error.startsWith("HISPANITAS_PRODUCT_NOT_WOMENS"))).toBe(true);
  });

  it("keeps an unmapped menu category and a capped pager out of a full import", async () => {
    const fixture = http();
    const collected = await collectHispanitas({
      http: {
        fetchText: async (url) => {
          const response = await fixture.http.fetchText(url);
          return url === HISPANITAS_LISTING_URL
            ? { ...response, text: `${response.text}<a href="https://www.hispanitas.com/en/shoes/ladies/flat-sandal">Flat sandal</a>` }
            : response;
        },
      },
    });
    expect(collected.errors).toContain("HISPANITAS_UNMAPPED_CATEGORY:flat-sandal");
    expect(collected.products).toEqual([]);

    const capped = await collectHispanitas({ http: http({ page2: "<div>more</div>" }).http, pageCap: 1 });
    expect(capped.paginationExhausted).toBe(false);
    expect(capped.hitCollectionCrawlCap).toBe(true);
    expect(capped.errors).toContain("HISPANITAS_PAGINATION_NOT_EXHAUSTED");
  });

  it("accepts derby from the official category url without borrowing another silhouette", () => {
    const html = hispanitasProductHtml({
      model: "HI265185",
      variantId: "62098",
      slug: "derby",
      name: "Derby New York Chocolate",
      category: "Derby",
    });
    const url = "https://www.hispanitas.com/en/shoes/ladies/derby/hi265185-62098";
    const parsed = parseHispanitasProductPage(html, url, "2026-11-28T00:00:00.000Z", "Derby");
    expect(parsed.product?.category).toBe("OTHER_FOOTWEAR");
    expect(evaluateStoredPilotProduct({
      productName: parsed.product!.productName,
      productUrl: url,
      category: "OTHER_FOOTWEAR",
      sourceProductType: "Derby",
      collectionPath: "/en/shoes/ladies/derby",
    }).decision).toBe("ACCEPT_FOOTWEAR");
    expect(auditFootwearLeakage([parsed.product!])).toEqual([]);
  });

  it("stops on access denial or a challenge before the sitemap and keeps the refresh staged", async () => {
    expect(hispanitasAccessStopped(200, `${hispanitasListingHtml}\nhttps://www.google.com/recaptcha/api.js`)).toBe(false);
    expect(hispanitasAccessStopped(200, "<title>Attention Required</title><div class=\"cf-challenge\">verify you are human</div>")).toBe(true);
    for (const status of [401, 403, 429]) {
      const requested: string[] = [];
      const result = await collectHispanitas({
        concurrency: 1,
        http: {
          async fetchText(url) {
            requested.push(url);
            if (url.includes("ajax=1")) return { ok: false, status, url, text: "Access Denied", headers: {} };
            if (url === HISPANITAS_LISTING_URL) return { ok: true, status: 200, url, text: hispanitasListingHtml, headers: {} };
            return { ok: true, status: 200, url, text: hispanitasSitemapXml, headers: {} };
          },
        },
      });
      expect(result.accessStopped).toBe(true);
      expect(result.paginationExhausted).toBe(false);
      expect(requested).toEqual([
        HISPANITAS_LISTING_URL,
        `${HISPANITAS_LISTING_URL}?ajax=1&page=2&pageSize=24`,
      ]);
      expect(evaluateOfficialSourceCoverage({ ...result, acceptedProductCount: result.products.length }).full).toBe(false);
      expect(hispanitasRefreshDecision({
        coverageFull: false,
        qualityOk: false,
        qualityCompleteness: null,
        firstPageConfirmed: result.firstPageConfirmed,
        accessStopped: result.accessStopped,
      })).toBe("retain-last-good");
    }

    const challengeRequests: string[] = [];
    const challenge = await collectHispanitas({
      http: {
        async fetchText(url) {
          challengeRequests.push(url);
          return { ok: true, status: 200, url, text: "<title>Attention Required</title>cf-challenge", headers: {} };
        },
      },
    });
    expect(challenge.accessStopped).toBe(true);
    expect(challengeRequests).toEqual([HISPANITAS_LISTING_URL]);

    const sitemapRequests: string[] = [];
    const sitemapDenied = await collectHispanitas({
      concurrency: 1,
      http: {
        async fetchText(url) {
          sitemapRequests.push(url);
          if (url === HISPANITAS_SITEMAP_URL) return { ok: false, status: 403, url, text: "Access Denied", headers: {} };
          if (url === HISPANITAS_LISTING_URL) return { ok: true, status: 200, url, text: hispanitasListingHtml, headers: {} };
          return { ok: true, status: 200, url, text: "", headers: {} };
        },
      },
    });
    expect(sitemapDenied.accessStopped).toBe(true);
    expect(sitemapRequests.at(-1)).toBe(HISPANITAS_SITEMAP_URL);
    expect(sitemapRequests.some((url) => url.includes("/ankle-boot/"))).toBe(false);
  });

  it("does not claim complete coverage when the first page total or ordered ids change", async () => {
    const changed = async (listingHtml: string) => {
      let reads = 0;
      const transport = http();
      return collectHispanitas({
        http: {
          async fetchText(url) {
            if (url === HISPANITAS_LISTING_URL && ++reads > 1) {
              return { ok: true, status: 200, url, text: listingHtml, headers: {} };
            }
            return transport.http.fetchText(url);
          },
        },
      });
    };
    const differentTotal = await changed(hispanitasListingHtml.replace("2 products", "9 products"));
    expect(differentTotal.errors).toContain("HISPANITAS_FIRST_PAGE_CHANGED");
    expect(differentTotal.firstPageConfirmed).toBe(false);
    expect(evaluateOfficialSourceCoverage({ ...differentTotal, acceptedProductCount: differentTotal.products.length }).full).toBe(false);

    const reordered = hispanitasListingHtml
      .replaceAll("hi265085-62172", "hi999999-11111")
      .replaceAll("HI265085", "HI999999")
      .replaceAll("62172", "11111");
    const differentOrder = await changed(reordered);
    expect(differentOrder.orderedFirstPageIds).toEqual(["HI265085-62172"]);
    expect(differentOrder.errors).toContain("HISPANITAS_FIRST_PAGE_CHANGED");
    expect(hispanitasRefreshDecision({
      coverageFull: false,
      qualityOk: true,
      qualityCompleteness: "FULL",
      firstPageConfirmed: false,
      accessStopped: false,
    })).toBe("retain-last-good");
  });

  it("stops when the request or time budget is spent", async () => {
    let elapsed = 0;
    const requested: string[] = [];
    const timed = await collectHispanitas({
      budgetMs: 5,
      now: () => elapsed,
      http: {
        async fetchText(url) {
          elapsed += 10;
          requested.push(url);
          return { ok: true, status: 200, url, text: hispanitasListingHtml, headers: {} };
        },
      },
    });
    expect(timed.requests).toBe(1);
    expect(requested).toEqual([HISPANITAS_LISTING_URL]);
    expect(timed.errors.some((error) => error.startsWith("HISPANITAS_TIME_BUDGET"))).toBe(true);
    expect(timed.accessStopped).toBe(false);

    const cappedRequests: string[] = [];
    const capped = await collectHispanitas({
      requestCap: 1,
      http: {
        async fetchText(url) {
          cappedRequests.push(url);
          return { ok: true, status: 200, url, text: url === HISPANITAS_SITEMAP_URL ? hispanitasSitemapXml : hispanitasListingHtml, headers: {} };
        },
      },
    });
    expect(capped.requests).toBe(1);
    expect(cappedRequests).toEqual([HISPANITAS_LISTING_URL]);
    expect(capped.errors.some((error) => error.startsWith("HISPANITAS_REQUEST_BUDGET"))).toBe(true);
  });
});
