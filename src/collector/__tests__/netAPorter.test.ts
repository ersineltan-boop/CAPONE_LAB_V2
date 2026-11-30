import { describe, expect, it, vi } from "vitest";
import { buildTaxonomyFromProduct } from "../../taxonomy/buildTaxonomy";
import { analyzeProduct } from "../../analysis/analyzeProduct";
import {
  collectNetAPorterScope,
  NET_A_PORTER_ESPADRILLES_URL,
  parseNetAPorterListing,
  parseNetAPorterProduct,
} from "../netAPorter";

const origin = "https://www.net-a-porter.com";
const scope = NET_A_PORTER_ESPADRILLES_URL;
const page2 = `${scope}?pageNumber=2`;
const product = { id: "123", brand: "EXAMPLE", url: `${origin}/en-gb/shop/product/example/shoes/wedges/striped-wedge-sandals/123` };
const second = { ...product, id: "456", url: product.url.replace(/123$/, "456") };
const checkedAt = "2026-11-28T12:00:00.000Z";

const jsonLd = (value: unknown) => `<script type="application/ld+json">${JSON.stringify(value)}</script>`;
const designer = (name: string) => ({ "@type": "Brand", name });
const listing = (items: typeof product[], total = items.length, next?: string) =>
  (next ? `<link rel="next" href="${next}">` : "") + jsonLd({
    "@type": "ItemList", name: "Espadrilles", url: scope, numberOfItems: total,
    itemListElement: items.map(item => ({
      "@type": "ListItem", item: { "@type": "Product", url: item.url, productID: item.id, brand: designer(item.brand) },
    })),
  });
const image = (id: string, angle: string, width = 2000) => ({
  "@type": "ImageObject", url: `${origin}/variants/images/${id}/${angle}/w${width}_q60.jpg`,
});
const pdp = (item = product, overrides: Record<string, unknown> = {}) =>
  `<link data-react-helmet="true" href="${item.url}" rel="canonical">` + jsonLd({
    "@type": "ProductGroup", name: "Striped wedge sandals", brand: designer(item.brand),
    description: "The striped straps sit on an espadrille jute wedge.",
    audience: { "@type": "PeopleAudience", suggestedGender: "female" },
    hasVariant: [{
      "@type": "Product", name: "Striped wedge sandals - tan - IT 36", sku: "0123456789012",
      brand: designer(item.brand), color: "tan", offers: { url: item.url },
      image: [image(item.id, "in"), image(item.id, "in", 1000), image(item.id, "fr"), image("999", "ou")],
    }, {
      "@type": "Product", name: "Different color", sku: "abcdefg", color: "green", offers: { url: `${item.url}9` },
      image: [image(`${item.id}9`, "in"), image(`${item.id}9`, "fr")],
    }],
    ...overrides,
  });

