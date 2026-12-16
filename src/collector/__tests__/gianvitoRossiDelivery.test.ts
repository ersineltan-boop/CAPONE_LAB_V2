import { mkdtemp, readFile, writeFile, mkdir, rm } from "node:fs/promises";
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
    const sizes = shard.flatMap((family: { variants: Array<{ sourceSizes?: Array<{ size: string; sku: string | null; selectable: boolean | null }> }> }) =>
      family.variants.flatMap((variant) => variant.sourceSizes ?? []),
    );
    expect(sizes.map((size: { size: string }) => size.size)).toContain("34.5");
    expect(sizes.every((size: { sku: string | null }) => size.sku === null)).toBe(true);
    expect(sizes.every((size: { selectable: boolean | null }) => size.selectable === true)).toBe(true);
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

  it.each([true, false])("rolls back a failed manifest write (previous shard: %s)", async (hasPrevious) => {
    const root = await fixtureRoot();
    try {
      const dir = join(root, "data/multibrand/model-families");
      const shard = join(dir, "brands/gianvito-rossi.json");
      const manifest = join(dir, "manifest.json");
      if (!hasPrevious) {
        await rm(shard);
        const index = JSON.parse(await readFile(manifest, "utf8"));
        index.shards = index.shards.filter((entry: { file: string }) => entry.file !== "brands/gianvito-rossi.json");
        index.shardCount--;
        index.totalFamilies--;
        await writeFile(manifest, JSON.stringify(index));
      }
      const before = await readFile(manifest);
      const previous = hasPrevious ? await readFile(shard) : null;
      const other = await readFile(join(dir, "brands/other.json"));
      // Make only the manifest's temporary file unwritable, after the shard rename.
      await mkdir(manifest + "." + process.pid + ".tmp");
      const catalog = acceptedCatalog();
      await expect(applyGianvitoRossiDelivery({
        root, catalog, evidence: evidenceFor(catalog), gitHead: HEAD, mainSha: MAIN,
      })).rejects.toMatchObject({ code: "EISDIR" });
      expect(await readFile(manifest)).toEqual(before);
      if (hasPrevious) expect(await readFile(shard)).toEqual(previous);
      else await expect(readFile(shard)).rejects.toMatchObject({ code: "ENOENT" });
      expect(await readFile(join(dir, "brands/other.json"))).toEqual(other);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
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

describe("Gianvito Rossi catalog change and substituted evidence", () => {
  function withoutColorway(catalog: GianvitoRossiCatalog, productId: string): GianvitoRossiCatalog {
    const products = catalog.products.filter((product) => !product.productUrl.includes(productId));
    return {
      ...catalog,
      products,
      categoryTotal: products.length + catalog.exclusions.length + catalog.unproven.length,
      sourceReportedProductCount: products.length,
    };
  }

  it("publishes a FULL catalog after a historic unclassified colorway leaves the official grid", async () => {
    const root = await fixtureRoot();
    const previous = await readFile(join(root, "data/multibrand/model-families/brands/gianvito-rossi.json"), "utf8");
    const otherBefore = await readFile(join(root, "data/multibrand/model-families/brands/other.json"));
    const catalog = withoutColorway(acceptedCatalog(), "G10222.45RIC.NAPPRAL");
    const result = await applyGianvitoRossiDelivery({
      root,
      catalog,
      evidence: evidenceFor(catalog),
      gitHead: HEAD,
      mainSha: MAIN,
    });
    expect(result.gates.unclassifiedWomenShoes).toBe(true);
    expect(result.published).toBe(true);
    expect(result.colorwayCount).toBe(7);
    const shard = JSON.parse(await readFile(join(root, "data/multibrand/model-families/brands/gianvito-rossi.json"), "utf8"));
    const urls = shard.flatMap((family: { variants: Array<{ url: string }> }) => family.variants.map((variant) => variant.url));
    expect(urls.some((url: string) => url.includes("G10222.45RIC.NAPPRAL"))).toBe(false);
    expect(urls.some((url: string) => url.includes("G32733.05CUO.XNCMOBO"))).toBe(true);
    expect(shard.find((family: { canonicalName: string }) => family.canonicalName === "ZAIRA GLADIATOR").primaryCategory).toBe("UNCLASSIFIED");
    expect(await readFile(join(root, "data/multibrand/model-families/brands/other.json"))).toEqual(otherBefore);
    expect(previous).toContain("previous.jpg");
  });

  it("keeps the prior gallery when a still-listed ambiguous shoe is narrowed", async () => {
    const root = await fixtureRoot();
    const shardBefore = await readFile(join(root, "data/multibrand/model-families/brands/gianvito-rossi.json"), "utf8");
    const catalog = acceptedCatalog();
    const rhea = catalog.products.find((product) => product.productUrl.includes("G10222.45RIC.NAPPRAL"))!;
    rhea.category = "PUMP";
    const result = await applyGianvitoRossiDelivery({
      root,
      catalog,
      evidence: { ...evidenceFor(catalog), gates: { unclassifiedWomenShoes: true, full: true, substituted: true } },
      gitHead: HEAD,
      mainSha: MAIN,
    });
    expect(result.published).toBe(false);
    expect(result.gates.unclassifiedWomenShoes).toBe(false);
    expect(result.retainedPrevious).toBe(true);
    expect(await readFile(join(root, "data/multibrand/model-families/brands/gianvito-rossi.json"), "utf8")).toBe(shardBefore);
  });

  it("changes the digest when size stock or the reported total is substituted", async () => {
    const root = await fixtureRoot();
    const shardBefore = await readFile(join(root, "data/multibrand/model-families/brands/gianvito-rossi.json"), "utf8");
    const catalog = acceptedCatalog();
    const stocked = structuredClone(catalog);
    stocked.products[0]!.sourceSizes![0]!.selectable = false;
    stocked.products[0]!.sourceSizes![0]!.sku = "OFFICIAL-34";
    expect(gianvitoRossiCatalogDigest(stocked)).not.toBe(gianvitoRossiCatalogDigest(catalog));
    const totaled = { ...catalog, categoryTotal: (catalog.categoryTotal ?? 0) + 1 };
    expect(gianvitoRossiCatalogDigest(totaled)).not.toBe(gianvitoRossiCatalogDigest(catalog));
    const retained = await applyGianvitoRossiDelivery({
      root,
      catalog: stocked,
      evidence: evidenceFor(catalog),
      gitHead: HEAD,
      mainSha: MAIN,
    });
    expect(retained.published).toBe(false);
    expect(retained.evidenceBound).toBe(false);
    expect(retained.blockedReason).toBe("evidence");
    expect(await readFile(join(root, "data/multibrand/model-families/brands/gianvito-rossi.json"), "utf8")).toBe(shardBefore);

    const published = await applyGianvitoRossiDelivery({
      root,
      catalog: stocked,
      evidence: evidenceFor(stocked),
      gitHead: HEAD,
      mainSha: MAIN,
    });
    expect(published.published).toBe(true);
    const shard = JSON.parse(await readFile(join(root, "data/multibrand/model-families/brands/gianvito-rossi.json"), "utf8"));
    const stored = shard.flatMap((family: { variants: Array<{ sourceSizes?: Array<{ size: string; sku: string | null; selectable: boolean | null }> }> }) =>
      family.variants.flatMap((variant) => variant.sourceSizes ?? []),
    );
    expect(stored).toContainEqual({ size: "34", displaySize: "34", sku: "OFFICIAL-34", selectable: false });
    expect(stored.filter((size: { sku: string | null }) => size.sku === null).length).toBeGreaterThan(0);
    expect(stored.some((size: { sku: string | null }) => size.sku === "34-OFFICIAL" || size.sku === "34.5")).toBe(false);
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

  it("binds the collection time and source category references to the staged evidence", () => {
    const catalog = acceptedCatalog();
    const report = evidenceFor(catalog);
    for (const change of [
      (c: GianvitoRossiCatalog) => { c.collectedAt = "2026-12-16T00:00:00Z"; },
      (c: GianvitoRossiCatalog) => { c.products[0]!.sourceCategoryPath = "/changed/"; },
      (c: GianvitoRossiCatalog) => { c.products[0]!.sourceCategoryUrl = "https://example.com/changed/"; },
    ]) {
      const changed = structuredClone(catalog);
      change(changed);
      expect(() => assertGianvitoRossiStagingEvidence({
        catalog: changed, report, gitHead: HEAD, mainSha: MAIN,
      })).toThrow("GIANVITO_ROSSI_CATALOG_DIGEST_MISMATCH");
    }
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
