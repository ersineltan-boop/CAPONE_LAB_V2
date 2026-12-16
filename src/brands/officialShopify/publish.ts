import { recordUnchangedShopifyCheck } from "../../refresh/officialChecks";
import { unresolvedOfficialProducts } from "../automation/unresolvedProducts";
import { join } from "node:path";

import {
  loadModelFamilies,
  MODEL_FAMILY_DATASET_DIR_REPO,
  MODEL_FAMILY_SHARD_MAX_BYTES,
  sortModelFamiliesForPersistence,
  type ModelFamilyDatasetManifest,
} from "../../modelFamily/dataset";
import { buildBrandRegistryFromUniverseData } from "../../registry/build/buildBrandRegistry";
import type { BrandProbeCacheFile, BrandUniverseEntry, BrandUniverseFile } from "../../registry/build/types";
import { fullCatalogPassBlocker } from "../wave50/coverage";
import { applySourceAwareBrandReplacement, prepareBrandDelivery, replaceAutomationBrandDeliveries, waveProductNewness } from "../automation/delivery";
import {
  atomicWriteJson,
  atomicWriteText,
  publishLastGoodCatalog,
  readJsonFile,
  stageCatalog,
} from "../wave50/publish";
import type { WaveCatalog, WaveHttp } from "../wave50/types";
import type { OfficialBrandEvidence, OfficialHttp } from "./collect";
export function officialCatalogPublishBlocker(
  catalog: WaveCatalog | null,
  evidence: OfficialBrandEvidence,
): string | null {
  if (!catalog || evidence.status !== "FULL") return evidence.blocker ?? "NOT_FULL";
  if (evidence.baselineNewArrivals !== 0) return "BASELINE_MARKED_NEW";
  if (!evidence.refresh && catalog.families.some((family) => family.isNew || family.variants.some((variant) => variant.isNew))) {
    return "BASELINE_MARKED_NEW";
  }
  if (catalog.productUrls.length !== evidence.storefrontProductCount) return "STOREFRONT_TOTAL_NOT_RECONCILED";
  return fullCatalogPassBlocker(catalog.coverage);
}

function asWaveHttp(http: OfficialHttp): WaveHttp {
  return {
    async fetch(url: string) {
      const response = await http.fetchText(url);
      let data: unknown = null;
      if (response.ok) {
        try {
          data = JSON.parse(response.text) as unknown;
        } catch {
          data = null;
        }
      }
      return {
        ok: response.ok,
        status: response.status,
        url: response.url,
        data,
        text: response.text,
        error: response.error,
      };
    },
  };
}

