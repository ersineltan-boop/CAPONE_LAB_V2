// Run once in an isolated, hydrated checkout. This script never pushes or commits.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { MARKETPLACE_REFRESH_STATUS_PATH, type MarketplaceRefreshAttempt } from "../src/catalog/types";
import { LEVEL_SHOES_BASE as origin, LEVEL_SHOES_ID as id } from "../src/collector/levelShoes";
import {
  applyMarketplaceDeliveries, loadMarketplaceDeliveries, publishMarketplaceDelivery, readMarketplaceDelivery,
} from "../src/collector/marketplaceDelivery";
import { collectLevelShoesCandidate } from "../src/marketplaces/levelShoesCandidate";
import { isExcludedMarketplaceBrand } from "../src/marketplaces/marketplacePolicy";
import { mergeProductRecords, normalizeProductUrl } from "../src/collector/mergeProducts";
import type { PilotProduct, PilotProductVariant } from "../src/collector/types";
import { filterGenuineGalleryImages } from "../src/images/galleryImages";
import { imageDedupeKey } from "../src/images/resolveImageQuality";
import { designerCategoryId } from "../src/marketplaces/levelShoesDesigners";
import type { MarketplaceRefreshCandidate } from "../src/marketplaces/automation";
import { loadModelFamilies } from "../src/modelFamily/dataset";
import type { ModelFamily } from "../src/modelFamily/types";
import { isVerifiedNew } from "../src/newArrivals/newness";
import { recordMarketplaceAttempts } from "../src/refresh/marketplaceAttempts";
import { stageRefreshDelivery } from "../src/refresh/refreshStaging";

const root = process.cwd();
const directory = "data/multibrand/model-families/marketplaces/";
const file = directory + id + ".json";
const statusPath = MARKETPLACE_REFRESH_STATUS_PATH;
const status = async (): Promise<Record<string, MarketplaceRefreshAttempt>> => JSON.parse(await readFile(statusPath, "utf8"));
const indexPaths = (...args: string[]) => execFileSync("git",
  ["diff", "--cached", "--no-renames", "--name-only", "-z", ...args], { encoding: "utf8" }).split("\0").filter(Boolean);
const log = (label: string, data: unknown) => console.log("LEVEL " + label, JSON.stringify(data));
const elapsed = (start: number) => Math.round((Date.now() - start) / 1000);
const stats = { productVariants: 0, images: 0, sizes: 0, familyVariants: 0 };

