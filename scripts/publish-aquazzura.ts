/** Publish the fresh AQUAZZURA staging catalog as the official brand shard.
 * Refuses to write when the staging gates are not all true.
 * Does not rewrite other brands, marketplaces, products.json, or the onboarding queue.
 * Run: npx tsx scripts/publish-aquazzura.ts /tmp/aquazzura-staging
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { aquazzuraModelFamilies } from "../src/brands/aquazzura/delivery";
import type { AquazzuraCatalog } from "../src/brands/aquazzura/types";
import { MODEL_FAMILY_SHARD_MAX_BYTES } from "../src/modelFamily/dataset";
import { isVerifiedNew } from "../src/newArrivals/newness";
import { countVerifiedNewForSource } from "../src/source/sourceProductQuery";

const stagingDir = process.argv[2] ?? "/tmp/aquazzura-staging";
const report = JSON.parse(await readFile(join(stagingDir, "report.json"), "utf8")) as {
  gates: Record<string, boolean>;
  blockers: string[];
  generatedAt: string;
};
const failedGates = Object.entries(report.gates).filter(([, passed]) => !passed).map(([name]) => name);
if (failedGates.length > 0 || report.blockers.length > 0) {
  throw new Error(`AQUAZZURA staging gates failed: ${[...failedGates, ...report.blockers].join(", ")}`);
}

const catalog = JSON.parse(await readFile(join(stagingDir, "catalog.json"), "utf8")) as AquazzuraCatalog;
const families = aquazzuraModelFamilies(catalog);
const variants = families.reduce((sum, family) => sum + family.variantCount, 0);
if (variants !== catalog.accepted.length) {
  throw new Error(`Delivery variants ${variants} do not match accepted ${catalog.accepted.length}`);
}
const verifiedNew = countVerifiedNewForSource(families, "aquazzura");
if (verifiedNew !== 0 || families.some((family) => family.sourceSightings?.some((sighting) => isVerifiedNew(sighting.newness)))) {
  throw new Error(`Baseline delivery would mark ${verifiedNew} families NEW`);
}
const urls = new Set(families.flatMap((family) => family.variants.map((variant) => variant.url)));
if (urls.size !== catalog.accepted.length) throw new Error("Delivery lost a unique official URL");

const body = JSON.stringify(families);
const bytes = Buffer.byteLength(body, "utf8");
if (bytes > MODEL_FAMILY_SHARD_MAX_BYTES) {
  throw new Error(`AQUAZZURA shard is ${bytes} bytes`);
}
await mkdir("data/multibrand/model-families/brands", { recursive: true });
await writeFile("data/multibrand/model-families/brands/aquazzura.json", body);

const manifestPath = "data/multibrand/model-families/manifest.json";
const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as {
  generatedAt: string;
  totalFamilies: number;
  shardCount: number;
  shards: Array<{ file: string; familyCount: number; bytes: number }>;
};
const file = "brands/aquazzura.json";
const entry = { file, familyCount: families.length, bytes };
const others = manifest.shards.filter((shard) => shard.file !== file);
const laterBrand = others.findIndex((shard) => shard.file.startsWith("brands/") && shard.file.localeCompare(file, "en") > 0);
others.splice(laterBrand === -1 ? others.length : laterBrand, 0, entry);
manifest.shards = others;
manifest.totalFamilies = manifest.shards.reduce((sum, shard) => sum + shard.familyCount, 0);
manifest.shardCount = manifest.shards.length;
manifest.generatedAt = catalog.collectedAt;
const original = await readFile(manifestPath, "utf8");
const next = `${JSON.stringify(manifest, null, 2)}${original.endsWith("\n") ? "\n" : ""}`;
await writeFile(manifestPath, next);

const release = {
  generatedAt: catalog.collectedAt,
  stagingGeneratedAt: report.generatedAt,
  source: "https://www.aquazzura.com/eu_en/shoes",
  status: catalog.status,
  sourceReportedTotalAtStart: catalog.sourceReportedTotal,
  sourceReportedTotalAtEnd: catalog.sourceReportedTotalAtEnd,
  pagesVisited: catalog.pagesVisited,
  paginationExhausted: catalog.paginationExhausted,
  listed: catalog.listedCount,
  accepted: catalog.accepted.length,
  excluded: catalog.excluded.length,
  modelFamilies: families.length,
  colorways: variants,
  galleryPercent: 100,
  verifiedNew,
  listedInNewArrivalsShoes: catalog.listedInNewArrivalsShoes,
  newArrivalsCountedAsNew: 0,
  activated: true,
  productionCatalog: file,
  otherCatalogsRewritten: false,
  onboardingQueueChanged: false,
};
await mkdir("data/registry", { recursive: true });
await writeFile("data/registry/aquazzura-release-report.json", `${JSON.stringify(release, null, 2)}\n`);
await writeFile("data/registry/aquazzura-staging-report.json", `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(release, null, 2));
