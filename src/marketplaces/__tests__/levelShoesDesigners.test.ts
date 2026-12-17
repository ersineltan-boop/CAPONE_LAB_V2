import { describe, expect, it, vi } from "vitest";
import { fetchText } from "../../collector/http";
import { LEVEL_SHOES_BASE as base, LEVEL_SHOES_FOOTWEAR_ROOT as root, type LevelShoesListing } from "../../collector/levelShoes";
import { marketplaceCoverageText } from "../../presentation/marketplaceCoverage";
import { evaluateMarketplaceCandidate, type MarketplaceRefreshCandidate } from "../automation";
import { collectLevelShoesCandidate, LEVEL_SHOES_VERIFIED_CATEGORY_URLS } from "../levelShoesCandidate";
import { designerDirectoryUrl, levelDesignerLeaves, levelDesigners, resolveLevelDesignerRoutes } from "../levelShoesDesigners";

vi.mock("../../collector/http", () => ({ fetchText: vi.fn() }));

const brand = { value: "sample-brand", name: "Sample Brand", count: 3 };
const parent = base + "/women/brands/sample-brand/shoes";
const leaf = parent + "/flat-shoes";
const item = (id: number) => {
  const urlPath = "leather-flats-" + id + (id === 2 ? "" : ".html");
  const vpn = "MODEL-" + id;
  return {
    id, vpn, name: "Leather ballerinas", brandName: brand.name,
    analytics: { brand: brand.name, productGroupID: String(id), sku: vpn, gender: "Women", category1: "Shoes", category2: "Flat Shoes" },
    action: { type: "pdp", url: base + "/" + urlPath, urlPath, vpn },
    imagePreviewGallery: [1, 2].map(i => ({ url: "https://assets.levelshoes.com/media/catalog/product/flat-" + id + "_" + i + ".jpg" })),
    bottomBadges: [{ text: "NEW" }],
  };
};
function sample(total = 3): LevelShoesListing {
  return {
    products: [item(1)], urlPath: "women/shoes.html", analytics: {categoryPath: "women/shoes"},
    pagination: { page: 0, size: 1, totalCount: total },
    facets: [{ key: "brand", options: [{ ...brand, count: total }] }],
  };
}
const facet = (value: string, count: number) => ({ value, count, navigationUrl: base + "/women/" + value });
function entry(slug: string, name = brand.name) {
  const urlPath = "women/brands/" + slug + ".html";
  return { name, action: { type: "plp", genderType: "women", urlPath, url: base + "/" + urlPath } };
}
function directory(brandsList: ReturnType<typeof entry>[], countryCode = "ae") {
  return '<script id="__NEXT_DATA__" type="application/json">' +
    JSON.stringify({props:{pageProps:{countryCode,languageCode:"en",brandsList}}}) + '</script>';
}
function simulate(options: {
  directoryStatus?: number;
  alias?: string;
  shortParent?: boolean;
  total?: number;
  change?: (listing: LevelShoesListing, replay: boolean) => void;
  status?: number;
  overlap?: boolean;
} = {}) {
  const mock = vi.mocked(fetchText);
  mock.mockReset();
  let reads = 0;
  mock.mockImplementation(async url => {
    const total = options.total ?? 3;
    const canonical = url.split("?")[0]!;
    const slug = options.alias ?? "sample-brand";
    if (canonical === designerDirectoryUrl) {
      const status = options.directoryStatus ?? 200;
      return { url, status, ok: status === 200, text: directory([entry(slug)]) };
    }
    let listing = sample(total);
    let status = 200;
    if (canonical !== root) {
      const brandParent = parent.replace("sample-brand",slug);
      const designer = canonical === brandParent || canonical === brandParent + "/flat-shoes";
      const large = total > 100 && canonical === brandParent;
      const count = designer ? large ? (options.shortParent ? 27 : 100) : 3 : 1;
      const path = designer ? "brands/" + slug : new URL(canonical).pathname.slice(1);
      const index = [...LEVEL_SHOES_VERIFIED_CATEGORY_URLS].indexOf(canonical);
      if (!designer && index === -1) throw new Error("unexpected URL " + url);
      listing = {
        title: brand.name, urlPath: path + ".html", analytics: { categoryPath: path },
        pagination: { page: 0, size: count, totalCount: large ? total : count },
        products: Array.from({ length: count }, (_, i) => item(designer ? i + 1 : options.overlap && !index ? 1 : index + 400)),
        breadCrumbs: [{ url: canonical }],
        facets: large ? [{ key: "category", options: [facet("shoes/flat-shoes", 3), facet("shoes/sandals", total - 3)] }] : [],
      };
      if (designer && !large) {
        options.change?.(listing, reads++ > 0);
        status = options.status ?? 200;
      }
    }
    const pageProps = {countryCode: "ae", languageCode: "en", __APOLLO_STATE__: { ROOT_QUERY: { "_productList:{}": listing } }};
    return { ok: status === 200, status, url, text: '<script id="__NEXT_DATA__" type="application/json">' +
      JSON.stringify({props:{ pageProps }}) + '</script>' };
  });
  return mock;
}
const report = (candidate: MarketplaceRefreshCandidate) =>
  evaluateMarketplaceCandidate({ candidate, preserveMissing: true, previousLastGood: [] }).report;
