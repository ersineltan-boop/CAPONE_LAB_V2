import { mkdtemp, readFile, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { aquazzuraDeliveryAllowed, evaluateAquazzuraGates } from "../../brands/aquazzura/delivery";
import { AQUAZZURA_EXCLUDED_DEPARTMENTS } from "../../brands/aquazzura/scope";
import type { AquazzuraCatalog, AquazzuraColorway } from "../../brands/aquazzura/types";
import { applyAquazzuraDelivery, aquazzuraCatalogDigest, assertAquazzuraStagingEvidence } from "../aquazzuraDelivery";

const departments = [{ acceptedOverlap: 0, sourceTotal: 47 }];

function colorway(sku: string, image = `${sku}_01.jpg`): AquazzuraColorway {
  return {
    productId: sku,
    sku,
    modelCode: "SGRHIGP0",
    colorwayCode: sku,
    productName: "Sugar Pump 105",
    productUrl: `https://www.aquazzura.com/eu_en/sugar-pump-105-${sku.toLowerCase()}`,
    color: "GREEN",
    category: "PUMP",
    sourceCategoryId: "14",
    sourceCategoryName: "Pumps",
    sourceCategoryPath: "/eu_en/shoes/pumps",
    categoryIds: ["3", "14", "73"],
    images: [`https://media.aquazzura.com/media/catalog/product/S/G/${image}`],
    sizes: [{ size: "38", displaySize: "38", sku: `${sku}380`, ean: null, selectable: true }],
    heelHeight: "105",
    heelClass: "HIGH",
    sizeGuide: "shoes",
    priceEur: 1195,
    isNew: false,
    hasNewBadge: false,
    listedInNewArrivalsShoes: true,
    relatedColorways: [],
  };
}

function catalog(status: AquazzuraCatalog["status"], products: AquazzuraColorway[]): AquazzuraCatalog {
  return {
    scope: {
      brand: "AQUAZZURA",
      slug: "aquazzura",
      storefront: "eu_en",
      origin: "https://www.aquazzura.com",
      shoesCategoryId: "3",
      shoesPath: "/eu_en/shoes",
      shoesUrl: "https://www.aquazzura.com/eu_en/shoes",
      listingPath: "/magento/eu_en/filters",
      mediaRoot: "https://media.aquazzura.com/media/catalog/product",
    },
    collectedAt: "2026-12-15T08:00:00.000Z",
    status,
    blocker: status === "FULL" ? null : "INJECTED",
    sourceReportedTotal: products.length,
    sourceReportedTotalAtEnd: products.length,
    pagesVisited: 1,
    paginationExhausted: status === "FULL",
    hitPageCap: false,
    listedCount: products.length,
    accepted: status === "FULL" ? products : [],
    excluded: [],
    errors: status === "FULL" ? [] : ["INJECTED_BLOCK"],
    families: 1,
    newProducts: 0,
    listedInNewArrivalsShoes: products.length,
    categoryCounts: { PUMP: products.length },
  };
}

async function fixtureRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "aquazzura-delivery-"));
  const dir = join(root, "data/multibrand/model-families");
  await mkdir(join(dir, "brands"), { recursive: true });
  await mkdir(join(dir, "marketplaces"), { recursive: true });
  const other = JSON.stringify([{ modelFamilyId: "other--shoe", brand: "OTHER", variants: [{ images: ["https://other.example/keep.jpg"] }] }]);
  const market = JSON.stringify([{ modelFamilyId: "market--shoe", brand: "MARKET" }]);
  const previous = JSON.stringify([{
    modelFamilyId: "aquazzura--sgrhigp0",
    brand: "AQUAZZURA",
    variants: [{ url: "https://www.aquazzura.com/eu_en/previous", images: ["https://media.aquazzura.com/previous.jpg"] }],
    representativeImages: ["https://media.aquazzura.com/previous.jpg"],
  }]);
  await writeFile(join(dir, "brands/other.json"), other);
  await writeFile(join(dir, "marketplaces/farfetch.json"), market);
  await writeFile(join(dir, "brands/aquazzura.json"), previous);
  const shards = [
    { file: "brands/other.json", familyCount: 1, bytes: Buffer.byteLength(other) },
    { file: "brands/aquazzura.json", familyCount: 1, bytes: Buffer.byteLength(previous) },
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

describe("AQUAZZURA last-good delivery", () => {
  it("requires every named gate instead of any truthy report bag", () => {
    const gates = evaluateAquazzuraGates({
      catalog: catalog("FULL", [colorway("SGRHIGP0-EYS-LLO")]),
      departments,
    });
    expect(gates).toEqual({
      full: true,
      reconciliation: true,
      paginationExhausted: true,
      ownGallery100: true,
      zeroLeakage: true,
      baselineNewZero: true,
      identityAndSizeSkus: true,
    });
    expect(aquazzuraDeliveryAllowed(gates)).toBe(true);
    expect(aquazzuraDeliveryAllowed({ ...gates, baselineNewZero: false })).toBe(false);
    expect(aquazzuraDeliveryAllowed({ ...gates, zeroLeakage: false })).toBe(false);
  });

  it("publishes a FULL refresh without marking new-arrivals membership as NEW", async () => {
    const root = await fixtureRoot();
    const otherBefore = await readFile(join(root, "data/multibrand/model-families/brands/other.json"), "utf8");
    const marketBefore = await readFile(join(root, "data/multibrand/model-families/marketplaces/farfetch.json"), "utf8");
    const result = await applyAquazzuraDelivery({
      root,
      catalog: catalog("FULL", [colorway("SGRHIGP0-EYS-LLO"), colorway("SGRHIGP0-EYS-WND")]),
      departments,
    });
    expect(result.published).toBe(true);
    expect(result.retainedPrevious).toBe(false);
    expect(result.verifiedNew).toBe(0);
    expect(result.familyCount).toBe(1);
    expect(result.colorwayCount).toBe(2);
    const shard = JSON.parse(await readFile(join(root, "data/multibrand/model-families/brands/aquazzura.json"), "utf8"));
    expect(shard).toHaveLength(1);
    expect(shard[0].variantCount).toBe(2);
    expect(shard[0].sourceSightings[0].newness.status).toBe("NOT_VERIFIED");
    expect(shard[0].variants.map((variant: { images: string[] }) => variant.images[0])).toEqual([
      "https://media.aquazzura.com/media/catalog/product/S/G/SGRHIGP0-EYS-LLO_01.jpg",
      "https://media.aquazzura.com/media/catalog/product/S/G/SGRHIGP0-EYS-WND_01.jpg",
    ]);
    expect(await readFile(join(root, "data/multibrand/model-families/brands/other.json"), "utf8")).toBe(otherBefore);
    expect(await readFile(join(root, "data/multibrand/model-families/marketplaces/farfetch.json"), "utf8")).toBe(marketBefore);
    const manifest = JSON.parse(await readFile(join(root, "data/multibrand/model-families/manifest.json"), "utf8"));
    expect(manifest.shards.map((shardInfo: { file: string }) => shardInfo.file)).toEqual([
      "brands/aquazzura.json",
      "brands/other.json",
      "marketplaces/farfetch.json",
    ]);
    expect(manifest.totalFamilies).toBe(1 + 1 + 1);
  });

  it("keeps every prior family and gallery when the refresh is partial or blocked", async () => {
    const root = await fixtureRoot();
    const shardBefore = await readFile(join(root, "data/multibrand/model-families/brands/aquazzura.json"), "utf8");
    const otherBefore = await readFile(join(root, "data/multibrand/model-families/brands/other.json"), "utf8");
    const marketBefore = await readFile(join(root, "data/multibrand/model-families/marketplaces/farfetch.json"), "utf8");
    const manifestBefore = await readFile(join(root, "data/multibrand/model-families/manifest.json"), "utf8");
    const blocked = catalog("BLOCKED", [colorway("SGRHIGP0-EYS-LLO")]);
    const partial = catalog("PARTIAL", [colorway("SGRHIGP0-EYS-LLO")]);
    for (const incoming of [blocked, partial]) {
      const result = await applyAquazzuraDelivery({ root, catalog: incoming, departments });
      expect(result.published).toBe(false);
      expect(result.retainedPrevious).toBe(true);
      expect(aquazzuraDeliveryAllowed(result.gates)).toBe(false);
    }
    expect(await readFile(join(root, "data/multibrand/model-families/brands/aquazzura.json"), "utf8")).toBe(shardBefore);
    expect(await readFile(join(root, "data/multibrand/model-families/brands/other.json"), "utf8")).toBe(otherBefore);
    expect(await readFile(join(root, "data/multibrand/model-families/marketplaces/farfetch.json"), "utf8")).toBe(marketBefore);
    expect(await readFile(join(root, "data/multibrand/model-families/manifest.json"), "utf8")).toBe(manifestBefore);
    const retained = JSON.parse(shardBefore);
    expect(retained[0].representativeImages).toEqual(["https://media.aquazzura.com/previous.jpg"]);
  });
});

describe("manual AQUAZZURA staging evidence", () => {
  const head = "5e84c36c6f0cc9262d5be5e9a867ad059de938cf";
  const main = "54b2e6959323d0a725930aba8441b9fdfa228e6c";

  function evidenceFor(products: AquazzuraColorway[], overrides: Record<string, unknown> = {}) {
    const staged = catalog("FULL", products);
    return {
      staged,
      report: {
        catalogDigest: aquazzuraCatalogDigest(staged),
        gitHead: head,
        mainSha: main,
        departments: AQUAZZURA_EXCLUDED_DEPARTMENTS.map((department) => ({
          id: department.id,
          acceptedOverlap: products.filter((product) => product.categoryIds.includes(department.id)).length,
          sourceTotal: 10,
        })),
        gates: {
          full: true,
          reconciliation: true,
          paginationExhausted: true,
          ownGallery100: true,
          zeroLeakage: true,
          baselineNewZero: true,
          identityAndSizeSkus: true,
          substituted: true,
        },
        ...overrides,
      },
    };
  }

  it("recomputes named gates and ignores a substituted boolean bag", () => {
    const { staged, report } = evidenceFor([colorway("SGRHIGP0-EYS-LLO")]);
    const evidence = assertAquazzuraStagingEvidence({
      catalog: staged,
      report,
      gitHead: head,
      mainSha: main,
    });
    expect(evidence.gates.baselineNewZero).toBe(true);
    expect(evidence.gates.ownGallery100).toBe(true);
    expect(evidence.gates.zeroLeakage).toBe(true);
  });

  it("rejects a catalog, commit, or main that does not match the staged evidence", () => {
    const { staged, report } = evidenceFor([colorway("SGRHIGP0-EYS-LLO")]);
    expect(() => assertAquazzuraStagingEvidence({
      catalog: staged,
      report: { ...report, catalogDigest: "0".repeat(64), gates: report.gates },
      gitHead: head,
      mainSha: main,
    })).toThrow("AQUAZZURA_CATALOG_DIGEST_MISMATCH");
    expect(() => assertAquazzuraStagingEvidence({
      catalog: staged,
      report,
      gitHead: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      mainSha: main,
    })).toThrow("AQUAZZURA_GIT_HEAD_MISMATCH");
    expect(() => assertAquazzuraStagingEvidence({
      catalog: staged,
      report,
      gitHead: head,
      mainSha: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    })).toThrow("AQUAZZURA_MAIN_SHA_MISMATCH");
    const leaked = colorway("SGRHIGP0-EYS-LLO");
    leaked.categoryIds = ["3", "14", "77"];
    const swapped = catalog("FULL", [leaked]);
    expect(() => assertAquazzuraStagingEvidence({
      catalog: swapped,
      report: { ...report, catalogDigest: aquazzuraCatalogDigest(swapped) },
      gitHead: head,
      mainSha: main,
    })).toThrow("AQUAZZURA_DEPARTMENT_EVIDENCE_MISMATCH:77");
  });
});
