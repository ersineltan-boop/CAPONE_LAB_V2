import { describe, expect, it, vi } from "vitest";
import { collectChieMihara, parseChieMiharaProduct } from "../chieMihara";
import { CHIE_ORIGIN, CHIE_ROOT } from "../chieMiharaListing";
import type { OnboardingHttp } from "../../onboarding/http";

const slug = "bri-dedua_off_white";
const category = "see-full-collection";
const item = (id = "17740", combination = "214564") => ({
  id, combination, url: CHIE_ORIGIN + "/en/" + category + "/" + id + "-" + combination + "-" + slug + ".html", paired: false,
});
const image = (id: string) => ({ id_image: id, large: { url: CHIE_ORIGIN + "/" + id + "-large_default/" + slug + ".jpg" } });
const base = {
  id_product: 17740, id_product_attribute: 214564, link_rewrite: slug,
  reference: "BRI-DEDUA_22794", category, category_name: "See full collection", name: "BRI-DEDUA OFF-WHITE",
  attributes: {
    2: { group: "Shoe size", name: "35", id_attribute: "21" },
    3: { group: "Colour", name: "LINDA LECHE", id_attribute: "2141" },
  },
  images: [image("51317"), image("51318")], cover: { id_image: "51318" },
};
const radio = (id: number) => '<input type="radio" name="group[2]" value="' + id + '">';
const sizeList = '<ul id="group_2">' +
  '<li><!--' + radio(21) + '-->' + radio(21) + '<span class="radio-label">35</span></li>' +
  '<li><!--' + radio(370) + '--><span class="radio-label ">35½</span></li>' +
  '<li>' + radio(23).replace(">", " disabled>") + '<span class="radio-label">36</span></li></ul>';
function detail(change: Record<string, unknown> = {}, row = item()) {
  const product = { ...base, id_product: Number(row.id), id_product_attribute: Number(row.combination), ...change };
  return '<link rel="canonical" href="' + row.url.replace("-" + row.combination, "") + '">' +
    '<input name="id_product" value="' + row.id + '">' +
    '<div data-product="' + JSON.stringify(product).replaceAll('"', "&quot;") + '"></div>' + sizeList;
}

const date = "2026-12-16T12:00:00Z";
const parse = (html: string) => parseChieMiharaProduct(item(), html, date);
const second = item("17676", "213910");
const listing = "Showing 1-2 of 2" + [item(), second].map(row => '<a href="' + row.url + '">shoe</a>').join("");

function transport(content = detail({ reference: "RYEJO_17648", images: [image("50724"), image("50725")],
  cover: { id_image: "50724" } }, second), status = 200) {
  return vi.fn<OnboardingHttp["fetchText"]>(async url => {
    const last = url === second.url;
    const text = url === CHIE_ROOT ? listing : last ? content : detail();
    return { url, text, ok: !last || status === 200, status: last ? status : 200 };
  });
}

