import { mkdtemp, readFile, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { readReikeNenListingPage, REIKE_NEN_SHOES_TITLE } from "../reikeNen";
import {
  assembleReikeNenCatalog,
  evaluateReikeNenGates,
  reikeNenDeliveryAllowed,
  type ReikeNenCatalog,
  type ReikeNenCollectStatus,
  type ReikeNenPageCensus,
} from "../reikeNenCatalog";
import { applyReikeNenDelivery } from "../reikeNenDelivery";
import type { PilotProduct } from "../types";

function image(seed: string, extra = false): string {
  const hash = seed.padStart(32, "a");
  const kind = extra ? "extra/big" : "big";
  return `https://ecimg.cafe24img.com/pg1152b99573041068/reikenen001/web/product/${kind}/20250101/${hash}.jpg`;
}

function census(total: number): ReikeNenPageCensus {
  return { total, cards: total, page2Cards: 0 };
}

function shoe(index: number, overrides: Partial<PilotProduct> = {}): PilotProduct {
  const code = `P${String(index).padStart(7, "0")}000A`;
  const tags = overrides.sourceProductTags ?? ["Women", "Shoes", "Flats"];
  const base: PilotProduct = {
    source: "reike-nen",
    brand: "REIKE NEN",
    sourceModelCode: code,
    sourceSizes: [{
      size: "240 (IT SIZE 37 / EU SIZE 38)",
      displaySize: "240 (IT SIZE 37 / EU SIZE 38)",
      sku: `P${String(index).padStart(7, "0")}000B`,
      selectable: !tags.includes("Sold out"),
    }],
    sourceProductType: "Flats",
    sourceProductTags: tags,
    productName: index === 2 ? "BOW DETAIL LOAFER_BROWN" : "POINTED RIBBON FLATS_BLACK",
    productUrl: `https://en.reikenen.com/product/shoe-${index}/${200 + index}/`,
    imageUrl: image(String(index)),
    images: [image(String(index)), image(String(index + 40), true)],
    category: index === 2 ? "LOAFER" : "BALLERINA",
    color: index === 2 ? "BROWN" : "BLACK",
    material: "100% cow leather",
    toeShape: null,
    heelType: null,
    heelHeight: null,
    details: null,
    discoveredAt: "2026-12-15T08:00:00.000Z",
    collectionPath: "/category/shoes/42/",
    collectionLabel: "Shoes",
    sourceCategoryId: index === 2 ? "loafers" : "flats",
    sourceCategoryName: index === 2 ? "Loafers" : "Flats",
    sourceCategoryPath: index === 2 ? "/category/loafers/48/" : "/category/flats/47/",
    isNewArrivalsCollection: false,
    hasNewBadge: false,
    variants: [],
  };
  return { ...base, ...overrides, sourceProductTags: tags };
}

function catalog(status: ReikeNenCollectStatus, products: PilotProduct[]): ReikeNenCatalog {
  const total = products.length;
  const page = census(total);
  return {
    collectedAt: "2026-12-15T08:00:00.000Z",
    status,
    blocker: status === "FULL" ? null : "INJECTED",
    errors: status === "FULL" ? [] : ["INJECTED"],
    shoesAtStart: status === "FULL" ? page : { total: null, cards: null, page2Cards: null },
    shoesAtEnd: status === "FULL" ? page : { total: null, cards: null, page2Cards: null },
    viewAllAtStart: status === "FULL" ? page : { total: null, cards: null, page2Cards: null },
    viewAllAtEnd: status === "FULL" ? page : { total: null, cards: null, page2Cards: null },
    pagesVisited: 4,
    paginationExhausted: status === "FULL",
    listedCount: status === "FULL" ? total : null,
    excludedCount: 0,
    listingNewBadges: 0,
    products: status === "FULL" ? products : [],
  };
}

async function fixtureRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "reike-nen-delivery-"));
  const dir = join(root, "data/multibrand/model-families");
  await mkdir(join(dir, "brands"), { recursive: true });
  await mkdir(join(dir, "marketplaces"), { recursive: true });
  const other = JSON.stringify([{ modelFamilyId: "other--shoe", brand: "OTHER", variants: [{ images: ["https://other.example/keep.jpg"] }] }]);
  const later = JSON.stringify([{ modelFamilyId: "zzzz--shoe", brand: "ZZZZ" }]);
  const market = JSON.stringify([{ modelFamilyId: "market--shoe", brand: "MARKET", representativeImages: ["https://market.example/keep.jpg"] }]);
  const previous = JSON.stringify([{
    modelFamilyId: "reike-nen--previous",
    brand: "REIKE NEN",
    variants: [{ url: "https://en.reikenen.com/product/previous/1/", images: ["https://ecimg.cafe24img.com/previous.jpg"] }],
    representativeImages: ["https://ecimg.cafe24img.com/previous.jpg"],
  }]);
  await writeFile(join(dir, "brands/other.json"), other);
  await writeFile(join(dir, "brands/zzzz.json"), later);
  await writeFile(join(dir, "marketplaces/farfetch.json"), market);
  await writeFile(join(dir, "brands/reike-nen.json"), previous);
  const shards = [
    { file: "brands/other.json", familyCount: 1, bytes: Buffer.byteLength(other) },
    { file: "brands/zzzz.json", familyCount: 1, bytes: Buffer.byteLength(later) },
    { file: "marketplaces/farfetch.json", familyCount: 1, bytes: Buffer.byteLength(market) },
  ];
  await writeFile(join(dir, "manifest.json"), `${JSON.stringify({
    schema: "capone.model-families.shards.v1",
    version: 1,
    generatedAt: "2026-12-01T00:00:00.000Z",
    totalFamilies: 3,
    shardCount: 3,
    shards,
  }, null, 2)}\n`);
  return root;
}

