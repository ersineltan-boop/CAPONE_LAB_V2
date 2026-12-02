/** Publish the validated UNISA en-GB women's footwear baseline through the existing activation path.
 * A failed source check keeps the production catalog and the last-good snapshot.
 * Run: npx tsx scripts/publish-unisa.ts
 */
import { copyFile, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { analyzeProducts } from "../src/analysis/analyzeProduct";
import { readSourceArchive, writeSourceArchive } from "../src/collector/sourceProductArchive";
import type { PilotProduct } from "../src/collector/types";
import { collectUnisa, UNISA_LISTING_URL, unisaRefreshDecision } from "../src/collector/unisa";
import { activateUniverseBrand, mergeValidatedBrandIntoCatalog, prepareFirstBrandBaseline, rebuildCatalogAfterActivation } from "../src/onboarding/activate";
import { loadQueueFile, mergeQueueWithUniverseCandidates, saveQueueFile, updateQueueEntry } from "../src/onboarding/queue";
import type { OnboardingAdapterConfig } from "../src/onboarding/types";
import { auditFootwearLeakage, evaluateOfficialSourceCoverage, evaluateQualityGate } from "../src/onboarding/validate";
import type { BrandUniverseFile } from "../src/registry/build/types";
import { hydrateRefreshArchive } from "../src/refresh/refreshArchiveHandoff";
import { filterFamiliesForBrandOfficial } from "../src/source/sourceProductQuery";
import { loadModelFamilies } from "../src/modelFamily/dataset";

const validatedPath = "data/onboarding/validated/unisa.json";
const root = process.cwd();
const result = await collectUnisa({ log: (message) => console.log(message) });
const products = prepareFirstBrandBaseline(result.products);
const coverage = evaluateOfficialSourceCoverage({
  errors: result.errors,
  paginationExhausted: result.paginationExhausted,
  rawProductUrlsDiscovered: result.rawProductUrlsDiscovered,
  sourceReportedProductCount: result.sourceReportedProductCount,
  acceptedProductCount: products.length,
  hitCollectionCrawlCap: result.hitCollectionCrawlCap,
});
const quality = products.length ? evaluateQualityGate(products) : null;
const leakage = products.length ? auditFootwearLeakage(products) : [];
const accounted = products.length + result.excludedColorways.length;
const galleryShort = result.excludedColorways.filter((colorway) => colorway.galleryImages < 2);
const decision = unisaRefreshDecision({
  coverageFull: coverage.full && accounted === result.footwearListingColorways && galleryShort.length === 0,
  qualityOk: quality?.ok === true && leakage.length === 0,
  qualityCompleteness: quality?.completeness ?? null,
  firstPageConfirmed: result.firstPageConfirmed,
  accessStopped: result.accessStopped,
});
if (decision !== "accept" || !quality) {
  console.log(JSON.stringify({
    status: "BLOCKED",
    requests: result.requests,
    footwearListingColorways: result.footwearListingColorways,
    acceptedProducts: products.length,
    accounted,
    colorwayDifferences: result.excludedColorways,
    galleryShort,
    errors: result.errors.slice(0, 12),
    leakage: leakage.slice(0, 8),
    lastGood: validatedPath,
  }, null, 2));
  process.exit(1);
}
const report = {
  sourceId: "unisa",
  locale: "en-GB",
  generatedAt: new Date().toISOString(),
  status: "FULL",
  activated: false,
  baseline: true,
  listingUrl: UNISA_LISTING_URL,
  listingModels: result.listingModels,
  listingColorways: result.listingColorways,
  footwearListingColorways: result.footwearListingColorways,
  acceptedProducts: products.length,
  excludedBags: result.excludedBags,
  excludedCare: result.excludedCare,
  excludedByProductPage: result.excludedByProductPage,
  colorwayDifferences: result.excludedColorways,
  salePricedListingColorways: result.salePricedListingColorways,
  shoeCareModels: result.shoeCareModels,
  outlet: result.outlet,
  blackFriday: result.blackFriday,
  newIn: result.newIn,
  officialCategories: result.officialCategories,
  modelFamilies: quality.families,
  galleryProducts: products.filter((product) => (product.images?.length ?? 0) > 1).length,
  coverage,
  quality,
  errors: result.errors,
  priorStagingGap: {
    footwearListingColorways: 984,
    acceptedProducts: 982,
    note: "The 30 Nov gap is CUZZI_YAK BLACK and IVORY. Both product-page colorways are women's shoes with complete official galleries. The breadcrumb is Outlet and there is no women's silhouette category, so both stay out as outlet-only.",
  },
};
await writeFile("data/registry/unisa-staging-report.json", `${JSON.stringify(report, null, 2)}\n`);
if (products.some((product) => product.hasNewBadge || product.isNewArrivalsCollection)) {
  throw new Error("First import would enter New Arrivals");
}
if (products.some((product) => (product.images?.length ?? 0) < 2 || !product.imageUrl)) {
  throw new Error("A product is missing its gallery");
}

await writeFile(validatedPath, `${JSON.stringify({
  generatedAt: report.generatedAt,
  source: "unisa",
  locale: "en-GB",
  status: "FULL",
  baseline: true,
  activated: false,
  footwearListingColorways: result.footwearListingColorways,
  colorwayDifferences: result.excludedColorways,
  products,
}, null, 2)}\n`);

const backup = await mkdtemp(join(tmpdir(), "unisa-catalog-"));
await copyFile("data/multibrand/products.json", join(backup, "products.json"));
await copyFile("data/multibrand/analyzed-products.json", join(backup, "analyzed-products.json"));
let restored = false;
const restore = async () => {
  if (restored) return;
  await copyFile(join(backup, "products.json"), "data/multibrand/products.json");
  await copyFile(join(backup, "analyzed-products.json"), "data/multibrand/analyzed-products.json");
  restored = true;
};
try {
  const hydrated = await hydrateRefreshArchive(root);
  await mergeValidatedBrandIntoCatalog({ root, slug: "unisa", products, status: "success" });
  const adapter: OnboardingAdapterConfig = {
    platform: "EXISTING CAPONE ADAPTER",
    strategy: "html-listing",
    sourceUrl: "https://www.unisa-europa.com",
    locale: "en-GB",
    collectionPaths: ["/en-GB/women-shoes/"],
    footwearPaths: ["/en-GB/women-shoes/"],
  };
  const universeBefore = JSON.parse(await readFile("data/registry/brand-universe.json", "utf8")) as BrandUniverseFile;
  const queue = mergeQueueWithUniverseCandidates(await loadQueueFile(root), universeBefore.brands);
  await activateUniverseBrand({ root, slug: "unisa", adapter, quality });
  await rebuildCatalogAfterActivation(root);
  await saveQueueFile(root, updateQueueEntry(queue, "unisa", {
    status: "ACTIVE",
    detectedPlatform: "EXISTING CAPONE ADAPTER",
    collectorStrategy: "html-listing",
    blocker: null,
    productsFound: products.length,
    activatedAt: new Date().toISOString(),
    nextRetryAt: null,
    sourceUrl: "https://www.unisa-europa.com",
    notes: `${quality.decisionLog}; first import baseline; outlet-only and non-footwear product-page colorways excluded`,
  }));
  const archiveRoot = "data/multibrand/source-archive";
  const priorProducts = (await readSourceArchive<PilotProduct>(`${archiveRoot}/products`)).filter((product) => product.source !== "unisa");
  const priorAnalyzed = (await readSourceArchive<{ source: string }>(`${archiveRoot}/analyzed-products`)).filter((product) => product.source !== "unisa");
  await writeSourceArchive([...priorProducts, ...products], `${archiveRoot}/products`);
  await writeSourceArchive([...priorAnalyzed, ...analyzeProducts(products as never)], `${archiveRoot}/analyzed-products`);
  await restore();
  const families = filterFamiliesForBrandOfficial(await loadModelFamilies({ allowMonolithFallback: false }), "UNISA");
  const galleryFamilies = families.filter((family) => (family.representativeImages?.length ?? 0) + (family.representativeImage ? 1 : 0) > 1);
  const categories = [...new Set(families.map((family) => family.primaryCategory))].sort();
  const release = {
    generatedAt: new Date().toISOString(),
    sourceNote: `en-GB women's listing reconciled ${result.footwearListingColorways} footwear colorways; ${products.length} accepted.`,
    hydratedFrom: hydrated.source,
    products: products.length,
    modelFamilies: families.length,
    qualityFamilies: quality.families,
    galleryFamilies: galleryFamilies.length,
    galleryProducts: report.galleryProducts,
    verifiedNewArrivals: quality.verifiedNewArrivals,
    categories,
    scope: UNISA_LISTING_URL,
    colorwayDifferences: result.excludedColorways,
    priorStagingGap: report.priorStagingGap,
  };
  await writeFile("data/registry/unisa-release-report.json", `${JSON.stringify(release, null, 2)}\n`);
  console.log(JSON.stringify(release, null, 2));
} catch (error) {
  await restore();
  throw error;
}
