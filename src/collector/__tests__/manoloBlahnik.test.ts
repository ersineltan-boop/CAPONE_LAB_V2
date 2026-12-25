import { describe, expect, it } from "vitest";

import {
  MANOLO_ORIGIN,
  MANOLO_STYLE_URL,
  collectManoloBlahnik,
  decideManoloPublish,
  manoloFootwearCategory,
  type ManoloHttp,
  type ManoloHttpResult,
} from "../manoloBlahnik";

const SHOE = {
  id: "110444",
  slug: "amalfa",
  model: "AMALFA",
  colorway: "Cream Satin Pleat Detail Pumps",
  sku: "426-2463-0001",
};

function productUrl(slug: string, id: string): string {
  return `${MANOLO_ORIGIN}/us/${slug}-${id}.html`;
}

function image(slug: string, shot: string): string {
  return `${MANOLO_ORIGIN}/media/catalog/product/cache/abc/1/b/${shot}_designer-women-${slug}_${shot}.jpg`;
}

function tile(input: { slug: string; id: string; model: string; colorway: string }): string {
  const label = `${input.model}, ${input.colorway} - US$1,285.00 - click here to open this product page`;
  return `<a href="${productUrl(input.slug, input.id)}" aria-label="${label}" class="product photo product-item-photo">`;
}

function counters(total: number): string {
  return `<input type="hidden" name="products-counter" value="${total}">
    <input type="hidden" name="products-filtered-counter" value="${total}">`;
}

function listing(tiles: string, total: number, nextUrl?: string): string {
  const next = nextUrl ? `<button data-url="${nextUrl}">Load more</button>` : "";
  return `<html><body>${counters(total)}${tiles}${next}</body></html>`;
}

function pageJson(tiles: string, total: number, nextUrl?: string): string {
  return JSON.stringify({ productsHtml: listing(tiles, total, nextUrl) });
}

function productPage(input: typeof SHOE, extras = ""): string {
  const jpg = image(input.slug, "50");
  const webp = jpg.replace(/\.jpg$/, ".webp");
  return `<html><head>
    <link rel="canonical" href="${productUrl(input.slug, input.id)}">
    <script type="application/ld+json">{"@type":"Product","name":"${input.model}","sku":"${input.sku}"}</script>
  </head><body>
    <img src="${jpg}">
    <img src="${webp}">
    <img src="${MANOLO_ORIGIN}/media/catalog/product/cache/abc/other-bag.jpg">
    <script>function initConfigurableSwatchOptions_${input.id}() { const jsonConfig = {"attributes":{"217":{"id":"217","code":"size","label":"Size","options":[
      {"id":"65","label":"39","products":["110458"],"saleable":{"110458":true}},
      {"id":"66","label":"39.5","products":["110459"],"saleable":{"110459":false}}
    ]}}}; }</script>
    ${extras}
  </body></html>`;
}

function mockHttp(routes: Record<string, Partial<ManoloHttpResult>>): ManoloHttp {
  return {
    async fetchText(url) {
      const route = routes[url];
      if (!route) return { ok: false, status: 404, text: "", url, location: null };
      return {
        ok: route.ok ?? (route.status ?? 200) < 400,
        status: route.status ?? 200,
        text: route.text ?? "",
        url: route.url ?? url,
        location: route.location ?? null,
        error: route.error,
      };
    },
  };
}

const NEXT = `${MANOLO_ORIGIN}/us/category/index/index?p=2&id=17`;

