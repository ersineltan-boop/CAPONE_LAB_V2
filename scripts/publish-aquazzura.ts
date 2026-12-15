/** Publish a staged AQUAZZURA catalog through the same atomic last-good path as the scheduled refresh.
 * The report's gate booleans are ignored. Gates are recomputed from the catalog.
 * The catalog digest, git HEAD, and origin/main must match this checkout.
 * Run: npx tsx scripts/publish-aquazzura.ts /tmp/aquazzura-staging
 */
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { AquazzuraCatalog } from "../src/brands/aquazzura/types";
import {
  applyAquazzuraDelivery,
  assertAquazzuraStagingEvidence,
  type AquazzuraStagingEvidence,
} from "../src/collector/aquazzuraDelivery";

function gitRev(ref: string): string {
  return execFileSync("git", ["rev-parse", ref], { encoding: "utf8" }).trim();
}

const stagingDir = process.argv[2] ?? "/tmp/aquazzura-staging";
const report = JSON.parse(await readFile(join(stagingDir, "report.json"), "utf8")) as AquazzuraStagingEvidence;
const catalog = JSON.parse(await readFile(join(stagingDir, "catalog.json"), "utf8")) as AquazzuraCatalog;
const gitHead = gitRev("HEAD");
const mainSha = gitRev("origin/main");
const evidence = assertAquazzuraStagingEvidence({ catalog, report, gitHead, mainSha });
const result = await applyAquazzuraDelivery({
  root: process.cwd(),
  catalog,
  departments: evidence.departments,
});
if (!result.published) {
  throw new Error("AQUAZZURA_DELIVERY_RETAINED");
}

const release = {
  generatedAt: new Date().toISOString(),
  collectedAt: catalog.collectedAt,
  gitHead,
  mainSha,
  catalogDigest: result.catalogDigest,
  gates: result.gates,
  deliveryAllowed: true,
  source: "https://www.aquazzura.com/eu_en/shoes",
  status: catalog.status,
  sourceReportedTotalAtStart: catalog.sourceReportedTotal,
  sourceReportedTotalAtEnd: catalog.sourceReportedTotalAtEnd,
  pagesVisited: catalog.pagesVisited,
  paginationExhausted: catalog.paginationExhausted,
  listed: catalog.listedCount,
  accepted: catalog.accepted.length,
  excluded: catalog.excluded.length,
  modelFamilies: result.familyCount,
  colorways: result.colorwayCount,
  verifiedNew: result.verifiedNew,
  listedInNewArrivalsShoes: catalog.listedInNewArrivalsShoes,
  activated: true,
  productionCatalog: "brands/aquazzura.json",
  otherCatalogsRewritten: false,
  onboardingQueueChanged: false,
};
await mkdir("data/registry", { recursive: true });
await writeFile("data/registry/aquazzura-release-report.json", `${JSON.stringify(release, null, 2)}\n`);
console.log(JSON.stringify(release, null, 2));
