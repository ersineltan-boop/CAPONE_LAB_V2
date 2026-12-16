import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { refreshLabucq } from "../../../scripts/refresh-labucq";
import { MODEL_FAMILY_DATASET_DIR_REPO, MODEL_FAMILY_SHARD_SCHEMA } from "../../modelFamily/dataset";
import type { ModelFamily } from "../../modelFamily/types";
import { collectLabucq, LABUCQ_ROOT, labucqIdentity, type LabucqProduct } from "../labucq";
import { evaluatePremiumCatalog } from "../premiumDelivery";

type Catalog = Awaited<ReturnType<typeof collectLabucq>>;
const origin = "https://labucq.com/products/";
const cdn = "https://cdn.shopify.com/s/files/1/0042/6596/7734/files/";
const checkout = { gitHead: "a".repeat(40), mainSha: "b".repeat(40) };

function shoe(article: string, stamp: string): LabucqProduct {
  const { title, color, category, handle, type, style } = labucqIdentity(article);
  const stem = (type === "FBC" ? style : type).split(" ")[0]!;
  const images = [1, 2].map(i => cdn + stem + "_" + article + "_" + i + ".jpg?v=1");
  const sourceSizes = Array.from({ length: 9 }, (_, i) => {
    const size = String(35 + i);
    return { size, displaySize: size, sku: article + "-" + size, selectable: i === 1 };
  });
  return {
    source: "labucq", brand: "LABUCQ", productName: title, color, category, productUrl: origin + handle,
    sourceModelCode: article.slice(0, -2), sourceArticleCode: article, sourceProductType: type, sourceProductTags: [],
    collectionPath: "/collections/shop-all-1", sourceCategoryPath: "/collections/shop-all-1", sourceCategoryUrl: LABUCQ_ROOT,
    sourceCategoryId: "shop-all-1", sourceCategoryName: "Shop All", sourceVerifiedAt: stamp, discoveredAt: stamp,
    imageUrl: images[0]!, images, material: null, heelType: null, heelHeight: null, toeShape: null, details: null,
    sourceSizes, variants: sourceSizes.map(s => ({ title: title + " " + s.size, color, sku: s.sku, imageUrl: images[0] })),
  };
}

function catalog(stamp = new Date().toISOString()): Catalog {
  const products = ["LB2602BL", "LB2602TN", "LB07201BR", "LB15205BN", "LB15207RD"].map(id => shoe(id, stamp));
  const excluded = [
    { title: "Leather Insole", productType: "Insole", reason: "insole", url: origin + "insole-1" },
    { title: "Everyday Belt Black", productType: "Everyday Belt", reason: "belt", url: origin + "blair-belt-black" },
    { title: "Combo Crew Camel", productType: "Crew", reason: "knitwear", url: origin + "combo-crew-camel" },
    { title: "Labucq Gift Card", productType: "GC", reason: "gift-card", url: origin + "labucq-gift-card-1" },
    { title: "Classic Sock Grey", productType: "Classic Sock", reason: "sock", url: origin + "classic-sock-grey" },
  ];
  return { slug: "labucq", brand: "LABUCQ", root: LABUCQ_ROOT, collectedAt: stamp, total: 10, endTotal: 10,
    products, excluded, errors: [], paginationExhausted: true };
}

describe("LABUCQ mixed collection evidence", () => {
  it("reconciles all five supported exclusions and validates current and legacy titles", () => {
    expect(() => evaluatePremiumCatalog(catalog())).not.toThrow();
  });

  const cases: [string, (c: Catalog, p: LabucqProduct) => void][] = [
    ["partial total", c => { c.excluded.pop(); }],
    ["no shoes", c => { c.products = []; c.total = c.endTotal = c.excluded.length; }],
    ["wrong exclusion", c => { c.excluded[0]!.reason = "belt"; }],
    ["missing evidence", c => { c.excluded[0]!.title = ""; }],
    ["new accessory type", c => { c.excluded[1]!.productType = "Unknown Belt"; }],
    ["forged exclusion URL", c => { c.excluded[2]!.url = origin + "combo-crew-rust"; }],
    ["duplicate exclusion", c => { c.excluded[0] = c.excluded[1]!; }],
    ["unsupported article", (_, p) => { p.sourceArticleCode = "LB2602XX"; }],
    ["changed model", (_, p) => { p.sourceModelCode = "LB2601"; }],
    ["different finish", (_, p) => { p.color = "Tan"; }],
    ["retitled SKU", (_, p) => { p.productName = "Arcata Chelsea Boot Violet"; }],
    ["unreviewed handle", (_, p) => { p.productUrl += "-outlet"; }],
    ["wrong silhouette", (_, p) => { p.category = "SANDAL"; }],
    ["wrong vendor type", (_, p) => { p.sourceProductType = "Sierra"; }],
    ["accessory", (_, p) => { p.sourceProductTags = ["belts"]; }],
    ["unknown collection", (_, p) => { p.sourceCategoryId = "shoes"; }],
    ["incomplete size run", (_, p) => { p.sourceSizes!.pop(); p.variants.pop(); }],
    ["changed SKU", (_, p) => { p.sourceSizes![0]!.sku = p.variants[0]!.sku = "LB2602BL-35M"; }],
    ["wrong display size", (_, p) => { p.sourceSizes![0]!.displaySize = "34"; }],
    ["foreign image", (_, p) => { p.images![1] = cdn + "Sierra_Black_1.jpg"; }],
    ["photo shared across finishes", (c, p) => { p.images![1] = c.products[1]!.images![1]!; }],
  ];
  it.each(cases)("blocks %s", (_, mutate) => {
    const c = catalog();
    mutate(c, c.products[0]!);
    expect(() => evaluatePremiumCatalog(c)).toThrow();
  });
});

