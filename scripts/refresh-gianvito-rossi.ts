/** Scheduled Gianvito Rossi refresh. Publishes the official shard only when every named gate passes.
 * A partial, blocked, access-denied, or gallery-mismatch collect leaves the previous families and galleries in place.
 * Run: npx tsx scripts/refresh-gianvito-rossi.ts
 * Stage without writing the shard: npx tsx scripts/refresh-gianvito-rossi.ts --stage-only /tmp/gianvito-rossi-staging
 */
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { defaultOnboardingHttp } from "../src/onboarding/http";
import { collectGianvitoRossi } from "../src/collector/gianvitoRossi";
import {
  applyGianvitoRossiDelivery,
  evaluateGianvitoRossiGates,
  gianvitoRossiBlockReason,
  gianvitoRossiCatalogDigest,
  gianvitoRossiCatalogFromCollect,
  gianvitoRossiDeliveryAllowed,
} from "../src/collector/gianvitoRossiDelivery";

function gitRev(ref: string): string {
  return execFileSync("git", ["rev-parse", ref], { encoding: "utf8" }).trim();
}

const stageFlag = process.argv.indexOf("--stage-only");
const stageDir = stageFlag >= 0 ? process.argv[stageFlag + 1] : null;
if (stageFlag >= 0 && !stageDir) throw new Error("GIANVITO_ROSSI_STAGE_DIR_REQUIRED");

const gitHead = gitRev("HEAD");
const mainSha = gitRev("origin/main");
const collectedAt = new Date().toISOString();
const collected = await collectGianvitoRossi(defaultOnboardingHttp);
const catalog = gianvitoRossiCatalogFromCollect(collected, collectedAt);
const gates = evaluateGianvitoRossiGates(catalog);
const catalogDigest = gianvitoRossiCatalogDigest(catalog);
const evidence = { catalogDigest, gitHead, mainSha, gates };
const liveHead = gitRev("HEAD");
const liveMain = gitRev("origin/main");

if (stageDir) {
  await mkdir(stageDir, { recursive: true });
  await writeFile(join(stageDir, "catalog.json"), `${JSON.stringify(catalog)}\n`);
  await writeFile(join(stageDir, "report.json"), `${JSON.stringify({
    ...evidence,
    collectedAt,
    gitHeadStill: liveHead,
    mainShaStill: liveMain,
    status: gianvitoRossiDeliveryAllowed(gates) ? "FULL" : "INCOMPLETE",
    blockedReason: gianvitoRossiBlockReason(catalog, gates),
    categoryTotal: catalog.categoryTotal,
    accepted: catalog.products.length,
    excluded: catalog.exclusions,
    unproven: catalog.unproven,
    errors: catalog.errors,
    paginationExhausted: catalog.paginationExhausted,
    listingCompleted: catalog.listingCompleted,
    pagesTraversed: catalog.pagesTraversed,
  }, null, 2)}\n`);
  console.log(JSON.stringify({ staged: stageDir, catalogDigest, gates, gitHead, mainSha }, null, 2));
  if (liveHead !== gitHead || liveMain !== mainSha || !gianvitoRossiDeliveryAllowed(gates)) process.exitCode = 2;
} else {
  const result = await applyGianvitoRossiDelivery({
    root: process.cwd(),
    catalog,
    evidence,
    gitHead: liveHead,
    mainSha: liveMain,
  });
  const report = {
    generatedAt: new Date().toISOString(),
    collectedAt,
    gitHead: liveHead,
    mainSha: liveMain,
    catalogDigest: result.catalogDigest,
    published: result.published,
    retainedPrevious: result.retainedPrevious,
    evidenceBound: result.evidenceBound,
    gates: result.gates,
    deliveryAllowed: gianvitoRossiDeliveryAllowed(result.gates),
    blockedReason: result.blockedReason,
    categoryTotal: catalog.categoryTotal,
    pagesTraversed: catalog.pagesTraversed,
    paginationExhausted: catalog.paginationExhausted,
    listingCompleted: catalog.listingCompleted,
    accepted: catalog.products.length,
    excluded: catalog.exclusions,
    unproven: catalog.unproven,
    families: result.familyCount,
    colorways: result.published ? result.colorwayCount : catalog.products.length,
    verifiedNew: result.verifiedNew,
    errors: catalog.errors,
  };
  await mkdir("data/registry", { recursive: true });
  await writeFile("data/registry/gianvito-rossi-staging-report.json", `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({
    published: result.published,
    retainedPrevious: result.retainedPrevious,
    evidenceBound: result.evidenceBound,
    blockedReason: result.blockedReason,
    gates: result.gates,
    catalogDigest: result.catalogDigest,
  }, null, 2));
  if (!result.evidenceBound || (!result.published && !result.retainedPrevious)) process.exitCode = 1;
}
