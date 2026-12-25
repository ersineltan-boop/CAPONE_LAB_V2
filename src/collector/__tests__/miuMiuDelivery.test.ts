import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { refreshMiuMiu } from "../../../scripts/refresh-miu-miu";
import { MODEL_FAMILY_DATASET_DIR_REPO, MODEL_FAMILY_SHARD_SCHEMA } from "../../modelFamily/dataset";
import type { ModelFamily } from "../../modelFamily/types";
import { collectMiuMiu, MIU_ROOT, type MiuMiuProduct } from "../miuMiu";
import { evaluatePremiumCatalog } from "../premiumDelivery";

type Catalog = Awaited<ReturnType<typeof collectMiuMiu>>;
const path = "/us/en/shoes/c/10207US";
const model = "5F851E_EFX_F_085";
const checkout = { gitHead: "a".repeat(40), mainSha: "b".repeat(40) };

function product(color: "Black" | "Ivory", stamp: string): MiuMiuProduct {
  const code = color === "Ivory" ? "F0304" : "F0002";
  const article = "5F851E_EFX_" + code + "_F_085";
  const productName = "Patent leather slingback pumps";
  const images = ["SLR", "SLS"].map(view =>
    "https://www.miumiu.com/content/dam/miumiubkg_products/5/5F8/5F851E/EFX" + code + "/" + article + "_" + view + ".jpg");
  const sourceSizes = ["34", "34.5", "35"].map(size =>
    ({ size, displaySize: size.replace(".", ","), sku: null, selectable: null }));
  return {
    source: "miu-miu", brand: "MIU MIU", productName, productUrl: "https://www.miumiu.com/us/en/p/patent-leather-slingback-pumps/" + article,
    sourceArticleCode: article, sourceModelCode: model, sourceProductType: "Shoes > Pumps",
    category: "SLINGBACK", color, sourceProductTags: [], material: null, heelType: null, heelHeight: null, toeShape: null, details: null,
    collectionPath: path, collectionLabel: "Shoes", sourceCategoryPath: path, sourceCategoryUrl: MIU_ROOT,
    sourceCategoryId: "10207US", sourceCategoryName: "Shoes", sourceVerifiedAt: stamp, discoveredAt: stamp,
    imageUrl: images[0]!, images, sourceSizes,
    variants: sourceSizes.map(s => ({ title: productName + " " + s.size, color, sku: null, imageUrl: images[0] })),
  };
}

function catalog(stamp = new Date().toISOString()): Catalog {
  return { slug: "miu-miu", brand: "MIU MIU", root: MIU_ROOT, collectedAt: stamp, total: 2, endTotal: 2,
    products: [product("Ivory", stamp), product("Black", stamp)], excluded: [], errors: [], paginationExhausted: true };
}

