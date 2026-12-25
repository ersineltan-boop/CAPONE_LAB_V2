import { describe, expect, it, vi } from "vitest";
import type { OnboardingHttp } from "../../onboarding/http";
import { collectLabucq, LABUCQ_ROOT } from "../labucq";

const cdn = "https://cdn.shopify.com/s/files/1/0042/6596/7734/files/";
const root = LABUCQ_ROOT;
const feed = (p: number) => root + "/products.json?limit=250&page=" + p;
function row(id: number, type: string, title: string, handle: string, article: string) {
  const values = Array.from({ length: 9 }, (_, i) => String(35 + i));
  const stem = (type === "FBC" ? title : type).split(" ")[0];
  return {
    id, handle, title, product_type: type, vendor: "Labucq", tags: ["available"],
    options: [{ name: "Size", position: 1, values }],
    variants: values.map((size, i) => ({
      id: id * 10 + i, title: size, option1: size, option2: null as string | null, option3: null,
      sku: article + "-" + size, available: i === 3 && id !== 2,
    })),
    images: ["jpg", "png"].map((ext, i) => ({
      id: id * 100 + i, product_id: id, variant_ids: [] as number[], src: cdn + stem + "_" + id + "." + ext + "?v=100",
    })),
  };
}
const shoes = () => [
  row(1, "Arcata", "Arcata Chelsea Boot Black", "arcata-chelsea-boot-black", "LB2602BL"),
  row(2, "Arcata", "Arcata Chelsea Boot Tan", "arcata-chelsea-boot-tan", "LB2602TN"),
  row(3, "Tankie", "Tankie II Black", "tankie-black-2-black", "LB14212BL"),
  row(4, "Boomer", "Boomer Sport", "boomer-sport", "LB04203SP"),
  row(5, "FBC", "Lucky Loafer Black/Navy", "lucky-loafer-black-navy-x-fashion-brand-company", "LB15205BN"),
  row(6, "FBC", "Gambler Loafer Red", "gambler-loafer-red-x-fashion-brand-company", "LB15207RD"),
];
function html(rows: ReturnType<typeof shoes>, next: number) {
  const products = rows.map(({ id, handle }) => ({ id: String(id), handle, isCollective: false, title: null }));
  return '<collection :products="processed_products" collection-handle="shop-all-1"></collection>' +
    '<script>var data=' + JSON.stringify({ products }) + '</script>' +
    '<a href="?page=' + next + '">Page</a>';
}
function fixture(rows = shoes()) {
  const first = html(rows.slice(0, 3), 2), second = html(rows.slice(3), 1);
  const fetchText = vi.fn<OnboardingHttp["fetchText"]>(async url => {
    const text = url === root ? first : url === root + "?page=2" ? second :
      JSON.stringify({ products: url === feed(1) ? rows : [] });
    return { url, ok: true, status: 200, text };
  });
  return { rows, first, fetchText };
}

