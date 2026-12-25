import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { refreshChloe } from "../../../scripts/refresh-chloe";
import { MODEL_FAMILY_DATASET_DIR_REPO, MODEL_FAMILY_SHARD_SCHEMA } from "../../modelFamily/dataset";
import type { ModelFamily } from "../../modelFamily/types";
import { collectChloe, CHLOE_ROOT, type ChloeProduct } from "../chloe";
import { evaluatePremiumCatalog } from "../premiumDelivery";

vi.mock("node:fs/promises", async importOriginal => {
  const fs = await importOriginal<typeof import("node:fs/promises")>();
  return { ...fs, rename: vi.fn(fs.rename) };
});

type Catalog = Awaited<ReturnType<typeof collectChloe>>;
const path = "/en-us/c/shoes";
const model = "CH27S22V3J";
const checkout = { gitHead: "a".repeat(40), mainSha: "b".repeat(40) };

function product(color: "Black" | "Ivory", stamp: string): ChloeProduct {
  const code = color === "Ivory" ? "105" : "001";
  const article = model + code;
  const productName = "Penny ballerina";
  const images = ["SLR", "SLS"].map(view =>
    "https://www.chloe.com/dw/image/v2/BLMX_PRD/on/demandware.static/-/Sites-chloe-master/default/dw8508a28f/images/all-images/" + article + "/" + view + ".jpeg?sw=1440&sfrm=png&q=90");
  const sourceSizes = ["34", "34.5", "35"].map(size =>
    ({ size, displaySize: size, sku: size === "34.5" ? article + "345W" : null, selectable: null }));
  return {
    source: "chlo", brand: "CHLOÉ", productName, productUrl: "https://www.chloe.com/en-us/p/shoes/ballerinas/" + article + ".html",
    sourceArticleCode: article, sourceModelCode: model, sourceProductType: "Shoes > ballerinas",
    category: "BALLERINA", color, sourceProductTags: [], material: null, heelType: null, heelHeight: null, toeShape: null, details: null,
    collectionPath: path, collectionLabel: "Shoes", sourceCategoryPath: path, sourceCategoryUrl: CHLOE_ROOT,
    sourceCategoryId: "shoes", sourceCategoryName: "Shoes", sourceVerifiedAt: stamp, discoveredAt: stamp,
    imageUrl: images[0]!, images, sourceSizes,
    variants: sourceSizes.map(s => ({ title: productName + " " + s.size, color, sku: s.sku, imageUrl: images[0] })),
  };
}

function catalog(stamp = new Date().toISOString()): Catalog {
  return { slug: "chlo", brand: "CHLOÉ", root: CHLOE_ROOT, collectedAt: stamp, total: 2, endTotal: 2,
    products: [product("Ivory", stamp), product("Black", stamp)], excluded: [], errors: [], paginationExhausted: true };
}

