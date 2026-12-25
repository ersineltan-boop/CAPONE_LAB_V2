import { describe, expect, it } from "vitest";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertRefreshCoverage, regularCloudLanes, BRAND_ONBOARDING_LANE_ID, buildRefreshCyclePlan, CYCLE_DELIVERY_PATHS } from "../refreshCycle";
import { transactionalRefreshLane } from "../transactionalLane";
import { buildCloudRefreshPlan, CLOUD_REFRESH_AUDIT_PATHS } from "../refreshPolicy";
import { registryEntryToUniverseEntry } from "../../registry/build/convertBrandUniverse";
import { brandEntries } from "../../registry/data/brands";
import { ONBOARDING_EXTRA_STAGE_PATHS, REPORT_PATH, DISCOVERY_REPORT_PATH } from "../../onboarding/policy";
import { SCHEDULED_ONBOARDING_MAX_ACTIVATIONS, SCHEDULED_ONBOARDING_MAX_ATTEMPTS } from "../../onboarding/selection";
import type { BrandUniverseFile } from "../../registry/build/types";

describe("complete automatic refresh", () => {
  it.each([true, false])("uses the current universe for a newly activated brand (supported: %s)", async (supported) => {
    const root = await mkdtemp(join(tmpdir(), "capone-future-brand-"));
    try {
      await mkdir(join(root, "data/registry"), { recursive: true });
      await mkdir(join(root, "data/brands/wave50/last-good"), { recursive: true });
      const entry = registryEntryToUniverseEntry(brandEntries.find(brand => brand.id === "cecilie-bahnsen")!);
      Object.assign(entry, { id: "future-brand", brand: "FUTURE BRAND", officialUrl: "https://future.example.com", isActive: true,
        discoverySources: [], collectionStatus: supported ? "READY_AUTOMATIC" : "NEEDS_CUSTOM_ADAPTER",
        collectorType: supported ? "SHOPIFY_PUBLIC" : "UNSUPPORTED" });
      await writeFile(join(root, "data/registry/brand-universe.json"), JSON.stringify({ version: 1, brands: [entry] }));
      await writeFile(join(root, "data/registry/marketplace-pilot.json"), JSON.stringify({ activeMarketplaceIds: [] }));
      if (supported) {
        const plan = await buildRefreshCyclePlan(root);
        expect(plan.activeBrands).toEqual(["future-brand"]);
        expect(plan.lanes.find(lane => lane.id === "cloud-brands")?.brands).toEqual(["future-brand"]);
      } else {
        await expect(buildRefreshCyclePlan(root)).rejects.toThrow("brand:future-brand");
      }
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it("covers every current active brand and marketplace", async () => {
    const plan = await buildRefreshCyclePlan(process.cwd());
    const universe = JSON.parse(await readFile("data/registry/brand-universe.json", "utf8")) as BrandUniverseFile;
    const pilot = JSON.parse(await readFile("data/registry/marketplace-pilot.json", "utf8")) as { activeMarketplaceIds: string[] };
    expect(plan.activeBrands).toEqual(universe.brands.filter(brand => brand.isActive).map(brand => brand.id));
    expect(plan.activeBrands).toContain("bata");
    expect(plan.activeMarketplaces).toEqual(pilot.activeMarketplaceIds);
    expect(plan.lanes.flatMap((lane) => lane.scripts).some((args) => args.includes("--refresh-only"))).toBe(true);
    expect(plan.lanes.find((lane) => lane.id === "cloud-brands")?.brands).not.toContain("aquazzura");
    expect(plan.lanes.find((lane) => lane.id === "cloud-brands")?.brands).not.toContain("reike-nen");
    expect(plan.lanes.find((lane) => lane.id === "cloud-brands")?.brands).not.toContain("gianvito-rossi");
    expect(plan.lanes.find((lane) => lane.id === "aquazzura")).toMatchObject({
      brands: ["aquazzura"],
      scripts: [["refresh-aquazzura.ts"]],
      reports: ["data/registry/aquazzura-staging-report.json"],
    });
    expect(plan.lanes.find((lane) => lane.id === "reike-nen")).toMatchObject({
      brands: ["reike-nen"],
      scripts: [["refresh-reike-nen.ts"]],
      reports: ["data/registry/reike-nen-staging-report.json"],
    });
    expect(plan.lanes.find((lane) => lane.id === "gianvito-rossi")).toMatchObject({
      brands: ["gianvito-rossi"],
      scripts: [["refresh-gianvito-rossi.ts"]],
      reports: ["data/registry/gianvito-rossi-staging-report.json"],
    });
    expect(plan.lanes.filter((lane) => lane.brands.includes("essen-the-label"))).toEqual([{
      id: "essen-the-label",
      brands: ["essen-the-label"],
      marketplaces: [],
      scripts: [["refresh-essen.ts"]],
      reports: ["data/registry/essen-the-label-staging-report.json"],
    }]);
    expect(plan.lanes.filter((lane) => lane.brands.includes("agl"))).toEqual([{
      id: "agl",
      brands: ["agl"],
      marketplaces: [],
      scripts: [["refresh-agl.ts"]],
      reports: ["data/registry/agl-staging-report.json"],
    }]);
    expect(plan.lanes.filter((lane) => lane.brands.includes("labucq"))).toEqual([{
      id: "labucq",
      brands: ["labucq"],
      marketplaces: [],
      scripts: [["refresh-labucq.ts"]],
      reports: ["data/registry/labucq-staging-report.json"],
    }]);
    expect(plan.lanes.filter((lane) => lane.brands.includes("prada"))).toEqual([{
      id: "prada",
      brands: ["prada"],
      marketplaces: [],
      scripts: [["refresh-prada.ts"]],
      reports: ["data/registry/prada-staging-report.json"],
    }]);
    expect(plan.lanes.filter((lane) => lane.brands.includes("miu-miu"))).toEqual([{
      id: "miu-miu",
      brands: ["miu-miu"],
      marketplaces: [],
      scripts: [["refresh-miu-miu.ts"]],
      reports: ["data/registry/miu-miu-staging-report.json"],
    }]);
    expect(plan.lanes.filter((lane) => lane.brands.includes("chie-mihara"))).toEqual([{
      id: "chie-mihara",
      brands: ["chie-mihara"],
      marketplaces: [],
      scripts: [["refresh-chie-mihara.ts"]],
      reports: ["data/registry/chie-mihara-staging-report.json"],
    }]);
    expect(plan.lanes.filter((lane) => lane.brands.includes("chlo"))).toEqual([{
      id: "chlo",
      brands: ["chlo"],
      marketplaces: [],
      scripts: [["refresh-chloe.ts"]],
      reports: ["data/registry/chlo-staging-report.json"],
    }]);
    expect(plan.lanes.filter((lane) => lane.brands.includes("charlotte-stone"))).toEqual([{
      id: "charlotte-stone", brands: ["charlotte-stone"], marketplaces: [], maxMinutes: 35,
      scripts: [["refresh-charlotte-stone.ts"]], reports: ["data/registry/charlotte-stone-staging-report.json", "data/registry/charlotte-stone-retry.json"],
    }]);
    expect(() => assertRefreshCoverage([...plan.activeBrands, "future-brand"], plan.activeMarketplaces, plan.lanes)).toThrow("brand:future-brand");
    expect(() => assertRefreshCoverage(plan.activeBrands, [...plan.activeMarketplaces, "future-marketplace"], plan.lanes)).toThrow("marketplace:future-marketplace");
  });
  it.each([
    ["cloud-unisa", "unisa", 15],
    ["cloud-bata", "bata", 45],
    ["cloud-vagabond", "vagabond-shoemakers", 75],
  ] as const)("isolates %s after marketplaces and before onboarding", async (id, slug, maxMinutes) => {
    const { lanes } = await buildRefreshCyclePlan(process.cwd());
    const index = lanes.findIndex(lane => lane.id === id);
    expect(index).toBeGreaterThan(lanes.findIndex(lane => lane.id === "marketplaces"));
    expect(index).toBeLessThan(lanes.findIndex(lane => lane.id === BRAND_ONBOARDING_LANE_ID));
    expect(lanes.filter(lane => lane.brands.includes(slug))).toEqual([{
      id, brands: [slug], marketplaces: [], maxMinutes,
      scripts: [["refresh-cloud.ts", "--only", slug]], reports: [...CLOUD_REFRESH_AUDIT_PATHS],
    }]);
  });
  it("schedules each cloud adapter exactly once and passes its assigned IDs to the command", async () => {
    const { lanes } = await buildRefreshCyclePlan(process.cwd());
    const cloud = lanes.filter(lane => lane.id.startsWith("cloud-"));
    const all = buildCloudRefreshPlan({ brands: brandEntries });
    expect(cloud.flatMap(lane => lane.brands).sort()).toEqual(all.brands.map(brand => brand.id).sort());
    for (const lane of cloud) {
      expect(lane.scripts).toEqual([["refresh-cloud.ts", "--only", lane.brands.join(",")]]);
    }
  });
  it.each([
    ["essen-the-label", "refresh-essen.ts"],
    ["agl", "refresh-agl.ts"],
    ["labucq", "refresh-labucq.ts"],
    ["prada", "refresh-prada.ts"],
    ["miu-miu", "refresh-miu-miu.ts"],
    ["chie-mihara", "refresh-chie-mihara.ts"],
    ["chlo", "refresh-chloe.ts"],
    ["charlotte-stone", "refresh-charlotte-stone.ts"],
  ])("keeps %s in its dedicated lane even with a stale approved Shopify queue entry", async (slug, refreshScript) => {
    const root = await mkdtemp(join(tmpdir(), "capone-dedicated-lane-"));
    try {
      for (const dir of ["data/registry", "data/brands/wave50/last-good", "data/onboarding"]) {
        await mkdir(join(root, dir), { recursive: true });
      }
      const entry = registryEntryToUniverseEntry(brandEntries.find(brand => brand.id === slug)!);
      await writeFile(join(root, "data/registry/brand-universe.json"), JSON.stringify({ version: 1, brands: [entry] }));
      await writeFile(join(root, "data/registry/marketplace-pilot.json"), JSON.stringify({ activeMarketplaceIds: [] }));
      await writeFile(join(root, "data/registry/brand-onboarding-queue.json"), JSON.stringify({
        version: 1, entries: [{ slug, status: "ACTIVE", sourceUrl: entry.officialUrl }],
      }));
      await writeFile(join(root, "data/onboarding/brand-adapters.json"), JSON.stringify({
        version: 1, adapters: { [slug]: { strategy: "shopify-public", sourceUrl: entry.officialUrl } },
      }));
      const plan = await buildRefreshCyclePlan(root);
      expect(plan.lanes.filter(lane => lane.brands.includes(slug)).map(lane => lane.id)).toEqual([slug]);
      expect(plan.lanes.find(lane => lane.id === "official-brands")?.scripts).toEqual([]);
      expect(plan.lanes.flatMap(lane => lane.scripts).filter(([script]) => script === refreshScript)).toHaveLength(1);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it("scans a bounded candidate queue after active sources and stages its reports", async () => {
    const plan = await buildRefreshCyclePlan(process.cwd());
    expect(plan.lanes.at(-1)).toMatchObject({
      id: BRAND_ONBOARDING_LANE_ID,
      scripts: [
        ["build-brand-discovery-report.ts"],
        ["onboard-brands.ts", "--scheduled", "--limit", String(SCHEDULED_ONBOARDING_MAX_ATTEMPTS),
          "--max-activations", String(SCHEDULED_ONBOARDING_MAX_ACTIVATIONS)],
      ],
      reports: [REPORT_PATH, DISCOVERY_REPORT_PATH],
    });
    expect(CYCLE_DELIVERY_PATHS).toEqual(expect.arrayContaining([...ONBOARDING_EXTRA_STAGE_PATHS]));
  });
  it("restores a failed collector while retaining earlier successful updates and continuing the next collector", async () => {
    const root = await mkdtemp(join(tmpdir(), "capone-cycle-test-"));
    try {
      await mkdir(join(root, "data"));
      await writeFile(join(root, "data/catalog.json"), "original");
      const paths = ["data"];
      expect(await transactionalRefreshLane(root, paths, async () => {
        await writeFile(join(root, "data/catalog.json"), "first-lane-success"); return true;
      })).toBe(true);
      expect(await transactionalRefreshLane(root, paths, async () => {
        await writeFile(join(root, "data/catalog.json"), "unsafe-second-lane");
        await writeFile(join(root, "data/unsafe-new-shard.json"), "partial"); return false;
      })).toBe(false);
      expect(await readFile(join(root, "data/catalog.json"), "utf8")).toBe("first-lane-success");
      await expect(readFile(join(root, "data/unsafe-new-shard.json"))).rejects.toThrow();
      expect(await transactionalRefreshLane(root, paths, async () => {
        await writeFile(join(root, "data/third.json"), "third-lane-success"); return true;
      })).toBe(true);
      expect(await readFile(join(root, "data/third.json"), "utf8")).toBe("third-lane-success");
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it("has one twice-weekly schedule and one publication gate", async () => {
    const workflow = await readFile(".github/workflows/capone-refresh-cycle.yml", "utf8");
    expect(workflow).toContain('cron: "0 3 * * 0,3"');
    expect(workflow).not.toMatch(/^  push:/m);
    expect(workflow).toContain("  workflow_dispatch:");
    expect(workflow.match(/run: npm test/g)).toHaveLength(1);
    expect(workflow.match(/run: npm run build/g)).toHaveLength(1);
    expect(workflow).toContain("bash scripts/publish-validated-automation-pr.sh");
    expect(workflow).toContain("inputs.dry_run != true");
    const restoreAt = workflow.indexOf("scripts/refresh-archive-handoff.ts hydrate");
    const collectAt = workflow.indexOf("name: Refresh active sources and scan candidate brands with lane rollback");
    expect(restoreAt).toBeGreaterThan(workflow.indexOf("scripts/run-refresh-cycle.ts --plan-only"));
    expect(collectAt).toBeGreaterThan(restoreAt);
    const runner = await readFile("scripts/run-refresh-cycle.ts", "utf8");
    const stager = await readFile("scripts/stage-refresh-cycle.ts", "utf8");
    const restoreCall = runner.indexOf("await hydrateRefreshArchive(root)");
    expect(restoreCall).toBeGreaterThan(runner.indexOf('includes("--plan-only")'));
    expect(restoreCall).toBeLessThan(runner.indexOf("await cycleCatalogSnapshot(root)"));
    expect(stager).toContain("stageRefreshArchive");
    expect(stager).not.toContain("products.json");
    for (const name of ["brand-onboarding", "daily-refresh", "issue-91-refresh", "expansion-refresh", "priority-sources-refresh", "marketplace-refresh", "new-brand-onboarding"]) {
      const child = await readFile(`.github/workflows/capone-${name}.yml`, "utf8");
      expect(child).not.toMatch(/^  (schedule|push):/m);
      expect(child).toContain("workflow_dispatch:");
    }
  });
});

describe("independent regular brand batches", () => {
  it.each([0, 1, 6, 7, 22, 24, 25])("partitions %i active brands exactly once with no empty commands", count => {
    const ids = Array.from({ length: count }, (_, i) => "item-" + i);
    const lanes = regularCloudLanes(ids);
    expect(lanes).toHaveLength(Math.ceil(count / 6));
    expect(new Set(lanes.map(lane => lane.id)).size).toBe(lanes.length);
    expect(lanes.flatMap(lane => lane.brands)).toEqual(ids);
    for (const lane of lanes) {
      expect(lane.brands.length).toBeGreaterThan(0);
      expect(lane.brands.length).toBeLessThanOrEqual(6);
      expect(lane.maxMinutes).toBe(30);
      expect(lane.scripts).toEqual([["refresh-cloud.ts", "--only", lane.brands.join(",")]]);
    }
  });
  it("collects all marketplaces before the regular groups and slow adapters", async () => {
    const { lanes } = await buildRefreshCyclePlan(process.cwd());
    const first = lanes.findIndex(lane => lane.id === "cloud-brands");
    expect(first).toBeGreaterThan(0);
    expect(lanes.slice(first).every(lane => !lane.marketplaces.length)).toBe(true);
    const lastRegular = lanes.map(lane => lane.id.startsWith("cloud-brands")).lastIndexOf(true);
    expect(lastRegular).toBeLessThan(lanes.findIndex(lane => lane.id === "cloud-unisa"));
  });
});
