import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { refreshAgl } from "../../../scripts/refresh-agl";
import { MODEL_FAMILY_DATASET_DIR_REPO, MODEL_FAMILY_SHARD_SCHEMA } from "../../modelFamily/dataset";
import type { ModelFamily } from "../../modelFamily/types";
import { AGL_ROOT, type AglCatalog, type AglProduct } from "../agl";
import { evaluatePremiumCatalog } from "../premiumDelivery";
import type { FootwearCategory } from "../types";

const boot = "D751503PGKI012C650", ankle = "D751503PGKI0121013";
const cdn = "https://cdn.shopify.com/s/files/1/1009/9140/2371/files/";
const checkout = { gitHead: "a".repeat(40), mainSha: "b".repeat(40) };

function shoe(article: string, kind: FootwearCategory, date: string, name = "Milagros"): AglProduct {
  const handle = (kind === "OTHER_FOOTWEAR" ? "shoe" : kind.toLowerCase().replace("_", "-")) +
    "-" + name.toLowerCase().replaceAll(" ", "-") + "-" + article.toLowerCase();
  const color = "Black", productName = name + " - " + color;
  const images = ["01", "02"].map(n => cdn + article + "_" + n + ".jpg?v=1");
  const sourceSizes = ["35", "35.5"].map(size => ({
    size, displaySize: size, sku: article + "-" + size.replace(".5", "M"), selectable: size === "35",
  }));
  return {
    source: "agl", brand: "AGL", productName, productUrl: "https://www.agl.com/products/" + handle,
    sourceModelCode: article.slice(0, 9), sourceArticleCode: article, sourceProductTags: ["EU"],
    collectionPath: "/collections/shoes", sourceCategoryPath: "/collections/shoes", sourceCategoryUrl: AGL_ROOT,
    color, category: kind, material: null, heelType: null, toeShape: null, details: null, heelHeight: null,
    sourceVerifiedAt: date, discoveredAt: date, images, imageUrl: images[0]!, sourceSizes,
    variants: sourceSizes.map(s => ({ title: productName + " " + s.size, sku: s.sku, color, imageUrl: images[0] })),
  };
}

function catalog(date = new Date().toISOString()): AglCatalog {
  return {
    slug: "agl", brand: "AGL", root: AGL_ROOT, collectedAt: date, total: 2, endTotal: 2, paginationExhausted: true,
    errors: [], excluded: [], detailLabelsVerified: true, products: [shoe(boot, "BOOT", date), shoe(ankle, "ANKLE_BOOT", date)],
  };
}

describe("AGL detail and article checks", () => {
  it("permits two complete articles bearing the same visible colour", () => {
    expect(() => evaluatePremiumCatalog(catalog())).not.toThrow();
  });

  const invalid: [string, (p: AglProduct, c: AglCatalog) => void][] = [
    ["listing without product details", (_, c) => { c.detailLabelsVerified = false; }],
    ["wrong market", p => { p.sourceProductTags = ["US"]; }],
    ["code instead of colour", p => { p.color = p.sourceArticleCode; }],
    ["placeholder colour", (p, c) => {
      c.products[0] = { ...p, color: "Unknown", productName: "Milagros - Unknown",
        variants: p.variants.map(v => ({ ...v, color: "Unknown", title: v.title.replace("Black", "Unknown") })) };
    }],
    ["lowercase article", p => { p.sourceArticleCode = boot.toLowerCase(); }],
    ["short article", p => { p.sourceArticleCode = boot.slice(0, -1); }],
    ["different article in URL", p => { p.productUrl = p.productUrl.replace(boot.toLowerCase(), ankle.toLowerCase()); }],
    ["lowercase model", p => { p.sourceModelCode = p.sourceModelCode.toLowerCase(); }],
    ["unrelated name on the same model", (_, c) => { c.products[1] = shoe(ankle, "ANKLE_BOOT", c.collectedAt, "Other"); }],
    ["incompatible silhouettes", (_, c) => { c.products[1] = shoe(ankle, "PUMP", c.collectedAt); }],
    ["wrong source category", p => { p.category = "PUMP"; }],
    ["foreign size", p => { p.sourceSizes![1]!.sku = p.variants[1]!.sku = boot + "-35.5"; }],
    ["foreign gallery", p => { p.images![1] = cdn + ankle + "_other.jpg"; }],
    ["ambiguous shortened image", p => { p.images![1] = cdn + boot.slice(0, 9) + "_01.jpg"; }],
    ["duplicate article", p => { p.sourceArticleCode = ankle; }],
  ];
  it.each(invalid)("blocks %s", (_, mutate) => {
    const c = catalog();
    mutate(c.products[0]!, c);
    expect(() => evaluatePremiumCatalog(c)).toThrow();
  });
});

