import { prepareFirstBrandBaseline } from "../src/onboarding/activate";
import { auditFootwearLeakage, evaluateOfficialSourceCoverage, evaluateQualityGate } from "../src/onboarding/validate";
import { defaultOnboardingHttp } from "../src/onboarding/http";
import {
  GIANVITO_ROSSI_ORIGIN,
  collectGianvitoRossi,
  gianvitoRossiRefreshDecision,
  parseGianvitoRossiTotal,
} from "../src/collector/gianvitoRossi";

async function displayedTotal(path: string): Promise<number | null> {
  const response = await defaultOnboardingHttp.fetchText(`${GIANVITO_ROSSI_ORIGIN}${path}`, {
    headers: { Accept: "text/html" },
  });
  return response.ok ? parseGianvitoRossiTotal(response.text) : null;
}

const [womanTotal, accessoryTotal] = await Promise.all([
  displayedTotal("/mt_en/woman/"),
  displayedTotal("/mt_en/woman/accessories/"),
]);
const result = await collectGianvitoRossi();
const products = prepareFirstBrandBaseline(result.products);
const coverage = evaluateOfficialSourceCoverage({
  ...result,
  acceptedProductCount: new Set(products.map((product) => product.productUrl)).size,
});
const quality = products.length ? evaluateQualityGate(products) : null;
const leakage = auditFootwearLeakage(products);
const publication = gianvitoRossiRefreshDecision(result);
const summary = {
  status: publication === "accept" && coverage.full && quality?.ok && quality.completeness === "FULL" && leakage.length === 0
    ? "VERIFIED_FULL"
    : "INCOMPLETE",
  publication,
  womanPageTotal: womanTotal,
  accessoriesTotal: accessoryTotal,
  shoesCategoryTotal: result.categoryTotal,
  excludedOutOfScope: result.exclusions,
  unproven: result.unproven,
  provenBeforeClose: result.provenBeforeClose,
  listingCompleted: result.listingCompleted,
  sourceReportedProductCount: result.sourceReportedProductCount,
  collected: products.length,
  coverage: coverage.full,
  coverageReasons: coverage.reasons,
  galleryCoverage: products.length
    ? products.filter((product) => (product.images?.length ?? 0) >= 2).length / products.length
    : 0,
  uniqueProductUrls: new Set(products.map((product) => product.productUrl)).size,
  uniqueModelCodes: new Set(products.map((product) => product.sourceModelCode)).size,
  verifiedNewArrivals: products.filter((product) => product.hasNewBadge || product.isNewArrivalsCollection).length,
  categories: [...new Set(products.map((product) => product.category))].sort(),
  unclassifiedFootwear: products.filter((product) => product.category === "OTHER_FOOTWEAR").map((product) => ({
    name: product.productName,
    model: product.sourceModelCode,
    color: product.color,
    url: product.productUrl,
    images: product.images?.length ?? 0,
    sizes: product.sourceSizes?.map((size) => size.size) ?? [],
    heelHeight: product.heelHeight,
    hasNewBadge: product.hasNewBadge === true,
  })),
  errors: result.errors,
  leakage: leakage.length,
  pagesTraversed: result.pagesTraversed,
  quality: quality?.completeness ?? null,
};

console.log(JSON.stringify(summary, null, 2));
if (summary.status !== "VERIFIED_FULL") process.exitCode = 2;
