import { spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BRAND_ONBOARDING_LANE_ID, buildRefreshCyclePlan } from "../src/refresh/refreshCycle";
import { hydrateRefreshArchive } from "../src/refresh/refreshArchiveHandoff";
import { transactionalRefreshLane } from "../src/refresh/transactionalLane";
import { cycleCatalogSnapshot } from "../src/refresh/cycleCatalogSnapshot";
import { MARKETPLACE_REFRESH_STATUS_PATH, type MarketplaceRefreshAttempt } from "../src/catalog/types";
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
// Source publishers isolate failures; lane rollback remains for process/runtime failures.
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
const outcomes: Array<{ id: string; startedAt: string; finishedAt: string; status: string; reports: string[] }> = [];
for (const lane of plan.lanes) {
  console.log(`\nCAPONE refresh lane: ${lane.id}`);
  const startedAt = new Date().toISOString();
  const freshReports: string[] = [];
  const succeeded = await transactionalRefreshLane(root, protectedPaths, async () => {
    const isOnboarding = lane.id === BRAND_ONBOARDING_LANE_ID;
    const queue = isOnboarding ? await loadQueueFile(root) : null;
    const now = new Date();
    const vagabond = queue && selectQueueCandidates(queue, { only: [VAGABOND_SLUG], scheduled: true, now })[0];
    // The US catalog needs at least 38 minutes at the official ten-second crawl delay.
    const onboardingMinutes = vagabond?.sourceUrl === VAGABOND_ORIGIN && isRetryDue(vagabond.nextRetryAt, now) ? 80 : 25;
    const deadline = isOnboarding ? Date.now() + onboardingMinutes * 60 * 1000 : collectionDeadline;
    const previousModels = isOnboarding ? (await cycleCatalogSnapshot(root)).modelIds : [];
    let succeeded = true;
    for (const command of lane.scripts) {
      const args = command[0] === "onboard-brands.ts" && restored.source === "archive"
        ? [...command, "--archive-delivery"] : command;
      if (!run(args, {}, deadline, isOnboarding ? onboardingMinutes : 45)) { succeeded = false; break; }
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
    if (succeeded && isOnboarding) {
      const report = JSON.parse(await readFile(join(root, REPORT_PATH), "utf8")) as BrandOnboardingReportFile;
      if (freshReports.length !== lane.reports.length) throw new Error("Candidate scan did not produce both current reports.");
      if (report.summary.activated > 0) {
        await buildRefreshCyclePlan(root);
        const deliveredModels = new Set((await cycleCatalogSnapshot(root)).modelIds);
        if (previousModels.some((id) => !deliveredModels.has(id))) {
          throw new Error("Candidate activation would remove existing catalog models.");
        }
      }
    }
    return succeeded;
  });
  if (lane.id === "marketplaces" && freshReports.includes("marketplaces-0.json")) {
    const { gates } = JSON.parse(await readFile(join(audit, "marketplaces-0.json"), "utf8")) as {
      gates: MarketplaceGateReport[];
    };
    const at = new Date().toISOString();
    const attempts: Record<string, MarketplaceRefreshAttempt> = {};
    for (const id of lane.marketplaces) {
      const sourceGates = gates.filter(gate => gate.sourceId === id);
      const outcome = succeeded && sourceGates.some(gate => gate.accepted) ? "updated"
        : sourceGates.some(gate => gate.retryWindow?.probedThisRun === false ||
          gate.collectorErrors?.some(error => /HTTP\s*(401|403|429)\b|access|human verification/i.test(error))) ? "access"
        : sourceGates.length && !sourceGates.some(gate => gate.accepted) ? "verification" : "error";
      attempts[id] = { at, outcome };
    }
    await writeFile(join(root, MARKETPLACE_REFRESH_STATUS_PATH), JSON.stringify(attempts, null, 2) + "\n");
  }
  outcomes.push({ id: lane.id, startedAt, finishedAt: new Date().toISOString(), status: succeeded ? "COLLECTED_PENDING_PUBLICATION" : "FAILED_LAST_GOOD_PRESERVED", reports: freshReports });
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
