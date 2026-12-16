import { GANNI_COUNTRY, GANNI_LOCALE, GANNI_SHOES_URL, collectGanni, decideGanniPublish } from "../src/collector/ganni";

const result = await collectGanni();
const decision = decideGanniPublish({
  errors: result.errors,
  paginationExhausted: result.paginationExhausted === true,
  accepted: result.products.length,
  previousAccepted: null,
});
const summary = {
  activated: false,
  productionCatalogWritten: false,
  locale: GANNI_LOCALE,
  country: GANNI_COUNTRY,
  shoesUrl: GANNI_SHOES_URL,
  regionsMixed: false,
  status: decision.publish ? "VERIFIED_FULL" : "INCOMPLETE",
  publish: decision.publish,
  retainPrevious: decision.retainPrevious,
  blocker: decision.blocker,
  listingSourceTotal: result.listingSourceTotal,
  endListingTotal: result.endListingTotal,
  sourceReportedProductCount: result.sourceReportedProductCount,
  accepted: result.products.length,
  excluded: result.exclusions,
  verifiedNewArrivals: result.products.filter((product) => product.hasNewBadge || product.isNewArrivalsCollection).length,
  categories: [...new Set(result.products.map((product) => product.category))].sort(),
  pagesTraversed: result.pagesTraversed,
  errors: result.errors,
};

console.log(JSON.stringify(summary, null, 2));
if (summary.status !== "VERIFIED_FULL") process.exitCode = 2;
