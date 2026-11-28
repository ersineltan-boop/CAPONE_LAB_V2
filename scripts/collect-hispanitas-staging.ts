/** First Hispanitas import. Does not activate the brand or publish the catalog.
 * Run: npx tsx scripts/collect-hispanitas-staging.ts
 */
import { mkdir, writeFile } from "node:fs/promises";
import { collectHispanitas } from "../src/collector/hispanitas";
import { prepareFirstBrandBaseline } from "../src/onboarding/activate";
import { evaluateOfficialSourceCoverage, evaluateQualityGate } from "../src/onboarding/validate";

const result = await collectHispanitas();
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
const full = coverage.full && quality?.completeness === "FULL" && quality.ok;
const categories = [...products.reduce((counts, product) => {
  const name = product.sourceCategoryName ?? product.sourceCategoryId ?? "unknown";
  counts.set(name, (counts.get(name) ?? 0) + 1);
  return counts;
}, new Map<string, number>()).entries()].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name));
const report = {
  sourceId: "hispanitas",
  generatedAt: new Date().toISOString(),
  status: full ? "FULL" : "BLOCKED",
  activated: false,
  baseline: full,
  refresh: "Wired through collectBrandByCollectorType. Hispanitas stays inactive, so the refresh cycle does not publish this baseline.",
  listingUrl: "https://www.hispanitas.com/en/shoes/ladies",
  sitemapUrl: "https://www.hispanitas.com/sitemap_en.xml",
  displayedTotal: result.sourceReportedProductCount,
  listingIdentities: result.listingIdentities,
  officialIdentities: result.rawProductUrlsDiscovered,
  acceptedProducts: products.length,
  pagination: {
    pageSize: 24,
    pagesTraversed: result.pagesTraversed,
    termination: result.paginationTermination,
    xHasMoreObserved: result.xHasMoreObserved,
    exhausted: result.paginationExhausted,
    pages: result.pages,
  },
  omittedFromListing: result.omittedFromListing,
  categories,
  officialMenu: result.officialCategories,
  galleryProducts: products.filter((product) => (product.images?.length ?? 0) > 1).length,
  coverage,
  quality,
  excludedSurfaces: {
    sandals: "Sandal category pages are not in the Women Shoes menu or its displayed total, and their own totals do not all match the sitemap.",
    outlet: "https://www.hispanitas.com/en/outlet/ladies is a separate outlet listing.",
    men: "https://www.hispanitas.com/en/shoes/men is outside the women's listing.",
  },
  errors: result.errors,
};
await mkdir("data/registry", { recursive: true });
await writeFile("data/registry/hispanitas-staging-report.json", `${JSON.stringify(report, null, 2)}\n`);
if (full) {
  await mkdir("data/onboarding/validated", { recursive: true });
  await writeFile("data/onboarding/validated/hispanitas.json", `${JSON.stringify({
    generatedAt: report.generatedAt,
    source: "hispanitas",
    status: "FULL",
    baseline: true,
    activated: false,
    displayedTotal: result.sourceReportedProductCount,
    products,
  }, null, 2)}\n`);
}
console.log(JSON.stringify({ status: report.status, displayedTotal: report.displayedTotal, listingIdentities: report.listingIdentities, acceptedProducts: products.length, errors: result.errors.slice(0, 12) }, null, 2));
if (!full) process.exitCode = 1;
