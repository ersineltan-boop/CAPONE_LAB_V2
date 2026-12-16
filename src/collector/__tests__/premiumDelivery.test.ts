import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MODEL_FAMILY_DATASET_DIR_REPO, MODEL_FAMILY_SHARD_SCHEMA } from "../../modelFamily/dataset";
import type { ModelFamily } from "../../modelFamily/types";
import { applyPremiumDelivery, evaluatePremiumCatalog, premiumDigest, type PremiumCatalog } from "../premiumDelivery";
import type { PilotProduct } from "../types";

vi.mock("node:fs/promises", async importOriginal => {
  const fs = await importOriginal<typeof import("node:fs/promises")>();
  return { ...fs, rename: vi.fn(fs.rename) };
});

const stamp = "2026-12-16T12:00:00.000Z", later = "2026-12-17T12:00:00.000Z";
const collection = "https://essenthelabel.com/collections/shoes";
const slug = "essen-the-label", brand = "ESSĒN", cdn = "https://cdn.shopify.com/s/files/1/0881/8988/files/";

function shoe(color: string, date: string): PilotProduct {
  const productName = "The Mary Jane - " + color;
  const images = ["profile", "back"].map(view => cdn + color + "_" + view + ".jpg?v=1");
  const sourceSizes = [
    { size: "35", displaySize: "35", sku: "MJ-" + color + "-35", selectable: true },
    { size: "39.5", displaySize: "39.5", sku: null, selectable: false },
  ];
  return {
    source: slug, brand, discoveredAt: date, sourceVerifiedAt: date, category: "MARY_JANE", sourceProductType: "Flats",
    collectionPath: "/collections/shoes", sourceCategoryUrl: collection, sourceModelCode: "the-mary-jane",
    productName, productUrl: "https://essenthelabel.com/products/the-mary-jane-" + color.toLowerCase(),
    color, images, imageUrl: images[0]!, material: "Leather", details: null, toeShape: null, heelType: null, heelHeight: null,
    sourceSizes, variants: sourceSizes.map(s => ({ sku: s.sku, title: productName + " " + s.size, color, imageUrl: images[0] })),
  };
}

function catalog(date = stamp, colors = ["Black", "Silver"]): PremiumCatalog {
  return { slug, brand, root: collection, collectedAt: date, total: colors.length, endTotal: colors.length,
    products: colors.map(color => shoe(color, date)), excluded: [], errors: [], paginationExhausted: true };
}

describe("official footwear catalog validation", () => {
  it("keeps half sizes, sold-out options and unassigned official SKUs", () => {
    expect(() => evaluatePremiumCatalog(catalog())).not.toThrow();
  });

  it.each([
    ["source", { slug: "other" }], ["path", { root: collection + "-and-bags" }], ["date", { collectedAt: "today" }],
    ["count", { total: 1 }], ["end count", { endTotal: 1 }], ["empty", { total: 0, endTotal: 0, products: [] }],
    ["partial", { paginationExhausted: false }], ["network", { errors: ["HTTP 429"] }],
    ["unaccounted", { excluded: [{ url: "other", reason: "unparsed" }] }],
  ] as const)("rejects %s", (_, update) => {
    expect(() => evaluatePremiumCatalog(Object.assign(catalog(), update))).toThrow();
  });

  const invalid: [string, (p: PilotProduct, other: PilotProduct) => void][] = [
    ["collection", p => { p.collectionPath = "/collections/all"; }],
    ["wrong vendor", p => { p.brand = "Other"; }],
    ["unverified product", p => { p.sourceVerifiedAt = later; }],
    ["product origin", p => { p.productUrl = "https://essenthelabel.com.example.org/products/black"; }],
    ["duplicate URL", (p, other) => { p.productUrl = other.productUrl; }],
    ["invalid category", p => { p.category = null; }],
    ["mixed silhouette", p => { p.category = "SANDAL"; }],
    ["accessory", p => { p.sourceProductType = "Handbag"; }],
    ["child", p => { p.sourceProductTags = ["kids"]; }],
    ["model collision", p => { p.sourceModelCode = "the-city-boot"; }],
    ["absent size", p => { p.sourceSizes = []; }],
    ["duplicate size", p => { p.sourceSizes![1]!.size = "35"; }],
    ["duplicate SKU", (p, other) => { p.sourceSizes![0]!.sku = p.variants[0]!.sku = other.sourceSizes![0]!.sku; }],
    ["mismatched size", p => { p.variants.pop(); }],
    ["wrong shop", p => { p.images![1] = p.images![1]!.replace("0881", "9999"); }],
    ["missing gallery", p => { p.images!.pop(); }],
    ["same image", p => { p.images![1] = p.images![0]!.replace("v=1", "v=2"); }],
    ["shared photo", (p, other) => { p.images![1] = other.images![0]!.replace("v=1", "v=3"); }],
    ["variant image", (p, other) => { p.variants[0]!.imageUrl = other.imageUrl; }],
  ];
  it.each(invalid)("rejects %s", (_, mutate) => {
    const sample = catalog();
    mutate(sample.products[0]!, sample.products[1]!);
    expect(() => evaluatePremiumCatalog(sample)).toThrow();
  });
});

