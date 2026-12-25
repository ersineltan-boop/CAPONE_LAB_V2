import { describe, expect, it, vi } from "vitest";
import type { OnboardingHttp } from "../../onboarding/http";
import { aglDetailColor, collectAgl, collectAglWithDetails } from "../agl";

const root = "https://www.agl.com/collections/shoes";
const first = "D783500PGKD0211013";
const second = "D783500PGKA0821032";
const feed = root + "/products.json?limit=250&page=";
const handle = (code: string) => "ankle-boot-zip-lignes-lowboot-" + code.toLowerCase();
const tile = (code: string) => '<a href="/products/' + handle(code) + '">Lignes Lowboot</a>';

function row(article = first, id = 10) {
  const values = ["35", "35.5"];
  return {
    id, title: "Lignes Lowboot", vendor: "AGL STORE", handle: handle(article), tags: ["EU", "FW26"], product_type: "",
    options: [{ name: "Size", position: 1, values }],
    variants: values.map((size, i) => ({
      id: id + i, title: size, option1: size, option2: null, option3: null,
      sku: article + "-" + size.replace(".5", "M"), available: id === 10 && i === 1,
    })),
    images: [1, 2].map(i => ({
      id: id + i, product_id: id, variant_ids: [] as number[],
      src: "https://cdn.shopify.com/s/files/1/1009/9140/2371/files/" + article + "_0" + i + ".jpg?v=1",
    })),
  };
}

function fixture() {
  const cards = [tile(first) + '<a href="?page=2">Load more</a>', tile(first) + tile(second)];
  const rows = [row(), row(second, 20)];
  const end = [...cards];
  const responses = [rows, [] as typeof rows];
  let ending = false;
  const fetchText = vi.fn<OnboardingHttp["fetchText"]>(async url => {
    const number = Number(new URL(url).searchParams.get("page") ?? 1);
    if (url.startsWith(feed)) ending = true;
    const text = url.startsWith(feed)
      ? JSON.stringify({ products: responses[number - 1] })
      : (ending ? end : cards)[number - 1];
    return { ok: true, status: 200, url, text };
  });
  return { cards, end, rows, responses, fetchText };
}