describe("LABUCQ scoped refresh", () => {
  let root: string, dir: string, manifest: string, shard: string;
  const earlier = new Date(Date.now() - 60_000).toISOString();
  const input = (c: Catalog, ...args: string[]) => ({ root, args, revisions: () => checkout, collect: vi.fn(async () => c) });
  const read = async (): Promise<ModelFamily[]> => JSON.parse(await readFile(shard, "utf8"));

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "labucq-delivery-"));
    dir = join(root, MODEL_FAMILY_DATASET_DIR_REPO);
    manifest = join(dir, "manifest.json");
    shard = join(dir, "brands/labucq.json");
    await mkdir(join(dir, "brands"), { recursive: true });
    await mkdir(join(root, "data/registry"), { recursive: true });
    const shards = ["agl", "essen-the-label"].map(slug => ({ file: "brands/" + slug + ".json", familyCount: 0, bytes: 2 }));
    for (const s of shards) await writeFile(join(dir, s.file), "[]");
    await writeFile(manifest, JSON.stringify({ schema: MODEL_FAMILY_SHARD_SCHEMA, version: 1,
      generatedAt: earlier, totalFamilies: 0, shardCount: shards.length, shards }));
  });
  afterEach(async () => { await rm(root, { recursive: true, force: true }); });

  it("stages exclusions without publishing, then preserves both other brands and distinct FBC models", async () => {
    const c = catalog(earlier);
    const report = await refreshLabucq(input(c, "--stage-only", "stage"));
    expect(report).toMatchObject({ accepted: 5, excluded: 5, exclusionEvidence: c.excluded, models: 4, photos: 10, sizes: 45 });
    await expect(readFile(shard)).rejects.toMatchObject({ code: "ENOENT" });
    const args = input(catalog(), "--publish-staged", "stage");
    const summary = await refreshLabucq(args);
    expect(summary).toMatchObject({ familyCount: 4, colorwayCount: 5, verifiedNew: 0, published: true });
    expect(args.collect).not.toHaveBeenCalled();
    const families = await read();
    expect(families.map(f => f.canonicalName).sort()).toEqual(["Arcata Chelsea Boot", "Gambler Loafer", "Joan Boot", "Lucky Loafer"]);
    const arcata = families.find(f => f.modelFamilyId === "labucq--LB2602")!;
    expect(arcata.variants.map(v => v.styleCode).sort()).toEqual(["LB2602BL", "LB2602TN"]);
    expect(arcata.sourceCategoryRefs?.[0]?.categoryUrl).toBe(LABUCQ_ROOT);
    expect(JSON.parse(await readFile(join(root, "data/registry/labucq-staging-report.json"), "utf8"))).toEqual(summary);
    for (const brand of ["agl", "essen-the-label"]) expect(await readFile(join(dir, "brands", brand + ".json"), "utf8")).toBe("[]");
  });

  it("retains the old colour with unknown stock after it leaves the collection", async () => {
    await refreshLabucq(input(catalog(earlier)));
    const c = catalog();
    c.products.shift();
    c.total = c.endTotal = 9;
    await refreshLabucq(input(c));
    const family = (await read()).find(f => f.modelFamilyId === "labucq--LB2602")!;
    expect(family).toMatchObject({ variantCount: 2, modelFamilyFirstSeenAt: earlier });
    expect(family.variants.find(v => v.styleCode === "LB2602BL")!.sourceSizes!.every(s => s.selectable === null)).toBe(true);
  });

  it("leaves the last good archive alone when staged evidence changes", async () => {
    await refreshLabucq(input(catalog(earlier)));
    const c = catalog();
    await refreshLabucq(input(c, "--stage-only", "stage"));
    const before = await readFile(shard), metadata = await readFile(manifest);
    c.excluded.reverse();
    await writeFile(join(root, "stage/catalog.json"), JSON.stringify(c));
    await expect(refreshLabucq(input(c, "--publish-staged", "stage"))).rejects.toThrow("changed after staging");
    expect(await readFile(shard)).toEqual(before);
    expect(await readFile(manifest)).toEqual(metadata);
  });

  it("rejects an archive with an invalid same-length SKU before overwriting it", async () => {
    await refreshLabucq(input(catalog(earlier)));
    const rows = await read();
    rows[0]!.variants[0]!.sourceSizes![0]!.sku = rows[0]!.variants[0]!.styleCode + "-34";
    const broken = JSON.stringify(rows);
    await writeFile(shard, broken);
    await expect(refreshLabucq(input(catalog()))).rejects.toThrow("conflicting sizes");
    expect(await readFile(shard, "utf8")).toBe(broken);
  });
});
