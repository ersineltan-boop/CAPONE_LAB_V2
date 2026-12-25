import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { convertUniverseToRegistryEntries } from "../registry/build/convertBrandUniverse";
import { buildCloudRefreshPlan, CLOUD_REFRESH_AUDIT_PATHS, CLOUD_REFRESH_TRACKED_DATA_PATHS, DEDICATED_OFFICIAL_REFRESH_IDS } from "./refreshPolicy";
import { buildBrandAutomationPlan } from "../brands/automation/plan";
import { loadAdapterFile } from "../onboarding/adapterStore";
import { loadQueueFile } from "../onboarding/queue";
import { DISCOVERY_REPORT_PATH, ONBOARDING_EXTRA_STAGE_PATHS, REPORT_PATH } from "../onboarding/policy";
import { SCHEDULED_ONBOARDING_MAX_ACTIVATIONS, SCHEDULED_ONBOARDING_MAX_ATTEMPTS } from "../onboarding/selection";
import { OFFICIAL_SHOPIFY_BRAND_TARGETS, NEXT_OFFICIAL_SHOPIFY_BRAND_TARGETS } from "../brands/officialShopify/candidates";
import { EXPANSION_REFRESH_IDS } from "../onboarding/expansionRefresh";
import { AUTOMATED_MARKETPLACE_IDS } from "../marketplaces/automation";
import type { BrandUniverseFile } from "../registry/build/types";

export interface RefreshLane {
  id: string;
  brands: string[];
  marketplaces: string[];
  scripts: string[][];
  reports: string[];
  maxMinutes?: number;
}

// These adapters visit individual product pages. Never let a long crawl roll
// back the faster brands, or spend the marketplace budget before they run.
const SLOW_CLOUD_ADAPTERS = [
  { id: "cloud-unisa", brandId: "unisa", maxMinutes: 15 },
  { id: "cloud-bata", brandId: "bata", maxMinutes: 45 },
  // The official ten-second crawl delay alone takes over 38 minutes.
  { id: "cloud-vagabond", brandId: "vagabond-shoemakers", maxMinutes: 75 },
];

function cloudLane(id: string, brands: string[], maxMinutes?: number): RefreshLane {
  return {
    id, brands, marketplaces: [], maxMinutes,
    scripts: brands.length ? [["refresh-cloud.ts", "--only", brands.join(",")]] : [],
    reports: [...CLOUD_REFRESH_AUDIT_PATHS],
  };
}

// Keep a time-consuming collection membership scan from rolling back all
// regular adapters. Each group has its own snapshot, reports and rollback.
export function regularCloudLanes(ids: readonly string[]): RefreshLane[] {
  const lanes: RefreshLane[] = [];
  const groupSize = 6;
  for (let offset = 0; offset < ids.length; offset += groupSize) {
    const name = lanes.length ? `cloud-brands-${lanes.length + 1}` : "cloud-brands";
    lanes.push(cloudLane(name, ids.slice(offset, offset + groupSize), 30));
  }
  return lanes;
}

// One checkout, source-isolated collection, one final validation/publication gate.
export const CYCLE_DELIVERY_PATHS = [
  ...CLOUD_REFRESH_TRACKED_DATA_PATHS,
  ...ONBOARDING_EXTRA_STAGE_PATHS,
  "data/multibrand/model-families",
  "data/multibrand/taxonomy-qa-report.json",
  "data/brands/wave50/last-good",
  "data/onboarding/validated",
  "data/registry/priority-brand-coverage.json",
  "data/registry/marketplace-pilot.json",
  "data/registry/charlotte-stone-staging-report.json",
  "data/registry/charlotte-stone-retry.json",
] as const;

export const BRAND_ONBOARDING_LANE_ID = "brand-onboarding";

export function assertRefreshCoverage(brands: string[], marketplaces: string[], lanes: RefreshLane[]): void {
  const coveredBrands = new Set(lanes.flatMap((lane) => lane.brands));
  const coveredMarketplaces = new Set(lanes.flatMap((lane) => lane.marketplaces));
  const missing = [
    ...brands.filter((id) => !coveredBrands.has(id)).map((id) => `brand:${id}`),
    ...marketplaces.filter((id) => !coveredMarketplaces.has(id)).map((id) => `marketplace:${id}`),
  ];
  if (missing.length) throw new Error(`Active sources missing from refresh cycle: ${missing.join(", ")}`);
}

