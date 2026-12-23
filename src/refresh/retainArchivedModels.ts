import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  MODEL_FAMILY_DATASET_DIR_REPO, MODEL_FAMILY_SHARD_MAX_BYTES, sortModelFamiliesForPersistence,
  type ModelFamilyDatasetManifest, type ModelFamilyShardInfo,
} from "../modelFamily/dataset";
import type { ModelFamily } from "../modelFamily/types";

const productKey = (url: string) => url.trim().replace(/\/+$/, "").toLowerCase();

async function readShard(dir: string, entry: ModelFamilyShardInfo) {
  const raw = await readFile(join(dir, entry.file));
  const rows: ModelFamily[] = JSON.parse(raw.toString("utf8"));
  if (!Array.isArray(rows) || !rows.length || rows.length !== entry.familyCount || raw.length !== entry.bytes ||
      new Set(rows.map(row => row.modelFamilyId)).size !== rows.length) {
    throw new Error(`Invalid brand shard: ${entry.file}`);
  }
  return rows;
}

/** Run inside transactionalRefreshLane. Only restore absent identities from the
 * same brand's preceding shard. No new sighting, stock update or NEW evidence.
 * Any conflict or incomplete repair rolls the entire lane back. */
export async function retainArchivedModels(input: {
  root: string;
  snapshot: string;
  brands: readonly string[];
  previousModels: readonly string[];
  readIds: () => Promise<string[]>;
}) {
  const modelIds = await input.readIds();
  const current = new Set(modelIds);
  const retainedModelIds = input.previousModels.filter(id => !current.has(id));
  if (!retainedModelIds.length) return { modelIds, retainedModelIds };
  const missing = new Set(retainedModelIds);
  const before = join(input.snapshot, MODEL_FAMILY_DATASET_DIR_REPO);
  const after = join(input.root, MODEL_FAMILY_DATASET_DIR_REPO);
  const old: ModelFamilyDatasetManifest = JSON.parse(await readFile(join(before, "manifest.json"), "utf8"));
  const manifestPath = join(after, "manifest.json");
  const manifest: ModelFamilyDatasetManifest = JSON.parse(await readFile(manifestPath, "utf8"));

  for (const brand of input.brands) {
    if (!/^[a-z0-9-]+$/.test(brand)) continue;
    const file = `brands/${brand}.json`;
    const prior = old.shards.find(entry => entry.file === file);
    const entry = manifest.shards.find(item => item.file === file);
    if (!prior || !entry) continue;
    const archived = (await readShard(before, prior)).filter(row => missing.has(row.modelFamilyId));
    if (!archived.length) continue;
    const fresh = await readShard(after, entry);
    const urls = new Set(fresh.flatMap(row => row.variants.map(v => productKey(v.url))));
    const freshIds = new Set(fresh.map(row => row.modelFamilyId));
    for (const row of archived) {
      if (!row.sourceSightings?.some(s => s.sourceKind === "BRAND_OFFICIAL" && s.sourceId === brand) ||
          !row.variants.length || row.variants.some(v => urls.has(productKey(v.url))) ||
          freshIds.has(row.modelFamilyId)) {
        throw new Error(`Cannot safely restore archived model ${row.modelFamilyId}`);
      }
      missing.delete(row.modelFamilyId);
    }
    const rows = sortModelFamiliesForPersistence([...fresh, ...archived]);
    const body = JSON.stringify(rows);
    entry.bytes = Buffer.byteLength(body);
    if (entry.bytes > MODEL_FAMILY_SHARD_MAX_BYTES) throw new Error(`Archive exceeds shard limit: ${file}`);
    entry.familyCount = rows.length;
    await writeFile(join(after, file), body);
  }
  if (missing.size) throw new Error(`Unresolved archived model loss: ${[...missing].slice(0, 5).join(", ")}`);
  manifest.totalFamilies = manifest.shards.reduce((sum, entry) => sum + entry.familyCount, 0);
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  const repaired = await input.readIds();
  const checked = new Set(repaired);
  if (retainedModelIds.some(id => !checked.has(id)) || modelIds.some(id => !checked.has(id))) {
    throw new Error("Archive repair did not preserve both previous and collected model identities.");
  }
  return { modelIds: repaired, retainedModelIds };
}
