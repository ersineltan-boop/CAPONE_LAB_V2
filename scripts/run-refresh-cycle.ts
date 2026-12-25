import { spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BRAND_ONBOARDING_LANE_ID, buildRefreshCyclePlan } from "../src/refresh/refreshCycle";
import { hydrateRefreshArchive } from "../src/refresh/refreshArchiveHandoff";
import { transactionalRefreshLane } from "../src/refresh/transactionalLane";
import { cycleCatalogSnapshot, cycleModelIds } from "../src/refresh/cycleCatalogSnapshot";
import { retainArchivedModels } from "../src/refresh/retainArchivedModels";
import { recordMarketplaceAttempts } from "../src/refresh/marketplaceAttempts";
import { persistCharlotteStoneRetry } from "../src/collector/charlotteStoneRetry";
import { recordOfficialChecks } from "../src/refresh/officialChecks";
import type { MarketplaceGateReport } from "../src/marketplaces/automation";
import { ADAPTERS_PATH, REPORT_PATH } from "../src/onboarding/policy";
import type { BrandOnboardingReportFile } from "../src/onboarding/types";
import { isRetryDue, selectQueueCandidates } from "../src/onboarding/selection";
import { loadQueueFile } from "../src/onboarding/queue";
import { VAGABOND_ORIGIN, VAGABOND_SLUG } from "../src/collector/vagabond";

