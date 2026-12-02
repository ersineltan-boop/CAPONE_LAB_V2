/** Publish the validated Hispanitas Women Shoes baseline through the existing activation path.
 * Does not collect sandals, outlet, or men's listings. Keeps the snapshot when the source cannot be verified.
 * Run: npx tsx scripts/publish-hispanitas.ts
 */
import { copyFile, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { collectHispanitas, defaultHispanitasHttp, hispanitasAccessStopped, hispanitasRefreshDecision, parseHispanitasListing } from "../src/collector/hispanitas";
import type { PilotProduct } from "../src/collector/types";
import { activateUniverseBrand, mergeValidatedBrandIntoCatalog, prepareFirstBrandBaseline, rebuildCatalogAfterActivation } from "../src/onboarding/activate";
import { loadQueueFile, saveQueueFile, updateQueueEntry } from "../src/onboarding/queue";
import type { OnboardingAdapterConfig } from "../src/onboarding/types";
import { auditFootwearLeakage, evaluateQualityGate } from "../src/onboarding/validate";
import { readSourceArchive, writeSourceArchive } from "../src/collector/sourceProductArchive";
import { analyzeProducts } from "../src/analysis/analyzeProduct";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hydrateRefreshArchive } from "../src/refresh/refreshArchiveHandoff";
import { filterFamiliesForBrandOfficial } from "../src/source/sourceProductQuery";
import { loadModelFamilies } from "../src/modelFamily/dataset";

const validatedPath = "data/onboarding/validated/hispanitas.json";
const excluded = /\/en\/(?:outlet\/|shoes\/men(?:\/|$)|shoes\/ladies\/(?:sandal|flat-sandal|heeled-sandal|sport-sandals|skingback-sandals)(?:\/|$))/i;

const snapshot = JSON.parse(await readFile(validatedPath, "utf8")) as {
  products: PilotProduct[];
  displayedTotal?: number;
};
let products = prepareFirstBrandBaseline(snapshot.products);
const beforeCount = products.length;

const http = defaultHispanitasHttp();
const listing = await http.fetchText("https://www.hispanitas.com/en/shoes/ladies");
const sourceDenied = hispanitasAccessStopped(listing.status, listing.text) || !listing.ok;
const sourceTotal = sourceDenied ? null : parseHispanitasListing(listing.text).displayedTotal;
let sourceNote = sourceDenied
  ? `Source check stopped at HTTP ${listing.status}; last-good snapshot retained.`
  : `Source first page reports ${sourceTotal} products.`;

if (!sourceDenied && sourceTotal != null && sourceTotal !== beforeCount) {
  const refreshed = await collectHispanitas();
  const refreshedProducts = prepareFirstBrandBaseline(refreshed.products);
  const refreshedQuality = refreshedProducts.length ? evaluateQualityGate(refreshedProducts) : null;
  const accepted = hispanitasRefreshDecision({
    coverageFull: refreshed.errors.length === 0 && refreshed.paginationExhausted === true && refreshedProducts.length === refreshed.sourceReportedProductCount,
    qualityOk: refreshedQuality?.ok === true,
    qualityCompleteness: refreshedQuality?.completeness ?? null,
    firstPageConfirmed: refreshed.firstPageConfirmed,
    accessStopped: refreshed.accessStopped,
  }) === "accept";
  if (accepted) {
    products = refreshedProducts;
    sourceNote = `Source total changed from ${beforeCount} to ${refreshed.sourceReportedProductCount}; refreshed baseline accepted.`;
    await writeFile(validatedPath, `${JSON.stringify({
      generatedAt: new Date().toISOString(),
      source: "hispanitas",
      status: "FULL",
      baseline: true,
      activated: false,
      displayedTotal: refreshed.sourceReportedProductCount,
      products,
    }, null, 2)}\n`);
  } else {
    sourceNote = `Source total ${sourceTotal} did not verify against the ${beforeCount}-product snapshot; last-good snapshot retained.`;
  }
}

