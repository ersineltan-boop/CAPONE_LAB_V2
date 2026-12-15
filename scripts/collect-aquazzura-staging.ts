/** Fresh official AQUAZZURA eu_en women's shoes staging collect.
 * Does not activate the brand and does not write the production catalog.
 * Run: npx tsx scripts/collect-aquazzura-staging.ts
 */
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { defaultOnboardingHttp } from "../src/onboarding/http";
import { execFileSync } from "node:child_process";

import {
  AQUAZZURA_EXCLUDED_DEPARTMENTS,
  AQUAZZURA_SCOPE,
  collectAquazzuraWomensShoes,
  decideAquazzuraPublish,
  fetchAquazzuraCategoryTotal,
  officialProductPageAgrees,
} from "../src/brands/aquazzura/index";
import { aquazzuraDeliveryAllowed, evaluateAquazzuraGates } from "../src/brands/aquazzura/delivery";
import { aquazzuraCatalogDigest } from "../src/collector/aquazzuraDelivery";
import type { AquazzuraColorway } from "../src/brands/aquazzura/types";

const JUSTIFIED = new Set(["bag", "jewelry", "home", "accessory", "mens", "kids", "non-footwear", "not-visible"]);
const http = defaultOnboardingHttp;
const catalog = await collectAquazzuraWomensShoes(http);

function imageFile(url: string): string {
  try {
    return decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "");
  } catch {
    return "";
  }
}

function ownImage(url: string, sku: string): boolean {
  const file = imageFile(url);
  return file.startsWith(`${sku}_`) || file.startsWith(`${sku}.`);
}

const blockers: string[] = [];
function fail(code: string): void {
  blockers.push(code);
}

const urls = catalog.accepted.map((product) => product.productUrl);
const skus = catalog.accepted.map((product) => product.sku);
const ids = catalog.accepted.map((product) => product.productId);
if (new Set(urls).size !== catalog.accepted.length) fail("DUPLICATE_PRODUCT_URL");
if (new Set(skus).size !== catalog.accepted.length) fail("DUPLICATE_COLORWAY_SKU");
if (new Set(ids).size !== catalog.accepted.length) fail("DUPLICATE_PRODUCT_ID");

let galleryOwn = 0;
let sizeOwn = 0;
let identityComplete = 0;
let verifiedNew = 0;
let newArrivalsTreatedAsNew = 0;
const siblingImageLeaks: string[] = [];
for (const product of catalog.accepted) {
  const officialUrl = product.productUrl.startsWith(`${AQUAZZURA_SCOPE.origin}/${AQUAZZURA_SCOPE.storefront}/`);
  const identity = Boolean(
    officialUrl &&
    product.modelCode &&
    product.colorwayCode &&
    product.color &&
    product.sku &&
    product.colorwayCode === product.sku,
  );
  if (identity) identityComplete += 1;
  else fail(`IDENTITY_INCOMPLETE:${product.sku || product.productId}`);

  const imagesOwn = product.images.length > 0 && product.images.every((image) => ownImage(image, product.sku));
  if (imagesOwn) galleryOwn += 1;
  else fail(`GALLERY_NOT_OWN:${product.sku}`);

  const related = new Set(product.relatedColorways.map((colorway) => colorway.sku));
  for (const image of product.images) {
    const file = imageFile(image);
    for (const sibling of related) {
      if (sibling !== product.sku && (file.startsWith(`${sibling}_`) || file.startsWith(`${sibling}.`))) {
        siblingImageLeaks.push(`${product.sku}:${sibling}`);
      }
    }
  }

  const sizesOwn = product.sizes.length > 0 && product.sizes.every((size) =>
    size.sku.startsWith(product.colorwayCode) && size.size.trim().length > 0,
  );
  if (sizesOwn) sizeOwn += 1;
  else fail(`SIZE_SKU_NOT_OWN:${product.sku}`);

  if (product.isNew || product.hasNewBadge) verifiedNew += 1;
  if (product.listedInNewArrivalsShoes && (product.isNew || product.hasNewBadge)) newArrivalsTreatedAsNew += 1;
}

if (siblingImageLeaks.length > 0) fail(`SIBLING_COLOR_IMAGES:${siblingImageLeaks.length}`);
if (verifiedNew !== 0) fail(`VERIFIED_NEW:${verifiedNew}`);
if (newArrivalsTreatedAsNew !== 0) fail(`NEW_ARRIVALS_MEMBERSHIP_COUNTED_AS_NEW:${newArrivalsTreatedAsNew}`);

const excludedDepartments = new Set(AQUAZZURA_EXCLUDED_DEPARTMENTS.map((department) => department.id));
const acceptedDepartmentOverlap = catalog.accepted.filter((product) =>
  product.categoryIds.some((id) => excludedDepartments.has(id)),
);
if (acceptedDepartmentOverlap.length > 0) fail(`DEPARTMENT_LEAKAGE:${acceptedDepartmentOverlap.length}`);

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
    status: count.status,
  });
  if (count.total === null) fail(`DEPARTMENT_TOTAL_UNPROVEN:${department.id}`);
  if (leaked.length > 0) fail(`DEPARTMENT_OVERLAP:${department.id}:${leaked.length}`);
}

const exclusionReasons: Record<string, number> = {};
for (const item of catalog.excluded) {
  exclusionReasons[item.reason] = (exclusionReasons[item.reason] ?? 0) + 1;
  if (!JUSTIFIED.has(item.reason)) fail(`UNJUSTIFIED_EXCLUSION:${item.reason}:${item.sku ?? item.productId}`);
}

