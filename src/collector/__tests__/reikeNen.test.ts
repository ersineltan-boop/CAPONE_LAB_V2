import { describe, expect, it } from "vitest";

import type { OnboardingHttp, OnboardingHttpResult } from "../../onboarding/http";
import { prepareFirstBrandBaseline } from "../../onboarding/activate";
import { auditFootwearLeakage } from "../../onboarding/validate";
import { collectCandidateToStaging } from "../../onboarding/collect";
import { probeBrandSource } from "../../onboarding/probe";
import { REIKE_NEN_ORIGIN, collectReikeNen } from "../reikeNen";

const PATHS = {
  shoes: "/category/shoes/42/",
  "view-all": "/category/view-all/43/",
  flats: "/category/flats/47/",
  mules: "/category/mules/49/",
  sandals: "/category/sandals/50/",
  heels: "/category/heels/46/",
  loafers: "/category/loafers/48/",
  boots: "/category/boots/45/",
  "slip-on": "/category/slip-on/59/",
} as const;

const TITLES: Record<string, string> = {
  [PATHS.shoes]: "SHOES - - REIKE NEN",
  [PATHS["view-all"]]: "SHOES - VIEW ALL - REIKE NEN",
  [PATHS.flats]: "SHOES - FLATS - REIKE NEN",
  [PATHS.mules]: "SHOES - MULES - REIKE NEN",
  [PATHS.sandals]: "SHOES - SANDALS - REIKE NEN",
  [PATHS.heels]: "SHOES - HEELS - REIKE NEN",
  [PATHS.loafers]: "SHOES - LOAFERS - REIKE NEN",
  [PATHS.boots]: "SHOES - BOOTS - REIKE NEN",
  [PATHS["slip-on"]]: "SHOES - SLIP-ON - REIKE NEN",
};

type CategoryId = "flats" | "mules" | "sandals" | "heels" | "loafers" | "boots" | "slip-on";

interface FixtureSize {
  sku: string;
  label: string;
  inStock: boolean;
}

interface FixtureProduct {
  id: string;
  name: string;
  code: string;
  categories: CategoryId[];
  images: [string, string, ...string[]];
  sizes: FixtureSize[];
  soldOut?: boolean;
  newBadge?: boolean;
  detailsHtml?: string;
}

function image(seed: number, extra = false): string {
  const hash = seed.toString(16).padStart(32, "a");
  const kind = extra ? "extra/big" : "big";
  return `https://ecimg.cafe24img.com/pg1152b99573041068/reikenen001/web/product/${kind}/20250101/${hash}.jpg`;
}

function codeFor(index: number): string {
  return `P${String(index).padStart(7, "0")}000A`;
}

function skuFor(index: number, suffix: string): string {
  return `P${String(index).padStart(7, "0")}${suffix}`;
}

function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function listing(title: string, products: readonly FixtureProduct[]): string {
  const cards = products.map((product) => `
    <li class="item swiper-slide xans-record-">
      <a href="/product/detail.html?product_no=${product.id}&cate_no=42&display_group=1" class=" name"><span>${product.name}</span></a>
      ${product.images.map((url) => `<img data-lazy="${url.replace("https:", "")}">`).join("")}
      ${product.newBadge ? '<span class="icon_new">NEW</span>' : ""}
      <div class="soldout_icon">${product.soldOut ? "SOLD OUT" : ""}</div>
    </li>`).join("");
  return `<title>${title}</title><a href="/category/new-arrivals/44/">NEW ARRIVALS</a><p class="prdCount">total of <strong class="txtEm">${products.length}</strong> products.</p>${cards}`;
}

function emptyListing(title: string, total: number): string {
  return `<title>${title}</title><p class="prdCount">total of <strong class="txtEm">${total}</strong> products.</p>`;
}

