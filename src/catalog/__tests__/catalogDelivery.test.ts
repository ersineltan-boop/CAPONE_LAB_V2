import { describe, expect, it, beforeEach } from "vitest";

import { buildCatalogDelivery } from "../buildCatalogDelivery";
import {
  brandSummariesForIndex,
  countryOptionsFromSummary,
} from "../brandIndexFromSummary";
import {
  catalogUrl,
  loadBrandShard,
  loadCatalogSummary,
  loadShardsForSavedIds,
  loadVisualSummary,
  resetCatalogCache,
  setCatalogFetch,
} from "../catalogClient";
import { slimFamilyForDelivery } from "../slimFamily";
import { BRAND_DETAIL_BATCH, MAX_BRAND_CARD_IMAGES } from "../types";
import type { CatalogSummary } from "../types";
import type { ModelFamily } from "../../modelFamily/types";
import { createNotVerifiedNewness, isVerifiedNew } from "../../newArrivals/newness";
import { buildNewnessFromProductHints } from "../../newArrivals/detectNewness";
import { queryVerifiedNewArrivals } from "../../newArrivals/verifiedQuery";
import { UI_COPY } from "../../presentation/turkishLabels";
import { DEFAULT_BATCH } from "../../ui/useProgressiveBatch";
import { ALL_COUNTRIES_ID, UNKNOWN_COUNTRY_ID } from "../../brands/countryGrouping";
import { PRIMARY_NAV_ITEMS } from "../../navigation/primaryNav";

function family(overrides: Partial<ModelFamily> = {}): ModelFamily {
  return {
    modelFamilyId: "jeffrey-campbell--pump",
    brand: "JEFFREY CAMPBELL",
    canonicalName: "Pump",
    category: "PUMP",
    representativeProductId: "https://jeffreycampbell.com/p",
    representativeImage: "https://cdn.shopify.com/s/files/1/1/products/a.jpg",
    representativeImages: [
      "https://cdn.shopify.com/s/files/1/1/products/a.jpg",
      "https://cdn.shopify.com/s/files/1/1/products/b.jpg",
    ],
    variantCount: 1,
    variants: [],
    allImages: [
      "https://cdn.shopify.com/s/files/1/1/products/a.jpg",
      "https://cdn.shopify.com/s/files/1/1/products/extra.jpg",
    ],
    sourceProductIds: ["https://jeffreycampbell.com/p"],
    groupingConfidence: "HIGH",
    groupingReason: "test",
    sourceSightings: [
      {
        sourceId: "jeffrey-campbell",
        sourceLabel: "JEFFREY CAMPBELL",
        sourceKind: "BRAND_OFFICIAL",
        firstSeenAt: "2026-08-01T00:00:00.000Z",
        lastSeenAt: "2026-08-21T00:00:00.000Z",
        newness: createNotVerifiedNewness(),
      },
    ],
    sourceCategoryRefs: [
      {
        sourceId: "jeffrey-campbell",
        categoryId: "pumps",
        categoryName: "Pumps",
        categoryPath: "/collections/pumps",
        categoryUrl: "https://jeffreycampbell.com/collections/pumps",
      },
    ],
    ...overrides,
  };
}

const summaryFixture: CatalogSummary = {
  generatedAt: "2026-08-21T00:00:00.000Z",
  brands: [
    {
      brandId: "jeffrey-campbell",
      brandName: "JEFFREY CAMPBELL",
      country: "USA",
      productCount: 671,
      verifiedNewCount: 0,
      images: ["https://cdn.shopify.com/s/files/1/1/products/a.jpg"],
    },
    {
      brandId: "alohas",
      brandName: "ALOHAS",
      country: "Spain",
      productCount: 182,
      verifiedNewCount: 6,
      images: ["https://cdn.shopify.com/s/files/1/1/products/c.jpg"],
    },
    {
      brandId: "unknown-brand",
      brandName: "UNKNOWN BRAND",
      country: "",
      productCount: 1,
      verifiedNewCount: 0,
      images: [],
    },
  ],
  marketplaces: [],
};

