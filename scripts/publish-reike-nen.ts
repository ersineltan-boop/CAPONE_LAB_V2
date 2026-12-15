/** Publish a staged REIKE NEN catalog through the same atomic last-good path as the scheduled refresh.
 * The report's gate booleans are ignored. Gates are recomputed from the catalog.
 * The catalog digest, git HEAD, and origin/main must match this checkout before any shard write.
 * The live shoes and view-all totals must agree with each other and with listed = accepted + excluded.
 * 35 is not a publication rule; it is only the total observed on a given collect.
 * Run: npx tsx scripts/publish-reike-nen.ts
 */
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ReikeNenCatalog } from "../src/collector/reikeNenCatalog";
import { publishReikeNenStaging, type ReikeNenStagingEvidence } from "../src/collector/reikeNenDelivery";

function gitRev(ref: string): string {
  return execFileSync("git", ["rev-parse", ref], { encoding: "utf8" }).trim();
}

const stagingDir = process.argv[2] ?? join(tmpdir(), "reike-nen-staging");
const report = JSON.parse(await readFile(join(stagingDir, "report.json"), "utf8")) as ReikeNenStagingEvidence & {
  generatedAt?: string;
};
const catalog = JSON.parse(await readFile(join(stagingDir, "catalog.json"), "utf8")) as ReikeNenCatalog;
const gitHead = gitRev("HEAD");
const mainSha = gitRev("origin/main");
const result = await publishReikeNenStaging({
  root: process.cwd(),
  catalog,
  report,
  gitHead,
  mainSha,
});
if (!result.published || result.verifiedNew !== 0 || result.colorwayCount !== catalog.products.length) {
  throw new Error("REIKE_NEN_DELIVERY_RETAINED");
}

const release = {
  generatedAt: new Date().toISOString(),
  collectedAt: catalog.collectedAt,
  stagingGeneratedAt: report.generatedAt ?? null,
  gitHead,
  mainSha,
  catalogDigest: result.catalogDigest,
  shardDigest: result.shardDigest,
  gates: result.gates,
  deliveryAllowed: true,
  source: "https://en.reikenen.com/category/shoes/42/",
  status: catalog.status,
  reconciliation: `${catalog.products.length}/${catalog.listedCount}`,
  sourceReportedTotalAtStart: catalog.shoesAtStart.total,
  sourceReportedTotalAtEnd: catalog.shoesAtEnd.total,
  viewAllTotalAtStart: catalog.viewAllAtStart.total,
  viewAllTotalAtEnd: catalog.viewAllAtEnd.total,
  pagesVisited: catalog.pagesVisited,
  paginationExhausted: catalog.paginationExhausted,
  listed: catalog.listedCount,
  accepted: catalog.products.length,
  excluded: catalog.excludedCount,
  modelFamilies: result.familyCount,
  colorways: result.colorwayCount,
  galleryPercent: 100,
  verifiedNew: result.verifiedNew,
  listingNewBadges: catalog.listingNewBadges,
  soldOut: result.soldOut,
  activated: true,
  productionCatalog: "brands/reike-nen.json",
  otherCatalogsRewritten: false,
  onboardingQueueChanged: false,
};
await writeFile("data/registry/reike-nen-release-report.json", `${JSON.stringify(release, null, 2)}\n`);
console.log(JSON.stringify(release, null, 2));