const outOfScope = products.filter((product) => excluded.test(product.productUrl));
if (outOfScope.length) throw new Error(`Out-of-scope products: ${outOfScope.length}`);
if (products.some((product) => product.hasNewBadge || product.isNewArrivalsCollection)) {
  throw new Error("First import would enter New Arrivals");
}
if (products.some((product) => (product.images?.length ?? 0) < 2 || !product.imageUrl)) {
  throw new Error("A product is missing its gallery");
}
const leaks = auditFootwearLeakage(products);
if (leaks.length) throw new Error(`Footwear leakage: ${leaks.length}`);
const quality = evaluateQualityGate(products);
if (!quality.ok || quality.completeness !== "FULL" || quality.verifiedNewArrivals !== 0) {
  throw new Error(quality.decisionLog);
}

const backup = await mkdtemp(join(tmpdir(), "hispanitas-catalog-"));
await copyFile("data/multibrand/products.json", join(backup, "products.json"));
await copyFile("data/multibrand/analyzed-products.json", join(backup, "analyzed-products.json"));
const hydrated = await hydrateRefreshArchive(process.cwd());
await mergeValidatedBrandIntoCatalog({
  root: process.cwd(),
  slug: "hispanitas",
  products,
  status: "success",
});
const adapter: OnboardingAdapterConfig = {
  platform: "EXISTING CAPONE ADAPTER",
  strategy: "html-listing",
  sourceUrl: "https://www.hispanitas.com",
  collectionPaths: ["/en/shoes/ladies"],
  footwearPaths: ["/en/shoes/ladies"],
};
await activateUniverseBrand({ root: process.cwd(), slug: "hispanitas", adapter, quality });
await rebuildCatalogAfterActivation(process.cwd());
const queue = await loadQueueFile(process.cwd());
if (!queue) throw new Error("Onboarding queue missing");
await saveQueueFile(process.cwd(), updateQueueEntry(queue, "hispanitas", {
  status: "ACTIVE",
  detectedPlatform: "EXISTING CAPONE ADAPTER",
  collectorStrategy: "html-listing",
  blocker: null,
  productsFound: products.length,
  activatedAt: new Date().toISOString(),
  nextRetryAt: null,
  notes: `${quality.decisionLog}; first import baseline; sandals, outlet, and men's listings excluded`,
}));
const archiveRoot = "data/multibrand/source-archive";
const priorProducts = (await readSourceArchive<PilotProduct>(`${archiveRoot}/products`)).filter((product) => product.source !== "hispanitas");
const priorAnalyzed = (await readSourceArchive<{ source: string }>(`${archiveRoot}/analyzed-products`)).filter((product) => product.source !== "hispanitas");
await writeSourceArchive([...priorProducts, ...products], `${archiveRoot}/products`);
await writeSourceArchive([...priorAnalyzed, ...analyzeProducts(products as never)], `${archiveRoot}/analyzed-products`);
await copyFile(join(backup, "products.json"), "data/multibrand/products.json");
await copyFile(join(backup, "analyzed-products.json"), "data/multibrand/analyzed-products.json");

const families = filterFamiliesForBrandOfficial(await loadModelFamilies({ allowMonolithFallback: false }), "HISPANITAS");
const galleryFamilies = families.filter((family) => (family.representativeImages?.length ?? 0) + (family.representativeImage ? 1 : 0) > 1);
const categories = [...new Set(families.map((family) => family.primaryCategory))].sort();
const report = {
  generatedAt: new Date().toISOString(),
  sourceNote,
  hydratedFrom: hydrated.source,
  products: products.length,
  modelFamilies: families.length,
  qualityFamilies: quality.families,
  galleryFamilies: galleryFamilies.length,
  verifiedNewArrivals: quality.verifiedNewArrivals,
  categories,
  scope: "https://www.hispanitas.com/en/shoes/ladies",
  excluded: ["sandals", "outlet", "men"],
};
await writeFile("data/registry/hispanitas-release-report.json", `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