describe("REIKE NEN last-good delivery", () => {
  it("reads an empty official page as pagination finished", () => {
    const html = `<title>${REIKE_NEN_SHOES_TITLE}</title><p class="prdCount">total of <strong class="txtEm">35</strong> products.</p>`;
    expect(readReikeNenListingPage(html, REIKE_NEN_SHOES_TITLE)).toEqual({ total: 35, cards: 0 });
  });

  it("requires every named gate instead of any truthy report bag", () => {
    const soldOut = shoe(9, { sourceProductTags: ["Women", "Shoes", "Flats", "Sold out"], productName: "OPEN SIDED SHIRRING FLATS-MC" });
    const gates = evaluateReikeNenGates(catalog("FULL", [shoe(1), soldOut]));
    expect(gates).toEqual({
      full: true,
      reconciliation: true,
      paginationExhausted: true,
      ownGallery100: true,
      zeroLeakage: true,
      baselineNewZero: true,
      identityAndSizeSkus: true,
      soldOutRetained: true,
    });
    expect(reikeNenDeliveryAllowed(gates)).toBe(true);
    expect(reikeNenDeliveryAllowed({ ...gates, baselineNewZero: false })).toBe(false);
    expect(reikeNenDeliveryAllowed({ ...gates, soldOutRetained: false })).toBe(false);
    expect(reikeNenDeliveryAllowed({ ...gates, ownGallery100: false })).toBe(false);
  });

  it("publishes a FULL refresh and keeps sold-out stock without marking NEW", async () => {
    const root = await fixtureRoot();
    const otherBefore = await readFile(join(root, "data/multibrand/model-families/brands/other.json"));
    const laterBefore = await readFile(join(root, "data/multibrand/model-families/brands/zzzz.json"));
    const marketBefore = await readFile(join(root, "data/multibrand/model-families/marketplaces/farfetch.json"));
    const soldOut = shoe(9, {
      sourceProductTags: ["Women", "Shoes", "Flats", "Sold out"],
      productName: "OPEN SIDED SHIRRING FLATS-MC",
      color: null,
    });
    const result = await applyReikeNenDelivery({
      root,
      catalog: catalog("FULL", [shoe(1), shoe(2), soldOut]),
    });
    expect(result.published).toBe(true);
    expect(result.retainedPrevious).toBe(false);
    expect(result.verifiedNew).toBe(0);
    expect(result.familyCount).toBe(3);
    expect(result.colorwayCount).toBe(3);
    expect(result.soldOut).toBe(1);
    const shard = JSON.parse(await readFile(join(root, "data/multibrand/model-families/brands/reike-nen.json"), "utf8"));
    expect(shard).toHaveLength(3);
    const kept = shard.find((family: { canonicalName: string }) => family.canonicalName === "OPEN SIDED SHIRRING FLATS-MC");
    expect(kept.variants[0]).toMatchObject({ soldOut: true, color: null });
    expect(kept.variants[0].sizes[0].selectable).toBe(false);
    expect(kept.sourceSightings[0].newness.status).toBe("NOT_VERIFIED");
    expect(await readFile(join(root, "data/multibrand/model-families/brands/other.json"))).toEqual(otherBefore);
    expect(await readFile(join(root, "data/multibrand/model-families/brands/zzzz.json"))).toEqual(laterBefore);
    expect(await readFile(join(root, "data/multibrand/model-families/marketplaces/farfetch.json"))).toEqual(marketBefore);
    const manifest = JSON.parse(await readFile(join(root, "data/multibrand/model-families/manifest.json"), "utf8"));
    expect(manifest.shards.map((shardInfo: { file: string }) => shardInfo.file)).toEqual([
      "brands/other.json",
      "brands/reike-nen.json",
      "brands/zzzz.json",
      "marketplaces/farfetch.json",
    ]);
    expect(manifest.totalFamilies).toBe(6);
  });

  it("keeps every prior family and gallery when the refresh is partial, blocked, or access-denied", async () => {
    const root = await fixtureRoot();
    const shardBefore = await readFile(join(root, "data/multibrand/model-families/brands/reike-nen.json"));
    const otherBefore = await readFile(join(root, "data/multibrand/model-families/brands/other.json"));
    const laterBefore = await readFile(join(root, "data/multibrand/model-families/brands/zzzz.json"));
    const marketBefore = await readFile(join(root, "data/multibrand/model-families/marketplaces/farfetch.json"));
    const manifestBefore = await readFile(join(root, "data/multibrand/model-families/manifest.json"));
    for (const status of ["PARTIAL", "BLOCKED", "ACCESS_DENIED"] as const) {
      const incoming = catalog(status, [shoe(1)]);
      incoming.products = [shoe(1)];
      const result = await applyReikeNenDelivery({ root, catalog: incoming });
      expect(result.published).toBe(false);
      expect(result.retainedPrevious).toBe(true);
      expect(reikeNenDeliveryAllowed(result.gates)).toBe(false);
    }
    expect(await readFile(join(root, "data/multibrand/model-families/brands/reike-nen.json"))).toEqual(shardBefore);
    expect(await readFile(join(root, "data/multibrand/model-families/brands/other.json"))).toEqual(otherBefore);
    expect(await readFile(join(root, "data/multibrand/model-families/brands/zzzz.json"))).toEqual(laterBefore);
    expect(await readFile(join(root, "data/multibrand/model-families/marketplaces/farfetch.json"))).toEqual(marketBefore);
    expect(await readFile(join(root, "data/multibrand/model-families/manifest.json"))).toEqual(manifestBefore);
    const retained = JSON.parse(shardBefore.toString("utf8"));
    expect(retained[0].representativeImages).toEqual(["https://ecimg.cafe24img.com/previous.jpg"]);
  });

  it("does not publish a baseline that still carries a NEW badge or a shared gallery", async () => {
    const root = await fixtureRoot();
    const shardBefore = await readFile(join(root, "data/multibrand/model-families/brands/reike-nen.json"));
    const marked = catalog("FULL", [shoe(1, { hasNewBadge: true })]);
    const shared = shoe(2, { images: [image("1"), image("41", true)], imageUrl: image("1") });
    const foreign = catalog("FULL", [shoe(1), shared]);
    for (const incoming of [marked, foreign]) {
      const result = await applyReikeNenDelivery({ root, catalog: incoming });
      expect(result.published).toBe(false);
      expect(result.retainedPrevious).toBe(true);
    }
    expect(await readFile(join(root, "data/multibrand/model-families/brands/reike-nen.json"))).toEqual(shardBefore);
  });

  it("keeps an access-denied census from becoming a full catalog", () => {
    const catalogResult = assembleReikeNenCatalog({
      collectedAt: "2026-12-15T08:00:00.000Z",
      start: null,
      end: null,
      result: null,
      failure: "REIKE_NEN_ACCESS_DENIED:403",
    });
    expect(catalogResult.status).toBe("ACCESS_DENIED");
    expect(catalogResult.products).toEqual([]);
    expect(reikeNenDeliveryAllowed(evaluateReikeNenGates(catalogResult))).toBe(false);
  });
});
