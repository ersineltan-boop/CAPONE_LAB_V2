/**
 * One read of the official MANGO women's footwear URL.
 * Does not solve the Vercel checkpoint, follow another host, or write catalog data.
 * Run: npx tsx scripts/verify-mango-live.ts
 */
import { evaluateOfficialSourceCoverage, evaluateQualityGate } from "../src/onboarding/validate";
import { prepareFirstBrandBaseline } from "../src/onboarding/activate";
import {
  MANGO_CATEGORY_ID,
  MANGO_LISTING_URL,
  MANGO_LOCALE,
  collectMango,
  mangoPublishedProducts,
  mangoRefreshDecision,
} from "../src/collector/mango";

const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const response = await fetch(MANGO_LISTING_URL, {
  headers: {
    "User-Agent": USER_AGENT,
    Accept: "text/html,application/json;q=0.9,*/*;q=0.8",
    "Accept-Language": "tr-TR,tr;q=0.9",
  },
  redirect: "follow",
  signal: AbortSignal.timeout(20_000),
});
const text = await response.text();
const result = await collectMango({
  async fetchText() {
    return { ok: response.ok, status: response.status, text, url: response.url };
  },
});
const products = prepareFirstBrandBaseline(result.products);
const coverage = evaluateOfficialSourceCoverage({
  ...result,
  acceptedProductCount: products.length,
});
const quality = products.length ? evaluateQualityGate(products) : null;
const decision = mangoRefreshDecision({
  accessStopped: result.accessStopped,
  catalogProven: result.catalogProven,
  coverageFull: coverage.full,
});
const verified = decision === "accept" && coverage.full && quality?.ok === true && quality.completeness === "FULL";
const summary = {
  status: verified ? "VERIFIED_FULL" : "BLOCKED",
  locale: MANGO_LOCALE,
  categoryId: MANGO_CATEGORY_ID,
  requestedUrl: MANGO_LISTING_URL,
  finalUrl: response.url,
  httpStatus: response.status,
  mitigated: response.headers.get("x-vercel-mitigated"),
  server: response.headers.get("server"),
  title: text.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] ?? null,
  catalogProven: result.catalogProven,
  accessStopped: result.accessStopped,
  sourceReportedProductCount: result.sourceReportedProductCount,
  acceptedProductCount: products.length,
  excludedOutOfScope: null,
  paginationExhausted: result.paginationExhausted === true,
  coverageFull: coverage.full,
  coverageReasons: coverage.reasons,
  verifiedNewArrivals: products.filter((product) => product.hasNewBadge || product.isNewArrivalsCollection).length,
  publication: decision,
  retainedLastGood: mangoPublishedProducts(
    decision,
    products.map((product) => product.productUrl),
    ["last-good"],
  ).join(",") === "last-good",
  errors: result.errors,
};

console.log(JSON.stringify(summary, null, 2));
if (summary.status !== "VERIFIED_FULL") process.exitCode = 2;