describe("Manolo Blahnik official US women's style", () => {
  it("reconciles one colorway with its own gallery, sizes and a baseline that is not NEW", async () => {
    const result = await collectManoloBlahnik(mockHttp({
      [MANOLO_STYLE_URL]: { text: listing(tile(SHOE), 1) },
      [productUrl(SHOE.slug, SHOE.id)]: { text: productPage(SHOE) },
    }));

    expect(result.errors).toEqual([]);
    expect(result.paginationExhausted).toBe(true);
    expect(result.listingSourceTotal).toBe(1);
    expect(result.products).toHaveLength(1);
    expect(result.products[0]).toMatchObject({
      brand: "MANOLO BLAHNIK",
      productName: "AMALFA Cream Satin Pleat Detail Pumps",
      color: "Cream Satin Pleat Detail Pumps",
      category: "PUMP",
      sourceModelCode: SHOE.sku,
      sourceCategoryId: "style",
      hasNewBadge: false,
      isNewArrivalsCollection: false,
      imageUrl: image(SHOE.slug, "50"),
    });
    expect(result.products[0]?.images).toEqual([image(SHOE.slug, "50")]);
    expect(result.products[0]?.sourceSizes).toEqual([
      { size: "39", displaySize: "39", sku: "110458", selectable: true },
      { size: "39.5", displaySize: "39.5", sku: "110459", selectable: false },
    ]);
    expect(result.products[0]?.productName).not.toMatch(/US\$/);
  });

  it("paginates until the official total and excludes a leather good", async () => {
    const clutch = {
      id: "200",
      slug: "clutch-mini",
      model: "MINI",
      colorway: "Black Satin Clutch",
    };
    const result = await collectManoloBlahnik(mockHttp({
      [MANOLO_STYLE_URL]: {
        text: `${listing(tile(SHOE), 2, NEXT)}
          <a data-url="${MANOLO_ORIGIN}/us/category/index/index?id=17"></a>
          <a data-url="${MANOLO_ORIGIN}/us/category/index/index/mbf/category/accessories?id=17"></a>`,
      },
      [NEXT]: { text: pageJson(tile(clutch), 2) },
      [productUrl(SHOE.slug, SHOE.id)]: { text: productPage(SHOE) },
    }));

    expect(result.errors).toEqual([]);
    expect(result.listingSourceTotal).toBe(2);
    expect(result.rawProductUrlsDiscovered).toBe(2);
    expect(result.products.map((product) => product.productUrl)).toEqual([productUrl(SHOE.slug, SHOE.id)]);
    expect(result.exclusions).toEqual([{
      productUrl: productUrl(clutch.slug, clutch.id),
      modelCode: clutch.id,
      name: clutch.colorway,
      reason: "non-footwear",
    }]);
    expect(result.products.length + result.exclusions.length).toBe(result.listingSourceTotal);
  });

  it("classifies official style names", () => {
    expect(manoloFootwearCategory("Black Suede Knee High Boots")).toBe("BOOT");
    expect(manoloFootwearCategory("Black Calf Leather Crystal Buckle Ankle Boots")).toBe("ANKLE_BOOT");
    expect(manoloFootwearCategory("Cream Satin Pleat Detail Pumps")).toBe("PUMP");
  });

  it("fails closed when the style total changes or a page repeats", async () => {
    const changed = await collectManoloBlahnik(mockHttp({
      [MANOLO_STYLE_URL]: { text: listing(tile(SHOE), 2, NEXT) },
      [NEXT]: { text: pageJson(tile({ ...SHOE, id: "110999", slug: "other" }), 3) },
    }));
    expect(changed.errors).toEqual(["MANOLO_STOREFRONT_CHANGED"]);
    expect(changed.paginationExhausted).toBe(false);
    expect(changed.products).toEqual([]);

    const repeated = await collectManoloBlahnik(mockHttp({
      [MANOLO_STYLE_URL]: { text: listing(tile(SHOE), 2, NEXT) },
      [NEXT]: { text: pageJson(tile(SHOE), 2) },
    }));
    expect(repeated.errors).toEqual([`MANOLO_REPEATED_PAGE:${NEXT}`]);
  });

  it("fails closed on access denial, a foreign gallery and an unproven type", async () => {
    const denied = await collectManoloBlahnik(mockHttp({
      [MANOLO_STYLE_URL]: { status: 403, ok: false, text: "access denied" },
    }));
    expect(denied.errors).toEqual(["MANOLO_ACCESS_DENIED:403"]);
    expect(decideManoloPublish({
      errors: denied.errors,
      paginationExhausted: denied.paginationExhausted ?? false,
      accepted: denied.products.length,
      previousAccepted: 10,
    })).toEqual({ publish: false, retainPrevious: true, blocker: "MANOLO_ACCESS_DENIED:403" });

    const foreign = await collectManoloBlahnik(mockHttp({
      [MANOLO_STYLE_URL]: { text: listing(tile(SHOE), 1) },
      [productUrl(SHOE.slug, SHOE.id)]: {
        text: productPage(SHOE).replaceAll(`-${SHOE.slug}_`, "-other_"),
      },
    }));
    expect(foreign.errors).toEqual([`MANOLO_GALLERY_MISSING:${SHOE.slug}`]);

    const unproven = await collectManoloBlahnik(mockHttp({
      [MANOLO_STYLE_URL]: {
        text: listing(tile({ ...SHOE, colorway: "Cream Satin Pleat Detail" }), 1),
      },
    }));
    expect(unproven.errors).toEqual([`MANOLO_UNPROVEN_TYPE:${SHOE.id}:Cream Satin Pleat Detail`]);
  });

  it("fails closed instead of choosing between duplicate size SKUs or stock states", async () => {
    const ambiguousPage = productPage(SHOE).replace(
      '{"id":"65","label":"39","products":["110458"],"saleable":{"110458":true}}',
      '{"id":"65","label":"39","products":["110458","110460"],"saleable":{"110458":true,"110460":false}}',
    );
    const result = await collectManoloBlahnik(mockHttp({
      [MANOLO_STYLE_URL]: { text: listing(tile(SHOE), 1) },
      [productUrl(SHOE.slug, SHOE.id)]: { text: ambiguousPage },
    }));

    expect(result.errors).toEqual([`MANOLO_SIZE_IDENTITY:${SHOE.id}`]);
    expect(result.paginationExhausted).toBe(false);
    expect(result.products).toEqual([]);
  });

  it("fails closed when the official next page is missing", async () => {
    const result = await collectManoloBlahnik(mockHttp({
      [MANOLO_STYLE_URL]: { text: listing(tile(SHOE), 2, NEXT) },
      [NEXT]: { status: 404, ok: false, text: "not found" },
    }));
    expect(result.errors).toEqual([`MANOLO_HTTP:404:${NEXT}`]);
    expect(result.paginationExhausted).toBe(false);
    expect(result.products).toEqual([]);
    expect(result.listingSourceTotal).toBe(2);
  });

  it("fails closed when the product page leaves the official storefront", async () => {
    const result = await collectManoloBlahnik(mockHttp({
      [MANOLO_STYLE_URL]: { text: listing(tile(SHOE), 1) },
      [productUrl(SHOE.slug, SHOE.id)]: { status: 302, ok: false, location: "https://example.com/us/amalfa-110444.html" },
    }));
    expect(result.errors).toEqual(["MANOLO_SCOPE_REDIRECT:https://example.com/us/amalfa-110444.html"]);
    expect(result.products).toEqual([]);
  });
});