const scopes = (candidate: MarketplaceRefreshCandidate) => candidate.verifiedScopes!.filter(s => s.levelDesigner);

describe("Level Shoes designer fallback", () => {
  it("requires a complete, nonoverlapping designer breakdown from the women's root", () => {
    expect(levelDesigners(sample())).toEqual([{slug: brand.value, name: brand.name, count: 3}]);
    for (const options of [[brand, brand], [{...brand,count: 2}], [{...brand,value:"../bags"}], [{...brand,selected:true}]]) {
      expect(levelDesigners({...sample(), facets:[{ key:"brand", options }]})).toEqual([]);
    }
    expect(levelDesigners({...sample(), urlPath:"men/shoes.html"})).toEqual([]);
  });
  it("uses only safe, correctly parented shoe categories within the public limit", () => {
    const options = [
      {...facet("shoes/pumps", 150), nested: {options:[facet("shoes/pumps/closed-pumps",90),facet("shoes/boots/short",21)]}},
      facet("bags/mules",13), facet("shoes/loafers",0), facet("shoes/../../other",2),
      {...facet("shoes/boots",7), navigationUrl:"https://other.example/women/shoes/boots"},
    ];
    expect(levelDesignerLeaves({...sample(),facets:[{key:"category",options}]},
      {slug:brand.value,name:brand.name,count:180}).map(s=>s.path)).toEqual(["shoes/pumps/closed-pumps"]);
  });
  it("replays complete public designer windows and deduplicates overlaps without assigning NEW", async () => {
    const mock = simulate({overlap:true});
    const result = await collectLevelShoesCandidate();
    expect(mock.mock.calls.filter(([url])=>url === parent+"?page=2")).toHaveLength(2);
    expect(result.rawCollected).toBe(LEVEL_SHOES_VERIFIED_CATEGORY_URLS.size + 2);
    expect(scopes(result)).toMatchObject([{url:parent, sourceTotal:3}]);
    expect(result.products.every(p=>!p.hasNewBadge && !p.isNewArrivalsCollection)).toBe(true);
    expect(report(result)).toMatchObject({accepted:true,publicationCoverage:"PARTIAL"});
    const scope = scopes(result)[0]!;
    scope.levelDesigner!.name = "Other";
    expect(report(result).accepted).toBe(false);
    scope.levelDesigner!.name = brand.name;
    delete scope.levelDesigner;
    expect(report(result).accepted).toBe(false);
  });
  it("retains separate native category IDs across a multi-category designer listing", async () => {
    simulate({ change(state) { state.products[1]!.analytics!.category2 = "Mules"; } });
    const result = await collectLevelShoesCandidate();
    const rows = result.products.filter(p=>p.sourceCategoryUrl===parent);
    expect(new Set(rows.map(p=>p.sourceCategoryId)).size).toEqual(2);
    expect(report(result).accepted).toBe(true);
    scopes(result)[0]!.checkedAt = new Date(Date.now() - 5000).toISOString();
    expect(report(result).accepted).toBe(false);
  });
  it("does not overwrite a different SKU under an already verified product URL", async () => {
    simulate({ overlap: true, change(state) {
      const p = state.products[0]!;
      p.vpn = p.analytics!.sku = p.action!.vpn = "OTHER";
    }});
    const result = await collectLevelShoesCandidate();
    expect(scopes(result)).toEqual([]);
    expect(result.errors.some(e=>e.includes("conflicting designer or SKU"))).toBe(true);
    expect(report(result).accepted).toBe(true);
  });
  it("does not pass off a large parent window as a complete designer", async () => {
    const mock = simulate({ total: 132 });
    const result = await collectLevelShoesCandidate();
    expect(scopes(result).map(s=>s.url)).toEqual([leaf]);
    expect(mock.mock.calls.some(([url])=>url.includes("/sandals"))).toBe(false);
    expect(report(result).accepted).toBe(true);
    expect(result.paginationExhausted).toBe(false);
  });
  it.each(["identity","brand","count","path","replay","duplicated"])("rejects a designer window with a %s discrepancy", async mode => {
    simulate({change(state, replay) {
      if (mode==="identity") state.products[0]!.action!.vpn = "unconfirmed";
      if (mode==="brand") state.products[0]!.brandName = "Another";
      if (mode==="count") state.pagination!.totalCount = 4;
      if (mode==="path") state.breadCrumbs = [{url:parent + "/bags"}];
      if (mode==="replay" && replay) state.products[1]!.name = "Changed item";
      if (mode==="duplicated") state.products[1] = state.products[0]!;
    }});
    const result = await collectLevelShoesCandidate();
    expect(scopes(result)).toEqual([]);
    expect(report(result).accepted).toBe(true);
  });
  it("discards all partial windows on denial, including earlier categories", async () => {
    const get = simulate({status:403});
    const result = await collectLevelShoesCandidate();
    expect(get.mock.calls.at(-1)![0]).toBe(parent+"?page=2");
    expect(result.coverageStatus).toBe("FAILED");
    expect(result.products).toEqual([]);
    expect(report(result).accepted).toBe(false);
  });
  it("stops before any designer request on budget exhaustion", async () => {
    const get = simulate();
    const result = await collectLevelShoesCandidate({designerBudgetMs:0});
    expect(get.mock.calls.some(([url])=>url.startsWith(parent))).toBe(false);
    expect(scopes(result)).toEqual([]);
  });
  it("summarizes distinct designer counts without calling a partial catalog complete", () => {
    const refreshedCategories = [leaf,parent+"/pumps",parent.replace("sample-brand","second")].map(url=>({url,products:3,checkedAt:"2026-12-17"}));
    const description = marketplaceCoverageText({status:"PARTIAL",ready:8,pending:1,refreshedCategories});
    expect(description).toContain("2 markanın");
    expect(description).toContain("1 ürün incelemede");
    expect(description).toContain("Kısmen güncellendi");
  });
});