describe("AGL official shoe catalogue", () => {
  it("reconciles overlapping swatches, half sizes, exact articles, stock and sold-out rows", async () => {
    const { fetchText } = fixture();
    const result = await collectAgl({ fetchText });
    expect(fetchText.mock.calls.map(([url]) => url)).toEqual([
      root, root + "?page=2", feed + "1", feed + "2", root, root + "?page=2",
    ]);
    expect(result).toMatchObject({ total: 2, endTotal: 2, paginationExhausted: true, errors: [], excluded: [] });
    expect(result.detailLabelsVerified).toBe(false);
    expect(result.products.map(p => p.color)).toEqual([first, second]);
    expect(result.products.map(p => p.sourceModelCode)).toEqual(["D783500PG", "D783500PG"]);
    expect(result.products.every(p => p.images?.length === 2 && p.category === "ANKLE_BOOT" && !p.hasNewBadge)).toBe(true);
    expect(result.products[0].sourceSizes?.[1]).toMatchObject({ size: "35.5", selectable: true, sku: first + "-35M" });
    expect(result.products[1].sourceSizes?.every(s => s.selectable === false)).toBe(true);
  });

  it("walks all ten listing pages twice, including the last partial page, with a terminal empty feed", async () => {
    const f = fixture();
    const rows = Array.from({ length: 239 }, (_, i) => row("D783500PGKD021" + (1000 + i), 100 + i * 10));
    const pages = Array.from({ length: 10 }, (_, i) => {
      const links = rows.slice(i * 24, i * 24 + 24).map(w => tile(w.variants[0].sku.split("-")[0])).join("");
      return links + (i < 9 ? '<a href="?page=' + (i + 2) + '">Next</a><a href="?page=10">10</a>' : "");
    });
    f.cards.splice(0, 2, ...pages);
    f.end.splice(0, 2, ...pages);
    f.responses[0] = rows;
    const result = await collectAgl(f);
    expect(result.errors).toEqual([]);
    expect(result.products).toHaveLength(239);
    expect(f.fetchText).toHaveBeenCalledTimes(22);
  });

  it("does not stop at a short non-empty feed page", async () => {
    const f = fixture();
    f.responses.splice(0, 1, [f.rows[0]], [f.rows[1]]);
    expect((await collectAgl(f)).products).toHaveLength(2);
    expect(f.fetchText.mock.calls.map(([url]) => url)).toContain(feed + "3");
  });

  const broken: Array<[string, (f: ReturnType<typeof fixture>) => void]> = [
    ["foreign listing", f => { f.cards[1] = tile(second).replace("/products", "https://example.org/products"); }],
    ["false link", f => { f.cards[1] = tile(second).replace("href=", "data-href="); }],
    ["embedded markup", f => { f.cards[1] = "<script>" + tile(second) + "</script>"; }],
    ["repeated listing", f => { f.cards[1] = tile(first); }],
    ["missing page", f => { f.cards[0] = f.cards[0].replace("page=2", "page=3"); }],
    ["changed last page", f => { f.end[1] = tile("D783500PGKA0821111"); }],
    ["missing feed row", f => { f.rows.pop(); }],
    ["duplicate handle", f => { f.rows.push(row()); }],
    ["extra row", f => { f.rows.push(row("D783500PGKA0821234", 30)); }],
    ["unproven terminal response", f => { f.responses.pop(); }],
    ["wrong market", f => { f.rows[1].tags = ["US"]; }],
    ["foreign vendor", f => { f.rows[1].vendor = "Other"; }],
    ["out of scope", f => { f.rows[1].product_type = "Bags"; }],
    ["conflicting style", f => { f.rows[1].title = "Other name"; }],
    ["duplicate product", f => { f.rows[1].id = f.rows[0].id; }],
    ["duplicate variant", f => { f.rows[1].variants[0].id = f.rows[0].variants[0].id; }],
    ["mismatched size SKU", f => { f.rows[1].variants[1].sku = second + "-35"; }],
    ["other article", f => { f.rows[1].variants[0].sku = first + "-35"; }],
    ["wrong size", f => { f.rows[1].options[0].values[0] = "36"; }],
    ["mixed options", f => { f.rows[1].options[0].name = "Color"; }],
    ["no size", f => { f.rows[1].variants = []; }],
    ["missing stock", f => { Reflect.deleteProperty(f.rows[1].variants[0], "available"); }],
    ["missing image", f => { f.rows[1].images.pop(); }],
    ["unrelated image", f => { f.rows[1].images[0].product_id = 123; }],
    ["different article image", f => { f.rows[1].images[0].src = f.rows[1].images[0].src.replace(second, first); }],
    ["other shop", f => { f.rows[1].images[0].src = f.rows[1].images[0].src.replace("2371", "1111"); }],
    ["duplicate image", f => { f.rows[1].images[0].src = f.rows[1].images[1].src.replace("v=1", "v=2"); }],
    ["foreign variant image", f => { f.rows[1].images[0].variant_ids = [10]; }],
  ];
  it.each(broken)("withholds the entire output for %s", async (_, mutate) => {
    const f = fixture();
    mutate(f);
    const result = await collectAgl(f);
    expect(result.products).toEqual([]);
    expect(result.errors).toHaveLength(1);
    expect(result.paginationExhausted).toBe(false);
  });

  it.each([301, 401, 403, 429, 503, 200])("stops immediately at HTTP %s or a visible challenge", async status => {
    const f = fixture();
    f.fetchText.mockResolvedValueOnce({ url: root, ok: status === 200, status, text: "<title>Just a moment</title>" + f.cards[0] });
    expect((await collectAgl(f)).errors).toHaveLength(1);
    expect(f.fetchText).toHaveBeenCalledTimes(1);
  });

  it("rejects a redirect even when the effective URL responds with success", async () => {
    const f = fixture();
    f.fetchText.mockResolvedValueOnce({ url: root + "/other", ok: true, status: 200, text: f.cards[0] });
    expect((await collectAgl(f)).errors[0]).toMatch(/redirect/);
    expect(f.fetchText).toHaveBeenCalledTimes(1);
  });
});

describe("AGL article-specific colour evidence", () => {
  const url = "https://www.agl.com/products/" + handle(first);
  const html = "<b>Color:</b> Black <span>Size:</span>35 Details <li>" + first + "</li> Product care";
  it("requires a colour selector matched to the exact article", () => {
    expect(aglDetailColor(url, html)).toBe("Black");
    expect(() => aglDetailColor(url, html.replace(first, second))).toThrow(/article/);
    expect(() => aglDetailColor(url, html.replace("Color:", "Details:"))).toThrow(/colour/);
    expect(() => aglDetailColor(url, html + " Color: Blue Size: 36")).toThrow(/colour/);
    expect(() => aglDetailColor(url, html + " Details " + second + " Product care")).toThrow(/article/);
    expect(() => aglDetailColor(url, html.replace("Black", "Select a color"))).toThrow(/colour/);
    expect(() => aglDetailColor(url, '<link href="/products/other" rel="canonical">' + html)).toThrow(/canonical/);
  });
  it.each([
    "https://other.example/products/", "https://user@www.agl.com/products/",
    "https://www.agl.com/other/", "https://www.agl.com/products/sub/",
  ])("rejects a non-canonical detail route %s", base => {
    expect(() => aglDetailColor(base + handle(first), html)).toThrow(/URL/);
  });
});

