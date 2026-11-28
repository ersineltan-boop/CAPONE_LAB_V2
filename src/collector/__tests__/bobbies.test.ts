import { describe, expect, it, vi } from "vitest";
import { analyzeProducts } from "../../analysis/analyzeProduct";
import type { OnboardingHttp } from "../../onboarding/http";
import { auditFootwearLeakage, evaluateOfficialSourceCoverage } from "../../onboarding/validate";
import { buildTaxonomyFromProduct } from "../../taxonomy/buildTaxonomy";
import { BOBBIES_ORIGIN, BOBBIES_WOMENS_SHOES_PATH, collectBobbies, probeBobbies } from "../bobbies";

const root = `${BOBBIES_ORIGIN}${BOBBIES_WOMENS_SHOES_PATH}`;
const config = { id: "bobbies", brand: "BOBBIES", baseUrl: BOBBIES_ORIGIN, collectionPaths: [BOBBIES_WOMENS_SHOES_PATH], maxProducts: 1 };

function productCard(id: string, category: string, kind = "Shoe", gender = "Woman"): string {
  const productUrl = `${BOBBIES_ORIGIN}/en/${id}-sample-leather.html`;
  return `<article class="product-miniature" id="${id}" data-id-product="${id}">
    <a href="${productUrl}"><img src="https://images.bobbies.com/models/${id}-main.jpg"></a>
    <a href="${productUrl}"><img data-src="https://images.bobbies.com/models/${id}-second.jpg"></a>
    <a href="${BOBBIES_ORIGIN}/en/999-other.html"><img src="https://images.bobbies.com/models/unrelated.jpg"></a>
    <div class="product-gtm-description" data-gtm-item-id="${id}" data-gtm-item-item-list-id="30011797"
      data-gtm-item-category="${category}" data-gtm-item-category2="${gender}"
      data-gtm-item-category3="${kind}" data-gtm-item-variant="Coffee &amp; Black"></div>
    <h2 class="product-title"><a href="${productUrl}"><span class="product_modele">${category} Sample</span></a></h2>
  </article>`;
}

function listing(url: string, cards = "", next = ""): string {
  return `<html><head><link rel="canonical" href="${url}">${next ? `<link rel="next" href="${next}">` : ""}
    <script>var products_per_page = 2; var totalPages = 3;</script></head><body>
    <section id="products"><div id="js-product-list">${cards}</div></section>
    <aside>${productCard("998", "Pumps")}</aside></body></html>`;
}

function transport(second = productCard("102", "Derbies") + productCard("103", "Wedge Espadrilles"), terminal = "") {
  return vi.fn<OnboardingHttp["fetchText"]>(async url => {
    const page = new URL(url).searchParams.get("page");
    const first = productCard("100", "Loafers") + productCard("101", "Candles", "Accessories", "UNISEX");
    const text = page === "3" ? listing(url, terminal) : page === "2" ? listing(url, second) : listing(url, first, `${root}?page=2`);
    return { ok: true, status: 200, url, text };
  });
}

describe("Bobbies official catalog", () => {
  it("walks the exact catalog, preserves only own images, and excludes known accessories", async () => {
    const fetchText = transport();
    const result = await collectBobbies(config, { fetchText });
    expect(fetchText.mock.calls.map(([url]) => url)).toEqual([root, `${root}?page=2`, `${root}?page=3`, root]);
    expect(result.errors).toEqual([]);
    expect(result.rawProductUrlsDiscovered).toBe(4);
    expect(result.sourceReportedProductCount).toBe(3);
    expect(result.products.map(p => [p.category, p.sourceCategoryName, p.color])).toEqual([
      ["LOAFER", "Loafers", "Coffee & Black"], ["OTHER_FOOTWEAR", "Derbies", "Coffee & Black"],
      ["WEDGE", "Wedge Espadrilles", "Coffee & Black"],
    ]);
    const taxonomy = analyzeProducts(result.products).slice(1).map(p => buildTaxonomyFromProduct(p));
    expect(taxonomy.map(product => product.primaryCategory)).toEqual(["OXFORD_DERBY", "ESPADRILLE"]);
    expect(taxonomy[0]?.hybridInfluences).toContain("DERBY");
    expect(result.products[0]?.images).toEqual([
      "https://images.bobbies.com/models/100-main.jpg", "https://images.bobbies.com/models/100-second.jpg",
    ]);
    expect(auditFootwearLeakage(result.products)).toEqual([]);
    expect(evaluateOfficialSourceCoverage({ ...result, acceptedProductCount: result.products.length }).full).toBe(true);
  });

  it.each([
    [productCard("100", "Loafers"), "", "BOBBIES_DUPLICATE_PRODUCT:100"],
    [productCard("102", "Unrecognized"), "", "BOBBIES_UNPROVEN_FOOTWEAR:102:Woman:Shoe:Unrecognized"],
    [productCard("102", "Derbies"), productCard("103", "Pumps"), "BOBBIES_PAGINATION_MISMATCH:3"],
  ])("fails coverage for unexpected catalog evidence", async (second, terminal, error) => {
    const result = await collectBobbies(config, { fetchText: transport(second, terminal) });
    expect(result.errors).toEqual([error]);
    expect(result.paginationExhausted).toBe(false);
    expect(result.sourceReportedProductCount).toBeNull();
  });

  it("probes only official cards and stops if the official source returns 403", async () => {
    const probe = await probeBobbies({ fetchText: transport() });
    expect(probe).toMatchObject({ status: "VALIDATING", strategy: "html-listing", collectionPaths: [BOBBIES_WOMENS_SHOES_PATH] });
    expect(probe.products.map(p => p.productName)).toEqual(["Sample Loafers - Coffee & Black"]);
    const fetchText = vi.fn<OnboardingHttp["fetchText"]>(async url => ({ ok: false, status: 403, text: "Access denied", url }));
    expect(await probeBobbies({ fetchText })).toMatchObject({ status: "PRIORITY_BLOCKED", products: [], blocker: "BOBBIES_SCOPE_OR_HTTP:1:403" });
    expect(fetchText).toHaveBeenCalledTimes(1);
  });
});
