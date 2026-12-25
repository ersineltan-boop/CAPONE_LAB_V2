import { describe, expect, it } from "vitest";
import type { OnboardingHttp, OnboardingHttpResult } from "../../onboarding/http";
import { CHARLOTTE_STONE_ROOT as root, charlotteCategory, collectCharlotteStone } from "../charlotteStone";

const origin = "https://charlotte-stone.com";
function row(n = 1, color = "Black", model = "Sample") {
  const id = 7000000 + n;
  const handle = model.toLowerCase() + "-" + color.toLowerCase();
  const image = (i: number) => ({
    id: id * 100 + i, product_id: id,
    src: "https://cdn.shopify.com/s/files/1/0019/8036/6914/files/" + handle + "-" + i + ".jpg?v=123",
    variant_ids: [id * 10 + 1, id * 10 + 2],
  });
  const images = [image(1), image(2)];
  return {
    id, handle, title: model, product_type: "Sneakers", vendor: "charlotte-stone",
    tags: ["YGroup_" + model, "product-type-sneakers"],
    body_html: "<p>Leather sneaker with a rubber outsole.</p>",
    options: [
      { name: "Size", position: 1, values: ["5", "6"] },
      { name: "Color", position: 2, values: [color] },
      { name: "Combine Listing Color", position: 3, values: [color] },
    ],
    variants: [1, 2].map(i => ({
      id: id * 10 + i, product_id: id, title: (4 + i) + " / " + color + " / " + color,
      option1: String(4 + i), option2: color, option3: color,
      sku: (i === 1 && n === 2 ? null : "test-" + n + "-" + i) as string | null,
      available: i === 1, featured_image: images[0] as ReturnType<typeof image> | null,
    })),
    images,
  };
}
type Row = ReturnType<typeof row>;
function card(r: Row) {
  return { id: r.variants[0].sku ?? String(r.variants[0].id), name: r.title, brand: r.vendor,
    category: r.product_type, variant: r.variants[0].title, productId: String(r.id), variantId: String(r.variants[0].id),
    handle: r.handle, image: "//charlotte-stone.com/cdn/shop/files/" + r.handle + "-1.jpg?v=123" };
}
function page(rows: Row[], n = 1, hasNext = false, items = rows.map(card)) {
  const canonical = root + (n === 1 ? "" : "?page=" + n);
  return '<title>All Shoes – Charlotte Stone</title><link rel="canonical" href="' + canonical + '">' +
    (hasNext ? '<link rel="next" href="' + root + "?page=" + (n + 1) + '">' : "") +
    '<main>' + rows.map(r => '<a href="/collections/all-shoes/products/' + r.handle + '">shoe</a>').join("") +
    '</main><script type="application/json" id="elevar-collection-view">' +
    JSON.stringify({currencyCode: "USD", items}) + "</script>";
}
const feed = (rows: Row[]) => JSON.stringify({products: rows});
const feed1 = root + "/products.json?limit=250&page=1";
const feed2 = root + "/products.json?limit=250&page=2";
function fixture(rows: Row[], closing = rows) {
  const sequence = (r: Row[]) => Array.from({length: Math.ceil(r.length / 48)}, (_, j) => [
    root + (j ? "?page=" + (j+1) : ""), page(r.slice(j*48,(j+1)*48),j+1,r.length>(j+1)*48)
  ]).concat([[feed1,feed(r)],[feed2,feed([])]]);
  return [...sequence(rows), ...sequence(closing)];
}
function mock(entries: string[][], override?: (index: number, result: OnboardingHttpResult) => OnboardingHttpResult) {
  const calls: string[] = [];
  const http: OnboardingHttp = { async fetchText(url) {
    const i = calls.length; calls.push(url);
    expect(url).toBe(entries[i]?.[0]);
    const result = {ok:true,status:200,url,text:entries[i][1]};
    return override ? override(i,result) : result;
  }};
  return {http,calls};
}
function failed(result: Awaited<ReturnType<typeof collectCharlotteStone>>, reason: RegExp) {
  expect(result.products).toEqual([]);
  expect(result.paginationExhausted).toBe(false);
  expect(result.errors.join(" ")).toMatch(reason);
}
describe("Charlotte Stone independent collection adapter", () => {
  it("reconciles both traversals, exact article, shared model, separate colors, all size IDs including sold out and missing SKU", async () => {
    const rows = [row(), row(2,"Red")];
    // A null featured image is not an invented variant gallery; same article color/gallery only.
    rows[1].variants.forEach(v => {v.featured_image = null;});
    const {http,calls} = mock(fixture(rows));
    const r = await collectCharlotteStone(http);
    expect(r.errors).toEqual([]);
    expect([r.total,r.endTotal,r.paginationExhausted,r.products.length]).toEqual([2,2,true,2]);
    expect(r.products.map(p=>p.sourceModelCode)).toEqual(["sample","sample"]);
    expect(r.products.map(p=>p.color)).toEqual(["Black","Red"]);
    expect(r.products.map(p=>p.productUrl)).toEqual([origin+"/products/sample-black",origin+"/products/sample-red"]);
    expect(r.products[1].sourceSizeIds).toEqual(rows[1].variants.map(v=>String(v.id)));
    expect(r.products[1].sourceSizes).toEqual([
      {size:"5",displaySize:"5",sku:null,selectable:true},
      {size:"6",displaySize:"6",sku:"test-2-2",selectable:false}
    ]);
    expect(r.products[1].images).toEqual(rows[1].images.map(x=>x.src));
    expect(r.products.every(p=>p.hasNewBadge===false && p.isNewArrivalsCollection===false)).toBe(true);
    expect(calls).toHaveLength(6);
  });
  it("follows exact canonical and next page and verifies 48+1 without a guessed cutoff", async () => {
    const rows = Array.from({length:49},(_,i)=>row(i+1,"Black","Model"+(i+1)));
    const {http,calls} = mock(fixture(rows));
    const r = await collectCharlotteStone(http);
    expect(r.errors).toEqual([]);
    expect([r.total,r.endTotal,r.products.length,calls.length]).toEqual([49,49,49,8]);
  });
  it("does not trust an omitted visible card", async () => {
    const rows = [row(),row(2,"Red")];
    const e = fixture(rows); e[0][1] = page(rows.slice(0,1),1,false,rows.map(card));
    failed(await collectCharlotteStone(mock(e).http),/visible cards/);
  });
  it("rejects incomplete feed even if all visible cards have valid galleries", async () => {
    const rows = [row(),row(2,"Red")]; const e = fixture(rows); e[1][1] = feed([rows[0]]);
    failed(await collectCharlotteStone(mock(e).http),/source totals disagree/);
  });
  it("rejects feed ordering mismatch", async () => {
    const rows = [row(),row(2,"Red")]; const e = fixture(rows); e[1][1] = feed([...rows].reverse());
    failed(await collectCharlotteStone(mock(e).http),/identity or category conflict/);
  });
  it("rejects duplicate article/URL", async () => {
    const rows = [row(),row()];
    failed(await collectCharlotteStone(mock(fixture(rows)).http),/visible cards/);
  });
  it("rejects canonical drift", async () => {
    const e = fixture([row()]); e[0][1] = e[0][1].replace('rel="canonical" href="'+root+'"','rel="canonical" href="'+root+'?page=7"');
    failed(await collectCharlotteStone(mock(e).http),/canonical/);
  });
  it("fails on foreign or changed gallery owner", async () => {
    const rows = [row()]; rows[0].images[1].product_id = 40;
    failed(await collectCharlotteStone(mock(fixture(rows)).http),/gallery owner/);
  });
  it("fails on a different merchant CDN", async () => {
    const rows = [row()]; rows[0].images[1].src = "https://cdn.shopify.com/s/files/1/9999/9999/9999/files/sample.jpg?v=123";
    failed(await collectCharlotteStone(mock(fixture(rows)).http),/foreign\/non-photo/);
  });
  it("fails on duplicated gallery photo across colors", async () => {
    const rows = [row(),row(2,"Red")]; rows[1].images[1].src = rows[0].images[1].src;
    failed(await collectCharlotteStone(mock(fixture(rows)).http),/duplicate gallery photo/);
  });
  it("fails on a size-specific image from another article", async () => {
    const rows = [row(),row(2,"Red")]; rows[1].variants[0].featured_image = rows[0].images[0];
    failed(await collectCharlotteStone(mock(fixture(rows)).http),/foreign featured image/);
  });
  it("fails when a listing cover is not part of its article gallery", async () => {
    const rows = [row()]; const e = fixture(rows);
    e[0][1] = page(rows,1,false,[{...card(rows[0]),image:"//charlotte-stone.com/cdn/shop/files/foreign.jpg?v=123"}]);
    failed(await collectCharlotteStone(mock(e).http),/cover does not belong/);
  });
  it("fails on missing size option", async () => {
    const rows = [row()]; rows[0].options[0].values.push("7");
    failed(await collectCharlotteStone(mock(fixture(rows)).http),/incomplete size picker/);
  });
  it("fails when missing SKU is substituted with a guessed ID", async () => {
    const rows = [row(2,"Red")]; const e = fixture(rows); e[0][1] = page(rows,1,false,[{...card(rows[0]),id:"invented"}]);
    failed(await collectCharlotteStone(mock(e).http),/listing variant identity/);
  });
  it("fails on duplicate SKU for different sizes", async () => {
    const rows = [row()]; rows[0].variants[1].sku = rows[0].variants[0].sku;
    failed(await collectCharlotteStone(mock(fixture(rows)).http),/duplicate size SKU/);
  });
  it("fails on children, accessories, or contradictory category instead of leaking or dropping them", async () => {
    const rows = [row()]; rows[0].tags.push("kids");
    failed(await collectCharlotteStone(mock(fixture(rows)).http),/non-women product scope/);
    rows[0].tags.pop(); rows[0].body_html = "A handbag with leather details.";
    failed(await collectCharlotteStone(mock(fixture(rows)).http),/contradictory footwear/);
    rows[0].product_type = "Bag";
    failed(await collectCharlotteStone(mock(fixture(rows)).http),/unverified shoe type/);
  });
  it("requires closing snapshot gallery, identity and stock stability", async () => {
    const rows = [row()]; const closing = structuredClone(rows); closing[0].variants[1].available = true;
    failed(await collectCharlotteStone(mock(fixture(rows,closing)).http),/closing collection/);
  });
  it.each([401,403,429])("stops immediately on HTTP %s without hammering the source", async status => {
    const {http,calls} = mock(fixture([row()]),(_,r)=>({...r,status,ok:false}));
    failed(await collectCharlotteStone(http),/HTTP/);
    expect(calls).toHaveLength(1);
  });
  it("stops immediately for a 200 human verification body or redirect", async () => {
    const a = mock(fixture([row()]),(_,r)=>({...r,text:"<title>Just a moment...</title>"}));
    failed(await collectCharlotteStone(a.http),/human verification/);
    expect(a.calls).toHaveLength(1);
    const b = mock(fixture([row()]),(_,r)=>({...r,url:origin+"/en-ca/collections/all-shoes"}));
    failed(await collectCharlotteStone(b.http),/redirect/);
    expect(b.calls).toHaveLength(1);
  });
  it("uses conservative generic category for verified footwear with ambiguous narrow silhouette", () => {
    expect(charlotteCategory("Sale Shoe",["product-type-clogs"],"Leather clog with a wood sole.")).toBe("OTHER_FOOTWEAR");
    expect(charlotteCategory("Boots",["product-type-boots"],"A sock boot with a cushioned insole.")).toBe("BOOT");
    expect(()=>charlotteCategory("Sneakers",["product-type-sneakers"],"A unisex sneaker.")).toThrow(/non-women/);
  });
});