describe("AGL staging, publication and archive", () => {
  let root: string, dir: string, shard: string, manifest: string, report: string;
  const initial = new Date(Date.now() - 60_000).toISOString();
  const inputs = (sample = catalog(initial), ...args: string[]) =>
    ({ root, args, collect: vi.fn(async () => sample), revisions: () => checkout });
  const read = async (): Promise<ModelFamily[]> => JSON.parse(await readFile(shard, "utf8"));

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "agl-delivery-"));
    dir = join(root, MODEL_FAMILY_DATASET_DIR_REPO);
    shard = join(dir, "brands/agl.json");
    manifest = join(dir, "manifest.json");
    report = join(root, "data/registry/agl-staging-report.json");
    await mkdir(join(dir, "brands"), { recursive: true });
    await mkdir(join(root, "data/registry"), { recursive: true });
    await writeFile(join(dir, "brands/essen-the-label.json"), "[]");
    await writeFile(manifest, JSON.stringify({
      schema: MODEL_FAMILY_SHARD_SCHEMA, version: 1, generatedAt: initial, totalFamilies: 0, shardCount: 1,
      shards: [{ file: "brands/essen-the-label.json", familyCount: 0, bytes: 2 }],
    }));
  });
  afterEach(async () => { await rm(root, { recursive: true, force: true }); });

  it("stages without replacing anything and publishes the exact staged catalog without fetching", async () => {
    const before = await readFile(manifest);
    const staged = await refreshAgl(inputs(catalog(initial), "--stage-only", "stage"));
    expect(staged).toMatchObject({ accepted: 2, detailLabelsVerified: true, sizes: 4, photos: 4, galleries: 2, models: 1 });
    expect(await readFile(manifest)).toEqual(before);
    expect(await readdir(join(dir, "brands"))).toEqual(["essen-the-label.json"]);
    const publish = inputs(catalog(), "--publish-staged", "stage");
    const result = await refreshAgl(publish);
    expect(result).toMatchObject({ familyCount: 1, colorwayCount: 2, verifiedNew: 0, published: true });
    expect(publish.collect).not.toHaveBeenCalled();
    expect(JSON.parse(await readFile(report, "utf8"))).toEqual(result);
    const [family] = await read();
    expect(family).toMatchObject({ category: "ANKLE_BOOT", primaryCategory: "BOOT", canonicalName: "Milagros" });
    expect(family!.variants.map(v => v.styleCode).sort()).toEqual([boot, ankle].sort());
    expect(family!.variants.every(v => v.modelCode === "D751503PG" && v.color === "Black")).toBe(true);
    expect(await readFile(join(dir, "brands/essen-the-label.json"), "utf8")).toBe("[]");
  });

  it("uses SNEAKER when a product handle within the same model also says shoe", async () => {
    const sample = catalog(initial);
    sample.products = [shoe("D948003PGBOBOO0445", "OTHER_FOOTWEAR", initial, "Chewy Cool"),
      shoe("D948003PGKA239G300", "SNEAKER", initial, "Chewy Cool")];
    await refreshAgl(inputs(sample));
    expect((await read())[0]).toMatchObject({ category: "SNEAKER", primaryCategory: "SNEAKER" });
  });

  it("keeps both repeated labels, archived sizes and the specific category after the second article leaves", async () => {
    await refreshAgl(inputs());
    const next = catalog();
    next.products.pop();
    next.products[0]!.sourceSizes!.pop();
    next.products[0]!.variants.pop();
    next.total = next.endTotal = 1;
    await refreshAgl(inputs(next));
    const family = (await read())[0]!;
    expect(family).toMatchObject({ category: "ANKLE_BOOT", variantCount: 2, modelFamilyFirstSeenAt: initial });
    expect(family.variants.find(v => v.styleCode === ankle)!.sourceSizes!.every(s => s.selectable === null)).toBe(true);
    expect(family.variants.find(v => v.styleCode === boot)!.sourceSizes![1]!.selectable).toBeNull();
  });

  it.each(["article", "SKU", "gallery"] as const)("rejects mismatched archived %s before any replacement", async field => {
    await refreshAgl(inputs());
    const archive = await read(), row = archive[0]!.variants[0]!;
    const wrong = row.styleCode === boot ? ankle : boot;
    if (field === "article") row.styleCode = wrong;
    if (field === "SKU") row.sourceSizes![0]!.sku = wrong + "-35";
    if (field === "gallery") row.images[0] = row.images[0]!.replace(row.styleCode!, wrong);
    const bad = JSON.stringify(archive);
    expect(Buffer.byteLength(bad)).toBe((await readFile(shard)).length);
    await writeFile(shard, bad);
    await expect(refreshAgl(inputs(catalog()))).rejects.toThrow("AGL delivery blocked");
    expect(await readFile(shard, "utf8")).toBe(bad);
  });

  it("aborts on stale evidence or a changed checkout", async () => {
    const old = catalog(new Date(Date.now() - 3_700_000).toISOString());
    await expect(refreshAgl(inputs(old))).rejects.toThrow("Stale collection");
    const revisions = vi.fn().mockReturnValueOnce(checkout).mockReturnValue({ ...checkout, mainSha: "c".repeat(40) });
    await expect(refreshAgl({ ...inputs(), revisions })).rejects.toThrow("Checkout changed");
    await expect(readFile(shard)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("rejects changed size availability after staging and keeps both the report and last-good shard", async () => {
    await refreshAgl(inputs());
    const before = await readFile(shard), saved = await readFile(report);
    const sample = catalog();
    await refreshAgl(inputs(sample, "--stage-only", "stage"));
    sample.products[0]!.sourceSizes![0]!.selectable = false;
    await writeFile(join(root, "stage/catalog.json"), JSON.stringify(sample));
    await expect(refreshAgl(inputs(sample, "--publish-staged", "stage"))).rejects.toThrow("changed after staging");
    expect(await readFile(shard)).toEqual(before);
    expect(await readFile(report)).toEqual(saved);
  });
});
