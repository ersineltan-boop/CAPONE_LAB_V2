import { describe, expect, it, vi } from "vitest";
import type { OnboardingHttp, OnboardingHttpResult } from "../../onboarding/http";
import { evaluateOfficialSourceCoverage } from "../../onboarding/validate";
import { prepareFirstBrandBaseline } from "../../onboarding/activate";
import {
  MANGO_CATEGORY_ID,
  MANGO_LISTING_URL,
  MANGO_LOCALE,
  collectMango,
  mangoAccessBlocked,
  mangoOfficialListingUrl,
  mangoPublishedProducts,
  mangoRefreshDecision,
  probeMango,
} from "../mango";

const CHECKPOINT = `<!DOCTYPE html><html><head><title>Vercel Security Checkpoint</title></head><body>Vercel Security Checkpoint</body></html>`;

function http(result: Omit<OnboardingHttpResult, "url"> & { url?: string }, calls = { n: 0 }): OnboardingHttp {
  return {
    fetchText: vi.fn(async () => {
      calls.n += 1;
      if (calls.n > 1) throw new Error("MANGO_EXTRA_REQUEST");
      return { url: MANGO_LISTING_URL, ...result };
    }),
  };
}

function coverageOf(result: Awaited<ReturnType<typeof collectMango>>) {
  return evaluateOfficialSourceCoverage({ ...result, acceptedProductCount: result.products.length });
}