function pdp(product: FixtureProduct, dropSecondImage = false): string {
  const images = dropSecondImage ? product.images.slice(0, 1) : product.images;
  const productSlug = slug(product.name);
  const official = `${REIKE_NEN_ORIGIN}/product/${productSlug}/${product.id}/`;
  const options = Object.fromEntries(product.sizes.map((size) => [size.sku, {
    option_value: size.label,
    is_auto_soldout: size.inStock ? "F" : "T",
    is_selling: "T",
    is_display: "T",
    item_image_file: null,
  }]));
  const availability = (inStock: boolean) => inStock
    ? "https://schema.org/InStock"
    : "https://schema.org/OutOfStock";
  const linked = product.sizes.length === 1
    ? {
      "@type": "Product",
      name: product.name,
      brand: { "@type": "Brand", name: "REIKE NEN" },
      image: images,
      offers: { url: official, availability: availability(product.sizes[0]!.inStock) },
    }
    : {
      "@type": "ProductGroup",
      name: product.name,
      hasVariant: product.sizes.map((size) => ({
        "@type": "Product",
        brand: { "@type": "Brand", name: "REIKE NEN" },
        image: [images[0]],
        offers: { url: `${official}?item_code=${size.sku}`, availability: availability(size.inStock) },
      })),
    };
  return [
    `<title>${product.name} - REIKE NEN</title>`,
    `var product_name = '${product.name}';`,
    `var is_soldout_icon = '${product.soldOut ? "T" : "F"}';`,
    `var link_product_detail = '/product/${productSlug}/${product.id}/display/1/';`,
    `"default_item_code":"${product.code}"`,
    `var option_stock_data = '${JSON.stringify(options).replace(/\\/g, "\\\\").replace(/'/g, "\\'")}';`,
    `<script type="application/ld+json">${JSON.stringify(linked)}</script>`,
    images.map((url) => `<img src="${url}" class="ThumbImage">`).join(""),
    `<div class="detail_tab_button_contents active"><p>${product.detailsHtml ?? "Material<br>100% COW LEATHER<br>Product Information: Official women's shoe"}</p></div><div class="detail_tab_button_contents">Size</div>`,
  ].join("");
}

function catalog(): FixtureProduct[] {
  const shoe = (
    index: number,
    name: string,
    categories: CategoryId[],
    options: Partial<FixtureProduct> = {},
  ): FixtureProduct => ({
    id: String(400 + index),
    name,
    code: codeFor(index),
    categories,
    images: [image(index), image(index + 100, true)],
    sizes: [{ sku: skuFor(index, "000B"), label: "240 (IT SIZE 37 / EU SIZE 38)", inStock: !options.soldOut }],
    ...options,
  });
  const loafer = shoe(12, "BOW DETAIL LOAFER_BLACK", ["loafers"], { id: "185" });
  loafer.sizes = [
    { sku: loafer.code, label: "240 (IT SIZE 37 / EU SIZE 38)", inStock: true },
    { sku: skuFor(12, "000C"), label: "260 (IT SIZE 39 / EU SIZE 40)", inStock: false },
  ];
  return [
    shoe(1, "OPEN SIDED SHIRRING FLATS-MC", ["flats"], { soldOut: true, id: "412" }),
    shoe(2, "POINTED RIBBON FLATS_BEIGE", ["flats"], { newBadge: true, id: "239" }),
    shoe(3, "BIT MULES_WHITE SEQUIN", ["mules", "heels"], { id: "121" }),
    shoe(4, "STUDDED LEATHER CLOGS", ["mules"], { id: "126" }),
    shoe(5, "PIPING MARYJANE FLATS_BLACK", ["flats"], { id: "222" }),
    shoe(6, "FRINGE SLINGBACK FLATS_BLACK", ["flats"], { id: "215" }),
    shoe(7, "SQUARE TOE ANKLE BOOTS_BLACK", ["boots"], { id: "410" }),
    shoe(8, "DOTU HEELS_BROWN", ["heels"], { id: "183" }),
    shoe(9, "PIPING PUMP_BLACK", [], { id: "219" }),
    shoe(10, "ROUND TOE LONG BOOTS_BLACK", [], { id: "214" }),
    loafer,
    shoe(13, "BOW DETAIL LOAFER_BROWN", ["loafers"], { id: "186" }),
    shoe(14, "LEATHER TOTE", [], { id: "900" }),
    shoe(15, "KIDS BOOTS", ["boots"], { id: "901" }),
  ];
}

