import { describe, expect, it } from "vitest";

import { probeBrandSource } from "../../onboarding/probe";
import type { OnboardingHttp } from "../../onboarding/http";
import {
  GANNI_ORIGIN,
  GANNI_SESSION_URL,
  GANNI_SHOES_URL,
  collectGanni,
  decideGanniPublish,
  ganniFootwearCategory,
  type GanniHttp,
  type GanniHttpResult,
} from "../ganni";

const SHOE = {
  id: "S270509937",
  model: "S2705",
  name: "Cleated Heeled Mid Chelsea Boots in Black Naplack",
  color: "Black",
  colorCode: "099",
  slug: "cleated-heeled-mid-chelsea-boots-in-black-naplack",
};

const LOCALE_MARKER = `<script type="application/json" id="ganni-locale">{"currentLocale":"en_DE","selectedCountry":{"country":{"selected":true,"countryCode":"DE"}}}</script>`;

function productUrl(model: string, slug: string): string {
  return `${GANNI_ORIGIN}/en-de/${slug}-${model}.html`;
}

function image(model: string, colorCode: string, index: number): string {
  return `https://www.ganni.com/dw/image/v2/AAWT_PRD/on/demandware.static/-/Sites-ganni-master-catalogue/default/dw1/images/images/packshots/${model}-${colorCode}-${index}.jpg`;
}

function listing(tiles: string, total: number, extra = ""): string {
  return `<html><head>
    <link rel="canonical" href="${GANNI_SHOES_URL}">
    <link rel="stylesheet" href="/on/demandware.static/Sites-ganni-Site/-/en_DE/v1/css/global.css">
    ${LOCALE_MARKER}
  </head><body>
    <div class="b-search-bar__count search-bar__count">${total} Products</div>
    <div class="b-search__counter">${Math.min(tiles.split("product-tile-").length - 1, total)} of ${total} products</div>
    ${tiles}
    ${extra}
  </body></html>`;
}

function tile(input: {
  id: string;
  model: string;
  name: string;
  color: string;
  slug: string;
  colorCode?: string;
  imageModel?: string;
}): string {
  const colorCode = input.colorCode ?? "099";
  const imageModel = input.imageModel ?? input.model;
  const images = [1, 2].map((index) => ({
    alt: `${input.name}, Leather, in colour ${input.color} - ${index} - GANNI`,
    url: image(imageModel, colorCode, index),
    title: `${input.name}, ${input.color}`,
  }));
  const href = `/en-de/${input.slug}-${input.model}.html`;
  return `<article id="product-tile-${input.id}" class="b-tile">
    <div data-analytics='{"item_id":"${input.model}","item_name":"${input.name}","item_variant":"${input.color}","variant_id":"${input.id}"}'>
      <div data-images-switcher-list-desktop="${JSON.stringify(images).replaceAll("\"", "&quot;")}">
        <a class="b-tile__link js-tile-link" href="${href}">${input.name}</a>
      </div>
    </div>
  </article>`;
}

function pagination(total: number, pageSize: number): string {
  const links = [];
  for (let start = pageSize; start < total; start += pageSize) {
    links.push(`<a class="b-pagination__link" href="${GANNI_SHOES_URL}?start=${start}&amp;sz=${pageSize}"><span class="sr-only">page </span>${start / pageSize + 1}</a>`);
  }
  return `<nav class="b-pagination"><span class="b-pagination__link_current" aria-current="page">1</span>${links.join("")}</nav>`;
}

function productPage(input: {
  id: string;
  model: string;
  name: string;
  color: string;
  slug: string;
  colorCode?: string;
  sizes?: string[];
  badge?: string;
  crumb?: string;
  imageModel?: string;
  description?: string;
  shoeChart?: string;
}): string {
  const colorCode = input.colorCode ?? "099";
  const imageModel = input.imageModel ?? input.model;
  const sizes = input.sizes ?? ["35", "36"];
  const images = [1, 2].map((index) => ({
    alt: `${input.name}, Leather, in colour ${input.color} - ${index} - GANNI`,
    url: image(imageModel, colorCode, index),
  }));
  const variants = sizes.map((size) => ({
    "@type": "Product",
    name: input.name,
    sku: `${input.model}${colorCode}${size}`,
    size,
    color: input.color,
    image: image(imageModel, colorCode, 1),
    offers: { "@type": "Offer", availability: "https://schema.org/InStock", url: productUrl(input.model, input.slug) },
  }));
  const group = {
    "@type": "ProductGroup",
    name: input.name,
    description: input.description ?? "",
    productGroupID: input.model,
    url: productUrl(input.model, input.slug),
    hasVariant: variants,
  };
  const crumbs = {
    "@type": "BreadcrumbList",
    itemListElement: [{ "@type": "ListItem", name: input.crumb ?? "Shoes" }],
  };
  return `<html><head>
    <link rel="canonical" href="${productUrl(input.model, input.slug)}">
    <script src="/on/demandware.store/Sites-ganni-Site/en_DE/Product-Show?pid=${input.model}"></script>
    ${LOCALE_MARKER}
    <script type="application/ld+json">${JSON.stringify(group)}</script>
    <script type="application/ld+json">${JSON.stringify(crumbs)}</script>
  </head><body>
    <a id="${input.color}" class="btn selected js-variation--color"></a>
    ${input.shoeChart ?? ""}
    <div data-images-switcher-list-desktop="${JSON.stringify(images).replaceAll("\"", "&quot;")}"></div>
    <div class="b-badge">${input.badge ?? "Web Only"}</div>
  </body></html>`;
}