describe("MANGO official women's footwear", () => {
  it("pins the Turkey locale and the official category id", () => {
    expect(MANGO_LOCALE).toBe("tr/tr");
    expect(MANGO_CATEGORY_ID).toBe("826dba0a");
    expect(mangoOfficialListingUrl(MANGO_LISTING_URL)).toBe(true);
    expect(mangoOfficialListingUrl("https://shop.mango.com/tr/tr/c/kadin/ayakkabı/826dba0a")).toBe(true);
    expect(mangoOfficialListingUrl("https://shop.mango.com/tr/tr/c/kadin/ayakkabı/826dba0a?page=2")).toBe(false);
    expect(mangoOfficialListingUrl("https://www.farfetch.com/tr/shopping/women/shoes")).toBe(false);
    expect(mangoOfficialListingUrl("https://www.levelshoes.com/tr_en/women/shoes")).toBe(false);
    expect(mangoOfficialListingUrl("https://shop.mango.com/tr/tr/c/erkek/ayakkabi/00000000")).toBe(false);
  });

  it("stops on the Vercel checkpoint and keeps last-good data", async () => {
    const calls = { n: 0 };
    const result = await collectMango(http({ ok: false, status: 429, text: CHECKPOINT }, calls));
    expect(calls.n).toBe(1);
    expect(result.errors).toEqual(["MANGO_ACCESS:429"]);
    expect(result.products).toEqual([]);
    expect(result.accessStopped).toBe(true);
    expect(result.catalogProven).toBe(false);
    expect(result.paginationExhausted).toBe(false);
    expect(result.sourceReportedProductCount).toBeNull();
    expect(result.hitCollectionCrawlCap).toBe(false);
    expect(coverageOf(result).full).toBe(false);
    const decision = mangoRefreshDecision({
      accessStopped: result.accessStopped,
      catalogProven: result.catalogProven,
      coverageFull: coverageOf(result).full,
    });
    expect(decision).toBe("retain-last-good");
    expect(mangoPublishedProducts(decision, result.products.map((product) => product.productUrl), ["last-good"])).toEqual([
      "last-good",
    ]);
    expect(prepareFirstBrandBaseline(result.products)).toEqual([]);
  });

  it.each([
    [401, "denied", "MANGO_ACCESS:401"],
    [403, "denied", "MANGO_ACCESS:403"],
    [708, "challenge", "MANGO_ACCESS:708"],
    [0, "", "MANGO_HTTP:0"],
  ])("fails closed for access status %s", async (status, text, error) => {
    const result = await collectMango(http({ ok: false, status, text, error: status === 0 ? "socket" : undefined }));
    expect(result.errors).toEqual([error]);
    expect(result.products).toEqual([]);
    expect(result.paginationExhausted).toBe(false);
    expect(result.sourceReportedProductCount).toBeNull();
    expect(coverageOf(result).full).toBe(false);
  });

  it("treats a checkpoint page served as HTTP 200 as an access block", async () => {
    const result = await collectMango(http({
      ok: true,
      status: 200,
      text: `${CHECKPOINT}<p>Tarayıcınız doğrulanamadı Kod 21</p>`,
    }));
    expect(result.errors).toEqual(["MANGO_ACCESS:200"]);
    expect(result.accessStopped).toBe(true);
    expect(coverageOf(result).full).toBe(false);
  });

  it("does not accept an unproven page as a finished catalog", async () => {
    const text = `<html><head><title>Ayakkabı | MANGO</title>
      <link rel="canonical" href="${MANGO_LISTING_URL}">
      <link rel="next" href="${MANGO_LISTING_URL}?page=2">
      </head><body>
      <p>248 ürün</p>
      <article class="new">NEW</article>
      <a href="https://shop.mango.com/tr/tr/p/kadin/ayakkabi/babet/ornek/12345678/99">Babet</a>
      <img src="https://media.mango.com/is/image/punto/12345678-99-900">
      <a href="https://shop.mango.com/tr/tr/p/erkek/ayakkabi/bot/erkek/87654321/01">Erkek bot</a>
      <a href="https://shop.mango.com/tr/tr/p/kiz-cocuk/ayakkabi/sandalet/cocuk/11111111/02">Çocuk</a>
      <a href="https://shop.mango.com/tr/tr/p/kadin/canta/omuz/canta/22222222/03">Çanta</a>
      <a href="https://shop.mango.com/tr/tr/p/kadin/taki/kupe/kupe/33333333/04">Küpe</a>
      <a href="https://shop.mango.com/tr/tr/p/ev/tekstil/yastik/44444444/05">Ev</a>
      </body></html>`;
    const result = await collectMango(http({ ok: true, status: 200, text }));
    expect(result.errors).toEqual(["MANGO_CATALOG_UNPROVEN"]);
    expect(result.products).toEqual([]);
    expect(result.catalogProven).toBe(false);
    expect(result.paginationExhausted).toBe(false);
    expect(result.sourceReportedProductCount).toBeNull();
    expect(result.rawProductUrlsDiscovered).toBe(0);
    expect(coverageOf(result).full).toBe(false);
    expect(result.products.some((product) => product.hasNewBadge || product.isNewArrivalsCollection)).toBe(false);
  });

  it("does not keep a changed or marketplace response as the official total", async () => {
    const first = await collectMango(http({
      ok: true,
      status: 200,
      text: "<html><title>Ayakkabı</title><p>120 ürün</p></html>",
    }));
    const changed = await collectMango(http({
      ok: true,
      status: 200,
      text: "<html><title>Ayakkabı</title><p>300 ürün</p></html>",
    }));
    const marketplace = await collectMango(http({
      ok: true,
      status: 200,
      url: "https://www.farfetch.com/tr/shopping/women/mango-shoes",
      text: "<html><title>MANGO shoes</title></html>",
    }));
    expect(first.errors).toEqual(["MANGO_CATALOG_UNPROVEN"]);
    expect(changed.errors).toEqual(["MANGO_CATALOG_UNPROVEN"]);
    expect(first.sourceReportedProductCount).toBeNull();
    expect(changed.sourceReportedProductCount).toBeNull();
    expect(marketplace.errors).toEqual(["MANGO_SCOPE"]);
    expect(marketplace.products).toEqual([]);
    expect(coverageOf(marketplace).full).toBe(false);
  });

  it("refuses a guessed product payload and does not mark a baseline as NEW", async () => {
    const payload = JSON.stringify({
      total: 2,
      items: [
        { id: "12345678", colorId: "99", name: "Babet", isNew: true, sizes: ["36", "37"] },
        { id: "87654321", colorId: "01", name: "Bot", isNew: true, sizes: ["38"] },
      ],
    });
    const result = await collectMango(http({ ok: true, status: 200, text: payload }));
    expect(result.errors).toEqual(["MANGO_CATALOG_UNPROVEN"]);
    expect(result.products).toEqual([]);
    expect(prepareFirstBrandBaseline(result.products).every((product) => product.hasNewBadge === false)).toBe(true);
    expect(mangoRefreshDecision({ accessStopped: false, catalogProven: false, coverageFull: true })).toBe("retain-last-good");
    expect(mangoRefreshDecision({ accessStopped: false, catalogProven: true, coverageFull: true })).toBe("accept");
  });

  it("probes only the official listing and reports the checkpoint", async () => {
    const fetchText = vi.fn<OnboardingHttp["fetchText"]>(async (url) => ({
      ok: false,
      status: 429,
      text: CHECKPOINT,
      url,
    }));
    const probe = await probeMango({ fetchText });
    expect(fetchText).toHaveBeenCalledTimes(1);
    expect(fetchText.mock.calls[0]?.[0]).toBe(MANGO_LISTING_URL);
    expect(probe).toMatchObject({
      status: "PRIORITY_BLOCKED",
      sourceUrl: "https://shop.mango.com",
      locale: "tr/tr",
      collectionPaths: [],
      footwearPaths: [],
      products: [],
      blocker: "MANGO_ACCESS:429",
    });
    expect(mangoAccessBlocked(429, CHECKPOINT)).toBe(true);
  });
});
