/** Publish a staged Gianvito Rossi catalog through the same atomic last-good path as the scheduled refresh.
 * The report's gate booleans are ignored. Gates are recomputed from the catalog.
 * The catalog digest, git HEAD, and origin/main must match this checkout before any shard write.
 * Run: npx tsx scripts/publish-gianvito-rossi.ts /tmp/gianvito-rossi-staging
 */
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { GianvitoRossiCatalog } from "../src/collector/gianvitoRossiDelivery";
import {
  applyGianvitoRossiDelivery,
  assertGianvitoRossiStagingEvidence,
  gianvitoRossiDeliveryAllowed,
  type GianvitoRossiStagingEvidence,
} from "../src/collector/gianvitoRossiDelivery";

function gitRev(ref: string): string {
  return execFileSync("git", ["rev-parse", ref], { encoding: "utf8" }).trim();
}

const stagingDir = process.argv[2] ?? "/tmp/gianvito-rossi-staging";
const report = JSON.parse(await readFile(join(stagingDir, "report.json"), "utf8")) as GianvitoRossiStagingEvidence & {
  collectedAt?: string;
  pagesTraversed?: number;
  categoryTotal?: number | null;
  accepted?: number;
  excluded?: unknown[];
  unproven?: unknown[];
};
const catalog = JSON.parse(await readFile(join(stagingDir, "catalog.json"), "utf8")) as GianvitoRossiCatalog;
const gitHead = gitRev("HEAD");
const mainSha = gitRev("origin/main");
const gates = assertGianvitoRossiStagingEvidence({ catalog, report, gitHead, mainSha });
const result = await applyGianvitoRossiDelivery({
  root: process.cwd(),
  catalog,
  evidence: report,
  gitHead,
  mainSha,
});
if (!result.published || !gianvitoRossiDeliveryAllowed(gates)) {
  throw new Error("GIANVITO_ROSSI_DELIVERY_RETAINED");
}

const release = {
  generatedAt: new Date().toISOString(),
  collectedAt: catalog.collectedAt,
  gitHead,
  mainSha,
  catalogDigest: result.catalogDigest,
  gates: result.gates,
  deliveryAllowed: true,
  source: "https://www.gianvitorossi.com/mt_en/woman/shoes/",
  categoryId: "WOMAN_SHOES",
  categoryTotal: catalog.categoryTotal,
  pagesTraversed: catalog.pagesTraversed,
  paginationExhausted: catalog.paginationExhausted,
  listingCompleted: catalog.listingCompleted,
  accepted: catalog.products.length,
  excluded: catalog.exclusions.length,
  exclusions: catalog.exclusions,
  unclassifiedFootwear: catalog.products
    .filter((product) => product.category === "OTHER_FOOTWEAR")
    .map((product) => ({
      name: product.productName,
      model: product.sourceModelCode,
      color: product.color,
      url: product.productUrl,
      images: product.images?.length ?? 0,
      sizes: product.sourceSizes?.map((size) => size.size) ?? [],
      heelHeight: product.heelHeight,
    })),
  modelFamilies: result.familyCount,
  colorways: result.colorwayCount,
  verifiedNew: result.verifiedNew,
  activated: true,
  productionCatalog: "brands/gianvito-rossi.json",
  otherCatalogsRewritten: false,
  onboardingQueueChanged: false,
};
await mkdir("data/registry", { recursive: true });
await writeFile("data/registry/gianvito-rossi-release-report.json", `${JSON.stringify(release, null, 2)}\n`);
console.log(JSON.stringify(release, null, 2));
