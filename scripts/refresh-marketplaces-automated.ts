import { collectModaOperandiCandidate } from "../src/marketplaces/modaOperandiCandidate";
import { appendFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { FARFETCH_ID } from "../src/collector/farfetch";
import {collectFarfetchCategories, type FarfetchVerifiedBatch} from "../src/collector/farfetchCategories";
import {collectFarfetchMuleCandidate} from "../src/collector/farfetchMuleRefresh";
import {recordSourceRetry, sourceRetryPause, supportsSourceRetry} from "../src/collector/sourceRetry";
import { publishMarketplaceDelivery,loadMarketplaceDeliveries } from "../src/collector/marketplaceDelivery";
import { collect24SCandidate } from "../src/collector/twentyFourS";
import { FREE_PEOPLE_ID } from "../src/collector/freePeople";
import { LEVEL_SHOES_ID } from "../src/collector/levelShoes";
import { collectLevelShoesCandidate } from "../src/marketplaces/levelShoesCandidate";
import { collectTheWebster, collectTheWebsterSubset, THE_WEBSTER_ID } from "../src/collector/theWebster";
import type { PilotProduct } from "../src/collector/types";
import {
  AUTOMATED_MARKETPLACE_IDS,
  evaluateMarketplaceCandidate,
  type AutomatedMarketplaceId,
  type MarketplaceGateReport,
  type MarketplaceRefreshCandidate,
} from "../src/marketplaces/automation";
import { isExcludedMarketplaceBrand } from "../src/marketplaces/marketplacePolicy";
import { collectNetAPorterCandidate } from "../src/marketplaces/netAPorterCandidate";
import { MARKETPLACE_REFRESH_STATUS_PATH, type MarketplaceRefreshAttempt } from "../src/catalog/types";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ARTIFACT_DIR = join(ROOT, "data", "onboarding", "staging", "marketplace-refresh");
const REPORT_PATH = join(ARTIFACT_DIR, "report.json");
const PROGRESS_DIR = join(ROOT, "logs/marketplace-progress");
const FREE_PEOPLE_FEED_PENDING = "AUTHORIZATION_PENDING: Free People Product Catalog access is not approved; no storefront requests made";

interface MarketplaceAutomationReport {
  schemaVersion: 1;
  startedAt: string;
  finishedAt: string;
  approvedSources: readonly AutomatedMarketplaceId[];
  discoveryEnabled: false;
  excludedMarketplaceIds: readonly ["amazon", "emag", "trendyol", "otto"];
  dataChanged: boolean;
  acceptedSources: string[];
  preservedSources: string[];
  gates: MarketplaceGateReport[];
}

async function atomicWrite(path: string, body: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, body, "utf8");
  await rename(temporary, path);
}

async function writeJson(path: string, value: unknown): Promise<void> {
  await atomicWrite(path, `${JSON.stringify(value, null, 2)}\n`);
}

function excludedCount(products: readonly PilotProduct[]): number {
  return products.filter((product) => isExcludedMarketplaceBrand(product.brand)).length;
}

function farfetchCandidate(result: Awaited<ReturnType<typeof collectFarfetchCategories>> | FarfetchVerifiedBatch): MarketplaceRefreshCandidate {
  return {
    sourceId: FARFETCH_ID,
    products: result.products,
    coverageStatus: result.coverageStatus,
    sourceTotal: result.sourceReportedProductCount,
    rawCollected: result.rawSourceProducts,
    publicationMode: result.coverageStatus === "PARTIAL" && result.verifiedScopes.length ? "verified-categories" : undefined,
    verifiedScopes: result.verifiedScopes,
    eligibleTotal: (result.coverageStatus === "FULL" ? result.sourceReportedProductCount! : result.products.length) - excludedCount(result.products),
    paginationExhausted: result.paginationExhausted,
    errors: result.errors,
    collectionProgress: result.progress,
  };
}