const urlFor = (id: string) => "https://www.agl.com/products/" + handle(id);
function detailPage(article: string, color: string) {
  return '<link rel="canonical" href="' + urlFor(article) + '">' +
    '<script>Color: Red Size: 37</script><span>Color:</span> ' + color +
    '<span>Size:</span> 35 35.5 Description Other shade in copy. Details <li>' + article + '</li> Product care';
}
function detailFixture() {
  const f = fixture();
  const pages = new Map([
    [urlFor(first), { url: urlFor(first), text: detailPage(first, "Black"), ok: true, status: 200 }],
    [urlFor(second), { url: urlFor(second), text: detailPage(second, "Dark brown"), ok: true, status: 200 }],
  ]);
  const fetchText = vi.fn<OnboardingHttp["fetchText"]>(async url => pages.get(url) ?? f.fetchText(url));
  return { ...f, pages, fetchText };
}

describe("AGL full detail pass", () => {
  it("reads the exact product URLs once, then rechecks the whole collection", async () => {
    const f = detailFixture();
    const result = await collectAglWithDetails(f);
    expect(result).toMatchObject({ detailLabelsVerified: true, paginationExhausted: true, total: 2, endTotal: 2, errors: [] });
    expect(f.fetchText.mock.calls.map(([url]) => url)).toEqual([
      root, root + "?page=2", feed + "1", feed + "2", urlFor(first), urlFor(second), root, root + "?page=2",
    ]);
    expect(f.fetchText.mock.calls.map(([, o]) => o?.delayMs)).toEqual([0, 1250, 1250, 1250, 1250, 1250, 1250, 1250]);
    expect(result.products.map(p => [p.sourceModelCode, p.sourceArticleCode, p.color])).toEqual([
      ["D783500PG", first, "Black"], ["D783500PG", second, "Dark brown"],
    ]);
    expect(result.products[1].productName).toBe("Lignes Lowboot - Dark brown");
    expect(result.products[1].variants[1]).toMatchObject({
      title: "Lignes Lowboot - Dark brown 35.5", color: "Dark brown", sku: second + "-35M",
    });
    expect(result.products[1].sourceSizes?.[1].selectable).toBe(false);
  });

  it("preserves distinct article IDs for finishes bearing the same display label", async () => {
    const f = detailFixture();
    f.pages.get(urlFor(second))!.text = detailPage(second, "Black");
    const result = await collectAgl(f, { details: true });
    expect(result.products.map(p => p.color)).toEqual(["Black", "Black"]);
    expect(result.products.map(p => p.sourceArticleCode)).toEqual([first, second]);
  });

  it.each([
    { status: 429 }, { status: 403 }, { status: 302 }, { ok: false }, { url: urlFor(second) },
    { text: " " }, { text: "Verify you are human" + detailPage(first, "Blue") },
    { text: detailPage(second, "Red") }, { text: detailPage(first, "") },
    { text: detailPage(first, "Brown") + " Color: White Size: 40" },
    { text: detailPage(first, "Brown").replace("<li>" + first, "<li>" + second) },
  ])("stops on unverified detail page #%#", async patch => {
    const f = detailFixture();
    Object.assign(f.pages.get(urlFor(first))!, patch);
    const result = await collectAglWithDetails(f);
    expect(result).toMatchObject({ products: [], detailLabelsVerified: false, paginationExhausted: false });
    expect(result.errors).toHaveLength(1);
    expect(f.fetchText).toHaveBeenCalledTimes(5);
  });

  it("releases nothing if the last article fails", async () => {
    const f = detailFixture();
    f.pages.get(urlFor(second))!.text = detailPage(second, "Unknown");
    const result = await collectAglWithDetails(f);
    expect(result).toMatchObject({ products: [], detailLabelsVerified: false, paginationExhausted: false });
    expect(f.fetchText).toHaveBeenCalledTimes(6);
  });

  it("releases nothing if the storefront changes after verifying all colours", async () => {
    const f = detailFixture();
    f.end[1] = tile("D783500PGKA0821111");
    expect(await collectAglWithDetails(f)).toMatchObject({ products: [], detailLabelsVerified: false, paginationExhausted: false });
    expect(f.fetchText).toHaveBeenCalledTimes(8);
  });
});
