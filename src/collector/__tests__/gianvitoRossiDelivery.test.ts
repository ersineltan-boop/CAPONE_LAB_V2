import { mkdtemp, readFile, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { FootwearCategory, PilotProduct } from "../types";
import {
  GIANVITO_ROSSI_UNCLASSIFIED_COLORWAYS,
  applyGianvitoRossiDelivery,
  assertGianvitoRossiStagingEvidence,
  evaluateGianvitoRossiGates,
  gianvitoRossiCatalogDigest,
  gianvitoRossiDeliveryAllowed,
  type GianvitoRossiCatalog,
} from "../gianvitoRossiDelivery";

const HEAD = "2fdd94afd92146251e249d3886c2436bf9d9a406";
const MAIN = "f23ad67bf69e51bfaa7cc738709cab0fb7f062ef";

const UNCLASSIFIED = [
  ["G32733.05CUO.XNCMOBO", "G32733.05CUO", "ZAIRA GLADIATOR", "BROWN - SUEDE"],
  ["G15450.85CUO.CLNCUOI", "G15450.85CUO", "PASHA", "BROWN - CALF"],
  ["G93094.95RIC.NAPBABY", "G93094.95RIC", "RUBAN", "PINK - LAMB"],
  ["G10222.45RIC.NAPPRAL", "G10222.45RIC", "RHEA", "PINK - NAPPA"],
  ["G25321.05GOM.NPSARGE", "G25321.05GOM", "VAULT", "SILVER - METALLIC NAPPA"],
  ["G25321.05GOM.NFCPRLP", "G25321.05GOM", "VAULT", "PINK - SUEDE"],
  ["G25321.05GOM.NXFBIAN", "G25321.05GOM", "VAULT", "WHITE - NAPPA"],
] as const;

function shoe(input: {
  id: string;
  model: string;
  name: string;
  color: string;
  category?: FootwearCategory;
  size?: string;
  badge?: boolean;
  imageId?: string;
}): PilotProduct {
  const id = input.id;
  const images = [1, 2, 3, 4].map((frame) =>
    `https://www.gianvitorossi.com/on/demandware.static/-/Sites-ggr-master-catalog/default/dw/images/large/${input.imageId ?? id}_${frame}.jpg`,
  );
  const size = input.size ?? "34";
  return {
    source: "gianvito-rossi",
    sourceVerifiedAt: "2026-12-15T12:00:00.000Z",
    sourceModelCode: input.model,
    sourceSizes: [
      { size, displaySize: size, sku: null, selectable: true },
      { size: "34.5", displaySize: "34.5", sku: null, selectable: true },
    ],
    sourceProductType: (input.category ?? "OTHER_FOOTWEAR").replaceAll("_", " "),
    sourceProductTags: ["Woman", "Shoes", "WOMAN_SHOES"],
    brand: "GIANVITO ROSSI",
    productName: input.name,
    productUrl: `https://www.gianvitorossi.com/mt_en/woman/shoes/flats/model/${id}.html`,
    imageUrl: images[0] ?? null,
    images,
    category: input.category ?? "OTHER_FOOTWEAR",
    color: input.color,
    material: "Suede",
    toeShape: null,
    heelType: null,
    heelHeight: "0.2 inches / 5 mm",
    details: null,
    discoveredAt: "2026-12-15T12:00:00.000Z",
    collectionPath: "/mt_en/woman/shoes/",
    collectionLabel: "Women's Shoes",
    sourceCategoryId: "WOMAN_SHOES",
    sourceCategoryName: "WOMAN_SHOES",
    sourceCategoryPath: "/mt_en/woman/shoes/flats/",
    sourceCategoryUrl: "https://www.gianvitorossi.com/mt_en/woman/shoes/",
    isNewArrivalsCollection: false,
    hasNewBadge: input.badge === true,
    variants: [],
  };
}

function fullCatalog(products: PilotProduct[], extras?: Partial<GianvitoRossiCatalog>): GianvitoRossiCatalog {
  return {
    collectedAt: "2026-12-15T12:00:00.000Z",
    categoryTotal: products.length + 1,
    products,
    exclusions: [{
      productId: "B00051.RIBBK.VP1CUNT",
      url: "https://www.gianvitorossi.com/mt_en/bags/sienna-22/B00051.RIBBK.VP1CUNT.html",
      reason: "Official bag outside women's shoes",
    }],
    unproven: [],
    errors: [],
    paginationExhausted: true,
    listingCompleted: true,
    hitCollectionCrawlCap: false,
    pagesTraversed: 4,
    sourceReportedProductCount: products.length,
    ...extras,
  };
}

function acceptedCatalog(): GianvitoRossiCatalog {
  const products = [
    ...UNCLASSIFIED.map(([id, model, name, color]) => shoe({ id, model, name, color })),
    shoe({
      id: "G00001.10RIC.NAPNERO",
      model: "G00001.10RIC",
      name: "NAOMI",
      color: "BLACK - NAPPA",
      category: "PUMP",
    }),
  ];
  return fullCatalog(products);
}

function evidenceFor(catalog: GianvitoRossiCatalog, overrides: Record<string, unknown> = {}) {
  return {
    catalogDigest: gianvitoRossiCatalogDigest(catalog),
    gitHead: HEAD,
    mainSha: MAIN,
    gates: { full: true, substituted: true },
    ...overrides,
  };
}

async function fixtureRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "gianvito-delivery-"));
  const dir = join(root, "data/multibrand/model-families");
  await mkdir(join(dir, "brands"), { recursive: true });
  await mkdir(join(dir, "marketplaces"), { recursive: true });
  const other = JSON.stringify([{ modelFamilyId: "other--shoe", brand: "OTHER", representativeImages: ["https://other.example/keep.jpg"] }]);
  const market = JSON.stringify([{ modelFamilyId: "market--shoe", brand: "MARKET", representativeImages: ["https://market.example/keep.jpg"] }]);
  const previous = JSON.stringify([{
    modelFamilyId: "gianvito-rossi--previous",
    brand: "GIANVITO ROSSI",
    variants: [{ url: "https://www.gianvitorossi.com/mt_en/woman/shoes/previous.html", images: ["https://www.gianvitorossi.com/previous.jpg"] }],
    representativeImages: ["https://www.gianvitorossi.com/previous.jpg"],
  }]);
  await writeFile(join(dir, "brands/other.json"), other);
  await writeFile(join(dir, "marketplaces/farfetch.json"), market);
  await writeFile(join(dir, "brands/gianvito-rossi.json"), previous);
  const shards = [
    { file: "brands/aquazzura.json", familyCount: 1, bytes: 2 },
    { file: "brands/gianvito-rossi.json", familyCount: 1, bytes: Buffer.byteLength(previous) },
    { file: "brands/other.json", familyCount: 1, bytes: Buffer.byteLength(other) },
    { file: "marketplaces/farfetch.json", familyCount: 1, bytes: Buffer.byteLength(market) },
  ];
  await writeFile(join(dir, "brands/aquazzura.json"), "{}");
  shards[0]!.bytes = Buffer.byteLength("{}");
  await writeFile(join(dir, "manifest.json"), `${JSON.stringify({
    schema: "capone.model-families.shards.v1",
    version: 1,
    generatedAt: "2026-12-01T00:00:00.000Z",
    totalFamilies: 4,
    shardCount: 4,
    shards,
  }, null, 2)}\n`);
  return root;
}