async function collectCandidate(
  sourceId: AutomatedMarketplaceId, saveBatch: (candidate: MarketplaceRefreshCandidate) => void,
): Promise<MarketplaceRefreshCandidate> {
  if (sourceId === "moda-operandi") return collectModaOperandiCandidate();
  if (sourceId === "net-a-porter") return collectNetAPorterCandidate();
  if (sourceId === "24s") return collect24SCandidate();
  if (sourceId === LEVEL_SHOES_ID) return collectLevelShoesCandidate();
  if (sourceId === FARFETCH_ID) {
    let verified: FarfetchVerifiedBatch | undefined;
    const result = await collectFarfetchCategories({
      directory: join(PROGRESS_DIR, "farfetch-categories"), budgetMs: 8 * 60_000,
      onVerifiedBatch(batch) { verified = batch; },
    });
    await writeJson(join(ARTIFACT_DIR, "farfetch-progress.json"), {...result, products: undefined});
    if (result.blocked && verified) saveBatch(farfetchCandidate(verified));
    return farfetchCandidate(result);
  }

  if (sourceId === FREE_PEOPLE_ID) {
    // The storefront disallows automated extraction. Resume this source only
    // after the authorized Product Catalog feed and its usage terms are approved.
    return failedCandidate(sourceId, FREE_PEOPLE_FEED_PENDING);
  }

  if (process.argv.includes('--the-webster-subset')) {
    const { candidate, unmappedProducts, checkedAt } = await collectTheWebsterSubset();
    await writeJson(join(ARTIFACT_DIR, 'the-webster-unmapped.json'), { checkedAt, products: unmappedProducts });
    return candidate;
  }
  const result = await collectTheWebster();
  return {
    sourceId: THE_WEBSTER_ID,
    products: result.products,
    coverageStatus: result.coverage.status,
    sourceTotal: result.coverage.sourceTotal,
    rawCollected: result.coverage.rawCollected,
    eligibleTotal: result.coverage.eligibleTotal,
    paginationExhausted: result.coverage.paginationExhausted,
    errors: result.coverage.errors,
    preExcludedByPolicy: result.coverage.excludedByPolicy,
    newnessVerified: result.coverage.errors.length === 0,
  };
}

function failedCandidate(sourceId: AutomatedMarketplaceId, error: unknown): MarketplaceRefreshCandidate {
  return {
    sourceId,
    products: [],
    coverageStatus: "FAILED",
    sourceTotal: null,
    rawCollected: 0,
    eligibleTotal: null,
    paginationExhausted: false,
    errors: [error instanceof Error ? error.message : String(error)],
  };
}