describe("Chie Mihara detail identity", () => {
  it("uses the official combination, own cover and actual controls, including half sizes", () => {
    const p = parse(detail() + '<aside><img src="foreign.jpg"></aside>');
    expect(p.sourceModelCode).toBe("BRI-DEDUA");
    expect(p.color).toBe("LINDA LECHE");
    expect(p.productName).toBe("BRI-DEDUA OFF-WHITE");
    expect(p.images).toEqual([image("51318").large.url, image("51317").large.url]);
    expect(p.sourceSizes?.map(s => [s.size, s.selectable])).toEqual([["35", true], ["35.5", false], ["36", false]]);
    expect(p.variants.every(v => v.sku === null)).toBe(true);
    expect(p.hasNewBadge).toBe(false);
    expect(p.category).toBe("OTHER_FOOTWEAR");
  });

  it("does not import a missing default size or mark a disabled control as available", () => {
    const html = detail({ attributes: { ...base.attributes, 2: { ...base.attributes[2], name: "34", id_attribute: "19" } } });
    const sizes = parse(html.replace("disabled>", "disabled/>")).sourceSizes;
    expect(sizes?.map(s => s.size)).toEqual(["35", "35.5", "36"]);
    expect(sizes?.at(-1)?.selectable).toBe(false);
  });

  it("rejects a mismatched default option ID", () => {
    expect(() => parse(detail({ attributes: { ...base.attributes, 2: { ...base.attributes[2], id_attribute: "99" } } })))
      .toThrow(/size identity/);
  });

  it("rejects a gallery reused on another listing", async () => {
    const result = await collectChieMihara({ fetchText: transport(detail({ reference: "RYEJO_17648" }, second)) });
    expect(result.products).toEqual([]);
    expect(result.errors[0]).toMatch(/gallery image reused/);
  });

  it("stops on an HTTP 200 response with no product content", async () => {
    const result = await collectChieMihara({ fetchText: transport("") });
    expect(result.errors[0]).toMatch(/empty source/);
    expect(result.products).toEqual([]);
  });

  it("accepts two identical canonical tags but never conflicting destinations", () => {
    const html = detail();
    const link = html.split(">")[0] + ">";
    expect(parse(link + html).productUrl).toBe(item().url);
    expect(() => parse(link.replace("17740-", "123-") + html)).toThrow(/canonical/);
  });

  it("normalizes the accented category in the address independently of the visible label", () => {
    const name = "chie-mihara-tienda-oficial-colección-primavera-verano-26";
    const row = { ...item(), url: item().url.replace(category, encodeURIComponent(name)) };
    const html = detail({ category: name }, row).replace(encodeURIComponent(name), name);
    expect(parseChieMiharaProduct(row, html, date).productUrl).toBe(row.url);
  });

  it.each([
    [{ id_product: 17741 }, /combination/],
    [{ id_product_attribute: 123 }, /combination/],
    [{ reference: "" }, /reference/],
    [{ category: "handbags" }, /scope/],
    [{ category_name: "kids shoes" }, /scope/],
    [{ attributes: { 2: base.attributes[2] } }, /identity/],
    [{ attributes: { 3: base.attributes[3] } }, /identity/],
    [{ link_rewrite: "other" }, /URL/],
    [{ images: [base.images[0]] }, /gallery/],
    [{ images: [base.images[0], base.images[0]] }, /duplicate/],
    [{ images: [base.images[0], { id_image: "51318", large: { url: "https://example.org/other.jpg" } }] }, /foreign/],
    [{ cover: { id_image: "12345" } }, /cover/],
  ] as const)("rejects incorrect detail evidence #%#", (change, error) => {
    expect(() => parse(detail(change))).toThrow(error);
  });

  it.each([
    ["17740-bri", "123-bri", /canonical/], ['value="17740"', 'value="17741"', /form/],
    ['id="group_2"', 'id="group_3"', /size list/], [">35½<", ">35<", /duplicate/],
    [">35½<", ">One size<", /shoe size/], ['value="23"', 'value="21"', /size control/],
  ])("refuses inconsistent form evidence #%#", (before, after, err) => {
    expect(() => parse(detail().replaceAll(String(before), String(after)))).toThrow(err as RegExp);
  });

  it("requires every listing and stops without publishing on the first error", async () => {
    const fetchText = transport();
    const result = await collectChieMihara({ fetchText });
    expect(result.errors).toEqual([]);
    expect(result.products).toHaveLength(2);
    expect(result.paginationExhausted).toBe(true);
    expect(result.sourceReportedProductCount).toBe(2);
    expect(fetchText.mock.calls.map(([u]) => u)).toEqual([CHIE_ROOT, CHIE_ROOT, item().url, second.url, CHIE_ROOT, CHIE_ROOT]);
    const broken = await collectChieMihara({ fetchText: transport(detail({}, second)) });
    expect(broken.products).toHaveLength(0);
    expect(broken.errors[0]).toMatch(/repeated product reference/);
  });

  it.each([301, 401, 403, 429, 503, 200])("never retries or returns a partial catalog on HTTP %s or challenge", async status => {
    const fetchText = transport();
    fetchText.mockImplementationOnce(async url => ({ url, ok: status === 200, status, text: "<title>Just a moment</title>" + listing }));
    const result = await collectChieMihara({ fetchText });
    expect(result.products).toEqual([]);
    expect(result.errors[0]).toMatch(/HTTP|access restricted/);
    expect(fetchText).toHaveBeenCalledTimes(1);
  });

  it("clears partial detail output when the last page is blocked", async () => {
    const result = await collectChieMihara({ fetchText: transport("<h1>Verify you are human</h1>") });
    expect(result.products).toEqual([]);
    expect(result.errors[0]).toMatch(/access restricted/);
  });
});