function keepImages(label: string, old: Array<string | null | undefined>, fresh: Array<string | null | undefined>) {
  const present = new Set(filterGenuineGalleryImages(fresh).map(imageDedupeKey));
  for (const image of filterGenuineGalleryImages(old).map(imageDedupeKey)) {
    assert.ok(present.has(image), label + " lost photo " + image);
    stats.images++;
  }
}
type Size = { size: string; sku: string | null };
function keepSizes(label: string, old: Size[] = [], fresh: Size[] = []) {
  const key = (s: Size) => JSON.stringify([s.sku, s.size]);
  const current = new Set(fresh.map(key));
  for (const size of old) {
    assert.ok(current.has(key(size)), label + " lost size/SKU " + key(size));
    stats.sizes++;
  }
}
function verifyProducts(prior: PilotProduct[], fresh: PilotProduct[]) {
  const rows = new Map(fresh.map(p => [p.productUrl, p]));
  assert.equal(rows.size, fresh.length, "duplicate Level product URLs");
  const photos = (p: PilotProduct | PilotProductVariant) => [p.imageUrl, ...(p.images ?? [])];
  const variantKey = (v: PilotProductVariant) =>
    JSON.stringify([v.sku, v.title.trim().toLowerCase(), v.color?.trim().toLowerCase() ?? null]);
  for (const old of prior) {
    const label = old.productUrl;
    const saved = rows.get(label);
    assert.ok(saved && saved.source === id, "lost product " + label);
    keepImages(label, photos(old), photos(saved));
    keepSizes(label, old.sourceSizes, saved.sourceSizes);
    const byVariant = new Map(saved.variants.map(v => [variantKey(v), v]));
    for (const variant of old.variants) {
      const updated = byVariant.get(variantKey(variant));
      assert.ok(updated, label + " lost variant " + variantKey(variant));
      keepImages(label, photos(variant), photos(updated));
      stats.productVariants++;
    }
  }
}
async function combined() {
  const core = await loadModelFamilies({ rootDir: "data/multibrand", allowMonolithFallback: false });
  assert.ok(core.length, "empty global archive");
  return applyMarketplaceDeliveries(core, await loadMarketplaceDeliveries(root));
}
function verifyModels(label: string, prior: ModelFamily[], fresh: ModelFamily[]) {
  const byId = new Map(fresh.map(f => [f.modelFamilyId, f]));
  assert.equal(byId.size, fresh.length, label + " duplicate IDs");
  const badges = (rows: ModelFamily[]) => new Set(rows.flatMap(f => (f.sourceSightings ?? [])
    .filter(s => isVerifiedNew(s.newness)).map(s => JSON.stringify([f.modelFamilyId, s.sourceId, s.newness?.effectiveNewAt]))));
  const oldNew = badges(prior), nextNew = badges(fresh);
  for (const badge of nextNew) assert.ok(oldNew.has(badge), label + " unexpected NEW " + badge);
  assert.equal(oldNew.size, nextNew.size, label + " existing NEW lost");
  for (const old of prior) {
    const key = old.modelFamilyId;
    const saved = byId.get(key);
    assert.ok(saved, label + " lost model " + key);
    // Unchanged records already preserve their entire variant and gallery evidence.
    if (JSON.stringify(old) === JSON.stringify(saved)) continue;
    keepImages(key, old.allImages, saved.allImages);
    const byUrl = new Map(saved.variants.map(v => [v.url, v]));
    for (const v of old.variants) {
      const w = byUrl.get(v.url);
      assert.ok(w, key + " lost variant URL " + v.url);
      if (v.sku) assert.equal(w.sku, v.sku, key + " changed variant SKU");
      keepSizes(key, v.sizes, w.sizes);
      keepSizes(key, v.sourceSizes, w.sourceSizes);
      keepImages(key, v.images, w.images);
      stats.familyVariants++;
    }
  }
  log(label, { before: prior.length, after: fresh.length, added: fresh.length - prior.length, verifiedBadges: oldNew.size });
}

