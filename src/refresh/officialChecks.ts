import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { BrandAutomationOutcome, BrandAutomationReport } from "../brands/automation/run";
import { fullCatalogPassBlocker } from "../brands/wave50/coverage";
import { productUrlKey } from "../brands/wave50/deliveryLink";
import { isNonFootwearCatalogItem } from "../brands/wave50/primaryCategory";
import type { WaveCatalog, WaveCoverage } from "../brands/wave50/types";
import type { ModelFamily } from "../modelFamily/types";
import type { ModelFamilyDatasetManifest } from "../modelFamily/dataset";

export const OFFICIAL_CHECKS_PATH = "data/multibrand/model-families/official-checks.json";
type Checks = Record<string, {
  /** Latest successful official scan, including confirmed unchanged results. */
  checkedAt: string;
  /** Latest verified publication of a changed payload. Never NEW evidence. */
  verifiedAt?: string;
}>;

function validTime(value: unknown): value is string {
  return typeof value === "string" && new Date(value).toJSON() === value && Date.parse(value) <= Date.now();
}

async function optional<T>(path: string): Promise<T | undefined> {
  try { return JSON.parse(await readFile(path, "utf8")) as T; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

export async function readOfficialChecks(root: string): Promise<Checks> {
  const checks = await optional<Checks>(join(root, OFFICIAL_CHECKS_PATH)) ?? {};
  return Object.fromEntries(Object.entries(checks).filter(([slug, check]) =>
    /^[a-z0-9-]+$/.test(slug) && validTime(check?.checkedAt) &&
    (check.verifiedAt === undefined || (validTime(check.verifiedAt) && check.verifiedAt <= check.checkedAt))));
}

interface OfficialDelivery {
  slug: string;
  brand: string;
  collectedAt: string;
  coverage: WaveCoverage;
  products: number;
  families: number;
  matched: number;
  unmatchedTitles: string[];
}

/** The automation keeps unchanged last-good JSON, but rewrites the official
 * sightings. Require both the complete catalog and the corresponding delivery. */
export function verifiedOfficialCheck(
  row: BrandAutomationOutcome, at: string, delivery: OfficialDelivery, previous?: Checks[string],
): Checks[string] | undefined {
  const changed = row.status === "FULL_PUBLISHED";
  if ((!changed && row.status !== "FULL_NO_CHANGE") || row.blocker !== null ||
      row.lastGoodChanged !== changed || row.lastGoodRetained !== !changed ||
      row.unresolvedFamilies !== 0 || !(row.deliveryFamilies > 0) || !(row.families > 0) ||
      !validTime(at) || (previous && previous.checkedAt >= at) ||
      delivery.slug !== row.slug || delivery.brand !== row.brand || !validTime(delivery.collectedAt) ||
      (changed ? delivery.collectedAt !== at : delivery.collectedAt > at) ||
      !delivery.coverage || delivery.coverage.sampleOnly !== false || fullCatalogPassBlocker(delivery.coverage) ||
      delivery.coverage.collected !== row.collected || delivery.products !== row.collected ||
      delivery.families !== row.families || !(delivery.matched > 0) ||
      delivery.matched + delivery.unmatchedTitles.length !== delivery.products ||
      delivery.unmatchedTitles.some(title => !isNonFootwearCatalogItem({ title }))) return undefined;
  return { checkedAt: at, verifiedAt: changed ? at : previous?.verifiedAt };
}

export async function recordOfficialChecks(
  root: string, report: BrandAutomationReport, brands: readonly string[], startedAt: string,
): Promise<void> {
  if (report?.version !== 1 || report.dryRun !== false || !validTime(report.generatedAt) ||
      !validTime(startedAt) || report.generatedAt < startedAt || !Array.isArray(report.outcomes) ||
      report.outcomes.length !== report.candidates ||
      new Set(report.outcomes.map(row => row.slug)).size !== report.outcomes.length) return;
  const dir = join(root, "data/multibrand/model-families");
  const manifest = await optional<ModelFamilyDatasetManifest>(join(dir, "manifest.json"));
  if (!manifest) return;
  const checks = await readOfficialChecks(root);
  let changed = false;
  for (const row of report.outcomes) {
    if (!brands.includes(row.slug) || !/^[a-z0-9-]+$/.test(row.slug) ||
        !["FULL_NO_CHANGE", "FULL_PUBLISHED"].includes(row.status)) continue;
    const file = `brands/${row.slug}.json`;
    const shard = manifest.shards.find(entry => entry.file === file);
    if (!shard) continue;
    const catalog = await optional<WaveCatalog>(join(root, "data/brands/wave50/last-good", row.slug + ".json"));
    const families = await optional<ModelFamily[]>(join(dir, file));
    if (!catalog || !Array.isArray(families) || families.length !== shard.familyCount) continue;
    const urls = new Set(families.filter(family => family.brand === row.brand &&
      family.sourceSightings?.some(s => s.sourceKind === "BRAND_OFFICIAL" &&
        s.sourceId === row.slug && s.lastSeenAt === report.generatedAt))
      .flatMap(family => family.variants.map(variant => productUrlKey(variant.url))));
    const titles = new Map(catalog.families.flatMap(f => f.variants.map(v => [productUrlKey(v.productUrl), v.title] as const)));
    const missing = catalog.productUrls.map(productUrlKey).filter(url => !urls.has(url));
    const next = verifiedOfficialCheck(row, report.generatedAt, {
      slug: catalog.slug, brand: catalog.brand, collectedAt: catalog.collectedAt, coverage: catalog.coverage,
      products: catalog.productUrls.length, families: catalog.families.length,
      matched: catalog.productUrls.length - missing.length, unmatchedTitles: missing.map(url => titles.get(url) ?? ""),
    }, checks[row.slug]);
    if (next) { checks[row.slug] = next; changed = true; }
  }
  if (changed) await writeChecks(root, checks);
}

async function writeChecks(root: string, checks: Checks) {
  const path = join(root, OFFICIAL_CHECKS_PATH);
  const tmp = `${path}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(checks, null, 2) + "\n");
  await rename(tmp, path);
}

/** Shopify retains the original last-good timestamp when the payload is
 * identical. A successful refresh still has to match every archived product
 * against a current official sighting before it may advance the check date. */
export async function recordUnchangedShopifyCheck(
  root: string, evidence: import("../brands/officialShopify/collect").OfficialBrandEvidence,
): Promise<void> {
  const { slug, brand, collectedAt, acceptedFootwear } = evidence;
  if (!/^[a-z0-9-]+$/.test(slug) || !validTime(collectedAt) || evidence.refresh !== true ||
      evidence.status !== "FULL" || !evidence.paginationExhausted || evidence.blocker !== null ||
      evidence.quarantined !== 0 || !Number.isSafeInteger(acceptedFootwear) || acceptedFootwear < 1 ||
      evidence.storefrontProductCount !== acceptedFootwear || evidence.fetchedProducts !== acceptedFootwear) return;
  const catalog = await optional<WaveCatalog>(join(root, "data/brands/wave50/last-good", slug + ".json"));
  if (!catalog || catalog.slug !== slug || catalog.brand !== brand || !validTime(catalog.collectedAt) ||
      catalog.collectedAt >= collectedAt || catalog.coverage?.sampleOnly !== false ||
      fullCatalogPassBlocker(catalog.coverage) || catalog.coverage.collected !== acceptedFootwear ||
      catalog.productUrls.length !== acceptedFootwear || catalog.families.length !== evidence.modelFamilies) return;
  const dir = join(root, "data/multibrand/model-families");
  const manifest = await optional<ModelFamilyDatasetManifest>(join(dir, "manifest.json"));
  const file = `brands/${slug}.json`;
  const shard = manifest?.shards.find(item => item.file === file);
  if (!shard) return;
  const families = await optional<ModelFamily[]>(join(dir, file));
  if (!families || families.length !== shard.familyCount) return;
  const seen = new Set(families.filter(f => f.brand === brand && f.sourceSightings?.some(s =>
    s.sourceKind === "BRAND_OFFICIAL" && s.sourceId === slug && s.lastSeenAt === collectedAt))
    .flatMap(f => f.variants.map(v => productUrlKey(v.url))));
  if (new Set(catalog.productUrls.map(productUrlKey)).size !== acceptedFootwear ||
      catalog.productUrls.some(url => !seen.has(productUrlKey(url)))) return;
  const checks = await readOfficialChecks(root);
  if (checks[slug]?.checkedAt >= collectedAt) return;
  checks[slug] = { ...checks[slug], checkedAt: collectedAt };
  await writeChecks(root, checks);
}