describe("Gianvito Rossi last-good delivery", () => {
  it("requires every named gate and keeps the seven ambiguous shoes unclassified", () => {
    const gates = evaluateGianvitoRossiGates(acceptedCatalog());
    expect(gates).toEqual({
      full: true,
      reconciliation: true,
      exclusionReconciliation: true,
      paginationExhausted: true,
      identity: true,
      ownGallery100: true,
      zeroLeakage: true,
      baselineNewZero: true,
      unclassifiedWomenShoes: true,
    });
    expect(gianvitoRossiDeliveryAllowed(gates)).toBe(true);
    expect(gianvitoRossiDeliveryAllowed({ ...gates, baselineNewZero: false })).toBe(false);
    expect(gianvitoRossiDeliveryAllowed({ ...gates, unclassifiedWomenShoes: false })).toBe(false);
    expect(GIANVITO_ROSSI_UNCLASSIFIED_COLORWAYS).toHaveLength(7);
    const highlight = acceptedCatalog();
    const moved = highlight.products[0]!;
    moved.productUrl = `https://www.gianvitorossi.com/mt_en/woman/collections/fashion-fw26/eden-boot/${GIANVITO_ROSSI_UNCLASSIFIED_COLORWAYS[0]}.html`;
    expect(evaluateGianvitoRossiGates(highlight).identity).toBe(true);
    moved.productUrl = `https://www.gianvitorossi.com/mt_en/bags/sienna/${GIANVITO_ROSSI_UNCLASSIFIED_COLORWAYS[0]}.html`;
    expect(evaluateGianvitoRossiGates(highlight).identity).toBe(false);
    moved.productUrl = `https://www.farfetch.com/uk/shopping/${GIANVITO_ROSSI_UNCLASSIFIED_COLORWAYS[0]}.html`;
    expect(evaluateGianvitoRossiGates(highlight).identity).toBe(false);
  });

  it("publishes a FULL refresh and leaves every other shard byte-identical", async () => {
    const root = await fixtureRoot();
    const catalog = acceptedCatalog();
    const otherBefore = await readFile(join(root, "data/multibrand/model-families/brands/other.json"));
    const marketBefore = await readFile(join(root, "data/multibrand/model-families/marketplaces/farfetch.json"));
    const aquazzuraBefore = await readFile(join(root, "data/multibrand/model-families/brands/aquazzura.json"));
    const result = await applyGianvitoRossiDelivery({
      root,
      catalog,
      evidence: evidenceFor(catalog),
      gitHead: HEAD,
      mainSha: MAIN,
    });
    expect(result.published).toBe(true);
    expect(result.retainedPrevious).toBe(false);
    expect(result.evidenceBound).toBe(true);
    expect(result.verifiedNew).toBe(0);
    expect(result.colorwayCount).toBe(8);
    expect(result.familyCount).toBe(6);
    const shard = JSON.parse(await readFile(join(root, "data/multibrand/model-families/brands/gianvito-rossi.json"), "utf8"));
    const unclassified = shard.filter((family: { category: string }) => family.category === "OTHER_FOOTWEAR");
    expect(unclassified).toHaveLength(5);
    expect(unclassified.every((family: { primaryCategory: string }) => family.primaryCategory === "UNCLASSIFIED")).toBe(true);
    expect(shard.find((family: { canonicalName: string }) => family.canonicalName === "VAULT").variantCount).toBe(3);
    expect(shard.every((family: { sourceSightings: Array<{ newness: { status: string } }> }) =>
      family.sourceSightings[0]?.newness.status === "NOT_VERIFIED",
    )).toBe(true);
    expect(await readFile(join(root, "data/multibrand/model-families/brands/other.json"))).toEqual(otherBefore);
    expect(await readFile(join(root, "data/multibrand/model-families/marketplaces/farfetch.json"))).toEqual(marketBefore);
    expect(await readFile(join(root, "data/multibrand/model-families/brands/aquazzura.json"))).toEqual(aquazzuraBefore);
    const manifest = JSON.parse(await readFile(join(root, "data/multibrand/model-families/manifest.json"), "utf8"));
    expect(manifest.shards.map((shardInfo: { file: string }) => shardInfo.file)).toEqual([
      "brands/aquazzura.json",
      "brands/gianvito-rossi.json",
      "brands/other.json",
      "marketplaces/farfetch.json",
    ]);
  });

  it("keeps every prior family and gallery when the run is partial, blocked, denied, or mismatched", async () => {
    const root = await fixtureRoot();
    const shardBefore = await readFile(join(root, "data/multibrand/model-families/brands/gianvito-rossi.json"), "utf8");
    const manifestBefore = await readFile(join(root, "data/multibrand/model-families/manifest.json"), "utf8");
    const otherBefore = await readFile(join(root, "data/multibrand/model-families/brands/other.json"), "utf8");
    const base = acceptedCatalog();
    const cases = [
      fullCatalog([], { errors: ["GIANVITO_ROSSI_PAGE_EMPTY:24"], categoryTotal: 391, paginationExhausted: false, listingCompleted: false, sourceReportedProductCount: null }),
      fullCatalog([], { errors: ["GIANVITO_ROSSI_ACCESS_DENIED:403"], categoryTotal: null, paginationExhausted: false, listingCompleted: false, sourceReportedProductCount: null }),
      fullCatalog(base.products.map((product) => ({ ...product, images: ["https://cdn.example/foreign.jpg"] }))),
      fullCatalog(base.products.map((product) => product.productUrl.endsWith("G10222.45RIC.NAPPRAL.html")
        ? { ...product, hasNewBadge: true }
        : product)),
      fullCatalog(base.products.map((product) => product.sourceModelCode === "G00001.10RIC"
        ? { ...product, sourceSizes: [{ size: "85", displaySize: "85", sku: null, selectable: true }] }
        : product)),
    ];
    for (const catalog of cases) {
      const result = await applyGianvitoRossiDelivery({
        root,
        catalog,
        evidence: evidenceFor(catalog),
        gitHead: HEAD,
        mainSha: MAIN,
      });
      expect(result.published).toBe(false);
      expect(result.retainedPrevious).toBe(true);
      expect(gianvitoRossiDeliveryAllowed(result.gates)).toBe(false);
    }
    expect(await readFile(join(root, "data/multibrand/model-families/brands/gianvito-rossi.json"), "utf8")).toBe(shardBefore);
    expect(await readFile(join(root, "data/multibrand/model-families/manifest.json"), "utf8")).toBe(manifestBefore);
    expect(await readFile(join(root, "data/multibrand/model-families/brands/other.json"), "utf8")).toBe(otherBefore);
    expect(JSON.parse(shardBefore)[0].representativeImages).toEqual(["https://www.gianvitorossi.com/previous.jpg"]);
  });

  it("does not write when the digest, HEAD, or main does not match", async () => {
    const root = await fixtureRoot();
    const catalog = acceptedCatalog();
    const shardBefore = await readFile(join(root, "data/multibrand/model-families/brands/gianvito-rossi.json"), "utf8");
    const mismatched = [
      evidenceFor(catalog, { catalogDigest: "0".repeat(64) }),
      evidenceFor(catalog, { gitHead: "a".repeat(40) }),
      evidenceFor(catalog, { mainSha: "b".repeat(40) }),
    ];
    for (const evidence of mismatched) {
      const result = await applyGianvitoRossiDelivery({
        root,
        catalog,
        evidence,
        gitHead: HEAD,
        mainSha: MAIN,
      });
      expect(result.published).toBe(false);
      expect(result.evidenceBound).toBe(false);
      expect(result.blockedReason).toBe("evidence");
      expect(result.retainedPrevious).toBe(true);
    }
    expect(await readFile(join(root, "data/multibrand/model-families/brands/gianvito-rossi.json"), "utf8")).toBe(shardBefore);
  });
});