describe("CHLOÉ product and size evidence", () => {
  it("accepts the same EU sizes on distinct official SKUs, while preserving explicitly observed size SKUs but no inventory", () => {
    expect(() => evaluatePremiumCatalog(catalog())).not.toThrow();
  });

  const cases: [string, (p: ChloeProduct, c: Catalog) => void][] = [
    ["partial listing", (_, c) => { c.paginationExhausted = false; }],
    ["wrong source", p => { p.source = "agl"; }],
    ["different market", p => { p.productUrl = p.productUrl.replace("/en-us/", "/en-ca/"); }],
    ["unapproved category root", p => { p.sourceCategoryId = "10071US"; }],
    ["incorrect label", p => { p.sourceProductType = "Mens > Shoes > Loafers"; }],
    ["SKU not in URL", p => { p.sourceArticleCode = p.sourceArticleCode.replace("105", "001"); }],
    ["wrong model", p => { p.sourceModelCode = "CH27S22V4J"; }],
    ["duplicate SKU", (_, c) => { c.products[1] = c.products[0]!; }],
    ["wrong silhouette", p => { p.category = "SANDAL"; }],
    ["artificial NEW", p => { p.hasNewBadge = true; }],
    ["wrong colour", p => { p.color = "Red"; }],
    ["inconsistent name within one model", p => {
      p.productName = "Other ballerina";
      p.variants.forEach((v, i) => { v.title = p.productName + " " + p.sourceSizes![i]!.size; });
    }],
    ["missing sizes", p => { p.sourceSizes = []; p.variants = []; }],
    ["duplicate size", p => { p.sourceSizes![1] = p.sourceSizes![0]!; p.variants[1] = p.variants[0]!; }],
    ["unverified size marker", p => { p.sourceSizes![0]!.size = p.sourceSizes![0]!.displaySize = "NC"; p.variants[0]!.title = p.productName + " NC"; }],
    ["invented size SKU", p => { p.sourceSizes![0]!.sku = p.variants[0]!.sku = p.sourceArticleCode + "-34"; }],
    ["stock claim", p => { p.sourceSizes![0]!.selectable = true; }],
    ["sold-out claim", p => { p.sourceSizes![0]!.selectable = false; }],
    ["inconsistent half size", p => { p.sourceSizes![1]!.displaySize = "34"; }],
    ["variant-only SKU", p => { p.variants[0]!.sku = p.sourceArticleCode; }],
    ["absent size variant", p => { p.variants.pop(); }],
    ["foreign gallery", (p, c) => { p.images![1] = c.products[1]!.images![1]!; }],
    ["duplicate gallery frame", p => { p.images![1] = p.images![0]!; }],
    ["variant uses another article's photo", (p, c) => { p.variants[0]!.imageUrl = c.products[1]!.imageUrl; }],
  ];
  it.each(cases)("rejects %s", (_, mutate) => {
    const c = catalog();
    mutate(c.products[0]!, c);
    expect(() => evaluatePremiumCatalog(c)).toThrow();
  });
});