describe("Level Shoes women's designer directory", () => {
  it("looks up a designer by exact name and rechecks the public path before admission", async () => {
    const mock = simulate({alias:"named-house"});
    const result = await collectLevelShoesCandidate({designerSlugs: new Set([brand.value])});
    expect(mock.mock.calls.map(([url])=>url)).toEqual([root,root+"?page=2",designerDirectoryUrl,
      base+"/women/brands/named-house/shoes?page=2",base+"/women/brands/named-house/shoes?page=2"]);
    expect(scopes(result)[0]?.levelDesigner?.slug).toBe("named-house");
    expect(report(result).accepted).toBe(true);
  });
  it("does not visit an unsolicited, foreign or ambiguous route", () => {
    const original = levelDesigners(sample());
    const list = entry("alias");
    const foreign = {...list, action:{...list.action,url:"https://other.example/women/brands/alias.html"}};
    const wrongGender = {...list, action:{...list.action,genderType:"men"}};
    for (const html of [directory([foreign]),directory([wrongGender]),directory([list,entry("second")]),
        directory([list],"gb"),directory([entry("../unsafe")]),directory([entry("alias","Other")])]) {
      expect(resolveLevelDesignerRoutes(html,original)).toEqual(original);
    }
  });
  it("never treats a short parent as merchandise, but can verify its exact child list", async () => {
    simulate({total:132,shortParent:true});
    const result = await collectLevelShoesCandidate({designerSlugs:new Set([brand.value])});
    expect(result.rawCollected).toBe(3);
    expect(scopes(result).map(s=>s.url)).toEqual([leaf]);
    expect(report(result).accepted).toBe(true);
  });
  it("makes no designer requests for empty recovery selections", async () => {
    const mock=simulate();
    const result=await collectLevelShoesCandidate({designerSlugs:new Set()});
    expect(mock.mock.calls.map(([url])=>url)).toEqual([root,root+"?page=2"]);
    expect(report(result).accepted).toBe(false);
  });
  it("stops on a directory challenge and never publishes old windows as a success", async () => {
    const mock=simulate({directoryStatus:403});
    const result=await collectLevelShoesCandidate();
    expect(mock.mock.calls.at(-1)?.[0]).toBe(designerDirectoryUrl);
    expect(result.products).toHaveLength(0);
    expect(report(result).accepted).toBe(false);
  });
});