describe("manual Gianvito Rossi staging evidence", () => {
  it("recomputes named gates and ignores a substituted boolean bag", () => {
    const catalog = acceptedCatalog();
    const gates = assertGianvitoRossiStagingEvidence({
      catalog,
      report: evidenceFor(catalog),
      gitHead: HEAD,
      mainSha: MAIN,
    });
    expect(gates.baselineNewZero).toBe(true);
    expect(gates.unclassifiedWomenShoes).toBe(true);
    expect(gates.ownGallery100).toBe(true);
  });

  it("rejects a catalog, commit, or main that does not match the staged evidence", () => {
    const catalog = acceptedCatalog();
    const report = evidenceFor(catalog);
    expect(() => assertGianvitoRossiStagingEvidence({
      catalog,
      report: { ...report, catalogDigest: "0".repeat(64) },
      gitHead: HEAD,
      mainSha: MAIN,
    })).toThrow("GIANVITO_ROSSI_CATALOG_DIGEST_MISMATCH");
    expect(() => assertGianvitoRossiStagingEvidence({
      catalog,
      report,
      gitHead: "a".repeat(40),
      mainSha: MAIN,
    })).toThrow("GIANVITO_ROSSI_GIT_HEAD_MISMATCH");
    expect(() => assertGianvitoRossiStagingEvidence({
      catalog,
      report,
      gitHead: HEAD,
      mainSha: "b".repeat(40),
    })).toThrow("GIANVITO_ROSSI_MAIN_SHA_MISMATCH");
  });
});