export async function publishOfficialBrandCatalog(input: {
  root: string;
  catalog: WaveCatalog | null;
  evidence: OfficialBrandEvidence;
  http: OfficialHttp;
}): Promise<{ published: boolean; blocker: string | null; families: number; unresolvedProductUrls?: string[] }> {
  const catalog = input.catalog;
  const blocker = officialCatalogPublishBlocker(catalog, input.evidence);
  if (blocker || !catalog) return { published: false, blocker: blocker ?? "NOT_FULL", families: 0 };

  const previousFamilies = await loadModelFamilies({ rootDir: join(input.root, "data/multibrand"), allowMonolithFallback: false });
  const prepared = await prepareBrandDelivery({
    previousFamilies,
    catalog: catalog,
    http: asWaveHttp(input.http),
  });
  if (prepared.unresolved.length > 0) {
    return { published: false, blocker: `TAXONOMY_BLOCKED:${prepared.unresolved.length}`, families: 0,
      unresolvedProductUrls: unresolvedOfficialProducts(catalog, prepared.unresolved) };
  }
  if (prepared.families.length === 0) return { published: false, blocker: "EMPTY_DELIVERY", families: 0 };

  const dir = join(input.root, MODEL_FAMILY_DATASET_DIR_REPO);
  const manifestPath = join(dir, "manifest.json");
  const manifest = await readJsonFile<ModelFamilyDatasetManifest | null>(manifestPath, null);
  if (!manifest) return { published: false, blocker: "MODEL_FAMILY_MANIFEST_MISSING", families: 0 };

  const delivery = { slug: catalog.slug, brand: catalog.brand, officialUrl: catalog.officialUrl,
    collectedAt: catalog.collectedAt, families: prepared.families, productNewness: waveProductNewness(catalog) };
  const replacement = applySourceAwareBrandReplacement(previousFamilies, delivery);
  const families = sortModelFamiliesForPersistence(replacement.brandShard);
  const ids = new Set(replacement.core.map((family) => family.modelFamilyId));
  if (families.some((family) => ids.has(family.modelFamilyId))) {
    return { published: false, blocker: "DUPLICATE_MODEL_FAMILY", families: 0 };
  }
  if (Buffer.byteLength(JSON.stringify(families), "utf8") > MODEL_FAMILY_SHARD_MAX_BYTES) {
    return { published: false, blocker: "BRAND_SHARD_TOO_LARGE", families: 0 };
  }

  const universePath = join(input.root, "data/registry/brand-universe.json");
  const universe = await readJsonFile<BrandUniverseFile>(universePath, { version: 1, brands: [] });
  const current = universe.brands.find((entry) => entry.id === catalog.slug);
  if (!current) return { published: false, blocker: "UNIVERSE_ENTRY_MISSING", families: 0 };
  if (input.evidence.refresh && !current.isActive) return { published: false, blocker: "REFRESH_SOURCE_NOT_ACTIVE", families: 0 };
  const nextUniverse: BrandUniverseFile = {
    ...universe,
    generatedAt: catalog.collectedAt,
    brands: universe.brands.map((entry) => entry.id === current.id ? universeEntry(current, catalog!, input.evidence.refreshCommand) : entry),
  };
  const probeCache = await readJsonFile<BrandProbeCacheFile>(
    join(input.root, "data/registry/brand-probe-cache.json"),
    { version: 1, updatedAt: catalog.collectedAt, entries: {} },
  );
  const built = buildBrandRegistryFromUniverseData({ universeFile: nextUniverse, probeCache });
  if (!built.ok || !built.brandsTsContent) {
    return { published: false, blocker: built.report.validationErrors.join("; ") || "UNIVERSE_BUILD_FAILED", families: 0 };
  }

  await stageCatalog(input.root, catalog);
  const lastGood = await publishLastGoodCatalog(input.root, catalog);
  if (!lastGood.published) return { published: false, blocker: lastGood.blocker, families: 0 };

  await replaceAutomationBrandDeliveries({ root: input.root, deliveries: [delivery], generatedAt: catalog.collectedAt });
  await atomicWriteJson(universePath, nextUniverse);
  await atomicWriteJson(join(input.root, "data/registry/brand-universe-report.json"), built.report);
  await atomicWriteText(join(input.root, "src/registry/data/brands.ts"), built.brandsTsContent);
  if (!lastGood.changed && lastGood.retained) await recordUnchangedShopifyCheck(input.root, input.evidence);
  return { published: true, blocker: null, families: families.length };
}

function universeEntry(previous: BrandUniverseEntry, catalog: WaveCatalog, refreshCommand: string): BrandUniverseEntry {
  const handles = catalog.catalogPaths.map((path) => path.split("/collections/")[1] ?? "").filter(Boolean);
  const base = catalog.officialUrl.replace(/\/$/, "");
  return {
    ...previous,
    isActive: true,
    collectorType: "CUSTOM_ADAPTER",
    collectionStatus: "NEEDS_CUSTOM_ADAPTER",
    footwearFocus: previous.footwearFocus ?? "WOMENS_FOOTWEAR",
    womenFootwearRelevant: true,
    notes: `Issue 91 official storefront women's footwear. source_total=${catalog.coverage.sourceTotal}. Refresh: ${refreshCommand}. Sunday/Wednesday guarded automatic refresh.`,
    collectionUrl: `${base}${catalog.catalogPaths[0] ?? ""}`,
    collectionPaths: catalog.catalogPaths,
    footwearCollectionUrls: catalog.catalogPaths.map((path) => `${base}${path}`),
    footwearCollectionHandles: handles,
    collectionDiscoveryStatus: "VERIFIED",
    productLimit: Math.max(previous.productLimit, catalog.coverage.collected),
    backfillLimit: Math.max(previous.backfillLimit ?? 0, catalog.coverage.collected),
    supportsMultipleImages: true,
    discoverySources: [...new Set([...(previous.discoverySources ?? []), "issue-91"])],
  };
}