async function run() {
  assert.deepEqual(indexPaths(), [], "index must be clean");
  const oldStatus = await status();
  const previous = await readMarketplaceDelivery(file);
  assert.ok(previous.sourceId === id && previous.origin === origin && previous.products.length && previous.families.length);
  const before = await combined();
  // Retain original timestamps. Revisit only designers with no completed scopes.
  const {start,candidate}: {start:number;candidate:MarketplaceRefreshCandidate} =
    JSON.parse(await readFile("level-evidence.json","utf8"));
  assert.ok(Number.isSafeInteger(start) && Date.now() - start < 3600_000 && start <= Date.now());
  assert.ok(!candidate.errors.some(e => /HTTP (401|403|429)\b|access blocked|human verification/i.test(e)));
  const scopes = candidate.verifiedScopes ?? [];
  assert.ok(scopes.some(scope=>scope.levelDesigner), "no completed designer evidence");
  const dict = new Map(scopes.map(scope => [scope.url, scope]));
  // Support an earlier capture in which designer-wide shoes shared one ID.
  // Only the category key changes. The URL, source name and product stay intact.
  for (const row of candidate.products) {
    const source = dict.get(row.sourceCategoryUrl ?? "");
    if (source?.levelDesigner) row.sourceCategoryId = designerCategoryId(source.levelDesigner, row.sourceCategoryName);
    for (const ref of row.sourceCategories??[]) {
      const d = dict.get(ref.categoryUrl ?? "")?.levelDesigner;
      if (d) ref.categoryId = designerCategoryId(d, ref.categoryName);
    }
    const sku = new Set(row.variants.map(v => v.sku));
    assert.ok(sku.size === 1 && row.variants[0]?.sku, "unconfirmed SKU " + row.productUrl);
    assert.ok(dict.has(row.sourceCategoryUrl ?? ""),"listing identity missing");
  }
  const missing = new Set(["valentino-garavani","alevi-milano","alma-rae","apl","aquazzura","bottega-veneta","emu-australia","givenchy","golden-goose","havaianas","jw-anderson","luna","mach-mach","pedro-garcia","retrof-te"]);
  assert.ok(scopes.every(s=>!s.levelDesigner || !missing.has(s.levelDesigner.slug)));
  const extra = await collectLevelShoesCandidate({designerSlugs: missing,designerBudgetMs:10 * 60000});
  log("supplement",{raw:extra.rawCollected,scopes:extra.verifiedScopes?.length,total:extra.sourceTotal,steps:extra.collectionProgress,errors:extra.errors.slice(0,18)});
  assert.ok(extra.publicationMode === "verified-categories" && extra.verifiedScopes?.length && extra.sourceTotal);
  assert.ok(!extra.errors.some(e => /HTTP (401|403|429)\b|access blocked|human verification/i.test(e)));
  assert.ok(extra.verifiedScopes.every(s=>!!s.levelDesigner && !dict.has(s.url)));
  const merged = new Map(candidate.products.map(p=>[normalizeProductUrl(p.productUrl),p]));
  for(const p of extra.products) {
    const key=normalizeProductUrl(p.productUrl), prior=merged.get(key);
    if(prior) assert.ok(prior.brand===p.brand && prior.variants[0].sku===p.variants[0].sku);
    merged.set(key, prior? mergeProductRecords(prior,p) : p);
  }
  scopes.push(...extra.verifiedScopes);
  candidate.products = [...merged.values()];
  candidate.rawCollected=merged.size;
  candidate.eligibleTotal=candidate.products.filter(p=>!isExcludedMarketplaceBrand(p.brand)).length;
  candidate.collectionProgress={...candidate.collectionProgress, designerWindows:scopes.filter(s=>s.levelDesigner).length,
    supplement:extra.collectionProgress, supplementalSourceTotal:extra.sourceTotal};
  candidate.errors=[...candidate.errors.filter(err=>![...missing].some(d=>err.includes('/brands/'+d+'/'))),
    ...extra.errors.filter(err=>!candidate.errors.includes(err))];
  await writeFile("level-combined.json",JSON.stringify({start,candidate}));
  log("snapshot", {designers: new Set(scopes.map(s=>s.levelDesigner?.slug).filter(Boolean)).size,
    exactDesignerLists: scopes.filter(s=>s.levelDesigner?.path==="shoes").length,
    designerSubcategories: scopes.filter(s=>s.levelDesigner && s.levelDesigner.path!=="shoes").length,
    startedAt:new Date(start)});
  log("collected", { seconds: elapsed(start), coverage: candidate.coverageStatus, total: candidate.sourceTotal,
    raw: candidate.rawCollected, scopes: scopes.length, errors: candidate.errors.length,
    progress: JSON.stringify(candidate.collectionProgress ?? {}).slice(0, 500) });
  for (const scope of scopes) {
    log("scope", { url: scope.url.replace(origin, ""), count: scope.rawCollected, total: scope.sourceTotal,
      checkedAt: scope.checkedAt, ms: Date.parse(scope.checkedAt) - Date.parse(scope.epochStartedAt ?? "") });
  }
  for (const error of candidate.errors) log("issue", error.slice(0, 230));
  assert.equal(candidate.sourceId, id);
  assert.ok(candidate.sourceTotal && candidate.rawCollected > 0 && candidate.rawCollected <= candidate.sourceTotal,
    "no reconciled source counts");
  const unique = new Set(candidate.products.map(p => normalizeProductUrl(p.productUrl)));
  assert.equal(unique.size, candidate.rawCollected);
  assert.equal(unique.size, candidate.products.length);
  if (candidate.coverageStatus === "FULL") {
    assert.ok(candidate.paginationExhausted && candidate.rawCollected === candidate.sourceTotal && !candidate.errors.length);
    // This one-off catalog check must not add, withdraw, or re-date existing NEW evidence.
    candidate.newnessVerified = false;
    candidate.products = candidate.products.map(p => ({ ...p, hasNewBadge: false, isNewArrivalsCollection: false }));
  } else {
    assert.ok(candidate.coverageStatus === "PARTIAL" && candidate.publicationMode === "verified-categories" && scopes.length,
      "no complete category evidence");
    assert.ok(!candidate.newnessVerified && candidate.products.every(p => !p.isNewArrivalsCollection && !p.hasNewBadge));
  }
  const stamps = scopes.length ? scopes.map(s => s.checkedAt) : candidate.products.map(p => p.discoveredAt);
  assert.ok(stamps.every(t => Date.parse(t) >= start && Date.parse(t) <= Date.now()), "invalid collection time");
  const checkedAt = new Date(Math.max(...stamps.map(t => Date.parse(t)))).toISOString();
  assert.ok(Date.parse(checkedAt) > Date.parse(oldStatus[id].at), "check did not advance");
  candidate.retryWindow = { checkedAt, retryAt: checkedAt, reason: "", probedThisRun: true };
  const { report } = await publishMarketplaceDelivery(root, candidate, origin);
  log("gate", { accepted: report.accepted, coverage: report.publicationCoverage, reasons: report.reasons,
    eligible: report.eligibleProducts, excluded: report.excludedByPolicy, held: report.quarantinedProducts,
    prior: report.previousLastGoodProducts, added: report.addedProducts });
  assert.ok(report.accepted && report.lastGoodPreserved && !report.newnessVerified, "unapproved delivery");
  if (candidate.publicationMode) assert.equal(report.publicationCoverage, "PARTIAL");
  const current = await readMarketplaceDelivery(file);
  assert.equal(current.products.length, previous.products.length + report.addedProducts!);
  verifyProducts(previous.products, current.products);
  verifyModels("archive", previous.families, current.families);
  verifyModels("global", before, await combined());
  await recordMarketplaceAttempts(root, { gates: [report], finishedAt: checkedAt }, true);
  assert.deepEqual(await status(), { ...oldStatus, [id]: { at: checkedAt, outcome: "updated" } });
  const manifest = JSON.parse(await readFile(file, "utf8"));
  const paths = [statusPath, file, ...(manifest.parts ?? []).map((part: { file: string }) => {
    assert.match(part.file, /^level-shoes\/(products|families)-\d+-[a-f0-9]{12}\.json$/);
    return directory + part.file;
  })];
  stageRefreshDelivery(root, paths);
  assert.deepEqual(indexPaths("--diff-filter=D"), [], "historical archive deletion");
  const staged = indexPaths();
  assert.ok(staged.includes(file) && staged.includes(statusPath) && staged.every(name => paths.includes(name)));
  assert.ok(indexPaths("--diff-filter=M").every(name => name === file || name === statusPath), "modified immutable part");
  log("verified", { ...stats, totalProducts: current.products.length, totalFamilies: current.families.length,
    addedProducts: report.addedProducts, staged: staged.length, checkedAt, seconds: elapsed(start) });
}
run().catch(error => {
  console.error("LEVEL FAILED", String(error instanceof Error ? error.stack : error).slice(0, 1200));
  process.exitCode = 1;
});