describe("Manolo product metadata", () => {
  const run = (html: string) => collectManoloBlahnik(mockHttp({
    [MANOLO_STYLE_URL]: { text: listing(tile(SHOE), 1) },
    [productUrl(SHOE.slug, SHOE.id)]: { text: html },
  }));
  it("accepts a multiline CMS description only with independently matching product identity", async () => {
    const html = productPage(SHOE).replace('"sku":',
      '"description":"/*&quot;*/.hcms-product-110444-block {\r\n\tdisplay: block\n}\nCream satin \\"pump\\"","sku":');
    const result = await run(html);
    expect(result.errors).toEqual([]);
    expect(result.products[0]?.sourceModelCode).toBe(SHOE.sku);
    expect(result.endListingTotal).toBe(1);
    expect((await run(html.replace('"AMALFA"', '"OTHER"'))).products).toEqual([]);
    expect((await run(html.replace('426-', '426-\n'))).products).toEqual([]);
    expect((await run(html.replace('display:', '"display":'))).products).toEqual([]);
  });
  it("does not ignore a second product hidden by multiline descriptions", async () => {
    const second = '<script type="application/ld+json">{"@type":"Product","name":"AMALFA","description":"a\nb","sku":"2"}</script>';
    const result = await run(productPage(SHOE, second));
    expect(result.products).toEqual([]);
    expect(result.errors).toEqual(["MANOLO_PRODUCT_IDENTITY"]);
    expect(result.endListingTotal).toBeNull();
  });
});

