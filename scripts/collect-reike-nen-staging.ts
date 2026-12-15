/** Fresh official REIKE NEN women's shoes staging collect.
 * Does not write the production shard. Activation proof for this stage is FULL 35/35.
 * 35 is the total read from the official pages during this run, and this script
 * refuses the activation label when the live reconciliation is any other count.
 * Run: npx tsx scripts/collect-reike-nen-staging.ts
 */
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { collectReikeNenCatalog } from "../src/collector/reikeNenLive";
import { evaluateReikeNenGates, reikeNenDeliveryAllowed } from "../src/collector/reikeNenCatalog";
import { reikeNenCatalogDigest } from "../src/collector/reikeNenDelivery";

const ACTIVATION_TOTAL = 35;
const catalog = await collectReikeNenCatalog();
const gates = evaluateReikeNenGates(catalog);
const deliveryAllowed = reikeNenDeliveryAllowed(gates);
const blockers: string[] = [];
const accepted = catalog.products.length;
const listed = catalog.listedCount;
const reconciliation = listed !== null && accepted === listed && catalog.excludedCount === 0
  ? `${accepted}/${listed}`
  : `${accepted}/${listed ?? "unproven"}`;
if (!deliveryAllowed) blockers.push("GATES");
if (reconciliation !== `${ACTIVATION_TOTAL}/${ACTIVATION_TOTAL}`) {
  blockers.push(`ACTIVATION_RECONCILIATION:${reconciliation}`);
}
if (catalog.listingNewBadges !== 0) blockers.push(`LISTING_NEW_BADGES:${catalog.listingNewBadges}`);
const urls = new Set(catalog.products.map((product) => product.productUrl));
const codes = new Set(catalog.products.map((product) => product.sourceModelCode));
if (urls.size !== accepted) blockers.push("DUPLICATE_PRODUCT_URL");
if (codes.size !== accepted) blockers.push("DUPLICATE_MODEL_CODE");
const soldOut = catalog.products.filter((product) => product.sourceProductTags?.includes("Sold out"));
const report = {
  generatedAt: new Date().toISOString(),
  gitHead: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  mainSha: execFileSync("git", ["rev-parse", "origin/main"], { encoding: "utf8" }).trim(),
  catalogDigest: reikeNenCatalogDigest(catalog),
  activated: false,
  productionCatalogWritten: false,
  status: catalog.status,
  blocker: catalog.blocker,
  sourceReportedTotalAtStart: catalog.shoesAtStart.total,
  sourceReportedTotalAtEnd: catalog.shoesAtEnd.total,
  viewAllTotalAtStart: catalog.viewAllAtStart.total,
  viewAllTotalAtEnd: catalog.viewAllAtEnd.total,
  shoesCardsAtStart: catalog.shoesAtStart.cards,
  shoesPage2Cards: catalog.shoesAtEnd.page2Cards,
  viewAllPage2Cards: catalog.viewAllAtEnd.page2Cards,
  pagesVisited: catalog.pagesVisited,
  paginationExhausted: catalog.paginationExhausted,
  listed,
  accepted,
  excluded: catalog.excludedCount,
  reconciliation,
  activationReconciliation: reconciliation === `${ACTIVATION_TOTAL}/${ACTIVATION_TOTAL}` && deliveryAllowed
    ? `${ACTIVATION_TOTAL}/${ACTIVATION_TOTAL}`
    : reconciliation,
  uniqueUrls: urls.size,
  uniqueModelCodes: codes.size,
  galleryPercent: accepted === 0 ? 0 : catalog.products.filter((product) => (product.images?.length ?? 0) >= 2).length / accepted * 100,
  verifiedNew: catalog.products.filter((product) => product.hasNewBadge || product.isNewArrivalsCollection).length,
  listingNewBadges: catalog.listingNewBadges,
  soldOut: soldOut.map((product) => ({
    name: product.productName,
    url: product.productUrl,
    modelCode: product.sourceModelCode,
    selectable: product.sourceSizes?.map((size) => size.selectable),
  })),
  categories: catalog.products.reduce<Record<string, number>>((counts, product) => {
    const key = product.category ?? "UNCLASSIFIED";
    counts[key] = (counts[key] ?? 0) + 1;
    return counts;
  }, {}),
  errors: catalog.errors,
  gates,
  deliveryAllowed,
  blockers,
};
const passed = blockers.length === 0 && deliveryAllowed && report.activationReconciliation === "35/35";
const outDir = join(tmpdir(), "reike-nen-staging");
await mkdir(outDir, { recursive: true });
await mkdir("data/registry", { recursive: true });
const reportBody = `${JSON.stringify(report, null, 2)}\n`;
await writeFile(join(outDir, "report.json"), reportBody);
await writeFile("data/registry/reike-nen-staging-report.json", reportBody);
await writeFile(join(outDir, "catalog.json"), JSON.stringify(catalog));
console.log(JSON.stringify({
  passed,
  outDir,
  reconciliation,
  gates,
  blockers,
  status: catalog.status,
  listed,
  accepted,
  excluded: catalog.excludedCount,
  soldOut: soldOut.length,
  catalogDigest: report.catalogDigest,
}, null, 2));
if (!passed) process.exitCode = 1;