function response(url: string, text: string, status = 200): OnboardingHttpResult {
  return { ok: status >= 200 && status < 300, status, text, url };
}

function mockHttp(options: {
  products?: FixtureProduct[];
  status?: number;
  repeatPage?: boolean;
  changedRecheck?: boolean;
  dropSecondImage?: boolean;
} = {}): OnboardingHttp {
  const products = options.products ?? catalog();
  let shoesPage = 0;
  return {
    async fetchText(url) {
      if (options.status) return response(url, "", options.status);
      const parsed = new URL(url);
      const page = Number(parsed.searchParams.get("page") ?? "1");
      const productNo = parsed.searchParams.get("product_no");
      if (productNo) {
        const product = products.find((item) => item.id === productNo);
        if (!product) return response(url, "", 404);
        return response(url, pdp(product, options.dropSecondImage));
      }
      const title = TITLES[parsed.pathname];
      if (!title) return response(url, "", 404);
      const selected = parsed.pathname === PATHS.shoes || parsed.pathname === PATHS["view-all"]
        ? products
        : products.filter((product) => product.categories.includes(parsed.pathname.split("/")[2] as CategoryId));
      let pageProducts = selected;
      if (parsed.pathname === PATHS.shoes) {
        if (page === 1) shoesPage += 1;
        if (options.changedRecheck && shoesPage > 1) {
          pageProducts = [...selected, { ...selected[0]!, id: "999", name: "PLAIN FLATS_BLACK", code: codeFor(99) }];
        }
      }
      if (page > 1) {
        return response(url, options.repeatPage && page === 2
          ? listing(title, pageProducts)
          : emptyListing(title, pageProducts.length));
      }
      return response(url, listing(title, pageProducts));
    },
  };
}