async function main(): Promise<void> {
  const startedAt = new Date().toISOString();
  const gates: MarketplaceGateReport[] = [];
  let supplementalChanged = false;
  const publishedAttempts = await readFile(join(ROOT, MARKETPLACE_REFRESH_STATUS_PATH), "utf8")
    .then(body => JSON.parse(body) as Record<string, MarketplaceRefreshAttempt>)
    .catch(error => {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return {} as Record<string, MarketplaceRefreshAttempt>;
      throw error;
    });

  await mkdir(ARTIFACT_DIR, { recursive: true });
  console.log("=== CAPONE approved marketplace refresh ===");
  console.log(`Sources: ${AUTOMATED_MARKETPLACE_IDS.join(", ")}`);
  console.log("Automatic site discovery: disabled");

  const publish = async (candidate:MarketplaceRefreshCandidate, artifactId=candidate.sourceId) => {
    const origins: Record<string, string> = {"24s": "https://www.24s.com", "level-shoes": "https://www.levelshoes.com",
      "farfetch": "https://www.farfetch.com", "free-people": "https://www.freepeople.com", "the-webster": "https://thewebster.com",
      "net-a-porter": "https://www.net-a-porter.com", "moda-operandi": "https://www.modaoperandi.com"};
    let decision;
    try {decision=await publishMarketplaceDelivery(ROOT,candidate,origins[candidate.sourceId]);}
    catch(error){decision=evaluateMarketplaceCandidate({candidate:failedCandidate(candidate.sourceId,error),previousLastGood:[]});}
    gates.push(decision.report);
    await writeJson(join(ARTIFACT_DIR,`${artifactId}-gate.json`),decision.report);
    await writeJson(join(ARTIFACT_DIR,`${artifactId}-quarantine.json`),decision.quarantined);
    supplementalChanged ||= decision.report.accepted;
    console.log(`${artifactId}: ${decision.report.accepted ? decision.report.publicationCoverage + " delivery accepted" : "last-good preserved (" + decision.report.reasons.join("; ") + ")"}.`);
  };

  for (const sourceId of AUTOMATED_MARKETPLACE_IDS) {
    if (sourceId === FREE_PEOPLE_ID) {
      console.log(`\nAwaiting authorized Product Catalog feed for ${sourceId}...`);
      const candidate = failedCandidate(sourceId, FREE_PEOPLE_FEED_PENDING);
      // No source check happened. Preserve the last real attempt time and the
      // existing access retry state instead of inventing a new probe.
      candidate.retryWindow = {probedThisRun: false, reason: "AUTHORIZATION_PENDING"};
      await publish(candidate);
      continue;
    }
    console.log(`\nCollecting ${sourceId}...`);
    let candidate: MarketplaceRefreshCandidate;
    let verifiedBeforeBlock: MarketplaceRefreshCandidate | undefined;
    const usesCooldown = supportsSourceRetry(sourceId);
    try {
      const lastPublishedAt = publishedAttempts[sourceId]?.outcome === "updated" ? publishedAttempts[sourceId].at : undefined;
      const paused = usesCooldown && !process.argv.includes('--retry-blocked')
        ? await sourceRetryPause(PROGRESS_DIR, sourceId, Date.now(), lastPublishedAt) : null;
      if (paused) {
        candidate = failedCandidate(sourceId, `SOURCE_ACCESS_PAUSED: last check ${paused.checkedAt}; retry allowed from ${paused.retryAt}; ${paused.reason}`);
        candidate.retryWindow = {...paused, probedThisRun:false};
        await writeJson(join(ARTIFACT_DIR, `${sourceId}-retry.json`), candidate.retryWindow);
      } else {
        candidate = await collectCandidate(sourceId, batch => { verifiedBeforeBlock = batch; }).catch(error => failedCandidate(sourceId, error));
        if (usesCooldown) {
          candidate.retryWindow = {...await recordSourceRetry(PROGRESS_DIR, sourceId, candidate.errors), probedThisRun:true};
          await writeJson(join(ARTIFACT_DIR, `${sourceId}-retry.json`), candidate.retryWindow);
        }
      }
    } catch (error) {
      candidate = failedCandidate(sourceId, error);
    }
    // A later denial stops all requests. Only the already complete, immutable
    // category snapshot may proceed, under the normal independent archive gate.
    if (verifiedBeforeBlock && candidate.retryWindow?.probedThisRun === true) {
      await publish({
        ...verifiedBeforeBlock,
        retryWindow: { ...candidate.retryWindow, checkedAt: verifiedBeforeBlock.verifiedScopes?.at(-1)?.checkedAt },
      }, "farfetch-verified-before-block");
    }
    await publish(candidate);
    // Keep independently complete categories and product-page proofs separate.
    // The second append reads the just-published archive, so neither loses the other.
    // Shared access blocks always stop further requests for this source.
    if (sourceId === FARFETCH_ID && !verifiedBeforeBlock && candidate.retryWindow?.probedThisRun === true && !await sourceRetryPause(PROGRESS_DIR,sourceId)) {
      let productsCandidate:MarketplaceRefreshCandidate;
      try {
        productsCandidate=await collectFarfetchMuleCandidate({directory:join(PROGRESS_DIR,'farfetch-mule-products'),budgetMs:12*60_000,concurrency:2,
          previousProducts:(await loadMarketplaceDeliveries(ROOT)).find(d=>d.sourceId===sourceId)?.products});
      }catch(error){productsCandidate=failedCandidate(sourceId,error);}
      productsCandidate.retryWindow={...await recordSourceRetry(PROGRESS_DIR,sourceId,productsCandidate.errors),probedThisRun:true};
      await writeJson(join(ARTIFACT_DIR,'farfetch-products-progress.json'),productsCandidate.collectionProgress??{});
      await publish(productsCandidate,'farfetch-products');
    }
  }

  const dataChanged = supplementalChanged;

  const report: MarketplaceAutomationReport = {
    schemaVersion: 1,
    startedAt,
    finishedAt: new Date().toISOString(),
    approvedSources: AUTOMATED_MARKETPLACE_IDS,
    discoveryEnabled: false,
    excludedMarketplaceIds: ["amazon", "emag", "trendyol", "otto"],
    dataChanged,
    acceptedSources: [...new Set(gates.filter((gate) => gate.accepted).map((gate) => gate.sourceId))],
    preservedSources: [...new Set(gates.filter((gate) => !gate.accepted && !gates.some(other=>other.sourceId===gate.sourceId&&other.accepted)).map((gate) => gate.sourceId))],
    gates,
  };
  await writeJson(REPORT_PATH, report);

  if (process.env.GITHUB_OUTPUT) {
    await appendFile(process.env.GITHUB_OUTPUT, `data_changed=${String(dataChanged)}\n`, "utf8");
    await appendFile(process.env.GITHUB_OUTPUT, `accepted_sources=${report.acceptedSources.join(",")}\n`, "utf8");
    await appendFile(process.env.GITHUB_OUTPUT, `preserved_sources=${report.preservedSources.join(",")}\n`, "utf8");
  }
  console.log(JSON.stringify(report, null, 2));
  if (!report.acceptedSources.length) throw new Error("NO_UPDATE: every source preserved last-good; no marketplace refresh was accepted.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