describe("Manolo image ownership", () => {
  const shoe = { ...SHOE, model: "SULALTROSA", slug: "sulaltrosa-fmc", colorway: "Black Calf Leather Ankle Boots" };
  const shot = (finish: string, n: string) => image(finish + "-sulaltrosa", n);
  const first = shot("black-boots","50"), second = shot("black-boots","52");
  const other = shot("grey-boots","55");
  const run = (cover: string, extra = "") => {
    const html = productPage(shoe).replaceAll("women-sulaltrosa-fmc_", "women-black-boots-sulaltrosa_")
      .replace("</head>", '<meta property="og:image" content="' + cover + '">' + extra + '</head>')
      + '<img src="' + second + '"><img src="' + other + '">';
    return collectManoloBlahnik(mockHttp({
      [MANOLO_STYLE_URL]: { text: listing(tile(shoe), 1) },
      [productUrl(shoe.slug, shoe.id)]: { text: html },
    }));
  };
  it("uses the primary finish even when a related colorway shares the model", async () => {
    const r = await run(first);
    expect(r.errors).toEqual([]);
    expect(r.products[0]?.images).toEqual([first, second]);
    expect(r.endListingTotal).toBe(1);
  });
  it("rejects a mismatched cover, ambiguous colors and a foreign image host", async () => {
    expect((await run(first.replace("sulaltrosa", "other"))).products).toEqual([]);
    expect((await run(first, '<meta property="og:image" content="' + other + '">')).products).toEqual([]);
    expect((await run(first.replace("www.manoloblahnik.com","example.com"))).products).toEqual([]);
  });
});

it("allows the exact model with height in a primary photo when the URL uses a finish code", async () => {
  const variant = { ...SHOE, model: "Hangisi 90", slug: "hangisi-pnk", colorway: "Dark Red Satin Jewel Buckle Pumps" };
  const photo = image("dark-red-hangisi-90", "50");
  const html = productPage(variant).replaceAll("women-hangisi-pnk_", "women-dark-red-hangisi-90_")
    .replace("</head>", '<meta property="og:image" content="' + photo + '"></head>') +
    '<img src="' + image("brown-hangisi-90","53") + '">';
  const run = (body: string) => collectManoloBlahnik(mockHttp({
    [MANOLO_STYLE_URL]: { text: listing(tile(variant), 1) },
    [productUrl(variant.slug, variant.id)]: { text: body },
  }));
  expect((await run(html)).products[0]?.images).toEqual([photo]);
  expect((await run(html.replace(/hangisi-90/g, "hangisi-70"))).products).toEqual([]);
});

it.each([
  ["black-nappa-leather-slingback-sandals", "Callasli", "black-nappa-leather-slingback-sandals-callasli", "50"],
  ["bb", "Bb 90", "brown-suede-bb-90", "50"],
  ["bb", "Bb", "beige-pointed-toe-bb", "dnu50"],
  ["susa", "Susa", "graphite-flat-sandals-susa-", "50"],
])("uses the official finish for %s (%s)", async (slug, model, stem, shot) => {
  const shoe = { ...SHOE, slug, model, colorway: "Leather Pumps" };
  const cover = image(stem, "50").replace("_50.jpg", "_" + shot + ".jpg");
  const html = productPage(shoe).replace("</head>", '<meta property="og:image" content="' + cover + '"></head>') +
    '<img src="' + image(stem,"52") + '">';
  const r = await collectManoloBlahnik(mockHttp({
    [MANOLO_STYLE_URL]: { text: listing(tile(shoe), 1) },
    [productUrl(shoe.slug, shoe.id)]: { text: html },
  }));
  expect(r.errors).toEqual([]);
  expect(r.products[0]?.images).toEqual([cover, image(stem, "52")]);
});
