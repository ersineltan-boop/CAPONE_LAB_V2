/** Scheduled AQUAZZURA refresh. Publishes the official shard only when every named gate passes.
 * A partial or blocked collect leaves the previous families and galleries in place.
 * Run: npx tsx scripts/refresh-aquazzura.ts
 */
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";

import { defaultOnboardingHttp } from "../src/onboarding/http";
import {
  AQUAZZURA_EXCLUDED_DEPARTMENTS,
  collectAquazzuraWomensShoes,
  fetchAquazzuraCategoryTotal,
} from "../src/brands/aquazzura/index";
import { aquazzuraDeliveryAllowed } from "../src/brands/aquazzura/delivery";
import { applyAquazzuraDelivery } from "../src/collector/aquazzuraDelivery";

function gitRev(ref: string): string {
  return execFileSync("git", ["rev-parse", ref], { encoding: "utf8" }).trim();
}

const http = defaultOnboardingHttp;
const catalog = await collectAquazzuraWomensShoes(http);
const departments = [];
for (const department of AQUAZZURA_EXCLUDED_DEPARTMENTS) {
  const count = await fetchAquazzuraCategoryTotal(http, department.id);
  departments.push({
    id: department.id,
    name: department.name,
    path: department.path,
    reason: department.reason,
    sourceTotal: count.total,
    acceptedOverlap: catalog.accepted.filter((product) => product.categoryIds.includes(department.id)).length,
    status: count.status,
  });
}

const result = await applyAquazzuraDelivery({
  root: process.cwd(),
  catalog,
  departments,
});
const report = {
  generatedAt: new Date().toISOString(),
  gitHead: gitRev("HEAD"),
  mainSha: gitRev("origin/main"),
  catalogDigest: result.catalogDigest,
  published: result.published,
  retainedPrevious: result.retainedPrevious,
  gates: result.gates,
  deliveryAllowed: aquazzuraDeliveryAllowed(result.gates),
  status: catalog.status,
  blocker: catalog.blocker,
  sourceReportedTotalAtStart: catalog.sourceReportedTotal,
  sourceReportedTotalAtEnd: catalog.sourceReportedTotalAtEnd,
  pagesVisited: catalog.pagesVisited,
  paginationExhausted: catalog.paginationExhausted,
  listed: catalog.listedCount,
  accepted: catalog.accepted.length,
  excluded: catalog.excluded.length,
  families: result.familyCount || catalog.families,
  colorways: result.published ? result.colorwayCount : catalog.accepted.length,
  verifiedNew: result.verifiedNew,
  listedInNewArrivalsShoes: catalog.listedInNewArrivalsShoes,
  departments,
  errors: catalog.errors,
};
await mkdir("data/registry", { recursive: true });
await writeFile("data/registry/aquazzura-staging-report.json", `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({
  published: result.published,
  retainedPrevious: result.retainedPrevious,
  gates: result.gates,
  catalogDigest: result.catalogDigest,
}, null, 2));
if (!result.published && !result.retainedPrevious) process.exitCode = 1;
