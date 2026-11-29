import { collectModaOperandiCandidate } from "../src/marketplaces/modaOperandiCandidate";
import { appendFile, mkdir, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { FARFETCH_ID } from "../src/collector/farfetch";
import {collectFarfetchCategories} from "../src/collector/farfetchCategories";
import {collectFarfetchMuleCandidate} from "../src/collector/farfetchMuleRefresh";
import {recordSourceRetry, sourceRetryPause} from "../src/collector/sourceRetry";
import { publishMarketplaceDelivery,loadMarketplaceDeliveries } from "../src/collector/marketplaceDelivery";
import { collect24S } from "../src/collector/twentyFourS";
import { FREE_PEOPLE_ID } from "../src/collector/freePeople";
import { collectFreePeopleWithBrowser } from "../src/collector/freePeopleBrowser";
import { collectLevelShoes, LEVEL_SHOES_ID } from "../src/collector/levelShoes";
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

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ARTIFACT_DIR = join(ROOT, "data", "onboarding", "staging", "marketplace-refresh");
const REPORT_PATH = join(ARTIFACT_DIR, "report.json");
const PROGRESS_DIR = join(ROOT, "logs/marketplace-progress");
const COOLDOWN_SOURCES = new Set([FARFETCH_ID, LEVEL_SHOES_ID, FREE_PEOPLE_ID, '24s', THE_WEBSTER_ID, 'net-a-porter', 'moda-operandi']);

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

async function collectCandidate(sourceId: AutomatedMarketplaceId): Promise<MarketplaceRefreshCandidate> {
  if (sourceId === "moda-operandi") return collectModaOperandiCandidate();
  if (sourceId === "net-a-porter") return collectNetAPorterCandidate();
  if (sourceId === '24s') {
    const result = await collect24S();
    return {
      sourceId, products: result.products,
      coverageStatus: result.coverage.status as MarketplaceRefreshCandidate['coverageStatus'],
      sourceTotal: result.coverage.sourceReportedProductCount,
      rawCollected: result.coverage.rawProductCount,
      eligibleTotal: result.coverage.acceptedProductCount - excludedCount(result.products),
      paginationExhausted: result.coverage.pagesTraversed === result.coverage.expectedPages,
      errors: result.coverage.errors,
    };
  }
  if (sourceId === LEVEL_SHOES_ID) {
    const result = await collectLevelShoes({ enrichDetails: false });
    const excluded = excludedCount(result.products);
    return {
      sourceId,
      products: result.products,
      coverageStatus: result.coverageStatus,
      sourceTotal: result.sourceReportedProductCount,
      rawCollected: result.uniqueSourceProducts,
      eligibleTotal: result.sourceReportedProductCount === null
        ? null
        : Math.max(0, result.sourceReportedProductCount - excluded),
      paginationExhausted: result.paginationExhausted,
      errors: result.errors,
      newnessVerified: result.coverageStatus === "FULL",
    };
  }

  if (sourceId === FARFETCH_ID) {
    const result = await collectFarfetchCategories({directory: join(PROGRESS_DIR, 'farfetch-categories'),budgetMs:8*60_000});
    await writeJson(join(ARTIFACT_DIR, "farfetch-progress.json"), {...result, products: undefined});
    return {
      sourceId,
      products: result.products,
      coverageStatus: result.coverageStatus,
      sourceTotal: result.sourceReportedProductCount,
      rawCollected: result.rawSourceProducts,
      publicationMode:result.coverageStatus === 'PARTIAL' && result.verifiedScopes.length ? 'verified-categories' : undefined,
      verifiedScopes:result.verifiedScopes,
      eligibleTotal:result.coverageStatus === 'FULL' ? result.sourceReportedProductCount! - excludedCount(result.products) : result.products.length - excludedCount(result.products),
      paginationExhausted: result.paginationExhausted,
      errors: result.errors,
      collectionProgress: result.progress,
    };
  }

  if (sourceId === FREE_PEOPLE_ID) {
    const result = await collectFreePeopleWithBrowser({ headless: true, allowHeadedRetry: false });
    await writeJson(join(ARTIFACT_DIR, "free-people-collection-diagnostics.json"), {...result, products: undefined});
    const excluded = excludedCount(result.products);
    const full =
      result.status === "COLLECTED" &&
      result.paginationExhausted &&
      result.sourceReportedProductCount !== null &&
      result.products.length >= result.sourceReportedProductCount &&
      result.errors.length === 0;
    return {
      sourceId,
      products: result.products,
      coverageStatus: full ? "FULL" : result.products.length > 0 ? "PARTIAL" : "FAILED",
      sourceTotal: result.sourceReportedProductCount,
      rawCollected: result.products.length,
      eligibleTotal: result.sourceReportedProductCount === null
        ? null
        : Math.max(0, result.sourceReportedProductCount - excluded),
      paginationExhausted: result.paginationExhausted,
      errors: result.errors,
    };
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
    console.log(`\nCollecting ${sourceId}...`);
    let candidate: MarketplaceRefreshCandidate;
    try {
      const usesCooldown = COOLDOWN_SOURCES.has(sourceId);
      const paused = usesCooldown && !process.argv.includes('--retry-blocked') ? await sourceRetryPause(PROGRESS_DIR, sourceId) : null;
      if (paused) {
        candidate = failedCandidate(sourceId, `SOURCE_ACCESS_PAUSED: last check ${paused.checkedAt}; retry allowed from ${paused.retryAt}; ${paused.reason}`);
        candidate.retryWindow = {...paused, probedThisRun:false};
        await writeJson(join(ARTIFACT_DIR, `${sourceId}-retry.json`), candidate.retryWindow);
      } else {
        candidate = await collectCandidate(sourceId);
        if (usesCooldown) {
          candidate.retryWindow = {...await recordSourceRetry(PROGRESS_DIR, sourceId, candidate.errors), probedThisRun:true};
          await writeJson(join(ARTIFACT_DIR, `${sourceId}-retry.json`), candidate.retryWindow);
        }
      }
    } catch (error) {
      candidate = failedCandidate(sourceId, error);
      if (COOLDOWN_SOURCES.has(sourceId)) await recordSourceRetry(PROGRESS_DIR, sourceId, candidate.errors);
    }
    await publish(candidate);
    // Keep independently complete categories and product-page proofs separate.
    // The second append reads the just-published archive, so neither loses the other.
    // Shared access blocks always stop further requests for this source.
    if(sourceId===FARFETCH_ID&&!await sourceRetryPause(PROGRESS_DIR,sourceId)) {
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
