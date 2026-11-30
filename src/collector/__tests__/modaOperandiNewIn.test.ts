import { describe, expect, it, vi } from "vitest";
import {
  collectModaOperandiNewIn,
  MODA_OPERANDI_NEW_IN_URL,
  MODA_OPERANDI_ALL_SHOES_URL,
  modaOperandiListingUrl,
  parseModaOperandiListing,
  parseModaOperandiProduct,
} from "../modaOperandiNewIn";

const origin = "https://www.modaoperandi.com";
const cdn = "https://cdn.modaoperandi.com";
const scope = MODA_OPERANDI_NEW_IN_URL;
const checkedAt = "2026-11-28T12:00:00.000Z";

interface FixtureItem {
  id: string;
  productId: string;
  designer: string;
  designerSlug: string;
  productSlug: string;
  name: string;
  color: string;
  subcategories: string[];
  categoryName: string;
  availability: "1" | "3" | "5";
  label: string;
}

const sandal: FixtureItem = {
  id: "760122", productId: "1107962", designer: "KIANA GHAVIDEL", designerSlug: "kiana-ghavidel",
  productSlug: "farah-mule-dalmatian", name: "x Olympia Exclusive Farah Pony Hair Mules", color: "animal",
  subcategories: ["SANDALS"], categoryName: "Sandals", availability: "3", label: "preorder",
};
const mule: FixtureItem = {
  id: "756622", productId: "1104767", designer: "Bottega Veneta", designerSlug: "bottega-veneta",
  productSlug: "alba-pump-2", name: "Alba Intrecciato Leather Mules", color: "burgundy",
  subcategories: ["MULES", "OTHER"], categoryName: "Mules", availability: "3", label: "preorder",
};
const slingback: FixtureItem = {
  id: "758228", productId: "1106256", designer: "Valentino Garavani", designerSlug: "valentino",
  productSlug: "slingback-coeur-royal", name: "Coeur Royal Leather-Trimmed Pumps", color: "nude",
  subcategories: ["SLINGBACK"], categoryName: "Slingback", availability: "3", label: "preorder",
};
const trunkshow: FixtureItem = {
  id: "780932", productId: "1127012", designer: "By Malene Birger", designerSlug: "by-malene-birger",
  productSlug: "rafael-nappa-heels", name: "Rafael Nappa Heels", color: "black",
  subcategories: ["SANDALS"], categoryName: "Sandals", availability: "5", label: "trunkshow",
};

const image = (item: FixtureItem, angle = "") =>
  `${cdn}/assets/images/products/${item.productId}/${item.id}/${angle ? `${angle}/` : ""}large_${item.productSlug}.jpg?_v=1`;
const productUrl = (item: FixtureItem) =>
  `${origin}/women/p/${item.designerSlug}/${item.productSlug}/${item.id}`;

function cursor(page: number): string {
  return Buffer.from(JSON.stringify({ page, first: 180, sort: "default" })).toString("base64");
}

function listing(items: FixtureItem[], page = 1, total = items.length, facetItems = items, shop = false) {
  const edges = items.map((item) => ({
    node: {
      id: item.id, productId: Number(item.productId), gender: 0, designerSlug: item.designerSlug,
      productSlug: item.productSlug, designerName: item.designer, name: item.name, category: ["SHOES"],
      subcategory: item.subcategories, availability: item.availability,
      masterVariant: {
        id: item.id, color: item.color, label: item.label,
        primaryImageUrls: { large: image(item) },
        alternateImageUrls: [{ large: image(item, "f") }, { large: image({ ...item, id: "999" }) }],
        inventory: [{ sku: "123", size: "IT 37", canSell: true }],
      },
    },
  }));
  const designers = [...new Map(facetItems.map((item) => [item.designerSlug, item])).values()].map((item) => ({
    name: item.designer, slug: item.designerSlug,
    totalItems: facetItems.filter((candidate) => candidate.designerSlug === item.designerSlug).length,
  }));
  if (facetItems.length !== total && designers[0]) designers[0].totalItems += total - facetItems.length;
  const preorder = facetItems.filter((item) => item.label === "preorder").length + Math.max(0, total - facetItems.length);
  const trunk = facetItems.filter((item) => item.label === "trunkshow").length;
  const state = {
    readOnlyQueryData: {
      [`ProductListPageCategoryQuery(${JSON.stringify({
        after: cursor(page - 1), categoryPath: "women/shoes", countryCode: "US", section: shop ? "shop" : "new", slug: shop ? "women/shoes" : "new/women/shoes",
      })})`]: {
        categoryResult: {
          pageName: shop ? "Women's Shoes" : "Women's Shoes New", redirectUrl: null, totalItems: total,
          availability: { availableNow: Math.max(0, total - preorder - trunk), preorder, trunkshow: trunk },
          designers, variants: { edges },
        },
      },
    },
  };
  const list = {
    "@type": "ItemList",
    itemListElement: items.map((item, index) => ({ "@type": "ListItem", position: index + 1, url: productUrl(item) })),
  };
  return `<link rel="canonical" href="${scope}"><script type="application/ld+json">${JSON.stringify(list)}</script>` +
    `<script>window.__APOLLO_STATE__ = ${JSON.stringify(state)};window.__ENV__ = {};</script>`;
}

