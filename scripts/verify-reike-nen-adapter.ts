import { prepareFirstBrandBaseline } from "../src/onboarding/activate";
import { auditFootwearLeakage, evaluateOfficialSourceCoverage, evaluateQualityGate } from "../src/onboarding/validate";
import { collectReikeNen } from "../src/collector/reikeNen";

const result = await collectReikeNen();
const products = prepareFirstBrandBaseline(result.products);
const coverage = evaluateOfficialSourceCoverage({
  ...result,
  acceptedProductCount: new Set(products.map((product) => product.productUrl)).size,
});
const quality = evaluateQualityGate(products);
const leakage = auditFootwearLeakage(products);
const summary = {
  status: result.errors.length === 0 && coverage.full && quality.ok && quality.completeness === "FULL" && leakage.length === 0
    ? "VERIFIED_FULL"
    : "INCOMPLETE",
  sourceReportedProductCount: result.sourceReportedProductCount,
  rawSourceTotal: (result.rawProductUrlsDiscovered ?? 0) + (result.excludedOutOfScopeCount ?? 0),
  excludedOutOfScope: result.excludedOutOfScopeCount ?? 0,
  collected: products.length,
  missing: result.sourceReportedProductCount === null ? null : result.sourceReportedProductCount - products.length,
  coverage: result.sourceReportedProductCount ? products.length / result.sourceReportedProductCount : 0,
  galleryCoverage: products.length
    ? products.filter((product) => (product.images?.length ?? 0) >= 2).length / products.length
    : 0,
  uniqueProductUrls: new Set(products.map((product) => product.productUrl)).size,
  uniqueModelCodes: new Set(products.map((product) => product.sourceModelCode)).size,
  verifiedNewArrivals: products.filter((product) => product.hasNewBadge || product.isNewArrivalsCollection).length,
  soldOut: products.filter((product) => product.sourceProductTags?.includes("Sold out")).length,
  categories: [...new Set(products.map((product) => product.category))].sort(),
  errors: result.errors,
  coverageReasons: coverage.reasons,
  quality: quality.decisionLog,
  leakage: leakage.length,
  pagesTraversed: result.pagesTraversed,
};

console.log(JSON.stringify(summary, null, 2));
if (summary.status !== "VERIFIED_FULL") process.exitCode = 2;