describe("LABUCQ official Shop All", () => {
  it("reconciles HTML, feed and final HTML, separating articles even with the same product type", async () => {
    const http = fixture();
    // Some merchant labels conflict with historical filenames.
    http.rows[3].images[0].src = cdn + "BoomerSilverProduct.jpg?v=1234";
    const c = await collectLabucq(http);
    expect(c.errors).toEqual([]);
    expect(c).toMatchObject({ total: 6, endTotal: 6, paginationExhausted: true, excluded: [] });
    expect(c.products.map(p => [p.sourceModelCode, p.color, p.category])).toEqual([
      ["LB2602", "Black", "ANKLE_BOOT"], ["LB2602", "Tan", "ANKLE_BOOT"],
      ["LB14212", "Black", "BOOT"], ["LB04203", "Sport", "SANDAL"],
      ["LB15205", "Black/Navy", "LOAFER"], ["LB15207", "Red", "LOAFER"],
    ]);
    expect(c.products[0].sourceSizes?.[3]).toMatchObject({ size: "38", sku: "LB2602BL-38", selectable: true });
    expect(c.products[1].sourceSizes?.every(s => !s.selectable)).toBe(true);
    expect(c.products.every(p => !p.hasNewBadge && !p.isNewArrivalsCollection && p.images?.length === 2 &&
      p.variants.length === 9 && p.variants.every(v => v.imageUrl === p.images?.[0] && v.color === p.color))).toBe(true);
    expect(http.fetchText.mock.calls.map(([url]) => url)).toEqual([root, root + "?page=2", feed(1), feed(2), root, root + "?page=2"]);
  });

  it("requires both the label and the SKU, including short titles and legacy URLs", async () => {
    const extra = [
      row(7, "Joan", "Joan Antique Brown", "joan-antique-brown", "LB07201BR"),
      row(8, "Caro", "Caro Tan Suede", "caro-tan-suede", "LB05203TS"),
      row(9, "Trentino", "Trentino Chukka Tan Spot", "trentino-chukka-tan-spot", "LB19203TS"),
      row(10, "Sierra", "Sierra Boot Tan Shearling", "sierra-boot-tan-shearling", "LB2601TS"),
      row(11, "Sway", "Ballet Lace Up Shoe White", "sway-oxford-ivory", "LB15204IV"),
    ];
    const c = await collectLabucq(fixture([...shoes(), ...extra]));
    expect(c.errors).toEqual([]);
    expect(c.products.slice(6).map(p => p.color)).toEqual(["Antique Brown", "Tan Suede", "Tan Spot", "Tan Shearling", "White"]);
  });

  it("accounts for each non-shoe row, including the insole with EU sizes", async () => {
    const other = [
      row(7, "Insole", "Leather Insole", "insole-1", "LB09202IN"),
      row(8, "Crew", "Combo Crew Rust", "combo-crew-rust", "LB19213RT"),
      row(9, "GC", "Labucq Gift Card", "labucq-gift-card-1", "GC"),
      row(10, "Classic Sock", "Classic Sock White", "classic-sock-white", "LB14203WT"),
      row(11, "Slim Belt", "Slim Belt Black Solid", "slim-belt-black", "LB09206BL"),
    ];
    const c = await collectLabucq(fixture([...shoes(), ...other]));
    expect(c.errors).toEqual([]);
    expect(c.products).toHaveLength(6);
    expect(c.excluded.map(e => e.reason)).toEqual(["insole", "knitwear", "gift-card", "sock", "belt"]);
    expect(c.products.length + c.excluded.length).toBe(c.total);
  });

  for (const [kind, change] of Object.entries<(r: ReturnType<typeof row>) => void>({
    "different vendor": r => { r.vendor = "Other"; },
    "unverified type": r => { r.product_type = "Bag"; },
    "unverified title": r => { r.title = "Arcata Chelsea Boot Black"; },
    "men's scope": r => { r.tags = ["mens"]; },
    "mixed colour SKU": r => { r.variants[1].sku = "LB2602BL-36"; },
    "wrong size SKU": r => { r.variants[1].sku = "LB2602TN-35"; },
    "different option": r => { r.variants[1].option2 = "Green"; },
    "size disagreement": r => { r.variants[1].title = "37"; },
    "missing size": r => { r.variants.pop(); },
    "repeated size": r => { r.options[0].values[2] = "35"; },
    "duplicate variant": r => { r.variants[1].id = 10; },
    "foreign thumbnail": r => { r.images[1].src = "https://example.org/image.jpg"; },
    "foreign gallery": r => { r.images[0].product_id = 1; },
    "foreign size photo": r => { r.images[0].variant_ids = [10]; },
    "shared photo": r => { r.images[0].src = cdn + "Arcata_1.jpg?v=200"; },
    "repeated image ID": r => { r.images[1].id = 100; },
    "incomplete gallery": r => { r.images.pop(); },
    "conflicting ID": r => { r.id = 555; },
    "unlisted product": r => { r.handle = "other"; },
  })) {
    it("fails the entire run for " + kind, async () => {
      const http = fixture();
      change(http.rows[1]);
      const c = await collectLabucq(http);
      expect(c.errors).toHaveLength(1);
      expect(c).toMatchObject({ products: [], excluded: [], paginationExhausted: false });
    });
  }

  it("refuses unreviewed variants of ambiguous models even with a matching storefront", async () => {
    const rows = shoes();
    rows[3].handle = "boomer-silver";
    const c = await collectLabucq(fixture(rows));
    expect(c.errors[0]).toMatch(/commercial finish/);
  });

  it.each(["missing", "duplicate", "changed", "wrong collection", "pagination"])("detects a %s listing or feed", async kind => {
    const http = fixture();
    const read = http.fetchText.getMockImplementation()!;
    http.fetchText.mockImplementation(async url => {
      const r = await read(url);
      if (kind === "missing" && url === feed(1)) r.text = JSON.stringify({ products: http.rows.slice(1) });
      if (kind === "duplicate" && url === feed(2)) r.text = JSON.stringify({ products: http.rows });
      if (kind === "changed" && http.fetchText.mock.calls.length === 6) r.text = r.text.replace("boomer-sport", "boomer-black");
      if (kind === "wrong collection") r.text = r.text.replace("shop-all-1", "other");
      if (kind === "pagination") r.text = r.text.replace("?page=2", "?page=3");
      return r;
    });
    const c = await collectLabucq(http);
    expect(c.errors).toHaveLength(1);
    expect(c.products).toEqual([]);
  });

  it.each([301, 401, 403, 429, 503, 200])("stops on HTTP %s or an access challenge", async status => {
    const http = fixture();
    http.fetchText.mockResolvedValueOnce({ status, ok: status === 200, url: root, text: "<title>Just a moment</title>" + http.first });
    const c = await collectLabucq(http);
    expect(c.errors).toHaveLength(1);
    expect(c.products).toEqual([]);
    expect(http.fetchText).toHaveBeenCalledOnce();
  });
});