describe("catalog delivery", () => {
  it("reports the latest official product check without using marketplace or build dates", () => {
    const model = family();
    const official = model.sourceSightings![0]!;
    model.sourceSightings = [
      official,
      { ...official, lastSeenAt: "not a date" },
      { ...official, sourceId: "farfetch", sourceKind: "LUXURY_MARKETPLACE", lastSeenAt: "2026-11-28T09:00:00Z" },
    ];
    const { brandShards, summary } = buildCatalogDelivery({
      families: [model],
      brands: [{ id: "jeffrey-campbell", brand: model.brand, country: "USA", isActive: true }],
      marketplaces: [],
      generatedAt: "2026-11-30T09:00:00Z",
      brandUpdates: new Map([["jeffrey-campbell", { verifiedAt: "2026-11-29T09:00:00Z" }]]),
    });
    expect(summary.brands[0]?.brandFreshness).toEqual(brandShards[0]?.brandFreshness);
    expect(brandShards[0]?.brandFreshness).toEqual({
      kind: "official-product-check",
      at: official.lastSeenAt,
    });
  });

  it("keeps a published partial refresh date distinct from earlier product observations", () => {
    const model = family();
    const coverage = {
      status: "PARTIAL" as const,
      ready: 120,
      pending: 5,
      lastVerifiedAt: "2026-10-11T10:05:00Z",
    };
    const { brandShards, summary } = buildCatalogDelivery({
      families: [model],
      brands: [{ id: "jeffrey-campbell", brand: model.brand, country: "USA", isActive: true }],
      marketplaces: [],
      brandUpdates: new Map([["jeffrey-campbell", { coverage }]]),
    });
    expect(brandShards[0]?.coverage).toEqual(coverage);
    expect(summary.brands[0]?.brandFreshness).toEqual(brandShards[0]?.brandFreshness);
    expect(brandShards[0]?.brandFreshness).toEqual({
      kind: "verified-update",
      at: coverage.lastVerifiedAt,
    });
  });

  it("shows a verified archive date when it is backed by the shipped official source", () => {
    const model = family();
    const verifiedAt = model.sourceSightings![0]!.lastSeenAt;
    const { brandShards, summary } = buildCatalogDelivery({
      families: [model],
      brands: [{ id: "jeffrey-campbell", brand: model.brand, country: "USA", isActive: true }],
      marketplaces: [],
      brandUpdates: new Map([["jeffrey-campbell", { verifiedAt }]]),
    });
    expect(summary.brands[0]?.brandFreshness).toEqual(brandShards[0]?.brandFreshness);
    expect(brandShards[0]?.brandFreshness).toEqual({ kind: "verified-update", at: verifiedAt });
  });

  it("uses a confirmed cloud delivery even when products retain the original discovery date", () => {
    const model = family();
    const cloudVerifiedAt = "2026-12-12T18:00:00Z";
    const { summary } = buildCatalogDelivery({
      families: [model],
      brands: [{ id: "jeffrey-campbell", brand: model.brand, country: "USA", isActive: true }],
      marketplaces: [],
      brandUpdates: new Map([["jeffrey-campbell", { cloudVerifiedAt, verifiedAt: "2031-01-01T00:00:00Z" }]]),
    });
    expect(summary.brands[0]?.brandFreshness).toEqual({ kind: "verified-update", at: cloudVerifiedAt });
  });

  it("distinguishes a later complete check with no changes from an update", () => {
    const model = family();
    const officialCheckedAt = "2026-12-15T00:00:00Z";
    const { summary } = buildCatalogDelivery({
      families: [model],
      brands: [{ id: "jeffrey-campbell", brand: model.brand, country: "USA", isActive: true }],
      marketplaces: [],
      brandUpdates: new Map([["jeffrey-campbell", { officialCheckedAt, verifiedAt: model.sourceSightings![0]!.lastSeenAt }]]),
    });
    expect(summary.brands[0]?.brandFreshness).toEqual({ kind: "official-product-check", at: officialCheckedAt });
  });

  it("omits the brand date when only a build timestamp exists", () => {
    const { summary } = buildCatalogDelivery({
      families: [],
      brands: [{ id: "test", brand: "TEST", country: "France", isActive: true }],
      marketplaces: [],
      generatedAt: "2026-12-15T20:00:00Z",
    });
    expect(summary.brands[0]?.brandFreshness).toBeUndefined();
  });

  it("shows the last product check on both marketplace surfaces from that source only", () => {
    const model = family();
    const fallBack = {
      ...model.sourceSightings![0]!,
      sourceId: "level-shoes",
      sourceKind: "LUXURY_MARKETPLACE" as const,
      lastSeenAt: "2026-09-13T09:29:43Z",
    };
    model.sourceSightings = [
      fallBack,
      { ...fallBack, sourceKind: "BRAND_OFFICIAL", lastSeenAt: "2026-11-27T09:00:00Z" },
      { ...fallBack, sourceId: "farfetch", lastSeenAt: "2026-11-28T09:00:00Z" },
    ];
    const { marketplaceShards, summary } = buildCatalogDelivery({
      families: [model],
      brands: [],
      marketplaces: [{ id: "level-shoes", name: "Level Shoes", isActive: true }],
      generatedAt: "2026-11-30T09:00:00Z",
    });
    const freshness = { kind: "official-product-check", at: fallBack.lastSeenAt };
    expect(marketplaceShards[0]?.marketplaceFreshness).toEqual(freshness);
    expect(summary.marketplaces[0]?.marketplaceFreshness).toEqual(freshness);
    expect(summary.marketplaces[0]?.previewModels).toEqual([
      { name: model.canonicalName, brand: model.brand, image: model.representativeImage },
    ]);
  });

  it("previews up to four different brands from each marketplace's own eligible models", () => {
    const sighting = family().sourceSightings![0]!;
    const listing = (
      name: string,
      brand: string,
      primaryCategory: ModelFamily["primaryCategory"] = "PUMP",
      sourceId = "farfetch",
    ) => family({
      modelFamilyId: name,
      canonicalName: name,
      brand,
      primaryCategory,
      representativeImage: `https://example.org/${name}.jpg`,
      representativeImages: [],
      sourceSightings: [{ ...sighting, sourceId, sourceKind: "LUXURY_MARKETPLACE" }],
    });
    const { summary } = buildCatalogDelivery({
      families: [
        family(),
        listing("Other", "Elsewhere", "BOOT", "24s"),
        listing("Excluded", "NIKE", "SNEAKER"),
        listing("placeholder", "No Photo"),
        {
          ...listing("Ava", "Atelier A"),
          variants: [{
            productId: "ava",
            title: "Ava Suede Pump",
            url: "https://example.org/ava",
            material: "suede",
            color: "black",
            images: ["https://example.org/Ava.jpg?width=500"],
          }],
        },
        listing("Ada", "ATELIER-A", "SANDAL"),
        { ...listing("Repeat", "Clone", "SANDAL"), representativeImage: "https://example.org/Ava.jpg?v=2" },
        listing("Pia", "Maison P"),
        listing("Mia", "Maison M"),
        listing("Fay", "Studio F", "BOOT"),
        listing("Lea", "Studio L", "LOAFER"),
      ],
      brands: [],
      marketplaces: [
        { id: "farfetch", name: "Farfetch", country: "UK", isActive: true },
        { id: "24s", name: "24S", country: "FR", isActive: true },
      ],
    });
    expect(summary.marketplaces[0]).toMatchObject({
      country: "UK",
      productCount: 8,
      images: ["https://example.org/Ava.jpg"],
      previewModels: [
        { name: "Ava Suede Pump", brand: "Atelier A", image: "https://example.org/Ava.jpg" },
        { name: "Fay", brand: "Studio F", image: "https://example.org/Fay.jpg" },
        { name: "Lea", brand: "Studio L", image: "https://example.org/Lea.jpg" },
        { name: "Pia", brand: "Maison P", image: "https://example.org/Pia.jpg" },
      ],
    });
    expect(summary.marketplaces[1]).toMatchObject({
      country: "FR",
      productCount: 1,
      previewModels: [{ name: "Other", brand: "Elsewhere", image: "https://example.org/Other.jpg" }],
    });
  });

  it("keeps the marketplace delivery date and partial coverage on the published catalog", () => {
    const model = family();
    model.sourceSightings = [{
      ...model.sourceSightings![0]!,
      sourceId: "farfetch",
      sourceKind: "LUXURY_MARKETPLACE",
      lastSeenAt: "2026-11-28T09:00:00Z",
    }];
    const coverage = {
      status: "PARTIAL" as const,
      ready: 100,
      pending: 5,
      lastVerifiedAt: "2026-10-19T09:00:00Z",
    };
    const { marketplaceShards, summary } = buildCatalogDelivery({
      families: [model],
      brands: [],
      marketplaces: [{ id: "farfetch", name: "Farfetch", isActive: true }],
      marketplaceCoverage: new Map([["farfetch", coverage]]),
    });
    const freshness = { kind: "verified-update", at: coverage.lastVerifiedAt };
    expect(marketplaceShards[0]?.coverage).toEqual(coverage);
    expect(marketplaceShards[0]?.marketplaceFreshness).toEqual(freshness);
    expect(summary.marketplaces[0]?.marketplaceFreshness).toEqual(freshness);
  });

  it("precomputes representative brand images instead of requiring a live full-catalog scan", () => {
    const artifacts = buildCatalogDelivery({
      families: [
        family(),
        family({
          modelFamilyId: "jeffrey-campbell--boot",
          canonicalName: "Boot",
          representativeImage: "https://cdn.shopify.com/s/files/1/1/products/boot.jpg",
          representativeImages: ["https://cdn.shopify.com/s/files/1/1/products/boot.jpg"],
          allImages: ["https://cdn.shopify.com/s/files/1/1/products/boot.jpg"],
        }),
      ],
      brands: [
        {
          id: "jeffrey-campbell",
          brand: "JEFFREY CAMPBELL",
          country: "USA",
          isActive: true,
        },
      ],
      marketplaces: [],
    });
    const card = artifacts.summary.brands[0]!;
    expect(card.images.length).toBeGreaterThan(0);
    expect(card.images.length).toBeLessThanOrEqual(MAX_BRAND_CARD_IMAGES);
    expect(card.previewModels).toEqual([
      { name: "Pump", image: card.images[0] },
      { name: "Boot", image: "https://cdn.shopify.com/s/files/1/1/products/boot.jpg" },
    ]);
    expect(card.productCount).toBe(2);
    expect(artifacts.brandShards).toHaveLength(1);
    expect(artifacts.brandShards[0]?.families.every((item) => item.taxonomy === undefined)).toBe(
      true,
    );
    expect(artifacts.brandShards[0]?.families[0]?.basicCategory).toBe("topuklu");
    expect(artifacts.brandShards[0]?.families[0]?.sourceCategoryRefs?.length).toBeGreaterThan(0);
    expect(JSON.stringify(artifacts.summary)).not.toContain('"variants"');
  });

  it("previews four distinct official models, preferring variety and filling from the same category", () => {
    const model = (id: string, name: string, primaryCategory: ModelFamily["primaryCategory"] = "PUMP") =>
      family({
        modelFamilyId: id,
        canonicalName: name,
        primaryCategory,
        representativeImage: `https://example.org/${id}.jpg`,
        representativeImages: [`https://example.org/${id}-side.jpg`],
      });
    const { summary } = buildCatalogDelivery({
      families: [
        model("ava", "Ava Black"),
        model("ava-red", "Ava Red"),
        { ...model("alternate", "Alternate"), modelFamilyId: "ava" },
        { ...model("same", "Same"), representativeImage: "https://example.org/ava.jpg?v=2" },
        { ...model("foreign", "Other"), brand: "OTHER" },
        model("placeholder", "Placeholder"),
        model("pia", "Pia"),
        model("mia", "Mia"),
        model("fay", "Fay", "BOOT"),
        model("ada", "Ada", "LOAFER"),
      ],
      brands: [{ id: "jeffrey-campbell", brand: "JEFFREY CAMPBELL", country: "USA", isActive: true }],
      marketplaces: [],
    });
    expect(summary.brands[0]?.images).toEqual(["https://example.org/ava.jpg"]);
    expect(summary.brands[0]?.previewModels).toEqual([
      { name: "Ava Black", image: "https://example.org/ava.jpg" },
      { name: "Fay", image: "https://example.org/fay.jpg" },
      { name: "Ada", image: "https://example.org/ada.jpg" },
      { name: "Pia", image: "https://example.org/pia.jpg" },
    ]);
  });

  it("selects a higher-scoring cover instead of gallery image 0", () => {
    const artifacts = buildCatalogDelivery({
      families: [
        family({
          representativeImage:
            "https://ancientgreeksandals.com/cdn/shop/files/crop_new_first.jpg",
          representativeImages: [
            "https://ancientgreeksandals.com/cdn/shop/files/crop_new_first.jpg",
            "https://cdn.shopify.com/s/files/1/1/products/pump_e.jpg",
          ],
        }),
      ],
      brands: [
        {
          id: "jeffrey-campbell",
          brand: "JEFFREY CAMPBELL",
          country: "USA",
          isActive: true,
        },
      ],
      marketplaces: [],
    });
    expect(artifacts.brandShards[0]?.families[0]?.representativeImage).toContain("pump_e.jpg");
  });

  it("keeps New Arrivals membership as verified-new after slimming", () => {
    const verified = family({
      sourceSightings: [
        {
          sourceId: "jeffrey-campbell",
          sourceLabel: "JEFFREY CAMPBELL",
          sourceKind: "BRAND_OFFICIAL",
          firstSeenAt: "2026-08-01T00:00:00.000Z",
          lastSeenAt: "2026-08-21T00:00:00.000Z",
          newness: buildNewnessFromProductHints(
            {
              isNewArrivalsCollection: true,
              collectionPath: "/collections/new-arrivals",
              productUrl: "https://jeffreycampbell.com/p",
            },
            "2026-08-21T00:00:00.000Z",
          ),
        },
      ],
    });
    const slimmed = slimFamilyForDelivery(verified);
    expect(isVerifiedNew(slimmed.sourceSightings?.[0]?.newness)).toBe(true);
    expect(
      queryVerifiedNewArrivals([slimmed], {
        scope: { type: "BRAND", brand: "JEFFREY CAMPBELL" },
        period: "90D",
        referenceDate: "2026-08-21T00:00:00.000Z",
      }),
    ).toHaveLength(1);
  });
});