function response(url: string, input: Partial<GanniHttpResult> & { text?: string }): GanniHttpResult {
  const status = input.status ?? 200;
  return {
    ok: status >= 200 && status < 300,
    status,
    text: input.text ?? "",
    url,
    location: input.location ?? null,
    setCookie: input.setCookie ?? [],
    error: input.error,
  };
}

function mockHttp(options: {
  listing?: string;
  pages?: Record<string, string>;
  products?: Record<string, Partial<GanniHttpResult> & { text?: string }>;
  sessionLocation?: string;
  shoes?: Partial<GanniHttpResult> & { text?: string };
  repeatedListing?: string;
} = {}): GanniHttp {
  const shoe = tile(SHOE);
  const listingHtml = options.listing ?? listing(shoe, 1);
  let shoesCalls = 0;
  return {
    async fetchText(url) {
      if (url === GANNI_SESSION_URL) {
        return response(url, {
          status: 302,
          location: options.sessionLocation ?? `${GANNI_ORIGIN}/en-de/home`,
          setCookie: ["dwsid=session; Path=/; Secure"],
        });
      }
      if (url === GANNI_SHOES_URL) {
        shoesCalls += 1;
        if (options.shoes && shoesCalls === 1) return response(url, options.shoes);
        const text = shoesCalls > 1 && options.repeatedListing ? options.repeatedListing : listingHtml;
        return response(url, { text });
      }
      const page = options.pages?.[url];
      if (page) return response(url, { text: page });
      const product = options.products?.[url];
      if (product) return response(url, product);
      if (url.endsWith(`-${SHOE.model}.html`)) return response(url, { text: productPage(SHOE) });
      return response(url, { status: 404, text: "" });
    },
  };
}

function shoeChart(rows: Array<[eu: string, us: string, uk: string, kr: string]>): string {
  const objects = rows.map(([eu, us, uk, kr]) =>
    `{"GANNI size (EU)":"${eu}","value":"${eu}","US":"${us}","IT":"${eu}","AU":"4","UK":"${uk}","KR":"${kr}"}`);
  return `<script type="application/json">${objects.join(",")}</script>`;
}

const SHOE_CHART = shoeChart([
  ["35", "5", "2", "220"],
  ["36", "6", "3", "230"],
]);

const BOOT_CONSTRUCTION = "These boots feature elastic panels, toe cap details, pull tabs and chunky cleated soles.";