function pdp(item: FixtureItem, overrides?: { images?: string[]; brand?: string; paymentType?: string; trunkshow?: boolean }) {
  const own = overrides?.images ?? [image(item), image(item, "f")];
  const siblingId = `${item.id}9`;
  const sizes = [
    { sku: `${item.id}0`, size: "IT 37", availability: "https://schema.org/PreOrder", canSell: true },
    { sku: `${item.id}1`, size: "IT 41", availability: "https://schema.org/OutOfStock", canSell: false },
  ];
  if (item.availability === "1") sizes[0]!.availability = "https://schema.org/InStock";
  const variantJson = (size: typeof sizes[number], id = item.id, color = item.color, pictures = own) => ({
    "@type": "Product",
    name: `${item.name} - ${color}, Size ${size.size}`,
    sku: size.sku, size: size.size, color,
    image: pictures,
    url: `${origin}/women/p/${item.designerSlug}/${item.productSlug}/${id}?size=${encodeURIComponent(size.size)}`,
    offers: { "@type": "Offer", availability: size.availability, url: `${origin}/women/p/${item.designerSlug}/${item.productSlug}/${id}?size=${encodeURIComponent(size.size)}` },
  });
  const group = {
    "@type": "ProductGroup", name: item.name, description: `${item.name} in ${item.color}.`,
    brand: { "@type": "Brand", name: overrides?.brand ?? item.designer },
    hasVariant: [
      ...sizes.map((size) => variantJson(size)),
      variantJson(sizes[0]!, siblingId, "other", [image({ ...item, id: siblingId })]),
    ],
  };
  const crumbs = {
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Women", item: `${origin}/` },
      { "@type": "ListItem", position: 2, name: "Shoes", item: `${origin}/women/products/shoes` },
      { "@type": "ListItem", position: 3, name: item.categoryName, item: `${origin}/women/products/shoes/${item.categoryName.toLowerCase()}` },
      { "@type": "ListItem", position: 4, name: item.designer, item: `${origin}/women/designer/${item.designerSlug}` },
    ],
  };
  const variant = {
    id: item.id, productId: Number(item.productId), gender: 0, designerSlug: item.designerSlug,
    productSlug: item.productSlug, designerName: item.designer, name: item.name, category: ["SHOES"],
    subcategory: item.subcategories, availability: Number(item.availability),
    paymentType: overrides?.paymentType ?? (item.label === "trunkshow" ? "DEPOSIT" : "FULL"),
    trunkshows: { edges: (overrides?.trunkshow ?? item.label === "trunkshow") ? [{ node: { __typename: "Trunkshow" } }] : [] },
    masterVariant: {
      id: item.id, color: item.color,
      inventory: sizes.map((size) => ({ sku: size.sku, size: size.size, canSell: size.canSell })),
    },
  };
  const state = {
    readOnlyQueryData: {
      [`ProductDetailPageQuery(${JSON.stringify({ variantId: item.id, countryCode: "US" })})`]: { variant },
    },
  };
  return `<link rel="canonical" href="${productUrl(item)}">` +
    `<script type="application/ld+json">${JSON.stringify(group)}</script>` +
    `<script type="application/ld+json">${JSON.stringify(crumbs)}</script>` +
    `<script>window.__APOLLO_STATE__ = ${JSON.stringify(state)};window.__ENV__ = {};</script>`;
}