describe("NET-A-PORTER UK espadrilles", () => {
  it("matches listing identities and checks only the exact PDP variant's distinct gallery angles", () => {
    expect(parseNetAPorterListing(listing([product]))).toEqual({ sourceTotal: 1, products: [product], nextPage: null });
    const row = parseNetAPorterProduct(pdp(), product, checkedAt);
    expect(row).toMatchObject({
      brand: product.brand, productUrl: product.url, source: "net-a-porter", sourceCategoryUrl: scope,
      isNewArrivalsCollection: false, hasNewBadge: false, sourceVerifiedAt: checkedAt,
      variants: [{ sku: "0123456789012", color: "tan" }],
    });
    expect(row.images).toEqual([image(product.id, "in").url, image(product.id, "fr").url]);
    expect(buildTaxonomyFromProduct(analyzeProduct(row)).primaryCategory).toBe("ESPADRILLE");
  });

  it("rejects the wrong locale, designer, redirected canonical and one-angle galleries", () => {
    expect(() => parseNetAPorterListing(listing([{ ...product, url: product.url.replace("/en-gb/", "/en-us/") }]))).toThrow(/identity/);
    expect(() => parseNetAPorterProduct(pdp({ ...product, brand: "OTHER" }), product, checkedAt)).toThrow(/designer/);
    expect(() => parseNetAPorterProduct(pdp().replace(product.url, second.url), product, checkedAt)).toThrow(/identity/);
    const oneAngle = pdp().replace(image(product.id, "fr").url, image("999", "fr").url);
    expect(() => parseNetAPorterProduct(oneAngle, product, checkedAt)).toThrow(/gallery/);
  });

  it("reconciles disjoint advertised pages, validates the products and replays page one", async () => {
    const documents = new Map([[scope, listing([product], 2, page2)], [page2, listing([second], 2)], [product.url, pdp()], [second.url, pdp(second)]]);
    const fetchPage = vi.fn(async (url: string) => ({ status: 200, url, html: documents.get(url)! }));
    const report = await collectNetAPorterScope({ fetchPage, requestDelayMs: 0 });
    expect(report).toMatchObject({
      status: "FULL", sourceTotal: 2, rawCollected: 2, pagesTraversed: 2, paginationExhausted: true, errors: [],
    });
    expect(report.products.map(item => item.productUrl)).toEqual([product.url, second.url]);
    expect(fetchPage.mock.calls.map(([url]) => url)).toEqual([scope, page2, product.url, second.url, scope]);
  });

  it.each([
    ["moving count", listing([second], 3), /total changed/],
    ["duplicate identity", listing([product], 2), /Repeated product/],
  ])("fails closed on %s before product fetches", async (_label, secondPage, error) => {
    const fetchPage = vi.fn(async (url: string) => ({
      status: 200, url, html: url === scope ? listing([product], 2, page2) : secondPage,
    }));
    const report = await collectNetAPorterScope({ fetchPage, requestDelayMs: 0 });
    expect(report.status).toBe("PARTIAL");
    expect(report.paginationExhausted).toBe(false);
    expect(report.errors[0]).toMatch(error);
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it("does not guess unadvertised pagination or proceed after a source refusal", async () => {
    const incomplete = vi.fn(async (url: string) => ({ status: 200, url, html: listing([product], 2) }));
    const incompleteReport = await collectNetAPorterScope({ fetchPage: incomplete, requestDelayMs: 0 });
    expect(incompleteReport.errors[0]).toMatch(/ended at 1\/2/);
    expect(incomplete).toHaveBeenCalledTimes(1);

    const refused = vi.fn(async (url: string) => ({ status: 403, url, html: "access denied" }));
    const refusedReport = await collectNetAPorterScope({ fetchPage: refused, requestDelayMs: 0 });
    expect(refusedReport.status).toBe("FAILED");
    expect(refusedReport.errors[0]).toMatch(/HTTP 403/);
    expect(refused).toHaveBeenCalledTimes(1);
  });

  it("never labels a scope full when listing identity moved during PDP validation", async () => {
    const fetchPage = vi.fn()
      .mockResolvedValueOnce({ status: 200, url: scope, html: listing([product]) })
      .mockResolvedValueOnce({ status: 200, url: product.url, html: pdp() })
      .mockResolvedValueOnce({ status: 200, url: scope, html: listing([second]) });
    const report = await collectNetAPorterScope({ fetchPage, requestDelayMs: 0 });
    expect(report.status).toBe("PARTIAL");
    expect(report.errors[0]).toMatch(/first-page identity changed/);
  });
});

it.each(["123", "le-c%C5%93ur/123"])("accepts an exact ballet flat identity with path %s", (path) => {
  const item = { ...product, url: `${origin}/en-gb/shop/product/example/shoes/ballet-flats/${path}` };
  const categoryUrl = `${origin}/en-gb/shop/shoes/flat-shoes/ballet-flats`;
  const html = listing([item]).replace("Espadrilles", "Ballet Flats").replace(scope, categoryUrl);
  expect(parseNetAPorterListing(html, 1, "ballet-flats").products).toEqual([item]);
  const row = parseNetAPorterProduct(pdp(item, { name: "Leather ballet flats" }), item, checkedAt, "ballet-flats");
  expect(row).toMatchObject({ category: "BALLERINA", sourceCategoryUrl: categoryUrl });
});