const reconciled = catalog.accepted.length + catalog.excluded.length === catalog.listedCount
  && catalog.listedCount === catalog.sourceReportedTotal
  && catalog.sourceReportedTotal === catalog.sourceReportedTotalAtEnd
  && catalog.sourceReportedTotal !== null;
if (!reconciled) fail("RECONCILIATION_FAILED");
if (catalog.status !== "FULL") fail(`STATUS:${catalog.status}:${catalog.blocker ?? "none"}`);
if (!catalog.paginationExhausted) fail("PAGINATION_NOT_EXHAUSTED");
if (catalog.errors.length > 0) fail(`COLLECT_ERRORS:${catalog.errors.join("|")}`);

const publish = decideAquazzuraPublish({
  previousAccepted: null,
  status: catalog.status,
  acceptedFootwear: catalog.accepted.length,
});
if (!publish.publish) fail(`PUBLISH_DECISION:${publish.blocker ?? "blocked"}`);

const samples = [
  catalog.accepted[0],
  catalog.accepted.find((product) => product.categoryIds.includes("20")),
  catalog.accepted.find((product) => product.sizeGuide === null),
].filter((product): product is AquazzuraColorway => Boolean(product));
const seen = new Set<string>();
const productPages = [];
for (const product of samples) {
  if (seen.has(product.productUrl)) continue;
  seen.add(product.productUrl);
  const page = await http.fetchText(product.productUrl, { timeoutMs: 45000 });
  const disagreements = page.ok ? officialProductPageAgrees(page.text, product) : ["PRODUCT_PAGE_UNAVAILABLE"];
  productPages.push({ url: product.productUrl, sku: product.sku, status: page.status, disagreements });
  if (disagreements.length > 0) fail(`PRODUCT_PAGE:${product.sku}:${disagreements.join(",")}`);
}

const image = catalog.accepted[0]?.images[0];
let imageCheck: { url: string; status: number; contentType: string | null } | null = null;
if (image) {
  const response = await fetch(image, { method: "HEAD" });
  imageCheck = { url: image, status: response.status, contentType: response.headers.get("content-type") };
  if (imageCheck.status !== 200 || !imageCheck.contentType?.startsWith("image/")) {
    fail(`IMAGE_UNAVAILABLE:${imageCheck.status}`);
  }
} else {
  fail("IMAGE_MISSING");
}

const galleryPercent = catalog.accepted.length === 0 ? 0 : Math.round((galleryOwn / catalog.accepted.length) * 10000) / 100;
const gates = evaluateAquazzuraGates({ catalog, departments });
const deliveryAllowed = gates.full
  && gates.reconciliation
  && gates.paginationExhausted
  && gates.ownGallery100
  && gates.zeroLeakage
  && gates.baselineNewZero
  && gates.identityAndSizeSkus
  && aquazzuraDeliveryAllowed(gates);
const report = {
  generatedAt: new Date().toISOString(),
  gitHead: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  mainSha: execFileSync("git", ["rev-parse", "origin/main"], { encoding: "utf8" }).trim(),
  catalogDigest: aquazzuraCatalogDigest(catalog),
  scope: AQUAZZURA_SCOPE,
  activated: false,
  productionCatalogWritten: false,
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
  reconciled,
  exclusionReasons,
  families: catalog.families,
  verifiedNew,
  listedInNewArrivalsShoes: catalog.listedInNewArrivalsShoes,
  newArrivalsTreatedAsNew,
  categoryCounts: catalog.categoryCounts,
  uniqueUrls: new Set(urls).size,
  identityComplete,
  galleryOwn,
  galleryPercent,
  sizeOwn,
  siblingImageLeaks: siblingImageLeaks.length,
  departmentLeakage: acceptedDepartmentOverlap.length,
  departments,
  productPages,
  imageCheck,
  errors: catalog.errors,
  gates,
  deliveryAllowed,
  blockers,
};

const passed = deliveryAllowed
  && gates.full
  && gates.reconciliation
  && gates.paginationExhausted
  && gates.ownGallery100
  && gates.zeroLeakage
  && gates.baselineNewZero
  && gates.identityAndSizeSkus
  && blockers.length === 0;
const outDir = join(tmpdir(), "aquazzura-staging");
await mkdir(outDir, { recursive: true });
await mkdir("data/registry", { recursive: true });
const reportBody = `${JSON.stringify(report, null, 2)}\n`;
await writeFile(join(outDir, "report.json"), reportBody);
await writeFile("data/registry/aquazzura-staging-report.json", reportBody);
await writeFile(join(outDir, "catalog.json"), JSON.stringify(catalog));
console.log(JSON.stringify({ passed, outDir, gates: report.gates, blockers, summary: {
  status: catalog.status,
  start: catalog.sourceReportedTotal,
  end: catalog.sourceReportedTotalAtEnd,
  pages: catalog.pagesVisited,
  listed: catalog.listedCount,
  accepted: catalog.accepted.length,
  excluded: catalog.excluded.length,
  galleryPercent,
  verifiedNew,
  listedInNewArrivalsShoes: catalog.listedInNewArrivalsShoes,
  families: catalog.families,
  departmentLeakage: acceptedDepartmentOverlap.length,
} }, null, 2));
if (!passed) process.exitCode = 1;
