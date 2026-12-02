import { describe, expect, it } from "vitest";
import { prepareFirstBrandBaseline } from "../../onboarding/activate";
import { auditFootwearLeakage, evaluateOfficialSourceCoverage, evaluateQualityGate } from "../../onboarding/validate";
import { extractStyleIdentity } from "../../modelFamily/styleCode";
import { collectCandidateToStaging } from "../../onboarding/collect";
import { probeBrandSource } from "../../onboarding/probe";
import {
  UNISA_LISTING_URL,
  collectUnisa,
  isUnisaNonFootwear,
  parseUnisaColorAjax,
  parseUnisaListing,
  parseUnisaMenu,
  parseUnisaProductPage,
  unisaAccessStopped,
  unisaRefreshDecision,
  type UnisaHttp,
} from "../unisa";

const loafers = "https://www.unisa-europa.com/en-GB/women-shoes/Loafers/";
const pumps = "https://www.unisa-europa.com/en-GB/women-shoes/court-shoes/";
const shoeCare = "https://www.unisa-europa.com/en-GB/hottest/shoe-care/";
const productUrl = "https://www.unisa-europa.com/en-GB/dimas-f26-bs-10729";

function page(body: string, canonical: string): string {
  return `<!DOCTYPE html><html lang="en"><head><script>dataLayer.push({web_country:"GB", web_language:"en"});</script><link rel="canonical" href="${canonical}"><script src="https://www.google.com/recaptcha/api.js?render=abc"></script></head><body>${body}</body></html>`;
}

const listingHtml = page(`
<a class="titulo-box" href="https://www.unisa-europa.com/en-GB/women-shoes/"><span class="titulo-value">Women's shoes</span></a>
<div class="subelements-menu-box">
<a class="titulo-submenu" href="https://www.unisa-europa.com/en-GB/women-shoes/"><span class="titulo-value">See all</span></a>
<a class="titulo-submenu" href="${loafers}"><span class="titulo-value">Loafers</span></a>
<a class="titulo-submenu" href="${pumps}"><span class="titulo-value">Pumps</span></a>
<a class="titulo-submenu" href="${shoeCare}"><span class="titulo-value">Shoe Care</span></a>
</div>
<li class="element-menu">Handbags</li>
<li id="product-10729" class="grid item product simple slider-active">
<a class="image-wrapper" href="${productUrl}?color=BROWN"></a>
<a class="product-name-wrapper" href="${productUrl}?color=BROWN"><h3 class="product-name">Sporty loafer</h3></a>
<div data-id="10729" data-color="792" data-colorname="BROWN"></div>
<span class="product-price discount">£ 103.92</span>
</li>
<li id="product-10729" class="grid item product full-width"><a class="product-name-wrapper" href="${productUrl}?color=BROWN"><h3 class="product-name">Sporty loafer</h3></a></li>
<li id="product-10647" class="grid item product simple">
<a class="product-name-wrapper" href="https://www.unisa-europa.com/en-GB/zmadai-f26-bs-10647"><h3 class="product-name">Split leather hobo bag</h3></a>
</li>
<script>productsLeft = [{"name":"Sporty loafer","id":10729,"url":"${productUrl}","tags":[{"text":"New"}],"price":{"percent":20},"colors":{"792":{"nameUrl":"BROWN","idColor":792},"997":{"nameUrl":"MISTRAL","idColor":997}}}];</script>
`, UNISA_LISTING_URL);

const categoryHtml = page(`
<li id="product-10729" class="grid item product simple">
<a class="product-name-wrapper" href="${productUrl}?color=BROWN"><h3 class="product-name">Sporty loafer</h3></a>
<div data-id="10729" data-color="792" data-colorname="BROWN"></div>
</li>
<script>productsLeft = [];</script>
`, loafers);

const emptyHtml = (canonical: string) => page(`<script>productsLeft = [];</script>`, canonical);

const productHtml = page(`
<ol>
<li><span itemprop="name">Unisa</span></li>
<li><span itemprop="name">Women's shoes</span></li>
<li><span itemprop="name">Loafers</span></li>
<li><span itemprop="name">Sporty loafer</span></li>
</ol>
<h1 class="product-title">Sporty loafer</h1>
<div class="images-product">
<a href="https://www.unisa-europa.com/en-GB/../uploads/mocasines-dimas-f26-bs-brown-f77a1.jpg"></a>
<a href="https://www.unisa-europa.com/uploads/mocasines-dimas-f26-bs-brown-66b38.jpg?t=w_650"></a>
</div>
<div class="product-detail">
<span class="product-reference">DIMAS_F26_BS</span>
<meta itemprop="sku" content="DIMAS_F26_BS" />
<input id="idProduct" value="10729" />
<ul>
<li class="product-color selected js-change-color" data-id="792" data-name="Brown"><span class="title-color">Brown</span></li>
<li class="product-color js-change-color" data-id="997" data-name="Brown"><span class="title-color">Brown</span></li>
</ul>
<div class="js-composition">Outer material: Leather Heel height: 2 cm Toecap: Rounded Color: Brown (Brown)</div>
</div>
`, productUrl);