describe("scoped premium delivery", () => {
  let root: string, dir: string, path: string, manifest: string;
  const other = '[{"brand":"Elsewhere"}]\n';
  const gitHead = "a".repeat(40), mainSha = "b".repeat(40);
  const args = (sample = catalog()) => ({ root, catalog: sample, gitHead, mainSha,
    evidence: { gitHead, mainSha, collectedAt: sample.collectedAt, catalogDigest: premiumDigest(sample) } });
  const read = async (): Promise<ModelFamily[]> => JSON.parse(await readFile(path, "utf8"));

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "premium-delivery-"));
    dir = join(root, MODEL_FAMILY_DATASET_DIR_REPO);
    path = join(dir, "brands", slug + ".json");
    manifest = join(dir, "manifest.json");
    await mkdir(join(dir, "brands"), { recursive: true });
    await writeFile(join(dir, "brands/other.json"), other);
    await writeFile(manifest, JSON.stringify({ schema: MODEL_FAMILY_SHARD_SCHEMA, version: 1, generatedAt: stamp,
      totalFamilies: 1, shardCount: 1, shards: [{ file: "brands/other.json", familyCount: 1, bytes: Buffer.byteLength(other) }] }));
  });
  afterEach(async () => {
    vi.mocked(rename).mockReset();
    await rm(root, { recursive: true, force: true });
  });

  it("publishes one family with two galleries, all size rows and zero new arrivals", async () => {
    const sample = catalog();
    sample.products[0]!.hasNewBadge = true;
    expect(await applyPremiumDelivery(args(sample))).toEqual({ familyCount: 1, colorwayCount: 2, verifiedNew: 0 });
    const family = (await read())[0]!;
    expect(family.modelFamilyId).toBe("essen-the-label--the-mary-jane");
    expect(family.canonicalName).toBe("The Mary Jane");
    expect(family.primaryCategory).toBe("BALLET_FLAT");
    expect(family.sourceSightings?.[0]?.newness?.status).toBe("NOT_VERIFIED");
    expect(family.allImages).toHaveLength(4);
    expect(family.variants.map(v => v.sourceSizes)).toEqual(sample.products.map(p => p.sourceSizes));
    expect(family.variants.map(v => v.images)).toEqual(sample.products.map(p => p.images));
    const saved = JSON.parse(await readFile(manifest, "utf8"));
    expect(saved).toMatchObject({ totalFamilies: 2, shardCount: 2 });
    expect(saved.shards[0]).toEqual({ file: "brands/essen-the-label.json", familyCount: 1, bytes: (await readFile(path)).length });
    expect(await readFile(join(dir, "brands/other.json"), "utf8")).toBe(other);
  });

  it.each(["gitHead", "mainSha", "catalogDigest", "collectedAt"] as const)("checks %s before any replacement", async key => {
    const input = args();
    input.evidence[key] = "c".repeat(40);
    await expect(applyPremiumDelivery(input)).rejects.toThrow("stale staging");
    expect(rename).not.toHaveBeenCalled();
    expect(await readdir(join(dir, "brands"))).toEqual(["other.json"]);
  });

  it("rejects changes to size evidence and retains the previous delivery after a partial run", async () => {
    await applyPremiumDelivery(args());
    const before = await readFile(path);
    const input = args(catalog(later));
    input.catalog.products[0]!.sourceSizes![0]!.selectable = false;
    await expect(applyPremiumDelivery(input)).rejects.toThrow("stale staging");
    await expect(applyPremiumDelivery(args({ ...catalog(later), paginationExhausted: false }))).rejects.toThrow("incomplete");
    expect(await readFile(path)).toEqual(before);
  });

  it("keeps the first date, old galleries and missing finishes, and refuses an older run", async () => {
    await applyPremiumDelivery(args());
    const sample = catalog(later, ["Black"]);
    sample.products[0]!.images![1] = cdn + "Black_front.webp";
    sample.products[0]!.sourceSizes!.pop();
    sample.products[0]!.variants.pop();
    await applyPremiumDelivery(args(sample));
    const family = (await read())[0]!;
    expect(family.modelFamilyFirstSeenAt).toBe(stamp);
    expect(family.sourceSightings?.[0]?.lastSeenAt).toBe(later);
    expect(family.variantCount).toBe(2);
    expect(family.allImages).toHaveLength(5);
    expect(family.variants[1]!.sourceSizes!.every(s => s.selectable === null)).toBe(true);
    expect(family.variants[0]!.sourceSizes![1]).toMatchObject({ size: "39.5", selectable: null, sku: null });
    await expect(applyPremiumDelivery(args())).rejects.toThrow("older collection");
  });

  it("blocks a new URL alias for an archived colorway", async () => {
    await applyPremiumDelivery(args());
    const sample = catalog(later);
    sample.products[0]!.productUrl += "-new";
    await expect(applyPremiumDelivery(args(sample))).rejects.toThrow("duplicate archived colorway");
    expect((await read())[0]!.variantCount).toBe(2);
  });

  it("restores its own files if a different shard changes during delivery", async () => {
    await applyPremiumDelivery(args());
    const before = await readFile(manifest), old = await readFile(path);
    const fs = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    const otherPath = join(dir, "brands/other.json");
    vi.mocked(rename).mockImplementationOnce(fs.rename).mockImplementationOnce(async (from, to) => {
      await fs.rename(from, to);
      await fs.writeFile(otherPath, "another process");
    });
    await expect(applyPremiumDelivery(args(catalog(later)))).rejects.toThrow("other shard changed");
    expect(await readFile(manifest)).toEqual(before);
    expect(await readFile(path)).toEqual(old);
    expect(await readFile(otherPath, "utf8")).toBe("another process");
  });

  it.each([false, true])("rolls back shard and manifest on publication failure, previous=%s", async exists => {
    if (exists) await applyPremiumDelivery(args());
    const before = await readFile(manifest), old = exists ? await readFile(path) : null;
    const fs = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    vi.mocked(rename).mockImplementationOnce(fs.rename).mockRejectedValueOnce(new Error("rename failed"));
    await expect(applyPremiumDelivery(args(catalog(later)))).rejects.toThrow("rename failed");
    expect(await readFile(manifest)).toEqual(before);
    if (old) expect(await readFile(path)).toEqual(old);
    else await expect(readFile(path)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readdir(dir)).toEqual(["brands", "manifest.json"]);
  });
});
