import { describe, expect, it } from "vitest";
import type { OnboardingHttp, OnboardingHttpResult } from "../../onboarding/http";
import { collectPrada, PRADA_CDN, PRADA_ROOT, pradaCategoryOf, pradaIdentity } from "../prada";

const origin = "https://www.prada.com";
const page2 = PRADA_ROOT + "/page/2";
const handle = "patent-leather-slingback-pumps";
const ld = (data: unknown) => '<script type="application/ld+json">' + JSON.stringify(data) + "</script>";

function row(i: number) {
  const shade = i === 0 ? "F0304" : "F" + String(i + 1).padStart(4, "0");
  const color = i === 0 ? "Ivory" : i === 1 ? "Black" : "Color " + i;
  const sku = "1I725O_069_" + shade + "_F_085";
  return {
    "@type": "Product", sku, mpn: sku, url: origin + "/us/en/p/" + handle + "/" + sku,
    name: "Patent leather slingback pumps - " + color, color,
    brand: { "@type": "Brand", name: "PRADA" }, category: "Womens > Shoes > Pumps and ballerinas",
    audience: { "@type": "PeopleAudience", suggestedGender: "female" },
    image: ["SLR", "SLS", "MDL"].map(view =>
      PRADA_CDN + "1/1I7/1I725O/069" + shade + "/" + sku + "_" + view + ".jpg"),
    size: ["34", "34.5", "35"], offers: { "@type": "Offer", availability: "https://schema.org/InStock" },
  };
}

function detail(p = row(0), overrides: Record<string, unknown> = {}, labels = p.size) {
  return '<link href="' + p.url + '" rel="canonical">' + ld([{ ...p, ...overrides }]) +
    '<button aria-label="Select size"></button>' +
    labels.map(s => '<button aria-label="Select size ' + s.replace(".", ",") + '"></button>').join("") +
    '<script>{"aria-label":"Select size 38"}</script><template><span aria-label="Select size 36"></span></template>';
}

function listing(urls: string[], total: number, page = 1) {
  return ld({ "@graph": [{ "@type": "ItemList", numberOfItems: String(total) }] }) +
    "<span>" + total + "</span> Products" +
    urls.map(url => '<a href="' + url.slice(origin.length) + '?utm_source=fixture"></a>' +
      '<link href="' + url + '#photo">').join("") +
    (page * 24 < total ? '<a href="' + PRADA_ROOT + '/page/' + (page + 1) + '">Next</a>' : "") +
    '<!-- <a href="/us/en/p/ignored"></a> --><script>const h = \'<a href="/us/en/p/ignored">\';</script>';
}

type Edit = (response: OnboardingHttpResult, index: number) => void;

function fixture(total = 2, edit?: Edit) {
  const rows = Array.from({ length: total }, (_, i) => row(i));
  const documents = new Map(rows.map(p => [p.url, detail(p)]));
  const pages: string[] = [];
  for (let i = 0; i < total; i += 24) {
    const page = 1 + i / 24;
    const url = i === 0 ? PRADA_ROOT : PRADA_ROOT + "/page/" + page;
    pages.push(url);
    documents.set(url, listing(rows.slice(i, i + 24).map(p => p.url), total, page));
  }
  const calls: string[] = [], delays: Array<number | undefined> = [];
  const http: OnboardingHttp = {
    async fetchText(url, options) {
      calls.push(url);
      delays.push(options?.delayMs);
      const text = documents.get(url);
      if (!text) throw new Error("Unexpected request: " + url);
      const response = { url, text, ok: true, status: 200 };
      edit?.(response, calls.length - 1);
      return response;
    },
  };
  return { http, pages, calls, delays, urls: rows.map(p => p.url) };
}

async function rejectAt(index: number, edit: Edit, total = 2) {
  const { http, calls } = fixture(total, (r, i) => { if (i === index) edit(r, i); });
  const result = await collectPrada(http);
  expect(result.errors).toHaveLength(1);
  expect(result).toMatchObject({ paginationExhausted: false, products: [], excluded: [] });
  expect(calls).toHaveLength(index + 1);
}

