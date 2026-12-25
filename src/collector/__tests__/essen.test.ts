import { describe, expect, it, vi } from "vitest";
import { collectEssen, ESSEN_ROOT } from "../essen";
import type { OnboardingHttp } from "../../onboarding/http";

const cdn = "https://cdn.shopify.com/s/files/1/0881/8988/files/";
function row(id: number, finish: string) {
  const handle = "the-foundation-flat-" + finish.toLowerCase();
  return {
    id, vendor: "ESSĒN", title: "The Foundation Flat - " + finish, handle, product_type: "Flats", tags: ["The Foundation Flat"],
    options: ["Colour", "Material", "Size"].map((name, i) => ({ name, position: i + 1, values: [["Red"], ["Leather"], ["39.5", "40"]][i] })),
    variants: ["39.5", "40"].map((option3, k) => ({ id: id * 10 + k, option1: "Red", option2: "Leather", option3, available: !k, sku: k ? handle + "-40" : null })),
    images: [handle + "1.jpg", handle + "2.jpg", "shared.webp", "features.gif"].map((name, k) => ({
      id: id * 100 + k, product_id: id, src: cdn + name + "?v=" + id, variant_ids: [id * 10],
    })),
  };
}
function fixture() {
  const rows = [row(1, "Red"), row(2, "Burgundy")];
  const tile = (handle: string) => '<a href="/products/' + handle + '">Shoe</a>';
  const first = '<span>0 items</span> <p>2 products</p>' + tile(rows[0].handle) + tile("earrings") + '<a href="?page=2">Next</a>';
  const second = "2 products " + tile(rows[1].handle);
  const page = (p: number) => ESSEN_ROOT + "/products.json?limit=250&page=" + p;
  const fetchText = vi.fn<OnboardingHttp["fetchText"]>(async (url) => {
    const text = url === ESSEN_ROOT ? first : url === ESSEN_ROOT + "?page=2" ? second :
      JSON.stringify({ products: url === page(1) ? rows : [] });
    return { url, ok: true, status: 200, text };
  });
  return { fetchText, rows, page, first, second };
}

describe("ESSĒN dedicated shoe collection", () => {
  it("matches the exact shoe count, rechecks the feed and keeps only colour-specific photos", async () => {
    const http = fixture();
    const c = await collectEssen(http);
    expect(c.errors).toEqual([]);
    expect(c.products).toHaveLength(2);
    expect(c.products.map(p => p.color)).toEqual(["Red", "Burgundy"]);
    expect(c.products.every(p => p.sourceModelCode === "the-foundation-flat" && !p.hasNewBadge && !p.isNewArrivalsCollection)).toBe(true);
    expect(c.products[0].sourceSizes?.map(s => [s.size, s.selectable, s.sku])).toEqual([["39.5", true, null], ["40", false, "the-foundation-flat-red-40"]]);
    expect(c.products.map(p => p.images?.length)).toEqual([2, 2]);
    expect(c.products[0].images?.every(u => u.includes("-red"))).toBe(true);
    expect(http.fetchText.mock.calls.map(([url]) => url)).toEqual([ESSEN_ROOT, ESSEN_ROOT + "?page=2", http.page(1), http.page(2), ESSEN_ROOT, http.page(1)]);
  });

  for (const [reason, change] of Object.entries<(x: ReturnType<typeof row>) => void>({
    "foreign vendor": x => { x.vendor = "Other"; },
    "unreviewed model": x => { x.title = "The Ring - Black"; },
    "incorrect tag": x => { x.tags = []; },
    "accessory": x => { x.product_type = "Earrings"; },
    "repeated finish": x => { x.title = "The Foundation Flat - Red"; },
    "wrong option": x => { x.options[1].name = "Width"; },
    "wrong size": x => { x.variants[1].option3 = "XS"; },
    "missing size": x => { x.variants.pop(); },
    "duplicate size": x => { x.variants[1].option3 = "39.5"; },
    "duplicate variant": x => { x.variants[1].id = 10; },
    "duplicate SKU": x => { x.variants[1].sku = "the-foundation-flat-red-40"; },
    "wrong image owner": x => { x.images[0].product_id = 1; },
    "wrong variant image": x => { x.images[0].variant_ids = [10]; },
    "foreign CDN": x => { x.images[1].src = "https://example.org/foreign.jpg"; },
    "only one image": x => { x.images.splice(0, 1); },
    "missing tile": x => { x.handle = "different"; },
    "repeated product": x => { x.id = 1; },
  })) {
    it("rejects " + reason + " without partial delivery", async () => {
      const http = fixture();
      change(http.rows[1]);
      const c = await collectEssen(http);
      expect(c.errors).toHaveLength(1);
      expect(c.products).toEqual([]);
    });
  }

  it.each([301, 401, 403, 429, 500, 200])("stops on HTTP %i or a verification page", async status => {
    const http = fixture();
    http.fetchText.mockResolvedValueOnce({ status, ok: status === 200, url: ESSEN_ROOT, text: "<title>Just a moment</title>" + http.first });
    expect((await collectEssen(http)).products).toEqual([]);
    expect(http.fetchText).toHaveBeenCalledOnce();
  });
  it.each(["count", "identity", "overflow"])("stops on changed %s", async kind => {
    const http = fixture();
    const read = http.fetchText.getMockImplementation()!;
    http.fetchText.mockImplementation(async url => {
      const r = await read(url);
      if (kind === "count" && http.fetchText.mock.calls.length === 5) r.text = r.text.replace("2 products", "3 products");
      if (kind === "identity" && http.fetchText.mock.calls.length === 6) r.text = JSON.stringify({ products: [...http.rows].reverse() });
      if (kind === "overflow" && url === http.page(2)) r.text = JSON.stringify({ products: http.rows });
      return r;
    });
    const c = await collectEssen(http);
    expect(c.products).toEqual([]);
    expect(c.errors).toHaveLength(1);
  });
});
