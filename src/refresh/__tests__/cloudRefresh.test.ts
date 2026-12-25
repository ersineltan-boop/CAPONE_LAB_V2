import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { mergeProductCatalog } from "../../collector/mergeProducts";
import type { CollectionReport, PilotProduct, SourceCollectionReport } from "../../collector/types";
import type { ModelFamily } from "../../modelFamily/types";
import type { BrandRegistryEntry } from "../../registry/types/brand";
import {
  browsableMarketplaces,
  selectActiveMarketplaceEntries,
} from "../../registry/data/marketplaces";
import { getCollectableBrands } from "../../registry/collection/brandToCollector";
import {
  buildCloudRefreshPlan,
  CLOUD_REFRESH_EXCLUDED_WORKFLOWS,
  CLOUD_REFRESH_STEPS,
  CLOUD_REFRESH_TRACKED_DATA_PATHS,
  coverageToSourceStatus,
  marketplacePublishStatus,
  getCloudRefreshBrands,
  getCloudRefreshMarketplaces,
  getMembershipRefreshBrands,
  isCloudRefreshCoreDataPath,
  mergeCloudCollectionReports,
  mergeIncomingSourceIntoCatalog,
  retainScopedCloudProducts,
  preserveUnrefreshedModelFamilies,
  renderCloudRefreshMarkdown,
  shouldStageCloudRefreshPath,
  summarizeSourceOutcomes,
} from "../refreshPolicy";

function brand(overrides: Partial<BrandRegistryEntry> = {}): BrandRegistryEntry {
  return {
    id: "brand-a",
    brand: "BRAND A",
    country: "US",
    segment: "PREMIUM",
    role: "MARKET",
    footwearInfluence: 50,
    directionalInfluence: 50,
    commercialInfluence: 50,
    trackingPriority: "P2",
    officialUrl: "https://brand-a.example.com",
    collectionPaths: ["/collections/shoes"],
    footwearCollectionHandles: ["shoes"],
    collectionDiscoveryStatus: "VERIFIED",
    collectorType: "SHOPIFY_PUBLIC",
    collectionStatus: "READY_AUTOMATIC",
    productLimit: 20,
    supportsMultipleImages: true,
    discoverySources: [],
    isActive: true,
    notes: "",
    classificationStatus: "REVIEWED",
    radarEligible: true,
    ...overrides,
  };
}

function product(
  overrides: Partial<PilotProduct> & Pick<PilotProduct, "productUrl">,
): PilotProduct {
  return {
    source: "brand-a",
    brand: "BRAND A",
    productName: "Shoe",
    imageUrl: null,
    category: "PUMP",
    color: null,
    material: null,
    toeShape: null,
    heelType: null,
    heelHeight: null,
    details: null,
    discoveredAt: "2026-08-01T00:00:00.000Z",
    variants: [],
    ...overrides,
  };
}

