/** Repeatable UNISA staging refresh for the en-GB women's footwear catalog.
 * Does not activate the brand or publish the catalog.
 * Run: npm run collect:unisa-staging
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { collectUnisa, UNISA_BUDGET_MS, UNISA_LISTING_URL, UNISA_REQUEST_CAP, unisaRefreshDecision } from "../src/collector/unisa";
import { prepareFirstBrandBaseline } from "../src/onboarding/activate";
import { auditFootwearLeakage, evaluateOfficialSourceCoverage, evaluateQualityGate } from "../src/onboarding/validate";

const validatedPath = "data/onboarding/validated/unisa.json";
let lastGood: string | null = null;
try {
  lastGood = await readFile(validatedPath, "utf8");
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
}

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
if (leakage.length) {
  console.log(JSON.stringify(products.filter((product) => leakage.includes(product.productUrl)).map((product) => ({
    name: product.productName,
    url: product.productUrl,
    category: product.category,
    type: product.sourceProductType,
  })), null, 2));
}
const decision = unisaRefreshDecision({
  coverageFull: coverage.full,
  qualityOk: quality?.ok === true,
  qualityCompleteness: quality?.completeness ?? null,
  firstPageConfirmed: result.firstPageConfirmed,
  accessStopped: result.accessStopped,
});
const full = decision === "accept";
const categories = [...products.reduce((counts, product) => {
  const name = product.sourceCategoryName ?? "unknown";
  counts.set(name, (counts.get(name) ?? 0) + 1);
  return counts;
}, new Map<string, number>()).entries()].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name));
const report = {
  sourceId: "unisa",
  locale: "en-GB",
  generatedAt: new Date().toISOString(),
  status: full ? "FULL" : "BLOCKED",
  activated: false,
  baseline: full,
  refresh: `Staging only. A refresh is bounded to ${UNISA_REQUEST_CAP} requests and ${UNISA_BUDGET_MS} ms. A 401, 403, 429, or challenge page stops later source requests, and the validated snapshot stays in place. Complete coverage requires the en-GB see-all model and colorway identity set to match again at the end.`,
  lastGoodRetained: !full && lastGood != null,
  accessStopped: result.accessStopped,
  requests: result.requests,
  requestCap: UNISA_REQUEST_CAP,
  budgetMs: UNISA_BUDGET_MS,
  firstPageConfirmed: result.firstPageConfirmed,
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
  categories,
  modelFamilies: quality?.families ?? 0,
  galleryProducts: products.filter((product) => (product.images?.length ?? 0) > 1).length,
  coverage,
  quality,
  excludedSurfaces: {
    bags: "Handbags, scarves and hats in the women's shoes landing and category grids are excluded by name and product-page breadcrumb.",
    shoeCare: "Shoe Care in the women's shoes menu is outside the footwear count.",
    outlet: "Outlet women's listings are measured and not added again. Overlapping models stay once in the current women's catalog; outlet-only models stay out.",
    blackFriday: "Black Friday is a separate sale surface. Discounted colorways already in the women's shoes listing stay in this baseline; Black Friday-only models stay out.",
    newIn: "New In is a merchandising menu. This first import clears new badges so later refreshes can tell arrivals from the baseline.",
  },
  errors: result.errors,
};
await mkdir("data/registry", { recursive: true });
await writeFile("data/registry/unisa-staging-report.json", `${JSON.stringify(report, null, 2)}\n`);
if (full) {
  await mkdir("data/onboarding/validated", { recursive: true });
  await writeFile(validatedPath, `${JSON.stringify({
    generatedAt: report.generatedAt,
    source: "unisa",
    locale: "en-GB",
    status: "FULL",
    baseline: true,
    activated: false,
    footwearListingColorways: result.footwearListingColorways,
    products,
  }, null, 2)}\n`);
}
console.log(JSON.stringify({
  status: report.status,
  requests: result.requests,
  footwearListingColorways: result.footwearListingColorways,
  acceptedProducts: products.length,
  families: quality?.families ?? 0,
  errors: result.errors.slice(0, 12),
}, null, 2));
if (!full) process.exitCode = 1;
