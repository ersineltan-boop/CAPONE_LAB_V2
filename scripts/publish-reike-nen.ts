/** Publish the fresh REIKE NEN staging catalog as the official brand shard.
 * Refuses to write unless the staging gates pass and the live reconciliation is 35/35.
 * Does not rewrite other brands, marketplaces, products.json, or the onboarding queue.
 * Run: npx tsx scripts/publish-reike-nen.ts
 */
import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { evaluateReikeNenGates, reikeNenDeliveryAllowed, reikeNenModelFamilies, type ReikeNenCatalog } from "../src/collector/reikeNenCatalog";
import { applyReikeNenDelivery } from "../src/collector/reikeNenDelivery";
import { isVerifiedNew } from "../src/newArrivals/newness";

const stagingDir = process.argv[2] ?? join(tmpdir(), "reike-nen-staging");
const report = JSON.parse(await readFile(join(stagingDir, "report.json"), "utf8")) as {
  gates: Record<string, boolean>;
  blockers: string[];
  generatedAt: string;
  gitHead: string;
  mainSha: string;
  catalogDigest: string;
  activationReconciliation: string;
  listed: number;
  accepted: number;
  excluded: number;
};
if (report.activationReconciliation !== "35/35" || report.blockers.length > 0 || report.accepted !== 35 || report.listed !== 35 || report.excluded !== 0) {
  throw new Error(`REIKE NEN activation requires FULL 35/35; measured ${report.accepted}/${report.listed} (${report.activationReconciliation})`);
}
const failedGates = Object.entries(report.gates).filter(([, passed]) => passed !== true).map(([name]) => name);
if (failedGates.length > 0) throw new Error(`REIKE NEN staging gates failed: ${failedGates.join(", ")}`);

const catalog = JSON.parse(await readFile(join(stagingDir, "catalog.json"), "utf8")) as ReikeNenCatalog;
const gates = evaluateReikeNenGates(catalog);
if (!reikeNenDeliveryAllowed(gates)) throw new Error(`REIKE NEN delivery gates failed: ${JSON.stringify(gates)}`);
const families = reikeNenModelFamilies(catalog);
if (families.length !== catalog.products.length) {
  throw new Error(`Delivery families ${families.length} do not match accepted ${catalog.products.length}`);
}
if (families.some((family) => family.sourceSightings?.some((sighting) => isVerifiedNew(sighting.newness)))) {
  throw new Error("Baseline delivery would mark a family NEW");
}
const result = await applyReikeNenDelivery({ root: process.cwd(), catalog });
if (!result.published || result.verifiedNew !== 0 || result.colorwayCount !== 35) {
  throw new Error(`REIKE NEN shard was not published (${result.colorwayCount} colorways, verified NEW ${result.verifiedNew})`);
}
if (result.catalogDigest !== report.catalogDigest) {
  throw new Error("Published catalog digest does not match the staging evidence");
}

const release = {
  generatedAt: catalog.collectedAt,
  stagingGeneratedAt: report.generatedAt,
  gitHead: report.gitHead,
  mainSha: report.mainSha,
  catalogDigest: result.catalogDigest,
  shardDigest: result.shardDigest,
  source: "https://en.reikenen.com/category/shoes/42/",
  status: catalog.status,
  activationReconciliation: "35/35",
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