const root = process.cwd();
const audit = join(root, "logs/refresh-cycle");
await mkdir(audit, { recursive: true });
const plan = await buildRefreshCyclePlan(root);
await writeFile(join(audit, "plan.json"), JSON.stringify(plan, null, 2));
if (process.argv.includes("--plan-only")) {
  console.log(`All ${plan.activeBrands.length} brands and ${plan.activeMarketplaces.length} marketplaces are covered.`);
  process.exit(0);
}
// A missing or corrupt archive part rejects the run before the working files change.
const restored = await hydrateRefreshArchive(root);
console.log(`Catalog working files: ${JSON.stringify(restored)}`);
const baseline = await cycleCatalogSnapshot(root);
await writeFile(join(audit, "baseline.json"), JSON.stringify(baseline));
// Check for identity loss before releasing each lane's rollback snapshot.
// Keep the final archive identity gate even when every collection lane completes.
const protectedPaths = ["data/multibrand", "data/brands/wave50/last-good", "data/onboarding/validated", "data/registry", "src/registry/data/brands.ts", ADAPTERS_PATH];
// Leave time for the single test/build and guarded Preview/Production publication.
const collectionDeadline = Date.now() + 210 * 60 * 1000;
function run(args: string[], env: Record<string, string> = {}, deadline = collectionDeadline, maxMinutes = 45): boolean {
  const remaining = deadline - Date.now();
  if (remaining <= 0) { console.error("Cycle collection budget exhausted; preserve this lane's last-good."); return false; }
  const result = spawnSync(process.execPath, ["--import", "tsx", `scripts/${args[0]}`, ...args.slice(1)], {
    cwd: root, stdio: "inherit", timeout: Math.min(maxMinutes * 60 * 1000, remaining),
    env: { ...process.env, ...env, CAPONE_REFRESH_MARKETPLACES: "false" },
  });
  return result.status === 0;
}
const outcomes: Array<{ id: string; startedAt: string; finishedAt: string; status: string; reports: string[]; retainedModelIds: string[] }> = [];
let previousModels = baseline.modelIds;
for (const lane of plan.lanes) {
  console.log(`\nCAPONE refresh lane: ${lane.id}`);
  const startedAt = new Date().toISOString();
  const freshReports: string[] = [];
  let retainedModelIds: string[] = [];
  const succeeded = await transactionalRefreshLane(root, protectedPaths, async (snapshot) => {
    const isOnboarding = lane.id === BRAND_ONBOARDING_LANE_ID;
    const queue = isOnboarding ? await loadQueueFile(root) : null;
    const now = new Date();
    const vagabond = queue && selectQueueCandidates(queue, { only: [VAGABOND_SLUG], scheduled: true, now })[0];
    // The US catalog needs at least 38 minutes at the official ten-second crawl delay.
    const onboardingMinutes = vagabond?.sourceUrl === VAGABOND_ORIGIN && isRetryDue(vagabond.nextRetryAt, now) ? 80 : 25;
    const deadline = isOnboarding ? Date.now() + onboardingMinutes * 60 * 1000 : collectionDeadline;
    let succeeded = true;
    for (const command of lane.scripts) {
      const args = command[0] === "onboard-brands.ts" && restored.source === "archive"
        ? [...command, "--archive-delivery"] : command;
      if (!run(args, {}, deadline, isOnboarding ? onboardingMinutes : (lane.maxMinutes ?? 45))) { succeeded = false; break; }
    }
    // Marketplace collection stages raw products; rebuild its accepted deliveries once.
    if (succeeded && lane.id === "marketplaces") {
      const report = JSON.parse(await readFile(join(root, lane.reports[0]!), "utf8")) as {
        acceptedSources: string[];
        gates: MarketplaceGateReport[];
      };
      if (report.acceptedSources.length) {
        const authoritativeSources = report.gates
          .filter(gate => gate.accepted && gate.publicationCoverage === 'FULL')
          .map(gate => gate.sourceId);
        for (const script of ["analyze-multibrand.ts", "build-model-families.ts", "source-coverage.ts", "taxonomy-qa.ts"]) {
          if (!run([script], { CAPONE_AUTHORITATIVE_MARKETPLACE_SOURCES: authoritativeSources.join(",") })) { succeeded = false; break; }
        }
      }
    }
    for (const [index, path] of lane.reports.entries()) {
      try {
        const body = await readFile(join(root, path), "utf8");
        const report = JSON.parse(body);
        const timestamp = report.generatedAt ?? report.startedAt ?? report.runStartedAt ?? report.collectedAt;
        if (!timestamp || !Number.isFinite(Date.parse(timestamp)) || Date.parse(timestamp) < Date.parse(startedAt)) continue;
        const name = `${lane.id}-${index}.json`;
        await writeFile(join(audit, name), body);
        freshReports.push(name);
      } catch { /* Missing evidence is explicitly reported, never treated as fresh. */ }
    }
    if (succeeded && lane.id === "official-brands" && freshReports.includes("official-brands-0.json")) {
      const report = JSON.parse(await readFile(join(audit, "official-brands-0.json"), "utf8"));
      await recordOfficialChecks(root, report, lane.brands, startedAt);
    }
    if (succeeded && isOnboarding) {
      const report = JSON.parse(await readFile(join(root, REPORT_PATH), "utf8")) as BrandOnboardingReportFile;
      if (freshReports.length !== lane.reports.length) throw new Error("Candidate scan did not produce both current reports.");
      if (report.summary.activated > 0) await buildRefreshCyclePlan(root);
    }
    if (!succeeded) return false;
    const checked = await retainArchivedModels({
      root, snapshot, brands: lane.brands, previousModels, readIds: () => cycleModelIds(root),
    });
    previousModels = checked.modelIds;
    retainedModelIds = checked.retainedModelIds;
    return true;
  });
  if (["marketplaces", "browns"].includes(lane.id) && freshReports.includes(`${lane.id}-0.json`)) {
    const report = JSON.parse(await readFile(join(audit, `${lane.id}-0.json`), "utf8"));
    await recordMarketplaceAttempts(root, report, succeeded);
  }
  // A failed Charlotte Stone access attempt still sets its source-only retry window.
  // The protected catalog was rolled back; persist only authenticated fresh retry evidence copied by the lane.
  if (lane.id === "charlotte-stone" && freshReports.includes("charlotte-stone-1.json")) {
    const retry = JSON.parse(await readFile(join(audit, "charlotte-stone-1.json"), "utf8"));
    await persistCharlotteStoneRetry(root, retry);
  }
  outcomes.push({ id: lane.id, startedAt, finishedAt: new Date().toISOString(), status: succeeded ? "COLLECTED_PENDING_PUBLICATION" : "FAILED_LAST_GOOD_PRESERVED", reports: freshReports, retainedModelIds });
  const report = { ...plan, finishedAt: new Date().toISOString(), publication: "PENDING_VALIDATION", outcomes };
  await writeFile(join(audit, "report.json"), JSON.stringify(report, null, 2));
}
console.log(`Cycle collected: ${outcomes.filter((lane) => lane.status.startsWith("COLLECTED")).length}/${plan.lanes.length} lanes. Publication requires tests, build and Vercel verification.`);
const candidate = await cycleCatalogSnapshot(root);
const previousIds = new Set(baseline.modelIds);
const retainedIds = new Set(candidate.modelIds);
const catalog = {
  before: { totalModels: baseline.totalModels, verifiedNewModels: baseline.verifiedNewModels, visualModels: baseline.visualModels, visualVerifiedNewModels: baseline.visualVerifiedNewModels, sourceNew: baseline.sourceNew },
  candidate: { totalModels: candidate.totalModels, verifiedNewModels: candidate.verifiedNewModels, visualModels: candidate.visualModels, visualVerifiedNewModels: candidate.visualVerifiedNewModels, sourceNew: candidate.sourceNew },
  addedModels: candidate.modelIds.filter((id) => !previousIds.has(id)).length,
  missingPreviousModels: baseline.modelIds.filter((id) => !retainedIds.has(id)),
};
const report = { ...plan, finishedAt: new Date().toISOString(), publication: "PENDING_VALIDATION", outcomes, catalog };
await writeFile(join(audit, "report.json"), JSON.stringify(report, null, 2));
if (catalog.missingPreviousModels.length) throw new Error(`Refusing delivery: ${catalog.missingPreviousModels.length} archived model identities missing.`);