describe("cloud refresh sequence", () => {
  it("keeps last-good families for unrefreshed and failed brands without duplicating rebuilt families", () => {
    const family = (id: string, brandName: string) =>
      ({ modelFamilyId: id, brand: brandName, variants: [] }) as unknown as ModelFamily;
    const rebuilt = [family("a-new", "BRAND A"), family("b-one", "BRAND B")];
    const prior = [family("a-old", "BRAND A"), family("b-one", "BRAND B"), family("c-one", "BRAND C")];
    expect(preserveUnrefreshedModelFamilies(rebuilt, prior, new Set(["BRAND A"])).map(
      (entry) => entry.modelFamilyId,
    )).toEqual(["a-new", "b-one", "a-old", "c-one"]);
  });
  it("uses the production data steps and excludes OpenAI, Vision and Radar", () => {
    expect([...CLOUD_REFRESH_STEPS]).toEqual([
      "collect-active-brands",
      "collect-active-marketplaces",
      "refresh-source-memberships",
      "local-analyze",
      "rebuild-model-families",
      "regenerate-coverage-reports",
    ]);
    expect(CLOUD_REFRESH_EXCLUDED_WORKFLOWS).toEqual([
      "openai",
      "openai-vision",
      "taxonomy-vision",
      "radar",
    ]);
  });

  it("collects from the Brand Registry instead of a hardcoded brand list", () => {
    const brands = [
      brand(),
      brand({
        id: "brand-b",
        brand: "BRAND B",
        officialUrl: "https://brand-b.example.com",
      }),
      brand({
        id: "needs-probe",
        brand: "NEEDS PROBE",
        collectionStatus: "NEEDS_PROBE",
        isActive: false,
      }),
      brand({
        id: "failed",
        brand: "FAILED BRAND",
        collectionStatus: "FAILED",
        isActive: false,
      }),
    ];
    const plan = buildCloudRefreshPlan({
      brands,
      marketplaces: selectActiveMarketplaceEntries({
        activePilotId: "level-shoes",
        mytheresaStatus: "NEEDS_BROWSER_OR_ADAPTER",
      }),
    });

    expect(plan.brands.map((entry) => entry.id)).toEqual(
      getCollectableBrands(brands).map((entry) => entry.id),
    );
    expect(plan.brands).toHaveLength(2);
    expect(plan.brands.some((entry) => entry.collectionStatus === "NEEDS_PROBE")).toBe(false);
    expect(plan.membershipBrands.map((entry) => entry.id)).toEqual(["brand-a", "brand-b"]);
    expect(plan.marketplaces.map((entry) => entry.id)).toEqual(["level-shoes"]);
  });

  it("excludes automation-owned brands while retaining legacy brands", () => {
    const brands = [
      brand({ id: "legacy", brand: "LEGACY" }),
      brand({ id: "wave", brand: "WAVE", discoverySources: ["wave50"] }),
      brand({ id: "automation", brand: "AUTOMATION", discoverySources: ["brand-automation"] }),
    ];
    expect(getCloudRefreshBrands(brands).map((entry) => entry.id)).toEqual(["legacy"]);
    expect(getCloudRefreshBrands([
      ...brands,
      brand({ id: "aquazzura", brand: "AQUAZZURA", collectorType: "CUSTOM_ADAPTER", collectionStatus: "READY_AUTOMATIC" }),
      brand({ id: "reike-nen", brand: "REIKE NEN", collectorType: "CUSTOM_ADAPTER", collectionStatus: "READY_AUTOMATIC" }),
      brand({ id: "gianvito-rossi", brand: "GIANVITO ROSSI", collectorType: "CUSTOM_ADAPTER", collectionStatus: "READY_AUTOMATIC" }),
      brand({ id: "essen-the-label", brand: "ESSĒN", collectorType: "CUSTOM_ADAPTER", collectionStatus: "READY_AUTOMATIC" }),
      brand({ id: "agl", brand: "AGL", collectorType: "CUSTOM_ADAPTER", collectionStatus: "READY_AUTOMATIC" }),
      brand({ id: "labucq", brand: "LABUCQ", collectorType: "CUSTOM_ADAPTER", collectionStatus: "READY_AUTOMATIC" }),
      brand({ id: "prada", brand: "PRADA", collectorType: "CUSTOM_ADAPTER", collectionStatus: "READY_AUTOMATIC" }),
      brand({ id: "miu-miu", brand: "MIU MIU", collectorType: "CUSTOM_ADAPTER", collectionStatus: "READY_AUTOMATIC" }),
      brand({ id: "chie-mihara", brand: "CHIE MIHARA", collectorType: "CUSTOM_ADAPTER", collectionStatus: "READY_AUTOMATIC" }),
      brand({ id: "chlo", brand: "CHLOÉ", collectorType: "CUSTOM_ADAPTER", collectionStatus: "READY_AUTOMATIC" }),
      brand({ id: "charlotte-stone", brand: "CHARLOTTE STONE", collectorType: "CUSTOM_ADAPTER", collectionStatus: "READY_AUTOMATIC" }),
    ]).map((entry) => entry.id)).toEqual(["legacy"]);
    expect(getMembershipRefreshBrands(brands).map((entry) => entry.id)).toEqual(["legacy"]);
    expect(buildCloudRefreshPlan({ brands, marketplaces: [] }).brands.map((entry) => entry.id)).toEqual([
      "legacy",
    ]);
  });

  it("passes only the planned legacy brand IDs into collection", () => {
    const source = readFileSync("src/refresh/runCloudRefresh.ts", "utf-8");
    expect(source).toMatch(/runMultibrandCollection\(\{[\s\S]*?brandIds:\s*plan\.brands\.map\(\(brand\) => brand\.id\)/);
  });

  it("includes ACTIVE/PARTIAL marketplaces from the marketplace registry", () => {
    const entries = selectActiveMarketplaceEntries({
      activePilotId: "level-shoes",
      mytheresaStatus: "NEEDS_BROWSER_OR_ADAPTER",
    });
    expect(getCloudRefreshMarketplaces(entries).map((entry) => entry.id)).toEqual(
      browsableMarketplaces(entries)
        .filter((entry) => entry.discoveryStatus === "ACTIVE" || entry.discoveryStatus === "PARTIAL")
        .map((entry) => entry.id),
    );
  });

  it("supports a brand-only daily plan so marketplace collectors run once", () => {
    const entries = selectActiveMarketplaceEntries({
      activePilotId: "level-shoes",
      activeMarketplaceIds: ["level-shoes", "farfetch", "free-people", "the-webster"],
      mytheresaStatus: "NEEDS_BROWSER_OR_ADAPTER",
    });
    expect(buildCloudRefreshPlan({
      brands: [brand()],
      marketplaces: entries,
      includeMarketplaces: false,
    }).marketplaces).toEqual([]);
  });

  it("limits the collector and Shopify memberships to exactly the requested cloud IDs", () => {
    const brands = [brand(), brand({ id: "other", brand: "OTHER" }),
      brand({ id: "bata", brand: "BATA", collectorType: "CUSTOM_ADAPTER" }),
      brand({ id: "agl", brand: "AGL" })];
    const plan = buildCloudRefreshPlan({ brands, onlyBrandIds: ["other", "bata"] });
    expect(plan.brands.map(b => b.id)).toEqual(["other", "bata"]);
    expect(plan.membershipBrands.map(b => b.id)).toEqual(["other"]);
    expect(plan.marketplaces).toEqual([]);
    for (const onlyBrandIds of [[], [""], ["other", "other"], ["unknown"], ["agl"]]) {
      expect(() => buildCloudRefreshPlan({ brands, onlyBrandIds })).toThrow(/active cloud brand IDs/);
    }
  });

  it("does not schedule membership refresh for non-Shopify collectable brands", () => {
    const brands = [
      brand({ collectorType: "STRUCTURED_DATA" }),
      brand({
        id: "shopify-b",
        brand: "SHOPIFY B",
        officialUrl: "https://shopify-b.example.com",
        collectorType: "SHOPIFY_JSON",
      }),
    ];
    expect(getCloudRefreshBrands(brands).map((entry) => entry.id)).toEqual([
      "brand-a",
      "shopify-b",
    ]);
    expect(getMembershipRefreshBrands(brands).map((entry) => entry.id)).toEqual(["shopify-b"]);
  });
});

describe("cloud refresh git staging", () => {
  it("stages only tracked CAPONE data files", () => {
    expect(shouldStageCloudRefreshPath("data/multibrand/products.json")).toBe(true);
    expect(shouldStageCloudRefreshPath("data/multibrand/model-families.json")).toBe(false);
    expect(shouldStageCloudRefreshPath("data/multibrand/model-families/manifest.json")).toBe(true);
    expect(shouldStageCloudRefreshPath("data/multibrand/model-families/part-000.json")).toBe(true);
    expect(shouldStageCloudRefreshPath("data/registry/source-coverage-report.json")).toBe(true);
    expect(isCloudRefreshCoreDataPath("data/multibrand/products.json")).toBe(true);
    expect(isCloudRefreshCoreDataPath("data/multibrand/model-families/part-001.json")).toBe(true);
    expect(isCloudRefreshCoreDataPath("data/multibrand/collection-report.json")).toBe(false);
    expect(CLOUD_REFRESH_TRACKED_DATA_PATHS.length).toBeGreaterThan(5);
  });

  it("never stages catalog shards, build output, secrets or dated history", () => {
    expect(shouldStageCloudRefreshPath("public/data/catalog/summary.json")).toBe(false);
    expect(shouldStageCloudRefreshPath("dist/index.html")).toBe(false);
    expect(shouldStageCloudRefreshPath("node_modules/react/index.js")).toBe(false);
    expect(shouldStageCloudRefreshPath("logs/capone-daily.log")).toBe(false);
    expect(shouldStageCloudRefreshPath(".env")).toBe(false);
    expect(shouldStageCloudRefreshPath(".env.local")).toBe(false);
    expect(shouldStageCloudRefreshPath("data/history/2026-08-22/products.json")).toBe(false);
    expect(shouldStageCloudRefreshPath("data/multibrand/products.pre-backfill.json")).toBe(false);
  });
});

describe("cloud refresh source failure isolation", () => {
  it("keeps earlier products and URLs even when a later lane returns stale sibling records", () => {
    const known = product({ productUrl: "https://brand.com/one", images: ["actual"] });
    const old = product({ source: "bata", brand: "BATA", productUrl: "https://bata.com/old" });
    const fresh = { ...old, productUrl: "https://bata.com/fresh" };
    const candidate = [{ ...known, images: [] }, { ...fresh, productUrl: known.productUrl }, fresh];
    expect(retainScopedCloudProducts([known, old], candidate, new Set(["bata"]))).toEqual([known, old, fresh]);
    expect(retainScopedCloudProducts([known, old], candidate, new Set())).toEqual([known, old]);
  });

  it("records only the current lane in the audit and keeps each source's last successful verification", () => {
    const brands = [brand(), brand({ id: "bata", brand: "BATA" })];
    const report = (at: string, source: string, overrides: Partial<SourceCollectionReport> = {}): CollectionReport => ({
      runStartedAt: at, runFinishedAt: at, totalProducts: 5,
      sources: [{ source, status: "success", parsedProducts: 2, discoveredProductLinks: 2,
        productsWithImages: 2, productsWithMaterial: 1, errors: [], ...overrides }],
    });
    const first = "2026-12-12T06:00:00Z", later = "2026-12-16T08:00:00Z";
    const prior = mergeCloudCollectionReports(null, report(first, "BRAND A"), brands).merged;
    const { latest, merged } = mergeCloudCollectionReports(prior, report(later, "BATA"), brands);
    expect(latest.sources.map(s => s.brandId)).toEqual(["bata"]);
    expect(merged.sources.map(s => [s.brandId, s.checkedAt, s.verifiedAt])).toEqual([
      ["brand-a", first, first], ["bata", later, later],
    ]);
    expect(() => mergeCloudCollectionReports(merged, report(first, "BATA"), brands)).toThrow(/Stale/);
    const failures: Partial<SourceCollectionReport>[] = [
      { status: "failed", errors: ["Membership check incomplete"] }, { status: "partial" },
      { parsedProducts: 0 }, { errors: ["timeout"] }, { hitLegacyCap: true },
      { hitCollectionCrawlCap: true }, { paginationExhausted: false },
    ];
    for (const outcome of failures) {
      const bad = report(later, "BRAND A", outcome);
      const next = mergeCloudCollectionReports(merged, bad, brands);
      expect(next.latest.sources[0]).toMatchObject({ checkedAt: later, verifiedAt: first });
      expect(next.merged.sources[1]).toEqual(merged.sources[1]);
      expect(mergeCloudCollectionReports(null, bad, brands).latest.sources[0]?.verifiedAt).toBeUndefined();
    }
  });
  it("preserves previous products when a source fails", () => {
    const existing = [
      product({ productUrl: "https://brand.com/a", source: "brand-a" }),
      product({
        productUrl: "https://www.levelshoes.com/old.html",
        source: "level-shoes",
        brand: "PRADA",
      }),
    ];
    const merged = mergeIncomingSourceIntoCatalog({
      existing,
      incoming: [],
      status: "failed",
    });
    expect(merged).toEqual(existing);
  });

  it("merges a partial source without dropping other sources or previous URLs", () => {
    const existing = [
      product({ productUrl: "https://brand.com/a", source: "brand-a" }),
      product({
        productUrl: "https://www.levelshoes.com/old.html",
        source: "level-shoes",
        brand: "PRADA",
      }),
    ];
    const incoming = [
      product({
        productUrl: "https://www.levelshoes.com/new.html",
        source: "level-shoes",
        brand: "PRADA",
        isNewArrivalsCollection: true,
        images: ["https://cdn.example.com/1.jpg", "https://cdn.example.com/2.jpg"],
      }),
    ];
    const merged = mergeIncomingSourceIntoCatalog({
      existing,
      incoming,
      status: "partial",
    });
    expect(merged.map((item) => item.productUrl).sort()).toEqual([
      "https://brand.com/a",
      "https://www.levelshoes.com/new.html",
      "https://www.levelshoes.com/old.html",
    ]);
    expect(
      merged.find((item) => item.productUrl.includes("new.html"))?.isNewArrivalsCollection,
    ).toBe(true);
    expect(merged.find((item) => item.productUrl.includes("new.html"))?.images).toHaveLength(2);
  });

  it("keeps source-native newness when later records omit the flag", () => {
    const existing = [
      product({
        productUrl: "https://brand.com/a",
        isNewArrivalsCollection: true,
      }),
    ];
    const incoming = [
      product({
        productUrl: "https://brand.com/a",
        isNewArrivalsCollection: false,
      }),
    ];
    const merged = mergeProductCatalog(existing, incoming);
    expect(merged[0]?.isNewArrivalsCollection).toBe(true);
  });

  it("maps FULL / PARTIAL / FAILED / NEEDS_PROBE to refresh statuses", () => {
    expect(coverageToSourceStatus("FULL", 10)).toBe("success");
    expect(coverageToSourceStatus("PARTIAL", 10)).toBe("partial");
    expect(coverageToSourceStatus("FAILED", 0)).toBe("failed");
    expect(coverageToSourceStatus("NEEDS_PROBE", 0)).toBe("skipped");
  });

  it("maps PARTIAL marketplace delivery to last-good preservation", () => {
    expect(marketplacePublishStatus("success")).toBe("success");
    expect(marketplacePublishStatus("partial")).toBe("failed");
  });
});

describe("cloud refresh summary", () => {
  it("renders the GitHub Actions job fields", () => {
    const markdown = renderCloudRefreshMarkdown({
      startedAt: "2026-08-22T04:00:00.000Z",
      finishedAt: "2026-08-22T05:10:00.000Z",
      brandCount: 27,
      marketplaceCount: 1,
      modelFamilyCount: 1200,
      successfulSources: ["BRAND A"],
      partialSources: ["Level Shoes"],
      failedSources: ["BRAND B"],
      skippedSources: [],
      dataChanged: true,
      testsPassed: true,
      productionBuildPassed: true,
      commitCreated: true,
    });
    expect(markdown).toContain("Successful sources: BRAND A");
    expect(markdown).toContain("Partial sources: Level Shoes");
    expect(markdown).toContain("Failed sources: BRAND B");
    expect(markdown).toContain("Brand count: 27");
    expect(markdown).toContain("Marketplace count: 1");
    expect(markdown).toContain("Model Family count: 1200");
    expect(markdown).toContain("Data changed: yes");
    expect(markdown).toContain("Tests passed: yes");
    expect(markdown).toContain("Production build passed: yes");
    expect(markdown).toContain("Commit/push created: yes");
  });

  it("does not treat membership overlays as collection sources", () => {
    const summary = summarizeSourceOutcomes([
      {
        id: "brand-a",
        name: "BRAND A",
        kind: "brand",
        status: "success",
        parsedProducts: 4,
        errors: [],
      },
      {
        id: "brand-a:membership",
        name: "BRAND A membership",
        kind: "membership",
        status: "failed",
        parsedProducts: 0,
        errors: ["timeout"],
      },
    ]);
    expect(summary.successfulSources).toEqual(["BRAND A"]);
    expect(summary.failedSources).toEqual([]);
  });
});