describe("REIKE NEN official Cafe24 women's shoes", () => {
  it("collects the proven shoes total without mixing colors, dropping sold-out stock, or marking the baseline NEW", async () => {
    const result = await collectReikeNen(mockHttp());
    expect(result.errors).toEqual([]);
    expect(result.paginationExhausted).toBe(true);
    expect(result.sourceReportedProductCount).toBe(12);
    expect(result.excludedOutOfScopeCount).toBe(2);
    expect(result.products.map((product) => product.productName)).not.toContain("LEATHER TOTE");
    expect(result.products.map((product) => product.productName)).not.toContain("KIDS BOOTS");
    const soldOut = result.products.find((product) => product.productName.includes("FLATS-MC"));
    expect(soldOut).toMatchObject({
      category: "BALLERINA",
      color: null,
      sourceProductType: "Flats",
      hasNewBadge: false,
      isNewArrivalsCollection: false,
    });
    expect(soldOut?.sourceSizes?.[0]?.selectable).toBe(false);
    expect(soldOut?.sourceProductTags).toContain("Sold out");
    const mule = result.products.find((product) => product.productName.startsWith("BIT MULES"));
    expect(mule).toMatchObject({ category: "MULE", color: "WHITE SEQUIN", sourceProductType: "Mules" });
    expect(mule?.sourceCategories?.map((category) => category.categoryId).sort()).toEqual(["heels", "mules"]);
    expect(result.products.find((product) => product.productName.includes("CLOGS"))).toMatchObject({
      category: "MULE",
      sourceProductType: "Clogs",
    });
    expect(result.products.find((product) => product.productName.includes("MARYJANE"))?.category).toBe("MARY_JANE");
    expect(result.products.find((product) => product.productName.includes("SLINGBACK"))?.category).toBe("SLINGBACK");
    expect(result.products.find((product) => product.productName.includes("ANKLE BOOTS"))?.category).toBe("ANKLE_BOOT");
    expect(result.products.find((product) => product.productName.startsWith("DOTU"))).toMatchObject({
      category: "PUMP",
      sourceProductType: "Heels",
      color: "BROWN",
    });
    expect(result.products.find((product) => product.productName.startsWith("PIPING PUMP"))?.category).toBe("PUMP");
    expect(result.products.find((product) => product.productName.includes("LONG BOOTS"))?.category).toBe("BOOT");
    const black = result.products.find((product) => product.productName === "BOW DETAIL LOAFER_BLACK");
    const brown = result.products.find((product) => product.productName === "BOW DETAIL LOAFER_BROWN");
    expect(black?.sourceModelCode).not.toBe(brown?.sourceModelCode);
    expect(black?.images?.some((imageUrl) => brown?.images?.includes(imageUrl))).toBe(false);
    expect(black?.sourceSizes?.map((size) => size.selectable)).toEqual([true, false]);
    expect(black?.material).toBe("100% COW LEATHER");
    expect(result.products.filter((product) => product.hasNewBadge)).toHaveLength(1);
    expect(prepareFirstBrandBaseline(result.products).every((product) => product.hasNewBadge === false && product.isNewArrivalsCollection === false)).toBe(true);
    expect(auditFootwearLeakage(result.products)).toEqual([]);
    expect(new Set(result.products.map((product) => product.productUrl)).size).toBe(result.products.length);
  });

  it("classifies an explicit mule listed only under broad flats as a mule", async () => {
    const mule: FixtureProduct = {
      id: "217",
      name: "FRINGE MULES_RED",
      code: codeFor(17),
      categories: ["flats"],
      images: [image(17), image(117, true)],
      sizes: [{ sku: skuFor(17, "000B"), label: "240 (IT SIZE 37 / EU SIZE 38)", inStock: true }],
      detailsHtml: "Material<br>100% COW LEATHER<br>Product Information: Pointed toe-shaped slingback flats with fringe detail",
    };
    const result = await collectReikeNen(mockHttp({ products: [mule] }));
    expect(result.errors).toEqual([]);
    expect(result.paginationExhausted).toBe(true);
    expect(result.sourceReportedProductCount).toBe(1);
    expect(result.excludedOutOfScopeCount).toBe(0);
    expect(result.products).toHaveLength(1);
    expect(result.products[0]).toMatchObject({
      productName: "FRINGE MULES_RED",
      category: "MULE",
      color: "RED",
      sourceProductType: "Mules",
      sourceModelCode: codeFor(17),
      hasNewBadge: false,
      isNewArrivalsCollection: false,
    });
    expect(result.products[0]?.sourceCategories?.map((category) => category.categoryId)).toEqual(["flats"]);
    expect(result.products[0]?.productUrl).toBe(`${REIKE_NEN_ORIGIN}/product/fringe-mules-red/217/`);
    expect(prepareFirstBrandBaseline(result.products).every((product) => product.hasNewBadge === false && product.isNewArrivalsCollection === false)).toBe(true);
  });

  it("fails closed when a mule name conflicts with a specific subcategory or a second noun", async () => {
    const boots: FixtureProduct = {
      id: "217",
      name: "FRINGE MULES_RED",
      code: codeFor(17),
      categories: ["boots"],
      images: [image(17), image(117, true)],
      sizes: [{ sku: skuFor(17, "000B"), label: "240 (IT SIZE 37 / EU SIZE 38)", inStock: true }],
    };
    const bootResult = await collectReikeNen(mockHttp({ products: [boots] }));
    expect(bootResult.errors).toEqual([
      "REIKE_NEN_UNPROVEN_FOOTWEAR:217:FRINGE MULES_RED:name=MULE:categories=boots:shoes=1:excluded=0",
    ]);
    expect(bootResult.products).toEqual([]);
    expect(bootResult.paginationExhausted).toBe(false);
    expect(bootResult.sourceReportedProductCount).toBeNull();

    const bothNouns: FixtureProduct = {
      ...boots,
      name: "FRINGE MULE FLATS_RED",
      categories: ["flats"],
    };
    const mixed = await collectReikeNen(mockHttp({ products: [bothNouns] }));
    expect(mixed.errors).toEqual([
      "REIKE_NEN_UNPROVEN_FOOTWEAR:217:FRINGE MULE FLATS_RED:name=MULE+FLAT:categories=flats:shoes=1:excluded=0",
    ]);
    expect(mixed.products).toEqual([]);
  });

  it("fails closed when the catalog changes, a page repeats, access is blocked, or a gallery does not match", async () => {
    const changed = await collectReikeNen(mockHttp({ changedRecheck: true }));
    expect(changed.errors).toEqual(["REIKE_NEN_STOREFRONT_CHANGED"]);
    expect(changed.paginationExhausted).toBe(false);
    expect(changed.sourceReportedProductCount).toBeNull();

    const repeated = await collectReikeNen(mockHttp({ repeatPage: true }));
    expect(repeated.errors).toEqual(["REIKE_NEN_REPEATED_PAGE:shoes"]);

    const denied = await collectReikeNen(mockHttp({ status: 403 }));
    expect(denied.errors).toEqual(["REIKE_NEN_ACCESS_DENIED:403"]);

    const gallery = await collectReikeNen(mockHttp({ dropSecondImage: true }));
    expect(gallery.errors[0]).toMatch(/^REIKE_NEN_GALLERY_MISMATCH:/);
    expect(gallery.products).toEqual([]);
  });

  it("fails closed on duplicate listing identities and shared images", async () => {
    const [first] = catalog();
    const duplicated = await collectReikeNen(mockHttp({ products: [first!, { ...first!, name: "POINTED RIBBON FLATS_IVORY" }] }));
    expect(duplicated.errors).toEqual(["REIKE_NEN_DUPLICATE_IDENTITY"]);

    const shared = await collectReikeNen(mockHttp({
      products: [first!, {
        ...first!,
        id: "236",
        name: "ORGANZA RIBBON FLATS_IVORY",
        code: codeFor(36),
        sizes: [{ sku: skuFor(36, "000B"), label: "240 (IT SIZE 37 / EU SIZE 38)", inStock: false }],
      }],
    }));
    expect(shared.errors).toEqual(["REIKE_NEN_GALLERY_FOREIGN:236"]);
  });

  it("routes probe and collection only through the official origin", async () => {
    const http = mockHttp();
    const probe = await probeBrandSource({
      slug: "reike-nen",
      brand: "REIKE NEN",
      sourceUrl: REIKE_NEN_ORIGIN,
      http,
    });
    expect(probe).toMatchObject({
      platform: "STRUCTURED-DATA CATALOG",
      strategy: "html-listing",
      status: "VALIDATING",
      sourceUrl: REIKE_NEN_ORIGIN,
      blocker: null,
    });
    expect(probe.products[0]?.productUrl).toContain("/product/");

    const collected = await collectCandidateToStaging({
      slug: "reike-nen",
      brand: "REIKE NEN",
      sourceUrl: REIKE_NEN_ORIGIN,
      probe,
      http: mockHttp(),
    });
    expect(collected.products).toHaveLength(12);

    await expect(probeBrandSource({
      slug: "reike-nen",
      brand: "REIKE NEN",
      sourceUrl: "https://example.com",
      http,
    })).rejects.toThrow("Unregistered REIKE NEN source");
  });
});
