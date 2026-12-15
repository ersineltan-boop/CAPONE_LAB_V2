/** Live proof for the official AQUAZZURA EU women's shoes adapter.
 * Does not activate the brand and does not write the production catalog.
 * Run: npx tsx scripts/verify-aquazzura-official.ts
 */
import { defaultOnboardingHttp } from "../src/onboarding/http";
import {
  AQUAZZURA_ACTIVATION,
  AQUAZZURA_EXCLUDED_DEPARTMENTS,
  AQUAZZURA_SCOPE,
  collectAquazzuraWomensShoes,
  decideAquazzuraPublish,
  fetchAquazzuraCategoryTotal,
  officialProductPageAgrees,
} from "../src/brands/aquazzura/index";

const http = defaultOnboardingHttp;
const catalog = await collectAquazzuraWomensShoes(http);
const publish = decideAquazzuraPublish({
  previousAccepted: null,
  status: catalog.status,
  acceptedFootwear: catalog.accepted.length,
});

const departments = [];
for (const department of AQUAZZURA_EXCLUDED_DEPARTMENTS) {
  const count = await fetchAquazzuraCategoryTotal(http, department.id);
  const leaked = catalog.accepted.filter((product) => product.categoryIds.includes(department.id));
  departments.push({
    id: department.id,
    name: department.name,
    path: department.path,
    reason: department.reason,
    sourceTotal: count.total,
    acceptedOverlap: leaked.length,
  });
}

const samples = [
  catalog.accepted[0],
  catalog.accepted.find((product) => product.categoryIds.includes("20")),
  catalog.accepted.find((product) => product.sizeGuide === null),
].filter((product): product is NonNullable<typeof product> => Boolean(product));
const seen = new Set<string>();
const productPages = [];
for (const product of samples) {
  if (seen.has(product.productUrl)) continue;
  seen.add(product.productUrl);
  const page = await http.fetchText(product.productUrl, { timeoutMs: 45000 });
  const disagreements = page.ok ? officialProductPageAgrees(page.text, product) : ["PRODUCT_PAGE_UNAVAILABLE"];
  productPages.push({
    url: product.productUrl,
    sku: product.sku,
    status: page.status,
    disagreements,
  });
}

const image = catalog.accepted[0]?.images[0];
let imageCheck: { url: string; status: number; contentType: string | null } | null = null;
if (image) {
  const response = await fetch(image, { method: "HEAD" });
  imageCheck = { url: image, status: response.status, contentType: response.headers.get("content-type") };
}

const exclusionReasons: Record<string, number> = {};
for (const item of catalog.excluded) exclusionReasons[item.reason] = (exclusionReasons[item.reason] ?? 0) + 1;

const report = {
  scope: AQUAZZURA_SCOPE,
  activated: AQUAZZURA_ACTIVATION.active,
  productionCatalogWritten: AQUAZZURA_ACTIVATION.writesProductionCatalog,
  status: catalog.status,
  blocker: catalog.blocker,
  publish,
  sourceReportedTotalAtStart: catalog.sourceReportedTotal,
  sourceReportedTotalAtEnd: catalog.sourceReportedTotalAtEnd,
  pagesVisited: catalog.pagesVisited,
  paginationExhausted: catalog.paginationExhausted,
  listed: catalog.listedCount,
  accepted: catalog.accepted.length,
  excluded: catalog.excluded.length,
  exclusionReasons,
  families: catalog.families,
  newProducts: catalog.newProducts,
  listedInNewArrivalsShoes: catalog.listedInNewArrivalsShoes,
  categoryCounts: catalog.categoryCounts,
  uniqueUrls: new Set(catalog.accepted.map((product) => product.productUrl)).size,
  galleryComplete: catalog.accepted.every((product) => product.images.length > 0),
  sizesComplete: catalog.accepted.every((product) => product.sizes.length > 0),
  departments,
  productPages,
  imageCheck,
  errors: catalog.errors,
};

const departmentLeak = departments.some((department) => department.acceptedOverlap > 0 || department.sourceTotal === null);
const pageMismatch = productPages.some((page) => page.disagreements.length > 0);
const imageMismatch = !imageCheck || imageCheck.status !== 200 || !imageCheck.contentType?.startsWith("image/");
const proved = catalog.status === "FULL"
  && catalog.sourceReportedTotal === catalog.sourceReportedTotalAtEnd
  && catalog.accepted.length + catalog.excluded.length === catalog.sourceReportedTotal
  && catalog.newProducts < catalog.accepted.length
  && !departmentLeak
  && !pageMismatch
  && !imageMismatch;

console.log(JSON.stringify({ proved, report }, null, 2));
if (!proved) throw new Error("AQUAZZURA_OFFICIAL_CATALOG_NOT_PROVEN");