describe("MIU MIU product and size evidence", () => {
  it("accepts the same EU sizes on distinct official SKUs, with no inventory or size SKU data", () => {
    expect(() => evaluatePremiumCatalog(catalog())).not.toThrow();
  });

  const cases: [string, (p: MiuMiuProduct, c: Catalog) => void][] = [
    ["partial listing", (_, c) => { c.paginationExhausted = false; }],
    ["wrong source", p => { p.source = "agl"; }],
    ["different market", p => { p.productUrl = p.productUrl.replace("/us/", "/ca/"); }],
    ["unapproved category root", p => { p.sourceCategoryId = "10071US"; }],
    ["incorrect label", p => { p.sourceProductType = "Mens > Shoes > Loafers"; }],
    ["SKU not in URL", p => { p.sourceArticleCode = p.sourceArticleCode.replace("F0304", "F0002"); }],
    ["wrong model", p => { p.sourceModelCode = "5F851E_EFX_F_010"; }],
    ["duplicate SKU", (_, c) => { c.products[1] = c.products[0]!; }],
    ["wrong silhouette", p => { p.category = "SANDAL"; }],
    ["artificial NEW", p => { p.hasNewBadge = true; }],
    ["wrong colour", p => { p.color = "Red"; }],
    ["inconsistent name within one model", p => {
      p.productName = "Other slingback pumps - Ivory";
      p.variants.forEach((v, i) => { v.title = p.productName + " " + p.sourceSizes![i]!.size; });
    }],
    ["missing sizes", p => { p.sourceSizes = []; p.variants = []; }],
    ["duplicate size", p => { p.sourceSizes![1] = p.sourceSizes![0]!; p.variants[1] = p.variants[0]!; }],
    ["unverified NC marker", p => { p.sourceSizes![0]!.size = p.sourceSizes![0]!.displaySize = "NC"; p.variants[0]!.title = p.productName + " NC"; }],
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

describe("MIU MIU staged refresh", () => {
  let root: string, dir: string, manifest: string, shard: string;
  const earlier = new Date(Date.now() - 60_000).toISOString();
  const input = (c: Catalog, ...args: string[]) => ({ root, args, revisions: () => checkout, collect: vi.fn(async () => c) });
  const read = async (): Promise<ModelFamily[]> => JSON.parse(await readFile(shard, "utf8"));

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "miu-miu-delivery-"));
    dir = join(root, MODEL_FAMILY_DATASET_DIR_REPO);
    manifest = join(dir, "manifest.json");
    shard = join(dir, "brands/miu-miu.json");
    await mkdir(join(dir, "brands"), { recursive: true });
    await mkdir(join(root, "data/registry"), { recursive: true });
    const shards = ["agl", "essen-the-label", "labucq"].map(slug => ({ file: "brands/" + slug + ".json", familyCount: 0, bytes: 2 }));
    for (const s of shards) await writeFile(join(dir, s.file), "[]");
    await writeFile(manifest, JSON.stringify({ schema: MODEL_FAMILY_SHARD_SCHEMA, version: 1,
      generatedAt: earlier, totalFamilies: 0, shardCount: shards.length, shards }));
  });
  afterEach(async () => { await rm(root, { recursive: true, force: true }); });

  it("publishes only the staged MIU MIU data with article-level SKUs, not size-level inventory", async () => {
    const c = catalog(earlier);
    const report = await refreshMiuMiu(input(c, "--stage-only", "stage"));
    expect(report).toMatchObject({ accepted: 2, models: 1, photos: 4, sizes: 6, articleSkus: 2, sizeSkus: 0, sizesWithStockData: 0 });
    await expect(readFile(shard)).rejects.toMatchObject({ code: "ENOENT" });
    const args = input(catalog(), "--publish-staged", "stage");
    const summary = await refreshMiuMiu(args);
    expect(summary).toMatchObject({ familyCount: 1, colorwayCount: 2, verifiedNew: 0, published: true });
    expect(args.collect).not.toHaveBeenCalled();
    const [f] = await read();
    expect(f).toMatchObject({ modelFamilyId: "miu-miu--" + model, canonicalName: "Patent leather slingback pumps", category: "SLINGBACK" });
    expect(f!.variants.map(v => v.sku).sort()).toEqual(c.products.map(p => p.sourceArticleCode).sort());
    for (const v of f!.variants) {
      expect(v.modelCode).toBe(model);
      expect(v.styleCode).toBe(v.sku);
      expect(v.sourceSizes![1]).toEqual({ size: "34.5", displaySize: "34,5", sku: null, selectable: null });
      expect(v.soldOut).toBeUndefined();
    }
    expect(JSON.parse(await readFile(join(root, "data/registry/miu-miu-staging-report.json"), "utf8"))).toEqual(summary);
    for (const brand of ["agl", "essen-the-label", "labucq"]) expect(await readFile(join(dir, "brands", brand + ".json"), "utf8")).toBe("[]");
  });

  it("retains withdrawn articles and sizes without interpreting availability", async () => {
    await refreshMiuMiu(input(catalog(earlier)));
    const c = catalog();
    c.products.shift();
    c.products[0]!.sourceSizes!.pop();
    c.products[0]!.variants.pop();
    c.total = c.endTotal = 1;
    await refreshMiuMiu(input(c));
    const [family] = await read();
    expect(family).toMatchObject({ variantCount: 2, modelFamilyFirstSeenAt: earlier });
    expect(family!.variants.flatMap(v => v.sourceSizes!)).toHaveLength(6);
    expect(family!.variants.every(v => v.sourceSizes!.every(s => s.selectable === null && s.sku === null))).toBe(true);
  });

  it("preserves the prior report and data on a changed checkout", async () => {
    await refreshMiuMiu(input(catalog(earlier)));
    const before = await readFile(shard), metadata = await readFile(manifest);
    await refreshMiuMiu(input(catalog(), "--stage-only", "stage"));
    const changed = { ...input(catalog(), "--publish-staged", "stage"), revisions: () => ({ ...checkout, mainSha: "d".repeat(40) }) };
    await expect(refreshMiuMiu(changed)).rejects.toThrow("changed after staging");
    expect(await readFile(shard)).toEqual(before);
    expect(await readFile(manifest)).toEqual(metadata);
  });

  it.each(["catalog","report","head","missing-page"])("keeps the archive and report when %s changes", async kind => {
    await refreshMiuMiu(input(catalog(earlier)));
    const last = join(root,"data/registry/miu-miu-staging-report.json");
    const state = () => Promise.all([shard,manifest,last].map(f => readFile(f,"utf8")));
    const before = await state();
    const c = catalog();
    await refreshMiuMiu(input(c, "--stage-only", "stage"));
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
    await expect(refreshMiuMiu(staged)).rejects.toThrow();
    expect(await state()).toEqual(before);
  });

  it("rejects a conflicting SKU in an existing archive", async () => {
    await refreshMiuMiu(input(catalog(earlier)));
    const rows = await read();
    rows[0]!.variants[0]!.sku = rows[0]!.variants[1]!.sku!;
    const broken = JSON.stringify(rows);
    await writeFile(shard, broken);
    await expect(refreshMiuMiu(input(catalog()))).rejects.toThrow("product SKU");
    expect(await readFile(shard, "utf8")).toBe(broken);
  });
});