const ajax = JSON.stringify({
  data: {
    images: `<div class="images-product"><a href="https://www.unisa-europa.com/uploads/mocasines-dimas-f26-bs-mistral-2da5e.jpg"></a><a href="https://www.unisa-europa.com/uploads/mocasines-dimas-f26-bs-mistral-54081.jpg"></a></div>`,
    features: "Outer material: Suede Heel height: 2 cm Toecap: Rounded Color: MISTRAL (Brown)",
  },
});

function http(overrides: { listing?: string; product?: string; status?: number } = {}): { http: UnisaHttp; requested: string[] } {
  const requested: string[] = [];
  return {
    requested,
    http: {
      async fetchText(url) {
        requested.push(url);
        if (overrides.status && requested.length === 1) return { ok: false, status: overrides.status, url, text: "Access Denied" };
        if (url === UNISA_LISTING_URL) return { ok: true, status: 200, url, text: overrides.listing ?? listingHtml };
        if (url.startsWith(loafers)) return { ok: true, status: 200, url, text: categoryHtml };
        if (url.startsWith(pumps)) return { ok: true, status: 200, url, text: emptyHtml(pumps) };
        if (url.startsWith(shoeCare)) return { ok: true, status: 200, url, text: emptyHtml(shoeCare) };
        if (url.includes("type=ajax")) return { ok: true, status: 200, url, text: ajax };
        if (url.startsWith(productUrl)) return { ok: true, status: 200, url, text: overrides.product ?? productHtml };
        return { ok: false, status: 404, url, text: "" };
      },
    },
  };
}

