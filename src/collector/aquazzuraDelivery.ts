import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import {
  aquazzuraDeliveryAllowed,
  aquazzuraModelFamilies,
  evaluateAquazzuraGates,
  type AquazzuraDepartmentProof,
  type AquazzuraGateReport,
} from "../brands/aquazzura/delivery";
import { AQUAZZURA_EXCLUDED_DEPARTMENTS } from "../brands/aquazzura/scope";
import type { AquazzuraCatalog } from "../brands/aquazzura/types";
import { isVerifiedNew } from "../newArrivals/newness";
import type { ModelFamilyDatasetManifest } from "../modelFamily/dataset";

export const AQUAZZURA_SHARD_FILE = "brands/aquazzura.json";

export interface AquazzuraRefreshResult {
  published: boolean;
  retainedPrevious: boolean;
  gates: AquazzuraGateReport;
  catalogDigest: string;
  familyCount: number;
  colorwayCount: number;
  verifiedNew: number;
}

function sha256(body: string | Buffer): string {
  return createHash("sha256").update(body).digest("hex");
}

export interface AquazzuraStagingEvidence {
  catalogDigest?: string;
  gitHead?: string;
  mainSha?: string;
  departments?: ReadonlyArray<AquazzuraDepartmentProof & { id?: string; acceptedOverlap?: number }>;
  /** Ignored. Delivery is decided by evaluateAquazzuraGates, not this bag. */
  gates?: unknown;
}

/**
 * The manual publish path recomputes every named gate from the staged catalog.
 * A report whose boolean bag says the gates passed cannot publish a different
 * catalog, a different commit, or a different main.
 */
export function assertAquazzuraStagingEvidence(input: {
  catalog: AquazzuraCatalog;
  report: AquazzuraStagingEvidence;
  gitHead: string;
  mainSha: string;
}): { gates: AquazzuraGateReport; departments: AquazzuraDepartmentProof[] } {
  const digest = aquazzuraCatalogDigest(input.catalog);
  if (!input.report.catalogDigest || input.report.catalogDigest !== digest) {
    throw new Error("AQUAZZURA_CATALOG_DIGEST_MISMATCH");
  }
  if (!input.report.gitHead || input.report.gitHead !== input.gitHead) {
    throw new Error("AQUAZZURA_GIT_HEAD_MISMATCH");
  }
  if (!input.report.mainSha || input.report.mainSha !== input.mainSha) {
    throw new Error("AQUAZZURA_MAIN_SHA_MISMATCH");
  }
  const departments: AquazzuraDepartmentProof[] = [];
  for (const expected of AQUAZZURA_EXCLUDED_DEPARTMENTS) {
    const reported = input.report.departments?.find((department) => department.id === expected.id);
    const acceptedOverlap = input.catalog.accepted.filter((product) => product.categoryIds.includes(expected.id)).length;
    if (!reported || reported.acceptedOverlap !== acceptedOverlap) {
      throw new Error(`AQUAZZURA_DEPARTMENT_EVIDENCE_MISMATCH:${expected.id}`);
    }
    departments.push({ acceptedOverlap, sourceTotal: reported.sourceTotal });
  }
  const gates = evaluateAquazzuraGates({ catalog: input.catalog, departments });
  if (!aquazzuraDeliveryAllowed(gates)) {
    const failed = [
      gates.full ? "" : "full",
      gates.reconciliation ? "" : "reconciliation",
      gates.paginationExhausted ? "" : "paginationExhausted",
      gates.ownGallery100 ? "" : "ownGallery100",
      gates.zeroLeakage ? "" : "zeroLeakage",
      gates.baselineNewZero ? "" : "baselineNewZero",
      gates.identityAndSizeSkus ? "" : "identityAndSizeSkus",
    ].filter(Boolean);
    throw new Error(`AQUAZZURA_GATES_FAILED:${failed.join(",")}`);
  }
  return { gates, departments };
}

export function aquazzuraCatalogDigest(catalog: AquazzuraCatalog): string {
  const rows = catalog.accepted.map((product) => [
    product.sku,
    product.productUrl,
    product.modelCode,
    product.color,
    ...product.images,
    ...product.sizes.map((size) => size.sku),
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

/**
 * Replace only the AQUAZZURA shard when every named gate passes.
 * A partial, blocked, or NEW baseline leaves the previous families and galleries on disk.
 * Other shard files are hashed before and after and must be unchanged.
 */
export async function applyAquazzuraDelivery(input: {
  root: string;
  catalog: AquazzuraCatalog;
  departments: readonly AquazzuraDepartmentProof[];
}): Promise<AquazzuraRefreshResult> {
  const gates = evaluateAquazzuraGates({ catalog: input.catalog, departments: input.departments });
  const allowed = aquazzuraDeliveryAllowed(gates);
  const catalogDigest = aquazzuraCatalogDigest(input.catalog);
  const dir = join(input.root, "data/multibrand/model-families");
  const shardPath = join(dir, AQUAZZURA_SHARD_FILE);
  const manifestPath = join(dir, "manifest.json");
  const previousShard = await readOptional(shardPath);
  const manifestText = await readFile(manifestPath, "utf8");
  const manifest = JSON.parse(manifestText) as ModelFamilyDatasetManifest;
  const otherHashes = new Map<string, string>();
  for (const shard of manifest.shards) {
    if (shard.file === AQUAZZURA_SHARD_FILE) continue;
    const body = await readFile(join(dir, shard.file));
    otherHashes.set(shard.file, sha256(body));
  }

  if (!allowed) {
    await assertOtherShardsUnchanged(dir, otherHashes);
    return {
      published: false,
      retainedPrevious: previousShard !== null,
      gates,
      catalogDigest,
      familyCount: 0,
      colorwayCount: 0,
      verifiedNew: 0,
    };
  }

  const families = aquazzuraModelFamilies(input.catalog);
  const verifiedNew = families.filter((family) =>
    family.sourceSightings?.some((sighting) => isVerifiedNew(sighting.newness)),
  ).length;
  if (verifiedNew !== 0) {
    throw new Error(`AQUAZZURA delivery would mark ${verifiedNew} families NEW`);
  }
  const body = JSON.stringify(families);
  const bytes = Buffer.byteLength(body);
  const nextShards = manifest.shards.filter((shard) => shard.file !== AQUAZZURA_SHARD_FILE);
  const entry = { file: AQUAZZURA_SHARD_FILE, familyCount: families.length, bytes };
  const laterBrand = nextShards.findIndex((shard) =>
    shard.file.startsWith("brands/") && shard.file.localeCompare(AQUAZZURA_SHARD_FILE, "en") > 0,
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
    familyCount: families.length,
    colorwayCount: families.reduce((sum, family) => sum + family.variantCount, 0),
    verifiedNew,
  };
}

async function assertOtherShardsUnchanged(dir: string, before: ReadonlyMap<string, string>): Promise<void> {
  for (const [file, hash] of before) {
    const body = await readFile(join(dir, file));
    if (sha256(body) !== hash) {
      throw new Error(`AQUAZZURA delivery changed another shard: ${file}`);
    }
  }
}