export async function buildRefreshCyclePlan(root: string) {
  const universe = JSON.parse(await readFile(join(root, "data/registry/brand-universe.json"), "utf8")) as BrandUniverseFile;
  // Read the current activation state, including newly onboarded sources.
  const { entries: brandEntries } = convertUniverseToRegistryEntries({ universe: universe.brands });
  const activeBrands = universe.brands.filter((brand) => brand.isActive).map((brand) => brand.id);
  const pilot = JSON.parse(await readFile(join(root, "data/registry/marketplace-pilot.json"), "utf8")) as { activeMarketplaceIds: string[] };
  const activeMarketplaces = pilot.activeMarketplaceIds;
  const automation = buildBrandAutomationPlan({
    universe,
    adapters: await loadAdapterFile(root),
    queue: await loadQueueFile(root),
    lastGoodSlugs: new Set((await readdir(join(root, "data/brands/wave50/last-good"))).filter((file) => file.endsWith(".json")).map((file) => file.slice(0, -5))),
    refreshOnly: true,
  });
  const active = (ids: readonly string[]) => ids.filter((id) => activeBrands.includes(id));
  const cloudBrands = buildCloudRefreshPlan({ brands: brandEntries, includeMarketplaces: false }).brands.map((brand) => brand.id);
  const slowAdapters = SLOW_CLOUD_ADAPTERS.filter(({ brandId }) => cloudBrands.includes(brandId));
  const regularBrands = cloudBrands.filter(id => !slowAdapters.some(adapter => adapter.brandId === id));
  const automaticBrands = automation.candidates.map((brand) => brand.slug)
    .filter((id) => !cloudBrands.includes(id) && !DEDICATED_OFFICIAL_REFRESH_IDS.has(id));
  const lanes: RefreshLane[] = [
    // An empty --only argument would make the generic runner select every candidate.
    { id: "official-brands", brands: automaticBrands, marketplaces: [], scripts: automaticBrands.length ? [["run-brand-automation.ts", "--refresh-only", "--only", automaticBrands.join(",")]] : [], reports: ["data/registry/brand-automation-report.json"] },
    { id: "official-shopify", brands: active(OFFICIAL_SHOPIFY_BRAND_TARGETS.map((brand) => brand.slug)).filter((id) => !["sergio-rossi", "margaux"].includes(id)), marketplaces: [], scripts: [["collect-official-shopify.ts", "--refresh-only", "--exclude", "sergio-rossi,margaux"]], reports: ["data/registry/issue-91-brand-connections.json"] },
    { id: "official-shopify-next", brands: active(NEXT_OFFICIAL_SHOPIFY_BRAND_TARGETS.map((brand) => brand.slug)).filter((id) => !["sergio-rossi", "margaux"].includes(id)), marketplaces: [], scripts: [["collect-official-shopify-next.ts", "--refresh-only", "--exclude", "sergio-rossi,margaux"]], reports: ["data/registry/issue-91-next-brands.json"] },
    { id: "browns", brands: [], marketplaces: ["browns"], scripts: [["collect-browns.ts"], ["verify-issue-91-refresh.ts"]], reports: ["data/registry/issue-91-browns-marketplace.json"] },
    { id: "expansion", brands: active(EXPANSION_REFRESH_IDS), marketplaces: [], scripts: [["refresh-expansion-brands.ts"]], reports: ["data/onboarding/staging/expansion-refresh/report.json"] },
    { id: "priority", brands: active(["massimo-dutti", "ala-a", "maison-margiela"]), marketplaces: [], scripts: [["refresh-priority-sources.ts"]], reports: ["data/onboarding/staging/priority-refresh/report.json"] },
    { id: "hispanitas", brands: active(["hispanitas"]), marketplaces: [], scripts: [["collect-hispanitas-staging.ts"]], reports: ["data/registry/hispanitas-staging-report.json"] },
    { id: "aquazzura", brands: active(["aquazzura"]), marketplaces: [], scripts: [["refresh-aquazzura.ts"]], reports: ["data/registry/aquazzura-staging-report.json"] },
    { id: "reike-nen", brands: active(["reike-nen"]), marketplaces: [], scripts: [["refresh-reike-nen.ts"]], reports: ["data/registry/reike-nen-staging-report.json"] },
    { id: "gianvito-rossi", brands: active(["gianvito-rossi"]), marketplaces: [], scripts: [["refresh-gianvito-rossi.ts"]], reports: ["data/registry/gianvito-rossi-staging-report.json"] },
    ...(activeBrands.includes("essen-the-label") ? [
      { id: "essen-the-label", brands: ["essen-the-label"], marketplaces: [], scripts: [["refresh-essen.ts"]], reports: ["data/registry/essen-the-label-staging-report.json"] },
    ] : []),
    ...(activeBrands.includes("agl") ? [
      { id: "agl", brands: ["agl"], marketplaces: [], scripts: [["refresh-agl.ts"]], reports: ["data/registry/agl-staging-report.json"] },
    ] : []),
    ...(activeBrands.includes("labucq") ? [
      { id: "labucq", brands: ["labucq"], marketplaces: [], scripts: [["refresh-labucq.ts"]], reports: ["data/registry/labucq-staging-report.json"] },
    ] : []),
    ...(activeBrands.includes("prada") ? [
      { id: "prada", brands: ["prada"], marketplaces: [], scripts: [["refresh-prada.ts"]], reports: ["data/registry/prada-staging-report.json"] },
    ] : []),
    ...(activeBrands.includes("miu-miu") ? [
      { id: "miu-miu", brands: ["miu-miu"], marketplaces: [], scripts: [["refresh-miu-miu.ts"]], reports: ["data/registry/miu-miu-staging-report.json"] },
    ] : []),
    ...(activeBrands.includes("chie-mihara") ? [
      { id: "chie-mihara", brands: ["chie-mihara"], marketplaces: [], scripts: [["refresh-chie-mihara.ts"]], reports: ["data/registry/chie-mihara-staging-report.json"] },
    ] : []),
    ...(activeBrands.includes("chlo") ? [
      { id: "chlo", brands: ["chlo"], marketplaces: [], scripts: [["refresh-chloe.ts"]], reports: ["data/registry/chlo-staging-report.json"] },
    ] : []),
    ...(activeBrands.includes("charlotte-stone") ? [
      { id: "charlotte-stone", brands: ["charlotte-stone"], marketplaces: [], maxMinutes: 35, scripts: [["refresh-charlotte-stone.ts"]], reports: ["data/registry/charlotte-stone-staging-report.json", "data/registry/charlotte-stone-retry.json"] },
    ] : []),
    { id: "marketplaces", brands: [], marketplaces: [...AUTOMATED_MARKETPLACE_IDS], scripts: [["refresh-marketplaces-automated.ts", "--the-webster-subset"]], reports: ["data/onboarding/staging/marketplace-refresh/report.json"] },
    ...regularCloudLanes(regularBrands),
    ...slowAdapters.map(({ id, brandId, maxMinutes }) => cloudLane(id, [brandId], maxMinutes)),
    {
      id: BRAND_ONBOARDING_LANE_ID,
      brands: [],
      marketplaces: [],
      scripts: [
        ["build-brand-discovery-report.ts"],
        ["onboard-brands.ts", "--scheduled", "--limit", String(SCHEDULED_ONBOARDING_MAX_ATTEMPTS),
          "--max-activations", String(SCHEDULED_ONBOARDING_MAX_ACTIVATIONS)],
      ],
      reports: [REPORT_PATH, DISCOVERY_REPORT_PATH],
    },
  ];
  assertRefreshCoverage(activeBrands, activeMarketplaces, lanes);
  return { schemaVersion: 1, startedAt: new Date().toISOString(), activeBrands, activeMarketplaces, lanes };
}
