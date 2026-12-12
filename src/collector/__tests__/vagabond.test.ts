import { describe, expect, it, vi } from "vitest";
import type { OnboardingHttp } from "../../onboarding/http";
import { loadBrandRegistry } from "../../registry/data";
import { selectQueueCandidates } from "../../onboarding/selection";
import type { BrandOnboardingQueueEntry, BrandOnboardingQueueFile } from "../../onboarding/types";
import { auditFootwearLeakage, auditModelFamilySafety, evaluateOfficialSourceCoverage } from "../../onboarding/validate";
import {
  VAGABOND_ORIGIN,
  VAGABOND_CATALOG_BRAND,
  VAGABOND_PRODUCT_CAP,
  VAGABOND_SLUG,
  VAGABOND_WOMENS_FOOTWEAR_PATH,
  collectVagabond,
  probeVagabond,
  vagabondFootwearCategory,
} from "../vagabond";

const root = `${VAGABOND_ORIGIN}${VAGABOND_WOMENS_FOOTWEAR_PATH}`;
const config = {
  id: VAGABOND_SLUG,
  brand: "VAGABOND",
  baseUrl: VAGABOND_ORIGIN,
  collectionPaths: [VAGABOND_WOMENS_FOOTWEAR_PATH],
  maxProducts: 1,
};

function image(id: string, position: string): string {
  return `https://cdn.vagabond.com/thumbnails/2048/auto/resize/productimages/${position}/list/${id}.jpg`;
}

function card(id: string, slug: string, name: string, colour: string, model1: string, model2 = "", model3 = ""): string {
  const path = `/us/${slug}-${id}/`;
  return `<article data-url="${path}" data-id="${id}" data-sku="${id}" data-name="${name}" data-gender="Woman" data-category="${VAGABOND_WOMENS_FOOTWEAR_PATH}" data-list="Footwear" data-colour-description="${colour}" data-Model1=${model1} data-Model2=${model2} data-Model3=${model3} data-component="ProductListPageV3">
    <a class="jsProductLink" href="${path}">${name[0]}${name.slice(1).toLowerCase()}</a>
    <span>New in</span>
    <img srcset="${image(id, "pos1")} 2048w">
    <img src="https://cdn.vagabond.com/thumbnails/2048/auto/resize/productimages/pos1/list/9999-999-99.jpg 2048w">
  </article>`;
}

function listing(cards: string, count = 2, next = ""): string {
  return `<html><head><link rel="canonical" href="${root}">${next}</head><body>
    <span data-count="${count}">${count}</span>${cards}</body></html>`;
}

function productPage(id: string, slug: string, positions: string[], version = ""): string {
  const url = `${VAGABOND_ORIGIN}/us/${slug}-${id}/`;
  const query = version ? `?v=${version}` : "";
  const buttons = positions.map((position) => `<button data-lightbox="productImageLightbox" data-pos="${position}"><img alt="related" data-srcset="${image(id, position)}${query} 2048w"></button>`).join("");
  return `<html><head><link rel="canonical" href="${url}"><script type="application/ld+json">{"sku":"${id}"}</script></head><body>${buttons}
    <img src="${image("9999-999-99", "pos1")}"></body></html>`;
}

const ellyBoot = card("6235-040-12", "elly", "ELLY BOOTS", "Beige, Suede", "BOOTS", "ANKLE_BOOTS", "BLOCK_HEEL");
const ellyPump = card("6235-101-20", "elly", "ELLY PUMPS", "Red, Leather", "PUMPS", "", "SLINGBACK");

function transport(secondListing = listing(ellyBoot + ellyPump)) {
  return vi.fn<OnboardingHttp["fetchText"]>(async (url) => {
    if (url === root) return { ok: true, status: 200, url, text: secondListing };
    if (url.endsWith("/elly-6235-040-12/")) return { ok: true, status: 200, url, text: productPage("6235-040-12", "elly", ["pos6", "pos1"], "20260622131939") };
    if (url.endsWith("/elly-6235-101-20/")) return { ok: true, status: 200, url, text: productPage("6235-101-20", "elly", ["pos1", "pos2"]) };
    return { ok: false, status: 404, url, text: "" };
  });
}