describe("GANNI official Germany English shoes", () => {
  it("reconciles one official colorway with gallery, sizes and a baseline that is not NEW", async () => {
    const result = await collectGanni(mockHttp());
    expect(result.errors).toEqual([]);
    expect(result.listingSourceTotal).toBe(1);
    expect(result.sourceReportedProductCount).toBe(1);
    expect(result.paginationExhausted).toBe(true);
    expect(result.products[0]).toMatchObject({
      brand: "GANNI",
      category: "ANKLE_BOOT",
      color: "Black",
      material: "Leather",
      sourceModelCode: "S2705",
      hasNewBadge: false,
      isNewArrivalsCollection: false,
      productUrl: productUrl(SHOE.model, SHOE.slug),
    });
    expect(result.products[0]!.images).toEqual([image("S2705", "099", 1), image("S2705", "099", 2)]);
    expect(result.products[0]!.sourceSizes).toEqual([
      { size: "35", displaySize: "35", sku: "S270509935", selectable: true },
      { size: "36", displaySize: "36", sku: "S270509936", selectable: true },
    ]);
    expect(ganniFootwearCategory("GANNI x New Balance T500 Sneakers")).toBe("SNEAKER");
  });

  it("keeps an explicit New badge off the first baseline", async () => {
    const result = await collectGanni(mockHttp({
      products: {
        [productUrl(SHOE.model, SHOE.slug)]: { text: productPage({ ...SHOE, badge: "New" }) },
      },
    }));
    expect(result.errors).toEqual([]);
    expect(result.products[0]!.hasNewBadge).toBe(false);
    expect(result.products[0]!.isNewArrivalsCollection).toBe(false);
  });

  it("paginates until the official total and excludes a non-shoe collaboration", async () => {
    const boot = tile(SHOE);
    const bag = tile({
      id: "A1001",
      model: "A1001",
      name: "GANNI x New Balance Studio Tote Bag",
      color: "Black",
      slug: "ganni-x-new-balance-studio-tote-bag",
      colorCode: "099",
    });
    const pageTwo = listing(bag, 2, `<span class="b-pagination__link_current">2</span>`);
    const result = await collectGanni(mockHttp({
      listing: listing(boot, 2, pagination(2, 1)),
      pages: { [`${GANNI_SHOES_URL}?start=1&sz=1`]: pageTwo },
    }));
    expect(result.errors).toEqual([]);
    expect(result.listingSourceTotal).toBe(2);
    expect(result.products).toHaveLength(1);
    expect(result.exclusions).toEqual([{
      productUrl: productUrl("A1001", "ganni-x-new-balance-studio-tote-bag"),
      modelCode: "A1001",
      name: "GANNI x New Balance Studio Tote Bag",
      reason: "non-shoe-collaboration",
    }]);
    expect(result.sourceReportedProductCount).toBe(1);
  });

  it("keeps a GANNI Babies sneaker when the product page calls it a sneaker", async () => {
    const babies = {
      id: "D104000209940",
      model: "D1040002",
      name: "Sue Double Babies in Black",
      color: "Black",
      slug: "sue-double-babies-in-black",
    };
    const result = await collectGanni(mockHttp({
      listing: listing(tile(babies), 1),
      products: {
        [productUrl(babies.model, babies.slug)]: {
          text: productPage({ ...babies, description: "These sneakers feature a round toe, two buckles and a stitched gum sole." }),
        },
      },
    }));
    expect(result.errors).toEqual([]);
    expect(result.exclusions).toEqual([]);
    expect(result.products[0]).toMatchObject({ category: "SNEAKER", hasNewBadge: false });
  });

  it("treats a shorts breadcrumb as metadata when the shoes listing, size chart, construction and own images agree", async () => {
    const result = await collectGanni(mockHttp({
      products: {
        [productUrl(SHOE.model, SHOE.slug)]: {
          text: productPage({
            ...SHOE,
            crumb: "Trousers & Shorts",
            description: BOOT_CONSTRUCTION,
            shoeChart: SHOE_CHART,
          }),
        },
      },
    }));
    expect(result.errors).toEqual([]);
    expect(result.products[0]).toMatchObject({
      category: "ANKLE_BOOT",
      hasNewBadge: false,
      productUrl: productUrl(SHOE.model, SHOE.slug),
    });
    expect(result.products[0]!.details).toContain("Trousers & Shorts");
    expect(result.products[0]!.details).toContain("source metadata error");
    expect(result.endListingTotal).toBe(1);
  });

  it("does not accept a shorts breadcrumb from the title alone, from a shorts description, from apparel sizes, or from a foreign image", async () => {
    const titleOnly = await collectGanni(mockHttp({
      products: {
        [productUrl(SHOE.model, SHOE.slug)]: {
          text: productPage({
            ...SHOE,
            crumb: "Shorts",
            description: "These boots are black.",
            shoeChart: SHOE_CHART,
          }),
        },
      },
    }));
    expect(titleOnly.errors).toEqual(["GANNI_UNPROVEN_TYPE:S270509937:Shorts"]);
    expect(titleOnly.products).toEqual([]);

    const shorts = tile({
      id: "T1",
      model: "T1",
      name: "Tailored Shorts in Black",
      color: "Black",
      slug: "tailored-shorts-in-black",
    });
    const realShorts = await collectGanni(mockHttp({ listing: listing(shorts, 1) }));
    expect(realShorts.errors).toEqual([]);
    expect(realShorts.products).toEqual([]);
    expect(realShorts.exclusions[0]?.reason).toBe("non-footwear");

    const apparelDescription = await collectGanni(mockHttp({
      products: {
        [productUrl(SHOE.model, SHOE.slug)]: {
          text: productPage({
            ...SHOE,
            crumb: "Shorts",
            description: "These shorts have a relaxed fit and an elastic waist.",
            shoeChart: SHOE_CHART,
          }),
        },
      },
    }));
    expect(apparelDescription.errors).toEqual(["GANNI_UNPROVEN_TYPE:S270509937:Shorts"]);

    const apparelSizes = await collectGanni(mockHttp({
      products: {
        [productUrl(SHOE.model, SHOE.slug)]: {
          text: productPage({
            ...SHOE,
            crumb: "Shorts",
            description: BOOT_CONSTRUCTION,
            shoeChart: SHOE_CHART,
            sizes: ["32", "34"],
          }),
        },
      },
    }));
    expect(apparelSizes.errors).toEqual(["GANNI_UNPROVEN_TYPE:S270509937:Shorts"]);

    const foreign = await collectGanni(mockHttp({
      products: {
        [productUrl(SHOE.model, SHOE.slug)]: {
          text: productPage({
            ...SHOE,
            crumb: "Shorts",
            description: BOOT_CONSTRUCTION,
            shoeChart: SHOE_CHART,
            imageModel: "S9999",
          }),
        },
      },
    }));
    expect(foreign.errors[0]).toContain("GANNI_GALLERY_FOREIGN");
    expect(foreign.products).toEqual([]);
  });

  it("fails closed when a shoes listing and the product breadcrumb disagree", async () => {
    const result = await collectGanni(mockHttp({
      products: {
        [productUrl(SHOE.model, SHOE.slug)]: {
          text: productPage({ ...SHOE, crumb: "Trousers & Shorts" }),
        },
      },
    }));
    expect(result.errors).toEqual(["GANNI_UNPROVEN_TYPE:S270509937:Trousers & Shorts"]);
    expect(result.products).toEqual([]);
    expect(result.paginationExhausted).toBe(false);
  });

  it("fails closed when the country selector does not land on Germany English", async () => {
    const redirected = await collectGanni(mockHttp({ sessionLocation: `${GANNI_ORIGIN}/en/home` }));
    expect(redirected.errors).toEqual([`GANNI_SCOPE_REDIRECT:${GANNI_ORIGIN}/en/home`]);
    expect(redirected.products).toEqual([]);

    const denmark = listing(tile(SHOE), 1)
      .replaceAll("countryCode\":\"DE\"", "countryCode\":\"DK\"")
      .replaceAll("en_DE", "en_DK");
    const otherCountry = await collectGanni(mockHttp({ listing: denmark }));
    expect(otherCountry.errors).toEqual(["GANNI_SCOPE_MISMATCH"]);
    expect(otherCountry.products).toEqual([]);
  });

  it("fails closed when the shoes URL leaves the Germany English storefront", async () => {
    const result = await collectGanni(mockHttp({
      shoes: { status: 302, location: "https://www.ganni.com/us/shoes/" },
    }));
    expect(result.errors).toEqual(["GANNI_SCOPE_REDIRECT:https://www.ganni.com/us/shoes/"]);
    expect(result.products).toEqual([]);
    expect(result.paginationExhausted).toBe(false);
    expect(result.sourceReportedProductCount).toBeNull();
  });

  it("fails closed when the product page redirects to the US site", async () => {
    const result = await collectGanni(mockHttp({
      products: {
        [productUrl(SHOE.model, SHOE.slug)]: {
          status: 302,
          location: `https://www.ganni.com/us/${SHOE.slug}-${SHOE.model}.html`,
        },
      },
    }));
    expect(result.errors[0]).toContain("GANNI_PRODUCT_SCOPE_REDIRECT");
    expect(result.products).toEqual([]);
    expect(result.listingSourceTotal).toBe(1);
    expect(decideGanniPublish({
      errors: result.errors,
      paginationExhausted: result.paginationExhausted === true,
      accepted: result.products.length,
      previousAccepted: 4,
    })).toEqual({ publish: false, retainPrevious: true, blocker: result.errors[0] });
  });

  it("fails closed on a changed total, a repeated page, a foreign gallery and an unproven type", async () => {
    const second = tile({
      id: "S290013580",
      model: "S2900",
      name: "GANNI x New Balance T500 Sneakers",
      color: "Egret",
      slug: "ganni-x-new-balance-t500-sneakers",
      colorCode: "135",
    });
    const changed = await collectGanni(mockHttp({ repeatedListing: listing(`${tile(SHOE)}${second}`, 2) }));
    expect(changed.errors).toEqual(["GANNI_STOREFRONT_CHANGED"]);
    expect(changed.products).toEqual([]);

    const repeatedPage = listing(tile(SHOE), 2, `<span class="b-pagination__link_current">2</span>`);
    const repeated = await collectGanni(mockHttp({
      listing: listing(tile(SHOE), 2, pagination(2, 1)),
      pages: { [`${GANNI_SHOES_URL}?start=1&sz=1`]: repeatedPage },
    }));
    expect(repeated.errors).toEqual(["GANNI_REPEATED_PAGE:1"]);

    const foreign = await collectGanni(mockHttp({
      products: {
        [productUrl(SHOE.model, SHOE.slug)]: {
          text: productPage({ ...SHOE, imageModel: "S9999" }),
        },
      },
    }));
    expect(foreign.errors[0]).toContain("GANNI_GALLERY_FOREIGN");

    const uncertain = tile({
      id: "X1",
      model: "X1",
      name: "Studio Object",
      color: "Black",
      slug: "studio-object",
    });
    const unproven = await collectGanni(mockHttp({ listing: listing(uncertain, 1) }));
    expect(unproven.errors).toEqual(["GANNI_UNPROVEN_TYPE:X1"]);
  });

  it("fails closed on access denial and keeps a publish decision off an empty catalog", async () => {
    const denied = await collectGanni(mockHttp({ shoes: { status: 403, text: "access denied" } }));
    expect(denied.errors).toEqual(["GANNI_ACCESS_DENIED:403"]);
    expect(decideGanniPublish({
      errors: [],
      paginationExhausted: true,
      accepted: 1,
      previousAccepted: 10,
    }).blocker).toBe("GANNI_CATASTROPHIC_DROP");
  });

  it("rejects an origin that is not the official GANNI storefront", async () => {
    await expect(probeBrandSource({
      slug: "ganni",
      brand: "GANNI",
      sourceUrl: "https://example.com",
      http: { async fetchText() { throw new Error("should not fetch"); } } as OnboardingHttp,
    })).rejects.toThrow("Unregistered GANNI source");
  });
});