describe("UNISA en-GB women's footwear", () => {
  it("routes official onboarding through the same UK catalog and gallery checks", async () => {
    const sourceUrl = new URL(UNISA_LISTING_URL).origin;
    const http = {
      async fetchText(url: string) {
        return { ok: true, status: 200, url, text: listingHtml };
      },
    };
    const probe = await probeBrandSource({ slug: "unisa", brand: "UNISA", sourceUrl, http });
    expect(probe).toMatchObject({
      status: "VALIDATING",
      locale: "en-GB",
      footwearPaths: ["/en-GB/women-shoes/"],
    });
    const blocked = await collectCandidateToStaging({
      slug: "unisa",
      brand: "UNISA",
      sourceUrl,
      probe,
      http: { async fetchText(url) { return { ok: true, status: 202, url, text: "challenge" }; } },
    });
    expect(blocked.products).toEqual([]);
    expect(blocked.errors).toEqual(["UNISA_ACCESS:202"]);
  });

  it("keeps bags, shoe care and a repeated editorial card out of the colorway identity", () => {
    expect(isUnisaNonFootwear("Leather ankle boot with a track sole", productUrl)).toBeNull();
    expect(isUnisaNonFootwear("Leather soles with latex foam")).toBe("care");
    expect(isUnisaNonFootwear("Split leather hobo bag")).toBe("bag");
    expect(isUnisaNonFootwear("Fluffy scarf")).toBe("bag");
    expect(isUnisaNonFootwear("Handmade Natural Fiber Hat")).toBe("bag");
    expect(auditFootwearLeakage([{
      source: "unisa",
      brand: "UNISA",
      productName: "Round toe loafer",
      productUrl: "https://www.unisa-europa.com/en-GB/dalcy-f25-vl-9932?color=JEANS",
      imageUrl: null,
      category: "LOAFER",
      color: "JEANS",
      material: null,
      toeShape: null,
      heelType: null,
      heelHeight: null,
      details: null,
      discoveredAt: "2026-11-30T00:00:00.000Z",
      sourceProductType: "Loafers",
      collectionPath: "/en-GB/women-shoes/Loafers/",
      variants: [],
    }, {
      source: "unisa",
      brand: "UNISA",
      productName: "Dress sandal with a platform",
      productUrl: "https://www.unisa-europa.com/en-GB/over-26-ks-10245?color=BLACK",
      imageUrl: null,
      category: "SANDAL",
      color: "BLACK",
      material: null,
      toeShape: null,
      heelType: null,
      heelHeight: null,
      details: null,
      discoveredAt: "2026-11-30T00:00:00.000Z",
      sourceProductType: "Sandals",
      collectionPath: "/en-GB/women-shoes/sandals/",
      variants: [],
    }])).toEqual([]);
    const menu = parseUnisaMenu(listingHtml);
    expect(menu.errors).toEqual([]);
    expect(menu.footwear.map((link) => link.label)).toEqual(["Loafers", "Pumps"]);
    expect(menu.shoeCare?.path).toBe("/en-GB/hottest/shoe-care/");
    const listing = parseUnisaListing(listingHtml);
    expect(listing.errors).toEqual([]);
    expect(listing.models.get(10729)?.colors.get(997)?.nameUrl).toBe("MISTRAL");
    expect([...listing.models.keys()]).toEqual([10729, 10647]);
    expect(listing.orderedCards.filter((card) => card.id === 10729)).toEqual([{ id: 10729, colorId: 792 }]);
    const dusk = parseUnisaListing(`<li id="product-9" class="grid item product simple"><a class="product-name-wrapper" href="https://www.unisa-europa.com/en-GB/lotina-nto-9?color=DUSK+ROSE"><h3 class="product-name">Pump</h3></a><div data-color="919" data-colorname="DUSK+ROSE"></div></li><script>productsLeft = [{"id":9,"name":"Pump","url":"https://www.unisa-europa.com/en-GB/lotina-nto-9","colors":{"919":{"idColor":919,"nameUrl":"DUSK+ROSE"}}}];</script>`);
    expect(dusk.errors).toEqual([]);
    expect(dusk.models.get(9)?.colors.get(919)?.nameUrl).toBe("DUSK ROSE");
    expect(parseUnisaColorAjax(JSON.stringify({
      data: {
        images: `<div class="images-product"><a href="https://www.unisa-europa.com/uploads/lotina-nto-dusk-1.jpg"></a><a href="https://www.unisa-europa.com/uploads/lotina-nto-dusk-2.jpg"></a></div>`,
        features: "Outer material: Leather Color: DUSK ROSE (Pink)",
      },
    }), "lotina-nto", 919)?.token).toBe("DUSK ROSE");
  });

  it("verifies both color galleries on the product page and treats the import as a baseline", async () => {
    const fixture = http();
    const result = await collectUnisa({ http: fixture.http, concurrency: 1 });
    expect(result.errors).toEqual([]);
    expect(result.firstPageConfirmed).toBe(true);
    expect(result.accessStopped).toBe(false);
    expect(result.excludedBags).toBe(1);
    expect(result.duplicateCount).toBeGreaterThan(0);
    expect(result.footwearListingColorways).toBe(2);
    expect(result.salePricedListingColorways).toBe(2);
    expect(result.products.map((product) => product.productUrl)).toEqual([
      `${productUrl}?color=BROWN`,
      `${productUrl}?color=MISTRAL`,
    ]);
    expect(result.products[0]).toMatchObject({
      source: "unisa",
      sourceModelCode: "DIMAS_F26_BS",
      category: "LOAFER",
      sourceCategoryName: "Loafers",
      color: "BROWN",
      material: "Leather",
      heelHeight: "2 cm",
      toeShape: "Rounded",
      hasNewBadge: true,
      variants: [{ sku: "DIMAS_F26_BS-BROWN" }],
    });
    expect(result.products[0]?.images).toEqual([
      "https://www.unisa-europa.com/uploads/mocasines-dimas-f26-bs-brown-f77a1.jpg",
      "https://www.unisa-europa.com/uploads/mocasines-dimas-f26-bs-brown-66b38.jpg",
    ]);
    expect(result.products[1]?.images?.[0]).toContain("mistral-2da5e.jpg");
    expect(fixture.requested.filter((url) => url.includes("type=ajax"))).toEqual([`${productUrl}?color=997&type=ajax`]);
    expect(evaluateOfficialSourceCoverage({ ...result, acceptedProductCount: result.products.length }).full).toBe(true);
    expect(auditFootwearLeakage(result.products)).toEqual([]);
    const quality = evaluateQualityGate(result.products);
    expect(quality.ok).toBe(true);
    expect(quality.families).toBe(1);
    const baseline = prepareFirstBrandBaseline(result.products);
    expect(baseline.every((product) => product.hasNewBadge === false && product.isNewArrivalsCollection === false)).toBe(true);
    expect(extractStyleIdentity({ source: "unisa", sourceModelCode: "DIMAS_F26_BS", variants: [{ sku: "DIMAS_F26_BS-MISTRAL" }] } as never)).toEqual({
      code: "DIMAS_F26_BS",
      verified: true,
    });
  });

  it("rejects a product page without its own gallery", async () => {
    const parsed = parseUnisaProductPage(productHtml.replace(/mocasines-dimas-f26-bs-brown-[a-z0-9]+\.jpg/g, "banner.jpg"), productUrl);
    expect(parsed.colors[0]?.images).toEqual([]);
    const result = await collectUnisa({ http: http({ product: productHtml.replaceAll("mocasines-dimas-f26-bs-brown-f77a1.jpg", "banner.jpg").replaceAll("mocasines-dimas-f26-bs-brown-66b38.jpg", "banner-2.jpg") }).http });
    expect(result.products).toEqual([]);
    expect(result.errors.some((error) => error.startsWith("UNISA_GALLERY"))).toBe(true);
    expect(evaluateOfficialSourceCoverage({ ...result, acceptedProductCount: 0 }).full).toBe(false);
  });

  it("does not keep a handbag that was only identified on its product page", async () => {
    const handbag = productHtml
      .replaceAll("Sporty loafer", "Small leather case")
      .replaceAll("Loafers", "Handbags");
    const result = await collectUnisa({
      http: http({
        listing: listingHtml.replace("Sporty loafer", "Small leather case"),
        product: handbag,
      }).http,
    });
    expect(result.products).toEqual([]);
    expect(result.excludedByProductPage).toBe(1);
    expect(result.excludedColorways.map((colorway) => colorway.reason)).toEqual(["not-footwear", "not-footwear"]);
    expect(result.excludedColorways.map((colorway) => colorway.sku)).toEqual(["DIMAS_F26_BS-BROWN", "DIMAS_F26_BS-MISTRAL"]);
    expect(result.errors).toEqual([]);
    expect(result.footwearListingColorways).toBe(2);
    expect(evaluateOfficialSourceCoverage({ ...result, acceptedProductCount: 0 }).full).toBe(false);
  });

  it("records both outlet colorways and keeps a complete official gallery out of the footwear count", async () => {
    const outletUrl = "https://www.unisa-europa.com/en-GB/cuzzi-yak-10196";
    const outletListing = listingHtml.replace(
      "productsLeft = [",
      `productsLeft = [{"name":"Furry Mary Janes","id":10196,"url":"${outletUrl}","tags":[],"price":{"percent":0},"colors":{"17":{"nameUrl":"BLACK","idColor":17},"85":{"nameUrl":"IVORY","idColor":85}}},`,
    );
    const outletPage = page(`
<ol>
<li><span itemprop="name">Unisa</span></li>
<li><span itemprop="name">Outlet</span></li>
<li><span itemprop="name">Women's shoes</span></li>
<li><span itemprop="name">Furry Mary Janes</span></li>
</ol>
<h1 class="product-title">Furry Mary Janes</h1>
<div class="images-product">
<a href="https://www.unisa-europa.com/uploads/sandalias-cuzzi-yak-black-63504.jpg"></a>
<a href="https://www.unisa-europa.com/uploads/sandalias-cuzzi-yak-black-0d37d.jpg"></a>
</div>
<div class="product-detail">
<span class="product-reference">CUZZI_YAK</span>
<meta itemprop="sku" content="CUZZI_YAK" />
<input id="idProduct" value="10196" />
<ul><li class="product-color selected" data-id="17"></li><li class="product-color" data-id="85"></li></ul>
<div class="js-composition">Color: Black (Black)</div>
</div>
`, outletUrl);
    const ivory = JSON.stringify({
      data: {
        images: `<div class="images-product"><a href="https://www.unisa-europa.com/uploads/sandalias-cuzzi-yak-ivory-bd6e5.jpg"></a><a href="https://www.unisa-europa.com/uploads/sandalias-cuzzi-yak-ivory-52869.jpg"></a><a href="https://www.unisa-europa.com/uploads/sandalias-cuzzi-yak-ivory-9df02.jpg"></a><a href="https://www.unisa-europa.com/uploads/sandalias-cuzzi-yak-ivory-847af.jpg"></a><a href="https://www.unisa-europa.com/uploads/sandalias-cuzzi-yak-ivory-61eb0.jpg"></a></div>`,
        features: "Color: Ivory (White)",
      },
    });
    const transport = http({ listing: outletListing });
    const result = await collectUnisa({
      concurrency: 1,
      http: {
        async fetchText(url) {
          if (url.startsWith(outletUrl) && url.includes("type=ajax")) return { ok: true, status: 200, url, text: ivory };
          if (url.startsWith(outletUrl)) return { ok: true, status: 200, url, text: outletPage };
          return transport.http.fetchText(url);
        },
      },
    });
    expect(result.errors).toEqual([]);
    expect(result.excludedColorways).toEqual([
      expect.objectContaining({
        sku: "CUZZI_YAK-BLACK",
        url: `${outletUrl}?color=BLACK`,
        reason: "outlet-only",
        galleryImages: 2,
        name: "Furry Mary Janes",
      }),
      expect.objectContaining({
        sku: "CUZZI_YAK-IVORY",
        url: `${outletUrl}?color=IVORY`,
        reason: "outlet-only",
        galleryImages: 5,
      }),
    ]);
    expect(result.products.map((product) => product.color)).toEqual(["BROWN", "MISTRAL"]);
    expect(result.footwearListingColorways).toBe(result.products.length + result.excludedColorways.length);
  });

  it("retries a color gallery after a transient server error", async () => {
    let ajaxAttempts = 0;
    const transport = http();
    const result = await collectUnisa({
      concurrency: 1,
      http: {
        async fetchText(url) {
          if (url.includes("type=ajax") && ajaxAttempts++ === 0) return { ok: false, status: 500, url, text: "" };
          return transport.http.fetchText(url);
        },
      },
    });
    expect(ajaxAttempts).toBeGreaterThan(1);
    expect(result.errors).toEqual([]);
    expect(result.products.map((product) => product.color)).toEqual(["BROWN", "MISTRAL"]);
  });

  it("stops on an unmapped women's category before product requests", async () => {
    const fixture = http({
      listing: listingHtml.replace("</div>", `<a class="titulo-submenu" href="https://www.unisa-europa.com/en-GB/women-shoes/clogs/"><span class="titulo-value">Clogs</span></a></div>`),
    });
    const result = await collectUnisa({ http: fixture.http });
    expect(result.errors).toContain("UNISA_UNMAPPED_CATEGORY:/en-GB/women-shoes/clogs/");
    expect(result.products).toEqual([]);
    expect(fixture.requested).toEqual([UNISA_LISTING_URL]);
  });

  it("stops on access denial or a challenge before later pages", async () => {
    expect(unisaAccessStopped(200, listingHtml)).toBe(false);
    expect(unisaAccessStopped(200, "<title>Attention Required</title><div class=\"cf-challenge\">verify you are human</div>")).toBe(true);
    for (const status of [401, 403, 429]) {
      const fixture = http({ status });
      const result = await collectUnisa({ http: fixture.http });
      expect(result.accessStopped).toBe(true);
      expect(result.paginationExhausted).toBe(false);
      expect(fixture.requested).toEqual([UNISA_LISTING_URL]);
      expect(unisaRefreshDecision({
        coverageFull: false,
        qualityOk: false,
        qualityCompleteness: null,
        firstPageConfirmed: false,
        accessStopped: true,
      })).toBe("retain-last-good");
    }
  });

  it("does not confirm coverage when the see-all order changes or the budget is spent", async () => {
    const changed = listingHtml.replace("data-color=\"792\"", "data-color=\"17\"");
    let reads = 0;
    const transport = http();
    const shifted = await collectUnisa({
      http: {
        async fetchText(url) {
          if (url === UNISA_LISTING_URL && ++reads > 1) return { ok: true, status: 200, url, text: changed };
          return transport.http.fetchText(url);
        },
      },
      concurrency: 1,
    });
    expect(shifted.errors).toContain("UNISA_FIRST_PAGE_CHANGED");
    expect(shifted.firstPageConfirmed).toBe(false);
    expect(shifted.paginationExhausted).toBe(false);
    expect(evaluateOfficialSourceCoverage({ ...shifted, acceptedProductCount: shifted.products.length }).full).toBe(false);

    let elapsed = 0;
    const timed = await collectUnisa({
      budgetMs: 5,
      now: () => elapsed,
      http: {
        async fetchText(url) {
          elapsed += 10;
          return { ok: true, status: 200, url, text: listingHtml };
        },
      },
    });
    expect(timed.requests).toBe(1);
    expect(timed.errors.some((error) => error.startsWith("UNISA_TIME_BUDGET"))).toBe(true);

    const capped = http();
    const limited = await collectUnisa({ http: capped.http, requestCap: 1 });
    expect(limited.requests).toBe(1);
    expect(capped.requested).toEqual([UNISA_LISTING_URL]);
    expect(limited.errors.some((error) => error.startsWith("UNISA_REQUEST_BUDGET"))).toBe(true);
    expect(limited.hitCollectionCrawlCap).toBe(true);
  });
});