describe("Vagabond official US women's footwear", () => {
  it("reconciles the single official page and keeps exact galleries out of New Arrivals", async () => {
    const fetchText = transport();
    const result = await collectVagabond(config, { fetchText });
    expect(fetchText.mock.calls.map(([url, options]) => [url, options?.delayMs])).toEqual([
      [root, 0],
      [`${VAGABOND_ORIGIN}/us/elly-6235-040-12/`, 10_000],
      [`${VAGABOND_ORIGIN}/us/elly-6235-101-20/`, 10_000],
      [root, 10_000],
    ]);
    expect(result.errors).toEqual([]);
    expect(result.paginationExhausted).toBe(true);
    expect(result.sourceReportedProductCount).toBe(2);
    expect(result.rawProductUrlsDiscovered).toBe(2);
    expect(VAGABOND_CATALOG_BRAND).toBe(loadBrandRegistry().get(VAGABOND_SLUG)?.brand);
    expect(result.products.map((product) => product.brand)).toEqual([
      VAGABOND_CATALOG_BRAND,
      VAGABOND_CATALOG_BRAND,
    ]);
    expect(result.products.map((product) => [product.category, product.color, product.material, product.hasNewBadge, product.isNewArrivalsCollection])).toEqual([
      ["ANKLE_BOOT", "Beige", "Suede", false, false],
      ["SLINGBACK", "Red", "Leather", false, false],
    ]);
    expect(result.products[0]?.images).toEqual([
      `${image("6235-040-12", "pos6")}?v=20260622131939`,
      `${image("6235-040-12", "pos1")}?v=20260622131939`,
    ]);
    expect(result.products[0]?.sourceModelCode).toBe("6235");
    expect(result.products[0]?.variants[0]?.sku).toBe("6235-040-12");
    expect(auditFootwearLeakage(result.products)).toEqual([]);
    expect(auditModelFamilySafety(result.products).ok).toBe(true);
    expect(evaluateOfficialSourceCoverage({ ...result, acceptedProductCount: result.products.length }).full).toBe(true);
  });

  it.each([
    ["duplicate", listing(ellyBoot + ellyBoot), "VAGABOND_DUPLICATE_PRODUCT:6235-040-12"],
    ["count", listing(ellyBoot, 2), "VAGABOND_COUNT_MISMATCH:1/2"],
    ["pagination", listing(ellyBoot + ellyPump, 2, '<link rel="next" href="https://www.vagabond.com/us/women/footwear/?page=2">'), "VAGABOND_UNEXPECTED_PAGINATION"],
    ["cap", listing("", VAGABOND_PRODUCT_CAP + 1), `VAGABOND_PAGE_CAP:${VAGABOND_PRODUCT_CAP + 1}`],
  ])("stops before product pages when the listing is %s", async (_name, html, error) => {
    const fetchText = transport(html);
    const result = await collectVagabond(config, { fetchText });
    expect(result.errors).toEqual([error]);
    expect(result.paginationExhausted).toBe(false);
    expect(result.sourceReportedProductCount).toBeNull();
    expect(fetchText).toHaveBeenCalledTimes(1);
    expect(result.hitCollectionCrawlCap).toBe(error.startsWith("VAGABOND_PAGE_CAP"));
  });

  it("stops on an access denial and records a timeout separately", async () => {
    const denied = vi.fn<OnboardingHttp["fetchText"]>(async (url) => ({ ok: false, status: 403, url, text: "Access denied" }));
    expect((await collectVagabond(config, { fetchText: denied })).errors).toEqual(["VAGABOND_ACCESS_DENIED:403"]);
    expect(denied).toHaveBeenCalledTimes(1);
    const challenge = vi.fn<OnboardingHttp["fetchText"]>(async (url) => ({ ok: true, status: 200, url, text: "<html>captcha</html>" }));
    expect((await probeVagabond({ fetchText: challenge })).blocker).toBe("VAGABOND_ACCESS_DENIED:challenge");
    const timedOut = vi.fn<OnboardingHttp["fetchText"]>(async (url) => ({ ok: false, status: 0, url, text: "", error: "The operation was aborted due to timeout" }));
    expect((await collectVagabond(config, { fetchText: timedOut })).errors).toEqual(["VAGABOND_TIMEOUT"]);
    const firstProductDenied = vi.fn<OnboardingHttp["fetchText"]>(async (url) => url === root
      ? { ok: true, status: 200, url, text: listing(ellyBoot + ellyPump) }
      : { ok: false, status: 429, url, text: "rate limit" });
    const stopped = await collectVagabond(config, { fetchText: firstProductDenied });
    expect(stopped.errors).toEqual(["VAGABOND_ACCESS_DENIED:429"]);
    expect(firstProductDenied.mock.calls.map(([url]) => url)).toEqual([root, `${VAGABOND_ORIGIN}/us/elly-6235-040-12/`]);
  });

  it("fails a gallery that is not the exact published rendition", async () => {
    const fetchText = vi.fn<OnboardingHttp["fetchText"]>(async (url) => ({
      ok: true, status: 200, url,
      text: url === root ? listing(ellyBoot + ellyPump) : productPage("6235-040-12", "elly", ["pos1"]).replace("2048w", "924w"),
    }));
    expect((await collectVagabond(config, { fetchText })).errors).toEqual(["VAGABOND_GALLERY_IMAGE:6235-040-12:pos1"]);
  });

  it("classifies the official model traits", () => {
    expect(vagabondFootwearCategory("SHOES", "T-BARS", "")).toEqual({ category: "MARY_JANE", label: "Mary Janes" });
    expect(vagabondFootwearCategory("SANDALS", "THONGS", "")).toEqual({ category: "THONG", label: "Thong" });
    expect(vagabondFootwearCategory("SHOES", "DERBYS", "LACE_UP")).toEqual({ category: "OTHER_FOOTWEAR", label: "Shoes" });
  });

  it("lets the registered official source through selection and rejects a substitute", () => {
    const entry = (sourceUrl: string): BrandOnboardingQueueEntry => ({
      slug: VAGABOND_SLUG, brand: "VAGABOND", sourceUrl, priority: 11, status: "CUSTOM_ADAPTER_REQUIRED",
      attempts: 3, lastAttemptAt: null, nextRetryAt: "2099-01-01T00:00:00.000Z", detectedPlatform: "UNKNOWN",
      collectorStrategy: "none", blocker: "Shopify products.json did not yield women's footwear", productsFound: 0,
      activatedAt: null, notes: null,
    });
    const queue = (sourceUrl: string): BrandOnboardingQueueFile => ({
      version: 1, updatedAt: "2026-11-30T00:00:00.000Z",
      policy: { maxAttemptsPerRun: 25, maxActivationsPerRun: 3, retryDays: 7 }, entries: [entry(sourceUrl)],
    });
    expect(selectQueueCandidates(queue(VAGABOND_ORIGIN), { only: [VAGABOND_SLUG] }).map((item) => item.slug)).toEqual([VAGABOND_SLUG]);
    expect(selectQueueCandidates(queue("https://shop.example"))).toEqual([]);
  });
});