describe("CHLOÉ staged refresh", () => {
  let root: string, dir: string, manifest: string, shard: string;
  const earlier = new Date(Date.now() - 60_000).toISOString();
  const input = (c: Catalog, ...args: string[]) => ({ root, args, revisions: () => checkout, collect: vi.fn(async () => c) });
  const read = async (): Promise<ModelFamily[]> => JSON.parse(await readFile(shard, "utf8"));

  beforeEach(async () => {
    vi.mocked(rename).mockReset();
    root = await mkdtemp(join(tmpdir(), "chlo-delivery-"));
    dir = join(root, MODEL_FAMILY_DATASET_DIR_REPO);
    manifest = join(dir, "manifest.json");
    shard = join(dir, "brands/chlo.json");
    await mkdir(join(dir, "brands"), { recursive: true });
    await mkdir(join(root, "data/registry"), { recursive: true });
    const shards = ["agl", "essen-the-label", "labucq"].map(slug => ({ file: "brands/" + slug + ".json", familyCount: 0, bytes: 2 }));
    for (const s of shards) await writeFile(join(dir, s.file), "[]");
    await writeFile(manifest, JSON.stringify({ schema: MODEL_FAMILY_SHARD_SCHEMA, version: 1,
      generatedAt: earlier, totalFamilies: 0, shardCount: shards.length, shards }));
  });
  afterEach(async () => { await rm(root, { recursive: true, force: true }); });

  it("publishes only the staged CHLOÉ data with article and observed size SKUs, not size-level inventory", async () => {
    const c = catalog(earlier);
    const report = await refreshChloe(input(c, "--stage-only", "stage"));
    expect(report).toMatchObject({ accepted: 2, models: 1, photos: 4, sizes: 6, articleSkus: 2, sizeSkus: 2, sizesWithStockData: 0 });
    await expect(readFile(shard)).rejects.toMatchObject({ code: "ENOENT" });
    const args = input(catalog(), "--publish-staged", "stage");
    const summary = await refreshChloe(args);
    expect(summary).toMatchObject({ familyCount: 1, colorwayCount: 2, verifiedNew: 0, published: true });
    expect(args.collect).not.toHaveBeenCalled();
    const [f] = await read();
    expect(f).toMatchObject({ modelFamilyId: "chlo--" + model, canonicalName: "Penny ballerina", category: "BALLERINA" });
    expect(f!.variants.map(v => v.sku).sort()).toEqual(c.products.map(p => p.sourceArticleCode).sort());
    for (const v of f!.variants) {
      expect(v.modelCode).toBe(model);
      expect(v.styleCode).toBe(v.sku);
      expect(v.sourceSizes![1]).toEqual({ size: "34.5", displaySize: "34.5", sku: v.sku + "345W", selectable: null });
      expect(v.soldOut).toBeUndefined();
    }
    expect(JSON.parse(await readFile(join(root, "data/registry/chlo-staging-report.json"), "utf8"))).toEqual(summary);
    for (const brand of ["agl", "essen-the-label", "labucq"]) expect(await readFile(join(dir, "brands", brand + ".json"), "utf8")).toBe("[]");
  });

  it("retains withdrawn articles and sizes without interpreting availability", async () => {
    await refreshChloe(input(catalog(earlier)));
    const c = catalog();
    c.products.shift();
    c.products[0]!.sourceSizes!.pop();
    c.products[0]!.variants.pop();
    c.total = c.endTotal = 1;
    await refreshChloe(input(c));
    const [family] = await read();
    expect(family).toMatchObject({ variantCount: 2, modelFamilyFirstSeenAt: earlier });
    expect(family!.variants.flatMap(v => v.sourceSizes!)).toHaveLength(6);
    expect(family!.variants.every(v => v.sourceSizes!.every(s => s.selectable === null))).toBe(true);
  });

  it("preserves the prior report and data on a changed checkout", async () => {
    await refreshChloe(input(catalog(earlier)));
    const before = await readFile(shard), metadata = await readFile(manifest);
    await refreshChloe(input(catalog(), "--stage-only", "stage"));
    const changed = { ...input(catalog(), "--publish-staged", "stage"), revisions: () => ({ ...checkout, mainSha: "d".repeat(40) }) };
    await expect(refreshChloe(changed)).rejects.toThrow("changed after staging");
    expect(await readFile(shard)).toEqual(before);
    expect(await readFile(manifest)).toEqual(metadata);
  });

  it.each(["catalog","report","head","missing-page"])("keeps the archive and report when %s changes", async kind => {
    await refreshChloe(input(catalog(earlier)));
    const last = join(root,"data/registry/chlo-staging-report.json");
    const state = () => Promise.all([shard,manifest,last].map(f => readFile(f,"utf8")));
    const before = await state();
    const c = catalog();
    await refreshChloe(input(c, "--stage-only", "stage"));
    const staged = input(c, "--publish-staged", "stage");
    if (kind === "head") {
      staged.revisions = () => ({ ...checkout, gitHead:"e".repeat(40) });
    } else if (kind === "report") {
      await writeFile(join(root,"stage/report.json"), "{}");
    } else {
      if (kind === "catalog") c.products[0]!.material = "changed after staging";
      if (kind === "missing-page") c.paginationExhausted = false;
      await writeFile(join(root,"stage/catalog.json"), JSON.stringify(c));
    }
    await expect(refreshChloe(staged)).rejects.toThrow();
    expect(await state()).toEqual(before);
  });

  it("retains a previously verified size SKU when a later picker explicitly omits it", async () => {
    await refreshChloe(input(catalog(earlier)));
    const c = catalog();
    c.products[0]!.sourceSizes![1]!.sku = c.products[0]!.variants[1]!.sku = null;
    await refreshChloe(input(c));
    const [f] = await read();
    expect(f!.variants.find(v => v.sku === c.products[0]!.sourceArticleCode)!.sourceSizes![1]).toMatchObject({
      sku: c.products[0]!.sourceArticleCode + "345W", selectable: null,
    });
  });

  it("rolls back both shard and manifest if a manifest replacement fails", async () => {
    await refreshChloe(input(catalog(earlier)));
    const before = await Promise.all([shard, manifest].map(p => readFile(p, "utf8")));
    const fs = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    vi.mocked(rename).mockImplementationOnce(fs.rename).mockRejectedValueOnce(new Error("rename failed"));
    await expect(refreshChloe(input(catalog()))).rejects.toThrow("rename failed");
    expect(await Promise.all([shard, manifest].map(p => readFile(p, "utf8")))).toEqual(before);
  });

  it("rejects a conflicting SKU in an existing archive", async () => {
    await refreshChloe(input(catalog(earlier)));
    const rows = await read();
    rows[0]!.variants[0]!.sku = rows[0]!.variants[1]!.sku!;
    const broken = JSON.stringify(rows);
    await writeFile(shard, broken);
    await expect(refreshChloe(input(catalog()))).rejects.toThrow("product SKU");
    expect(await readFile(shard, "utf8")).toBe(broken);
  });
});