describe("BrandsIndex summary", () => {
  it("renders brand cards from summary without a full Model Family dataset", () => {
    const cards = brandSummariesForIndex(summaryFixture);
    expect(cards.map((card) => card.brandId)).toEqual([
      "jeffrey-campbell",
      "alohas",
      "unknown-brand",
    ]);
    expect(cards[0]?.images).toEqual(["https://cdn.shopify.com/s/files/1/1/products/a.jpg"]);
  });

  it("filters countries using summary rows only", () => {
    const spain = countryOptionsFromSummary(summaryFixture).find((option) => option.label === "İspanya");
    expect(spain).toBeTruthy();
    const spainCards = brandSummariesForIndex(summaryFixture, spain!.id);
    expect(spainCards).toHaveLength(1);
    expect(spainCards[0]?.brandId).toBe("alohas");
    expect(brandSummariesForIndex(summaryFixture, ALL_COUNTRIES_ID)).toHaveLength(3);
    expect(
      brandSummariesForIndex(summaryFixture, UNKNOWN_COUNTRY_ID).map((card) => card.brandId),
    ).toEqual(["unknown-brand"]);
  });
});

describe("catalog client", () => {
  beforeEach(() => {
    resetCatalogCache();
  });

  it("loads only the requested brand shard and caches it for the session", async () => {
    const urls: string[] = [];
    setCatalogFetch(async (input) => {
      urls.push(String(input));
      return new Response(
        JSON.stringify({
          id: "jeffrey-campbell",
          kind: "brand",
          families: [family()],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    const first = await loadBrandShard("jeffrey-campbell");
    const second = await loadBrandShard("jeffrey-campbell");
    expect(first.families).toHaveLength(1);
    expect(second.families).toHaveLength(1);
    expect(urls).toEqual(["/data/catalog/brands/jeffrey-campbell.json"]);
  });

  it("does not eagerly load every brand shard to resolve saved IDs", async () => {
    const urls: string[] = [];
    setCatalogFetch(async (input) => {
      const url = String(input);
      urls.push(url);
      if (url.endsWith("id-index.json")) {
        return new Response(
          JSON.stringify({
            generatedAt: "2026-08-21T00:00:00.000Z",
            families: {
              "jeffrey-campbell--pump": { brandId: "jeffrey-campbell" },
              "schutz--other": { brandId: "schutz" },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({ id: "jeffrey-campbell", kind: "brand", families: [family()] }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    const shards = await loadShardsForSavedIds(["jeffrey-campbell--pump"]);
    expect(shards).toHaveLength(1);
    expect(urls.some((url) => url.includes("brands/jeffrey-campbell.json"))).toBe(true);
    expect(urls.some((url) => url.includes("brands/schutz.json"))).toBe(false);
  });

  it("loads Visual shards independently of brand shards", async () => {
    const urls: string[] = [];
    setCatalogFetch(async (input) => {
      urls.push(String(input));
      return new Response(
        JSON.stringify({
          generatedAt: "2026-08-21T00:00:00.000Z",
          totalCount: 2,
          categories: [{ id: "tumu", label: "TÜMÜ", count: 2 }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    await loadVisualSummary();
    expect(urls).toEqual(["/data/catalog/visual-summary.json"]);
    expect(urls.some((url) => url.includes("brands/"))).toBe(false);
    expect(urls.some((url) => url.includes("model-families"))).toBe(false);
  });

  it("exposes a Turkish error copy for failed shards", async () => {
    setCatalogFetch(async () => new Response("nope", { status: 500 }));
    await expect(loadCatalogSummary()).rejects.toThrow(/Catalog request failed/);
    expect(UI_COPY.catalogLoadError).toBe("Ürün verisi yüklenemedi.");
    expect(UI_COPY.retry).toBe("Yeniden dene");
    expect(catalogUrl("summary.json")).toBe("/data/catalog/summary.json");
  });
});

describe("startup architecture", () => {
  it("keeps primary navigation independent of catalog JSON", () => {
    expect(PRIMARY_NAV_ITEMS.map((item) => item.label)).toEqual([
      "MARKALAR",
      "PAZARYERLERİ",
      "All Styles",
      "KAYDETTİKLERİM",
      "TREND TAKİBİ",
      "NUMUNE SEÇKİSİ",
      "MARKA ADAYLARI",
    ]);
    expect(UI_COPY.appLoading).toBe("CAPONE yükleniyor…");
    expect(UI_COPY.catalogLoading).toBe("Ürünler yükleniyor…");
  });

  it("keeps the brand detail progressive batch at 48", () => {
    expect(DEFAULT_BATCH).toBe(48);
    expect(BRAND_DETAIL_BATCH).toBe(48);
  });

  it("can load Visual without the full model-family JSON", async () => {
    const mod = await import("../../components/visualWall/VisualWall");
    expect(typeof mod.default).toBe("function");
  });
});

it("retains every checked ESSĒN colour photo without lifting the general gallery limit", () => {
  const images = Array.from({length: 9}, (_, i) => "https://cdn.shopify.com/s/files/1/0881/8988/files/shoe-" + i + ".jpg");
  const url = "https://essenthelabel.com/products/the-riding-boot-black";
  const f = family({
    modelFamilyId: "essen-the-label--the-riding-boot",
    brand: "ESSĒN",
    groupingReason: "official-model-title",
    sourceSightings: [{ ...family().sourceSightings![0]!, sourceId: "essen-the-label", sourceLabel: "ESSĒN" }],
    variants: [{productId: url, title: "The Riding Boot - Black", url, color: "Black", material: "Leather", images}],
  });
  expect(slimFamilyForDelivery(f).variants[0]?.images).toEqual(images);
  expect(slimFamilyForDelivery({...f, sourceSightings: family().sourceSightings}).variants[0]?.images).toHaveLength(8);
});
