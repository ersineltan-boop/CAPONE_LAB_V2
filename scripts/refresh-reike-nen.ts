/** Scheduled REIKE NEN refresh. Publishes the official shard only when every named gate passes.
 * A partial, blocked, or access-denied collect leaves the previous families and galleries in place.
 * Run: npx tsx scripts/refresh-reike-nen.ts
 */
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";

import { collectReikeNenCatalog } from "../src/collector/reikeNenLive";
import { reikeNenDeliveryAllowed } from "../src/collector/reikeNenCatalog";
import { applyReikeNenDelivery } from "../src/collector/reikeNenDelivery";

function gitRev(ref: string): string {
  return execFileSync("git", ["rev-parse", ref], { encoding: "utf8" }).trim();
}

const catalog = await collectReikeNenCatalog();
const result = await applyReikeNenDelivery({ root: process.cwd(), catalog });
const report = {
  generatedAt: new Date().toISOString(),
  gitHead: gitRev("HEAD"),
  mainSha: gitRev("origin/main"),
  catalogDigest: result.catalogDigest,
  shardDigest: result.shardDigest,
  published: result.published,
  retainedPrevious: result.retainedPrevious,
  gates: result.gates,
  deliveryAllowed: reikeNenDeliveryAllowed(result.gates),
  status: catalog.status,
  blocker: catalog.blocker,
  sourceReportedTotalAtStart: catalog.shoesAtStart.total,
  sourceReportedTotalAtEnd: catalog.shoesAtEnd.total,
  viewAllTotalAtStart: catalog.viewAllAtStart.total,
  viewAllTotalAtEnd: catalog.viewAllAtEnd.total,
  shoesPage2Cards: catalog.shoesAtEnd.page2Cards,
  viewAllPage2Cards: catalog.viewAllAtEnd.page2Cards,
  pagesVisited: catalog.pagesVisited,
  paginationExhausted: catalog.paginationExhausted,
  listed: catalog.listedCount,
  accepted: catalog.products.length,
  excluded: catalog.excludedCount,
  families: result.familyCount || catalog.products.length,
  colorways: result.published ? result.colorwayCount : catalog.products.length,
  verifiedNew: result.verifiedNew,
  listingNewBadges: catalog.listingNewBadges,
  soldOut: result.soldOut || catalog.products.filter((product) => product.sourceProductTags?.includes("Sold out")).length,
  errors: catalog.errors,
};
await mkdir("data/registry", { recursive: true });
await writeFile("data/registry/reike-nen-staging-report.json", `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({
  published: result.published,
  retainedPrevious: result.retainedPrevious,
  status: catalog.status,
  accepted: catalog.products.length,
  listed: catalog.listedCount,
  gates: result.gates,
  catalogDigest: result.catalogDigest,
  shardDigest: result.shardDigest,
}, null, 2));
if (!result.published && !result.retainedPrevious) process.exitCode = 1;