describe("GANNI lifestyle-only tile", () => {
  const moccasin = { id: "D102006500Q38", model: "D1020065", name: "Mary Jenny Moccasins in Black Buffalo",
    color: "Licorice", colorCode: "00Q", slug: "mary-jenny-moccasins-in-black-buffalo" };
  const url = productUrl(moccasin.model, moccasin.slug);
  const photo = image(moccasin.model, moccasin.colorCode, 4)
    .replace("/packshots/", "/model/").replace("D1020065-00Q-4", "D1020065_00Q_4");
  const page = productPage({ ...moccasin, sizes: ["38", "39"] })
    .replaceAll("D1020065-00Q-", "D1020065_00Q_");
  const run = (cover: string, detail: string) => {
    const card = tile(moccasin).replace(/data-images-switcher-list-desktop="[^"]+"/,
      'data-images-switcher-list-desktop="' + JSON.stringify([{url: cover}]).replaceAll('"', "&quot;") + '"');
    return collectGanni(mockHttp({listing: listing(card, 1), products: { [url]: {text: detail} }}));
  };
  it("uses only the matching full product gallery, excluding other colors, recommendations and models", async () => {
    const extra = image("D1020065", "00Q", 2).replace("D1020065-00Q-2","D1020065_099_3");
    const result = await run(photo, page + '<img src="' + extra + '.jpg"><img src="' + extra + '">');
    expect(result.errors).toEqual([]);
    expect(result.products[0]?.images).toEqual([1,2].map(n => image("D1020065","00Q",n).replace("D1020065-00Q-", "D1020065_00Q_")));
    expect(result.products[0]?.category).toBe("LOAFER");
    expect(result.products[0]?.hasNewBadge).toBe(false);
  });
  it("requires a linked SKU and two own images and rejects other models, colors and stores", async () => {
    for (const [lead, detail] of [
      [photo.replace("_00Q_", "_099_"), page], [photo.replace("D1020065", "D1020064"), page],
      [photo.replace("www.ganni.com", "example.org"), page],
      [photo.replace("www.ganni.com", "other@www.ganni.com"), page],
      [photo, page.replaceAll(moccasin.id, "D102006500Q40")],
      [photo, page.replaceAll("00Q_2", "00Q_1")], [photo, page.replaceAll("00Q_2", "099_2")],
    ] as const) {
      const result = await run(lead, detail);
      expect(result.products).toEqual([]);
      expect(result.errors.length).toBeGreaterThan(0);
    }
  });
});