describe("PRADA official US shoes", () => {
  it("checks the full 24 × 9 + 20 listing twice, with one paced request per article between passes", async () => {
    const { http, pages, calls, delays, urls } = fixture(236);
    const result = await collectPrada(http);
    expect(result).toMatchObject({
      slug: "prada", brand: "PRADA", root: PRADA_ROOT, total: 236, endTotal: 236,
      paginationExhausted: true, excluded: [], errors: [],
    });
    expect(pages).toHaveLength(10);
    expect(calls).toEqual([...pages, ...urls, ...pages]);
    expect(delays).toEqual([0, ...Array(255).fill(1750)]);
    expect(result.products.map(p => p.productUrl)).toEqual(urls);
    const [first, second] = result.products;
    expect(first).toMatchObject({
      sourceArticleCode: row(0).sku, sourceModelCode: "1I725O_069_F_085", color: "Ivory",
      productName: row(0).name, imageUrl: row(0).image[0], images: row(0).image, category: "SLINGBACK",
      sourceProductType: row(0).category, sourceCategoryUrl: PRADA_ROOT, sourceVerifiedAt: result.collectedAt,
      sourceSizes: [
        { size: "34", displaySize: "34", sku: null, selectable: null },
        { size: "34.5", displaySize: "34,5", sku: null, selectable: null },
        { size: "35", displaySize: "35", sku: null, selectable: null },
      ],
    });
    expect(second).toMatchObject({
      sourceModelCode: first.sourceModelCode, sourceArticleCode: row(1).sku, color: "Black", images: row(1).image,
    });
    expect(second.variants).toEqual(row(1).size.map(s => ({
      title: row(1).name + " " + s, color: "Black", sku: null, imageUrl: row(1).image[0],
    })));
  });

  it("retains the material and suffix, distinguishes colours and supports the observed handle patterns", () => {
    const suffix = (s: string) => origin + "/us/en/p/printed-leather-pumps/1I612O_3J04_F0G3Z_F_" + s;
    expect(pradaIdentity(suffix("AD55"))).toEqual({
      article: "1I612O_3J04_F0G3Z_F_AD55", model: "1I612O_3J04_F_AD55", handle: "printed-leather-pumps",
    });
    expect(pradaIdentity(suffix("055")).model).not.toBe(pradaIdentity(suffix("AD55")).model);
    expect(pradaIdentity(suffix("055").replace("3J04", "069")).model).toBe("1I612O_069_F_055");
    expect(pradaCategoryOf("slingback-ballerinas")).toBe("BALLERINA");
    expect(pradaCategoryOf("leather-booties-")).toBe("ANKLE_BOOT");
    expect(pradaCategoryOf("shuffle-antiqued-leather-loafers")).toBe("LOAFER");
    expect(pradaCategoryOf("prada-americas-cup-soft-rubber-and-bike-fabric-sneakers")).toBe("SNEAKER");
  });

  it("keeps each paired après-ski size as one official option without assuming availability", async () => {
    const size = ["35/36", "37/38", "39/40", "41/42", "43/44", "45/46"];
    const { http } = fixture(1, (r, i) => { if (i === 1) r.text = detail(row(0), { size }, size); });
    const result = await collectPrada(http);
    expect(result.errors).toEqual([]);
    expect(result.products[0]?.sourceSizes).toEqual(size.map(value => ({
      size: value, displaySize: value, sku: null, selectable: null,
    })));
  });

  it("rejects mixed size systems, overlaps, malformed ranges and disagreement with the selector", async () => {
    for (const size of [["35/36", "37"], ["35/36", "36/37"], ["37/38", "35/36"], ["35/37"], ["35/36", "35/36"]]) {
      await rejectAt(1, r => { r.text = detail(row(0), { size }, size); });
    }
    await rejectAt(1, r => { r.text = detail(row(0), { size: ["35/36"] }, ["35"]); });
  });

  it("requires independent footwear evidence for the same model on the women's gift shelf", async () => {
    const category = "Womens > Gifts > Mother's Day";
    const f = fixture(2, (r, i) => { if (i === 2) r.text = detail(row(1), { category }); });
    const c = await collectPrada(f.http);
    expect(c.errors).toEqual([]);
    expect(c.products[1]?.sourceProductType).toBe(category);
    const alone = fixture(1, (r, i) => { if (i === 1) r.text = detail(row(0), { category }); });
    expect(await collectPrada(alone.http)).toMatchObject({ products: [], paginationExhausted: false });
    await rejectAt(2, r => { r.text = detail(row(1), { category: "Womens > Gifts > Bags" }); });
    await rejectAt(2, r => { r.text = detail(row(1), { category, audience: {} }); });
  });

  it("distinguishes the dedicated New In shoe category from the generic seasonal category", async () => {
    const category = "Womens > New In";
    const f = fixture(2, (r, i) => {
      if (i === 1) r.text = detail(row(0), { category });
      if (i === 2) r.text = detail(row(1), { category: "Womens > New In > Shoes" });
    });
    const c = await collectPrada(f.http);
    expect(c.errors).toEqual([]);
    expect(c.products.map(p => p.hasNewBadge)).toEqual([false, false]);
    const alone = fixture(1, (r, i) => { if (i === 1) r.text = detail(row(0), { category }); });
    expect(await collectPrada(alone.http)).toMatchObject({ products: [], paginationExhausted: false });
    await rejectAt(1, r => { r.text = detail(row(0), { category: "Womens > New In > Bags" }); });
  });

  it("supports whole sizes through 46 and schema-only canonical evidence", async () => {
    const sizes = Array.from({ length: 13 }, (_, i) => String(34 + i));
    const { http } = fixture(1, (r, i) => {
      if (i === 1) r.text = detail(row(0), { size: sizes }, sizes).replace(/<link[^>]*>/, "");
    });
    const result = await collectPrada(http);
    expect(result.errors).toEqual([]);
    expect(result.products[0].sourceSizes?.map(s => s.size)).toEqual(sizes);
  });

  it.each([301, 401, 403, 429, 500])("stops without retry or partial rows on HTTP %i", async status => {
    await rejectAt(2, r => { r.status = status; r.ok = false; });
  });

  it.each(["", "<title>Just a moment</title>", "cf-chl-", "captcha-delivery", "Verify you are human"])(
    "stops on an empty or challenged response %s", async marker => {
      await rejectAt(2, r => { r.text = marker ? r.text + marker : ""; });
    },
  );

  it("stops on redirects, thrown transport errors and restricted final listings", async () => {
    await rejectAt(1, r => { r.url = row(1).url; });
    await rejectAt(1, () => { throw new Error("timeout"); });
    await rejectAt(3, r => { r.text += "<title>Access denied</title>"; });
  });

  it.each([
    ["missing JSON-LD count", (s: string) => s.replace("numberOfItems", "count")],
    ["conflicting visible count", (s: string) => s.replace("2</span>", "3</span>")],
    ["missing visible count", (s: string) => s.replace(" Products", " items")],
    ["duplicate URL", (s: string) => s.replaceAll(row(1).sku, row(0).sku)],
    ["foreign host", (s: string) => s.replace(origin, "https://www.prada.com.example.org")],
    ["foreign scope", (s: string) => s.replaceAll(handle, "mens-leather-pumps")],
    ["unsupported product", (s: string) => s.replaceAll(handle, "leather-bag")],
    ["invalid article", (s: string) => s.replaceAll("_F_085", "_M_085")],
    ["conflicting model slugs", (s: string) => s.replaceAll(handle + "/" + row(1).sku, "other-pumps/" + row(1).sku)],
    ["unexpected page", (s: string) => s + '<link href="' + page2 + '">'],
  ] as const)("rejects %s before requesting details", async (_, alter) => {
    await rejectAt(0, r => { r.text = alter(r.text); });
  });

  it("rejects out-of-bounds totals and inconsistent pagination", async () => {
    await rejectAt(0, () => {}, 321);
    await rejectAt(0, r => { r.text = r.text.replace(page2, PRADA_ROOT); }, 25);
    await rejectAt(0, r => { r.text = r.text.replace(page2, page2 + "?page=3"); }, 25);
    await rejectAt(1, r => { r.text = listing([row(0).url], 25, 2); }, 25);
    await rejectAt(1, r => { r.text = listing([row(24).url, row(25).url], 26, 2); }, 25);
  });

  it("fails immediately on a changed final count, order, or last page with the same count", async () => {
    await rejectAt(27, r => { r.text = r.text.replaceAll("25", "26"); }, 25);
    await rejectAt(3, r => { r.text = listing([row(1).url, row(0).url], 2); });
    await rejectAt(28, r => { r.text = listing([row(25).url], 25, 2); }, 25);
  });

  it.each([
    ["SKU", { sku: row(0).sku }], ["MPN", { mpn: row(0).sku }], ["URL", { url: row(0).url }],
    ["brand", { brand: { "@type": "Brand", name: "Other" } }],
    ["audience", { audience: { "@type": "PeopleAudience", suggestedGender: "male" } }],
    ["gender", { audience: {} }], ["category", { category: "Womens > Bags > Shoes" }],
    ["colour", { color: "Blue" }], ["empty colour", { color: "" }], ["model title", { name: "Other pumps - Black" }],
    ["empty gallery", { image: [] }], ["neighbouring gallery", { image: row(0).image }],
    ["duplicate photo", { image: [row(1).image[0], row(1).image[0]] }],
    ["wrong photo directory", { image: row(1).image.map(s => s.replace("069F0002", "069F0304")) }],
    ["wrong photo host", { image: row(1).image.map(s => s.replace(origin, "https://cdn.example.org")) }],
    ["image query", { image: row(1).image.map(s => s + "?width=100") }],
    ["size order", { size: ["34.5", "34", "35"] }], ["missing sizes", { size: [] }],
    ["size mismatch", { size: ["34", "34.5", "36"] }], ["duplicate size", { size: ["34", "34", "35"] }],
  ])("rejects unverified %s and discards earlier verified rows", async (_, overrides) => {
    await rejectAt(2, r => { r.text = detail(row(1), overrides); });
  });

  it("requires one canonical product and a complete ordered size selector", async () => {
    await rejectAt(1, r => { r.text += ld(row(1)); });
    await rejectAt(1, r => { r.text = r.text.replace(row(0).url, row(1).url); });
    await rejectAt(1, r => { r.text = detail(row(0), {}, ["34", "35"]); });
    await rejectAt(1, r => { r.text = detail(row(0), { size: ["35", "34"] }, ["35", "34"]); });
    await rejectAt(1, r => { r.text = detail(row(0), { size: ["34", "34"] }, ["34", "34"]); });
    await rejectAt(1, r => { r.text = detail(row(0), { size: ["34.75"] }, ["34.75"]); });
  });
});