describe("official Chie Mihara references and categories", () => {
  it.each([
    ["boots", "BOOT"], ["full-collection", "OTHER_FOOTWEAR"], ["footwear", "OTHER_FOOTWEAR"],
    ["chie-mihara--tienda-oficial-fall-winter-26-27", "OTHER_FOOTWEAR"],
  ])("accepts %s only when the item URL and its own detail page agree", (key, expected) => {
    const row = { ...item(), url: item().url.replace(category, key) };
    const html = detail({category: key, category_name: key, reference: "BRI-OPITA#_22798"}, row);
    const p = parseChieMiharaProduct(row, html, date);
    expect(p.category).toBe(expected);
    expect(p.sourceModelCode).toBe("BRI-OPITA#");
    expect(p.officialReference).toBe("BRI-OPITA#_22798");
    expect(() => parseChieMiharaProduct(row, detail({category: key, category_name: "Bags"}, row), date))
      .toThrow(/scope/);
    expect(() => parseChieMiharaProduct(row, detail({}, row), date)).toThrow(/product URL mismatch/);
  });
  it.each(["#_42", "AAA##_42", "A#B_123", "AAA#_BAD", "X/Y_18"])("rejects ambiguous reference %s", reference => {
    expect(() => parse(detail({reference}))).toThrow(/model reference/);
  });
  it("discards every detail when a combination changes at the same total", async () => {
    const source = transport();
    let index = 0;
    const result = await collectChieMihara({ async fetchText(url) {
      const response = await source(url);
      if (url === CHIE_ROOT && ++index > 2) return { ...response, text: listing.replace("214564", "212211") };
      return response;
    }});
    expect(result.products).toEqual([]);
    expect(result.paginationExhausted).toBe(false);
    expect(result.errors[0]).toMatch(/listing changed/);
  });
});

describe("Chie Mihara model reference forms", () => {
  it("preserves the full style suffix and the exact article", () => {
    expect(parse(detail({reference:"KELIS#48_18983"}))).toMatchObject({
      sourceModelCode:"KELIS#48", officialReference:"KELIS#48_18983",
    });
    for (const reference of ["KELIS#A_13","KELIS#4X_13","KELIS#48#_13","KELIS 48_13"])
      expect(() => parse(detail({reference}))).toThrow(/reference/);
  });
  it("requires the same model token in the commercial name and URL and the exact structured color", () => {
    const row = { ...item(), url:item().url.replace(slug,"xizel") };
    const page = (reference:string, name = "XIZEL") => detail({ reference,name,
      link_rewrite:"xizel", attributes:{2:base.attributes[2],3:{...base.attributes[3],name:"Grey"}},
      images:base.images.map(img=>({...img,large:{url:img.large.url.replace(slug,"xizel")}})),
    },row);
    expect(parseChieMiharaProduct(row,page("XIZEL GREY"),date)).toMatchObject({
      sourceModelCode:"XIZEL", officialReference:"XIZEL GREY", color:"Grey",
    });
    expect(() => parseChieMiharaProduct(row,page("XIZEL RED"),date)).toThrow(/reference/);
    expect(() => parseChieMiharaProduct(row,page("OTHER GREY","OTHER"),date)).toThrow(/reference/);
  });
});

describe("colour-only default combination with an independent shoe size list", () => {
  const page = (reference = "BRI-DEDUA_22794-36") =>
    detail({attributes:{3:{...base.attributes[3],reference}}})
      .replaceAll('name="group[2]"','data-product-attribute="2" name="group[2]"');
  it("only takes availability from real controls and does not select the suffix size", () => {
    const p = parse(page());
    expect(p.sourceSizes?.map(r=>[r.size,r.selectable,r.sku])).toEqual([
      ["35",true,null],["35.5",false,null],["36",false,null],
    ]);
  });
  it("rejects missing, foreign or inconsistent size evidence", () => {
    for (const html of [page("OTHER_22794-36"),page("BRI-DEDUA_22794-42"),
      page().replaceAll('data-product-attribute="2"','data-product-attribute="3"'),
      page().replaceAll('group_2','group_4'),page().replaceAll('type="radio"','type="radio" disabled')])
      expect(() => parse(html)).toThrow();
  });
});
