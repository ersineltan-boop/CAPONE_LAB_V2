import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import {
  reikeNenDeliveryAllowed,
  reikeNenModelFamilies,
  evaluateReikeNenGates,
  type ReikeNenCatalog,
  type ReikeNenGateReport,
} from "./reikeNenCatalog";
import { isVerifiedNew } from "../newArrivals/newness";
import type { ModelFamilyDatasetManifest } from "../modelFamily/dataset";

export const REIKE_NEN_SHARD_FILE = "brands/reike-nen.json";

export interface ReikeNenRefreshResult {
  published: boolean;
  retainedPrevious: boolean;
  gates: ReikeNenGateReport;
  catalogDigest: string;
  shardDigest: string | null;
  familyCount: number;
  colorwayCount: number;
  verifiedNew: number;
  soldOut: number;
}

function sha256(body: string | Buffer): string {
  return createHash("sha256").update(body).digest("hex");
}

export function reikeNenCatalogDigest(catalog: ReikeNenCatalog): string {
  const rows = catalog.products.map((product) => [
    product.productUrl,
    product.sourceModelCode ?? "",
    product.color ?? "",
    ...(product.images ?? []),
    ...(product.sourceSizes ?? []).map((size) => `${size.sku}:${size.selectable ? "1" : "0"}`),
  ].join("|"));
  rows.sort();
  return sha256(rows.join("\n"));
}

async function readOptional(path: string): Promise<Buffer | null> {
  try {
    return await readFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function atomicReplace(path: string, body: string | Buffer): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  await writeFile(tmp, body);
  await rename(tmp, path);
}

async function listShardFiles(dir: string): Promise<string[]> {
  const files = new Set<string>();
  for (const folder of ["brands", "marketplaces"] as const) {
    let names: string[] = [];
    try {
      names = await readdir(join(dir, folder));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw error;
    }
    for (const name of names) {
      if (name.endsWith(".json")) files.add(`${folder}/${name}`);
    }
  }
  return [...files];
}

async function snapshotOtherShards(dir: string, manifest: ModelFamilyDatasetManifest): Promise<Map<string, string>> {
  const files = new Set<string>(manifest.shards.map((shard) => shard.file));
  for (const file of await listShardFiles(dir)) files.add(file);
  files.delete(REIKE_NEN_SHARD_FILE);
  const hashes = new Map<string, string>();
  for (const file of files) {
    hashes.set(file, sha256(await readFile(join(dir, file))));
  }
  return hashes;
}

async function assertOtherShardsUnchanged(dir: string, before: ReadonlyMap<string, string>): Promise<void> {
  for (const [file, hash] of before) {
    const body = await readFile(join(dir, file));
    if (sha256(body) !== hash) throw new Error(`REIKE NEN delivery changed another shard: ${file}`);
  }
}

/**
 * Replace only the REIKE NEN shard when every named gate passes.
 * A partial, blocked, or access-denied collect leaves the previous families and galleries on disk.
 * Other brand and marketplace shard bytes are hashed before and after and must be unchanged.
 */
export async function applyReikeNenDelivery(input: {
  root: string;
  catalog: ReikeNenCatalog;
}): Promise<ReikeNenRefreshResult> {
  const gates = evaluateReikeNenGates(input.catalog);
  const allowed = reikeNenDeliveryAllowed(gates);
  const catalogDigest = reikeNenCatalogDigest(input.catalog);
  const dir = join(input.root, "data/multibrand/model-families");
  const shardPath = join(dir, REIKE_NEN_SHARD_FILE);
  const manifestPath = join(dir, "manifest.json");
  const previousShard = await readOptional(shardPath);
  const manifestText = await readFile(manifestPath, "utf8");
  const manifest = JSON.parse(manifestText) as ModelFamilyDatasetManifest;
  const otherHashes = await snapshotOtherShards(dir, manifest);

  if (!allowed) {
    await assertOtherShardsUnchanged(dir, otherHashes);
    return {
      published: false,
      retainedPrevious: previousShard !== null,
      gates,
      catalogDigest,
      shardDigest: previousShard ? sha256(previousShard) : null,
      familyCount: 0,
      colorwayCount: 0,
      verifiedNew: 0,
      soldOut: 0,
    };
  }

  const families = reikeNenModelFamilies(input.catalog);
  const verifiedNew = families.filter((family) =>
    family.sourceSightings?.some((sighting) => isVerifiedNew(sighting.newness)),
  ).length;
  if (verifiedNew !== 0) throw new Error(`REIKE NEN delivery would mark ${verifiedNew} families NEW`);
  const soldOut = families.filter((family) => family.variants.some((variant) => variant.soldOut)).length;
  const body = JSON.stringify(families);
  const bytes = Buffer.byteLength(body);
  const nextShards = manifest.shards.filter((shard) => shard.file !== REIKE_NEN_SHARD_FILE);
  const entry = { file: REIKE_NEN_SHARD_FILE, familyCount: families.length, bytes };
  const laterBrand = nextShards.findIndex((shard) =>
    shard.file.startsWith("brands/") && shard.file.localeCompare(REIKE_NEN_SHARD_FILE, "en") > 0,
  );
  nextShards.splice(laterBrand === -1 ? nextShards.length : laterBrand, 0, entry);
  const nextManifest: ModelFamilyDatasetManifest = {
    ...manifest,
    generatedAt: input.catalog.collectedAt,
    shards: nextShards,
    shardCount: nextShards.length,
    totalFamilies: nextShards.reduce((sum, shard) => sum + shard.familyCount, 0),
  };
  const nextManifestText = `${JSON.stringify(nextManifest, null, 2)}${manifestText.endsWith("\n") ? "\n" : ""}`;

  await atomicReplace(shardPath, body);
  try {
    await atomicReplace(manifestPath, nextManifestText);
    await assertOtherShardsUnchanged(dir, otherHashes);
  } catch (error) {
    if (previousShard) await atomicReplace(shardPath, previousShard);
    else await rename(shardPath, `${shardPath}.rejected`).catch(() => undefined);
    throw error;
  }

  return {
    published: true,
    retainedPrevious: false,
    gates,
    catalogDigest,
    shardDigest: sha256(body),
    familyCount: families.length,
    colorwayCount: families.reduce((sum, family) => sum + family.variantCount, 0),
    verifiedNew,
    soldOut,
  };
}
