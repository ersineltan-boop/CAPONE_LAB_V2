import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { prepareFirstBrandBaseline } from "../src/onboarding/activate";
import { writeStaging } from "../src/onboarding/staging";
import { auditFootwearLeakage, evaluateOfficialSourceCoverage, evaluateQualityGate } from "../src/onboarding/validate";
import {
  VAGABOND_ORIGIN,
  VAGABOND_SLUG,
  VAGABOND_WOMENS_FOOTWEAR_PATH,
  collectVagabond,
} from "../src/collector/vagabond";

const root = process.cwd();
const reportPath = join(root, "data/registry/vagabond-womens-footwear-staging-report.json");

const result = await collectVagabond({
  id: VAGABOND_SLUG,
  brand: "VAGABOND",
  baseUrl: VAGABOND_ORIGIN,
  collectionPaths: [VAGABOND_WOMENS_FOOTWEAR_PATH],
  maxProducts: 400,
  collectMode: "full",
});
const products = prepareFirstBrandBaseline(result.products);
const quality = evaluateQualityGate(products);
const coverage = evaluateOfficialSourceCoverage({
  ...result,
  acceptedProductCount: new Set(products.map((product) => product.productUrl)).size,
});
const leakage = auditFootwearLeakage(products);
const report = {
  generatedAt: new Date().toISOString(),
  slug: VAGABOND_SLUG,
  status: coverage.full && quality.ok && quality.completeness === "FULL" ? "STAGED_FULL" : "INCOMPLETE",
  activated: false,
  newArrivals: {
    verified: products.filter((product) => product.hasNewBadge || product.isNewArrivalsCollection).length,
    policy: "First official import is a baseline. Merchandising labels are not verified New Arrivals.",
  },
  locale: {
    selected: "us",
    url: `${VAGABOND_ORIGIN}${VAGABOND_WOMENS_FOOTWEAR_PATH}`,
    reason: "The US and TR women's footwear catalogs publish different totals. This pilot collects only the English US catalog.",
    trObservedSeparately: {
      url: "https://www.vagabond.com/tr/women/footwear/",
      httpStatus: 200,
      reportedProducts: 336,
      observedAt: "2026-11-30T07:46:12.000Z",
      collected: false,
    },
  },
  sourceReportedProductCount: result.sourceReportedProductCount,
  rawProductUrlsDiscovered: result.rawProductUrlsDiscovered,
  acceptedProductCount: products.length,
  pagesTraversed: result.pagesTraversed,
  paginationExhausted: result.paginationExhausted,
  hitCollectionCrawlCap: result.hitCollectionCrawlCap,
  collectionsCrawled: result.collectionsCrawled,
  errors: result.errors,
  leakage,
  coverage,
  quality,
  identity: {
    sku: "NNNN-NNN-NN model, color code, and material code",
    modelCode: "first SKU group; shared by silhouettes and not used as a verified style-family key",
    gallery: "ordered productImageLightbox slides at the published 2048px rendition",
  },
  products: products.map((product) => ({
    sku: product.variants[0]?.sku ?? null,
    modelCode: product.sourceModelCode ?? null,
    name: product.productName,
    url: product.productUrl,
    category: product.category,
    sourceCategoryName: product.sourceCategoryName,
    color: product.color,
    material: product.material,
    images: product.images ?? [],
    hasNewBadge: product.hasNewBadge === true,
    isNewArrivalsCollection: product.isNewArrivalsCollection === true,
  })),
};

await mkdir(dirname(reportPath), { recursive: true });
await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
await writeStaging(root, {
  slug: VAGABOND_SLUG,
  brand: "VAGABOND",
  probedAt: report.generatedAt,
  probe: {
    platform: "UNKNOWN",
    strategy: "html-listing",
    status: report.status === "STAGED_FULL" ? "VALIDATING" : "PARTIAL",
    sourceUrl: VAGABOND_ORIGIN,
    locale: "us",
    collectionPaths: [VAGABOND_WOMENS_FOOTWEAR_PATH],
    footwearPaths: [VAGABOND_WOMENS_FOOTWEAR_PATH],
    products: [],
    blocker: result.errors[0] ?? null,
    notes: "Staging only. Production catalog was not changed.",
  },
  products,
  quality,
});
console.log(JSON.stringify({
  status: report.status,
  sourceReportedProductCount: report.sourceReportedProductCount,
  acceptedProductCount: report.acceptedProductCount,
  pagesTraversed: report.pagesTraversed,
  errors: report.errors,
  leakage: leakage.length,
  coverage: coverage.full,
  quality: quality.decisionLog,
  verifiedNewArrivals: quality.verifiedNewArrivals,
}, null, 2));
if (report.status !== "STAGED_FULL" || leakage.length > 0) process.exitCode = 2;