describe("Moda Operandi women's New In shoes", () => {
  it("keeps the exact color gallery and identifies preorder sandals, mules and slingbacks from source evidence", () => {
    const listed = parseModaOperandiListing(listing([sandal]));
    expect(listed.products).toEqual([expect.objectContaining({
      id: sandal.id, designerName: sandal.designer, name: sandal.name, color: sandal.color, label: "preorder", url: productUrl(sandal),
    })]);
    const row = parseModaOperandiProduct(pdp(sandal), listed.products[0]!, checkedAt);
    expect(row).toMatchObject({
      source: "moda-operandi", brand: sandal.designer, productName: sandal.name, color: sandal.color,
      category: "SANDAL", sourceCategoryName: "Sandals", sourceProductTags: ["preorder"],
      isNewArrivalsCollection: true, hasNewBadge: false, sourceVerifiedAt: checkedAt,
    });
    expect(row.images).toEqual([image(sandal), image(sandal, "f")]);
    const siblingCanonical = pdp(sandal).replace(
      `rel="canonical" href="${productUrl(sandal)}"`,
      `rel="canonical" href="${productUrl({ ...sandal, id: `${sandal.id}9` })}"`,
    );
    expect(parseModaOperandiProduct(siblingCanonical, listed.products[0]!, checkedAt).productUrl).toBe(productUrl(sandal));
    expect(row.variants.map((variant) => variant.sku)).toEqual([`${sandal.id}0`, `${sandal.id}1`]);
    expect(row.sourceSizes).toEqual([
      { size: "IT 37", displaySize: "IT 37", sku: `${sandal.id}0`, selectable: true },
      { size: "IT 41", displaySize: "IT 41", sku: `${sandal.id}1`, selectable: false },
    ]);
    const muleRow = parseModaOperandiProduct(pdp(mule), parseModaOperandiListing(listing([mule])).products[0]!, checkedAt);
    const slingRow = parseModaOperandiProduct(pdp(slingback), parseModaOperandiListing(listing([slingback])).products[0]!, checkedAt);
    const trunkRow = parseModaOperandiProduct(pdp(trunkshow), parseModaOperandiListing(listing([trunkshow])).products[0]!, checkedAt);
    expect(muleRow).toMatchObject({ category: "MULE", sourceCategoryName: "Mules", sourceProductTags: ["preorder"] });
    expect(slingRow).toMatchObject({ category: "SLINGBACK", sourceCategoryName: "Slingback", brand: "Valentino Garavani" });
    expect(trunkRow.sourceProductTags).toEqual(["trunkshow"]);
    const overlapped = parseModaOperandiProduct(
      pdp(sandal, { paymentType: "DEPOSIT", trunkshow: true }),
      listed.products[0]!,
      checkedAt,
    );
    expect(overlapped.sourceProductTags).toEqual(["preorder"]);
    const scarce = { ...sandal, availability: "1" as const, label: "only 1 left" };
    const scarceRow = parseModaOperandiProduct(
      pdp(scarce, { paymentType: "DEPOSIT", trunkshow: true }),
      parseModaOperandiListing(listing([scarce])).products[0]!,
      checkedAt,
    );
    expect(scarceRow.sourceProductTags).toEqual(["available-now"]);
  });

  it("rejects another color's gallery, a different designer and a preorder label contradicted by stock", () => {
    const listed = parseModaOperandiListing(listing([sandal])).products[0]!;
    const foreign = pdp(sandal, { images: [image({ ...sandal, id: "999" }), image(sandal, "f")] });
    expect(() => parseModaOperandiProduct(foreign, listed, checkedAt)).toThrow(/gallery/);
    expect(() => parseModaOperandiProduct(pdp(sandal, { brand: "Other Designer" }), listed, checkedAt)).toThrow(/designer/);
    const otherModel = pdp(sandal).replace(
      `rel="canonical" href="${productUrl(sandal)}"`,
      `rel="canonical" href="${productUrl({ ...sandal, productSlug: "other-model" })}"`,
    );
    expect(() => parseModaOperandiProduct(otherModel, listed, checkedAt)).toThrow(/designer|category|model/);
    const instock = pdp({ ...sandal, availability: "1", label: "" }).replaceAll("https://schema.org/PreOrder", "https://schema.org/InStock");
    expect(() => parseModaOperandiProduct(instock, listed, checkedAt)).toThrow(/Preorder evidence/);
  });

  it("reconciles one bounded page, confirms the next public page is empty, and does not call the result complete category coverage", async () => {
    const items = [sandal, mule, slingback, trunkshow];
    const documents = new Map<string, string>([
      [scope, listing(items)],
      [modaOperandiListingUrl(2), listing([], 2, items.length, items)],
      ...items.map((item) => [productUrl(item), pdp(item)] as const),
    ]);
    const fetchPage = vi.fn(async (url: string) => ({ status: 200, url, html: documents.get(url)! }));
    const report = await collectModaOperandiNewIn({ fetchPage, requestDelayMs: 0 });
    expect(report).toMatchObject({
      status: "FULL", categoryCoverage: "LIMITED_SCOPE", completeCategoryCoverage: false,
      sourceTotal: 4, rawCollected: 4, pagesTraversed: 2, paginationExhausted: true, listingReplayed: true, errors: [],
      preorder: { sandals: 1, mules: 1, slingbacks: 1 },
    });
    expect(report.products.find((product) => product.productUrl === productUrl(sandal))?.category).toBe("SANDAL");
    expect(fetchPage.mock.calls.map(([url]) => url)).toEqual([
      scope, modaOperandiListingUrl(2), ...items.map(productUrl), scope,
    ]);
  });

  it("stops on access denial and does not invent a page after a short or oversized list", async () => {
    const refused = vi.fn(async (url: string) => ({ status: 403, url, html: "access denied" }));
    const refusedReport = await collectModaOperandiNewIn({ fetchPage: refused, requestDelayMs: 0 });
    expect(refusedReport).toMatchObject({ status: "FAILED", products: [], preorder: null, completeCategoryCoverage: false });
    expect(refusedReport.errors[0]).toMatch(/HTTP 403/);
    expect(refused).toHaveBeenCalledTimes(1);

    const short = vi.fn(async (url: string) => ({ status: 200, url, html: listing([sandal], 1, 2) }));
    const shortReport = await collectModaOperandiNewIn({ fetchPage: short, requestDelayMs: 0 });
    expect(shortReport.status).toBe("PARTIAL");
    expect(shortReport.errors[0]).toMatch(/ended at 1\/2/);
    expect(short).toHaveBeenCalledTimes(1);

    const oversized = vi.fn(async (url: string) => ({ status: 200, url, html: listing([sandal], 1, 181) }));
    const oversizedReport = await collectModaOperandiNewIn({ fetchPage: oversized, requestDelayMs: 0 });
    expect(oversizedReport.errors[0]).toMatch(/bounded page/);
    expect(oversized).toHaveBeenCalledTimes(1);
  });

  it("does not keep a full scope when the replayed public list changes", async () => {
    const fetchPage = vi.fn()
      .mockResolvedValueOnce({ status: 200, url: scope, html: listing([sandal]) })
      .mockResolvedValueOnce({ status: 200, url: modaOperandiListingUrl(2), html: listing([], 2, 1, [sandal]) })
      .mockResolvedValueOnce({ status: 200, url: productUrl(sandal), html: pdp(sandal) })
      .mockResolvedValueOnce({ status: 200, url: scope, html: listing([mule]) });
    const report = await collectModaOperandiNewIn({ fetchPage, requestDelayMs: 0 });
    expect(report.status).toBe("PARTIAL");
    expect(report.listingReplayed).toBe(false);
    expect(report.preorder).toBeNull();
    expect(report.errors[0]).toMatch(/first-page identity changed/);
  });
});


it("verifies the exact shop listing identity and keeps only that color's owned gallery", () => {
  const html = listing([mule], 1, 1, [mule], true);
  expect(() => parseModaOperandiListing(html)).toThrow();
  const result = parseModaOperandiListing(html, 1, "shop", checkedAt);
  expect(result.catalogProducts).toEqual([expect.objectContaining({
    productUrl: productUrl(mule), category: "MULE", images: [image(mule), image(mule, "f")],
    sourceSizes: [{ sku: "123", size: "IT 37", displaySize: "IT 37", selectable: true }],
    sourceCategories: [expect.objectContaining({ categoryUrl: MODA_OPERANDI_ALL_SHOES_URL })],
    sourceVerifiedAt: checkedAt, isNewArrivalsCollection: false, hasNewBadge: false,
  })]);
});
