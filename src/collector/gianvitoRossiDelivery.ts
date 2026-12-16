/** Atomic last-good delivery for the official Gianvito Rossi women's-shoe shard.
 * A FULL collect may replace only brands/gianvito-rossi.json.
 * Partial, blocked, access-denied, and gallery-mismatch runs keep every prior
 * family and gallery. Every other brand and marketplace shard stays byte-identical.
 * The catalog digest, git HEAD, and origin/main are checked before any write.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { auditFootwearLeakage } from "../onboarding/validate";
import { createNotVerifiedNewness, isVerifiedNew } from "../newArrivals/newness";
import type { ModelFamily, ModelFamilyVariant } from "../modelFamily/types";
import type { ModelFamilyDatasetManifest } from "../modelFamily/dataset";
import type { PrimaryFootwearCategory } from "../taxonomy/types";
import type { FootwearCategory, PilotProduct } from "./types";
import {
  GIANVITO_ROSSI_BRAND,
  GIANVITO_ROSSI_CATEGORY_ID,
  GIANVITO_ROSSI_ORIGIN,
  GIANVITO_ROSSI_SHOES_PATH,
  GIANVITO_ROSSI_SHOES_URL,
  GIANVITO_ROSSI_SLUG,
  type GianvitoRossiCollectResult,
  type GianvitoRossiExclusion,
  type GianvitoRossiUnproven,
} from "./gianvitoRossi";

export const GIANVITO_ROSSI_SHARD_FILE = "brands/gianvito-rossi.json";

/**
 * Official women's shoes whose own text did not name one silhouette.
 * A later collect classifies a row only when that row is still present.
 * Removal from WOMAN_SHOES is a catalog change, not a missing historic member.
 */
export const GIANVITO_ROSSI_UNCLASSIFIED_COLORWAYS = [
  "G32733.05CUO.XNCMOBO",
  "G15450.85CUO.CLNCUOI",
  "G93094.95RIC.NAPBABY",
  "G10222.45RIC.NAPPRAL",
  "G25321.05GOM.NPSARGE",
  "G25321.05GOM.NFCPRLP",
  "G25321.05GOM.NXFBIAN",
] as const;

const SHOE_SIZE = /^(?:3[3-9]|4[0-3])(?:\.5)?$/;
const ONE_SIZE = /^one size$/i;
const EXCLUSION_REASONS = new Set([
  "Official bag outside women's shoes",
  "Official accessory outside women's shoes",
  "Official jewellery outside women's shoes",
  "Official home product outside women's shoes",
  "Official men's product outside women's shoes",
  "Official children's product outside women's shoes",
]);

const PRIMARY_BY_CATEGORY: Record<FootwearCategory, PrimaryFootwearCategory> = {
  BOOT: "BOOT",
  ANKLE_BOOT: "BOOT",
  SNEAKER: "SNEAKER",
  SANDAL: "SANDAL",
  THONG: "SANDAL",
  WEDGE: "SANDAL",
  MULE: "MULE",
  LOAFER: "LOAFER",
  PUMP: "PUMP",
  SLINGBACK: "PUMP",
  BALLERINA: "BALLET_FLAT",
  MARY_JANE: "BALLET_FLAT",
  OTHER_FOOTWEAR: "UNCLASSIFIED",
};

export interface GianvitoRossiCatalog {
  collectedAt: string;
  categoryTotal: number | null;
  products: PilotProduct[];
  exclusions: GianvitoRossiExclusion[];
  unproven: GianvitoRossiUnproven[];
  errors: string[];
  paginationExhausted: boolean;
  listingCompleted: boolean;
  hitCollectionCrawlCap: boolean;
  pagesTraversed: number;
  sourceReportedProductCount: number | null;
}

export interface GianvitoRossiGateReport {
  full: boolean;
  reconciliation: boolean;
  exclusionReconciliation: boolean;
  paginationExhausted: boolean;
  identity: boolean;
  ownGallery100: boolean;
  zeroLeakage: boolean;
  baselineNewZero: boolean;
  unclassifiedWomenShoes: boolean;
}

export type GianvitoRossiBlockReason =
  | "access-denied"
  | "gallery-mismatch"
  | "partial"
  | "evidence"
  | null;

export interface GianvitoRossiRefreshResult {
  published: boolean;
  retainedPrevious: boolean;
  evidenceBound: boolean;
  gates: GianvitoRossiGateReport;
  catalogDigest: string;
  familyCount: number;
  colorwayCount: number;
  verifiedNew: number;
  blockedReason: GianvitoRossiBlockReason;
}

export interface GianvitoRossiStagingEvidence {
  catalogDigest?: string;
  gitHead?: string;
  mainSha?: string;
  /** Ignored. Delivery recomputes every named gate from the catalog. */
  gates?: unknown;
}

export function gianvitoRossiCatalogFromCollect(
  result: GianvitoRossiCollectResult,
  collectedAt: string,
): GianvitoRossiCatalog {
  return {
    collectedAt,
    categoryTotal: result.categoryTotal,
    products: result.products,
    exclusions: result.exclusions,
    unproven: result.unproven,
    errors: result.errors,
    paginationExhausted: result.paginationExhausted === true,
    listingCompleted: result.listingCompleted,
    hitCollectionCrawlCap: result.hitCollectionCrawlCap === true,
    pagesTraversed: result.pagesTraversed ?? 0,
    sourceReportedProductCount: result.sourceReportedProductCount ?? null,
  };
}

function sha256(body: string | Buffer): string {
  return createHash("sha256").update(body).digest("hex");
}

export function gianvitoRossiProductId(url: string): string {
  try {
    const file = decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "");
    return file.replace(/\.html$/i, "");
  } catch {
    return "";
  }
}

function imageFile(url: string): string {
  try {
    return decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "");
  } catch {
    return "";
  }
}

/** Listing identity is WOMAN_SHOES. The canonical PDP may live under a woman collection. */
function officialColorwayUrl(url: string, productId: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.origin !== GIANVITO_ROSSI_ORIGIN || gianvitoRossiProductId(url) !== productId) return false;
    if (!/\/mt_en\/woman\//i.test(parsed.pathname)) return false;
    return !/\/(?:bags|accessories|jewelry|jewellery|home|lifestyle|man|kids|children|girl|boy)(?:\/|$)/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

function officialImage(url: string, productId: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.origin === GIANVITO_ROSSI_ORIGIN && imageFile(url).startsWith(`${productId}_`);
  } catch {
    return false;
  }
}

function shoeSize(size: string): boolean {
  return SHOE_SIZE.test(size) || ONE_SIZE.test(size);
}

function explicitExclusion(exclusion: GianvitoRossiExclusion): boolean {
  if (!EXCLUSION_REASONS.has(exclusion.reason) || !exclusion.productId || !exclusion.url) return false;
  try {
    const url = new URL(exclusion.url);
    return url.origin === GIANVITO_ROSSI_ORIGIN && !/\/woman\/shoes\//i.test(url.pathname);
  } catch {
    return false;
  }
}

function canonicalSize(size: NonNullable<PilotProduct["sourceSizes"]>[number]) {
  return {
    size: size.size,
    displaySize: size.displaySize,
    sku: size.sku,
    selectable: size.selectable,
  };
}

/** Digest of the staged catalog, not a reduced identity projection. */
export function gianvitoRossiCatalogDigest(catalog: GianvitoRossiCatalog): string {
  const products = catalog.products.map((product) => ({
    productId: gianvitoRossiProductId(product.productUrl),
    productUrl: product.productUrl,
    productName: product.productName,
    sourceModelCode: product.sourceModelCode ?? null,
    color: product.color,
    category: product.category,
    material: product.material,
    heelType: product.heelType,
    heelHeight: product.heelHeight,
    collectionPath: product.collectionPath ?? null,
    sourceCategoryId: product.sourceCategoryId ?? null,
    sourceCategoryName: product.sourceCategoryName ?? null,
    sourceCategoryPath: product.sourceCategoryPath ?? null,
    sourceCategoryUrl: product.sourceCategoryUrl ?? null,
    hasNewBadge: product.hasNewBadge === true,
    isNewArrivalsCollection: product.isNewArrivalsCollection === true,
    sizes: [...(product.sourceSizes ?? [])].map(canonicalSize).sort((left, right) => left.size.localeCompare(right.size, "en")),
    images: [...(product.images ?? [])],
  })).sort((left, right) => left.productId.localeCompare(right.productId, "en"));
  const exclusions = [...catalog.exclusions].map((exclusion) => ({
    productId: exclusion.productId,
    url: exclusion.url,
    reason: exclusion.reason,
  })).sort((left, right) => left.productId.localeCompare(right.productId, "en"));
  const unproven = [...catalog.unproven].map((item) => ({
    productId: item.productId,
    name: item.name,
    reason: item.reason,
  })).sort((left, right) => left.productId.localeCompare(right.productId, "en"));
  return sha256(JSON.stringify({
    collectedAt: catalog.collectedAt,
    categoryTotal: catalog.categoryTotal,
    sourceReportedProductCount: catalog.sourceReportedProductCount,
    pagesTraversed: catalog.pagesTraversed,
    paginationExhausted: catalog.paginationExhausted,
    listingCompleted: catalog.listingCompleted,
    hitCollectionCrawlCap: catalog.hitCollectionCrawlCap,
    errors: [...catalog.errors],
    exclusions,
    unproven,
    products,
  }));
}

/**
 * Each required gate is named. A report bag that says the gates passed cannot
 * publish a different catalog.
 */
export function evaluateGianvitoRossiGates(catalog: GianvitoRossiCatalog): GianvitoRossiGateReport {
  const ids = new Set<string>();
  const urls = new Set<string>();
  const identityKeys = new Set<string>();
  let identity = catalog.products.length > 0;
  let galleries = catalog.products.length > 0;
  let siblingImages = 0;
  let verifiedNew = 0;
  const acceptedIds = new Set<string>();
  for (const product of catalog.products) {
    const productId = gianvitoRossiProductId(product.productUrl);
    acceptedIds.add(productId);
    if (!productId || ids.has(productId) || urls.has(product.productUrl)) identity = false;
    ids.add(productId);
    urls.add(product.productUrl);
    const model = product.sourceModelCode?.trim() ?? "";
    const color = product.color?.trim() ?? "";
    const officialUrl = officialColorwayUrl(product.productUrl, productId);
    if (
      product.source !== GIANVITO_ROSSI_SLUG
      || product.brand !== GIANVITO_ROSSI_BRAND
      || product.collectionPath !== GIANVITO_ROSSI_SHOES_PATH
      || !officialUrl
      || !model
      || !color
      || !productId.startsWith(`${model}.`)
      || !product.category
    ) {
      identity = false;
    }
    const sizes = product.sourceSizes ?? [];
    if (sizes.length === 0) identity = false;
    const seenSizes = new Set<string>();
    for (const size of sizes) {
      if (!shoeSize(size.size) || seenSizes.has(size.size) || size.size === (product.heelHeight ?? "")) {
        identity = false;
      }
      seenSizes.add(size.size);
      const key = `${productId}|${size.size}`;
      if (identityKeys.has(key)) identity = false;
      identityKeys.add(key);
    }
    const images = product.images ?? [];
    const frames = new Set(images.map((image) => image.split("?")[0]));
    if (images.length < 2 || frames.size !== images.length || images.some((image) => !officialImage(image, productId))) {
      galleries = false;
    }
    for (const image of images) {
      const file = imageFile(image);
      for (const other of acceptedIds) {
        if (other !== productId && file.startsWith(`${other}_`)) siblingImages += 1;
      }
    }
    if (product.hasNewBadge === true || product.isNewArrivalsCollection === true) verifiedNew += 1;
  }
  for (const image of catalog.products.flatMap((product) => product.images ?? [])) {
    const file = imageFile(image);
    const owner = [...acceptedIds].find((productId) => file.startsWith(`${productId}_`));
    const product = catalog.products.find((item) => gianvitoRossiProductId(item.productUrl) === owner);
    if (!product || !(product.images ?? []).includes(image)) siblingImages += 1;
  }
  const excludedIds = new Set<string>();
  let exclusionsExplicit = true;
  for (const exclusion of catalog.exclusions) {
    if (!explicitExclusion(exclusion) || excludedIds.has(exclusion.productId) || acceptedIds.has(exclusion.productId)) {
      exclusionsExplicit = false;
    }
    excludedIds.add(exclusion.productId);
  }
  const reconciled = catalog.categoryTotal !== null
    && catalog.sourceReportedProductCount === catalog.products.length
    && catalog.products.length + catalog.exclusions.length + catalog.unproven.length === catalog.categoryTotal;
  const unclassified = GIANVITO_ROSSI_UNCLASSIFIED_COLORWAYS.every((productId) => {
    const product = catalog.products.find((item) => gianvitoRossiProductId(item.productUrl) === productId);
    return product === undefined || product.category === "OTHER_FOOTWEAR";
  });
  let leakage: string[] = [];
  if (catalog.products.length > 0) {
    try {
      leakage = auditFootwearLeakage(catalog.products);
    } catch {
      leakage = ["GIANVITO_ROSSI_LEAKAGE_AUDIT_FAILED"];
    }
  }
  const groups = new Map<string, { categories: Set<string>; names: Set<string> }>();
  for (const product of catalog.products) {
    const model = product.sourceModelCode ?? "";
    const group = groups.get(model) ?? { categories: new Set<string>(), names: new Set<string>() };
    group.categories.add(product.category ?? "");
    group.names.add(foldName(product.productName));
    groups.set(model, group);
  }
  if ([...groups.values()].some((group) => group.categories.size !== 1 || group.names.size !== 1)) identity = false;
  return {
    full: catalog.errors.length === 0
      && catalog.unproven.length === 0
      && catalog.products.length > 0
      && catalog.listingCompleted
      && catalog.categoryTotal !== null,
    reconciliation: reconciled,
    exclusionReconciliation: exclusionsExplicit && catalog.unproven.length === 0,
    paginationExhausted: catalog.paginationExhausted
      && catalog.listingCompleted
      && !catalog.hitCollectionCrawlCap
      && catalog.errors.length === 0,
    identity,
    ownGallery100: galleries && siblingImages === 0,
    zeroLeakage: leakage.length === 0 && siblingImages === 0 && catalog.products.length > 0,
    baselineNewZero: verifiedNew === 0 && catalog.products.length > 0,
    unclassifiedWomenShoes: unclassified,
  };
}

export function gianvitoRossiDeliveryAllowed(gates: GianvitoRossiGateReport): boolean {
  return gates.full
    && gates.reconciliation
    && gates.exclusionReconciliation
    && gates.paginationExhausted
    && gates.identity
    && gates.ownGallery100
    && gates.zeroLeakage
    && gates.baselineNewZero
    && gates.unclassifiedWomenShoes;
}

export function gianvitoRossiBlockReason(
  catalog: GianvitoRossiCatalog,
  gates: GianvitoRossiGateReport,
): GianvitoRossiBlockReason {
  if (gianvitoRossiDeliveryAllowed(gates)) return null;
  if (catalog.errors.some((error) => error.startsWith("GIANVITO_ROSSI_ACCESS_DENIED"))) return "access-denied";
  if (
    catalog.errors.some((error) => error.includes("GALLERY"))
    || (catalog.products.length > 0 && !gates.ownGallery100)
  ) {
    return "gallery-mismatch";
  }
  return "partial";
}

function foldName(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function canonicalModelName(names: readonly string[]): string {
  const folded = new Set(names.map(foldName));
  if (folded.size !== 1) {
    throw new Error(`GIANVITO_ROSSI model name conflict: ${names.join(" | ")}`);
  }
  return [...names].sort((left, right) => left.localeCompare(right, "en"))[0]!;
}

function uniqueImages(groups: readonly (readonly string[])[]): string[] {
  const seen = new Set<string>();
  const images: string[] = [];
  for (const group of groups) {
    for (const image of group) {
      if (!image || seen.has(image)) continue;
      seen.add(image);
      images.push(image);
    }
  }
  return images;
}

/** One official model code is one family. Ambiguous silhouettes stay unclassified. */
export function gianvitoRossiModelFamilies(catalog: GianvitoRossiCatalog): ModelFamily[] {
  if (!gianvitoRossiDeliveryAllowed(evaluateGianvitoRossiGates(catalog))) {
    throw new Error("GIANVITO_ROSSI delivery requires a FULL catalog");
  }
  const groups = new Map<string, PilotProduct[]>();
  for (const product of catalog.products) {
    const model = product.sourceModelCode ?? "";
    groups.set(model, [...(groups.get(model) ?? []), product]);
  }
  const families: ModelFamily[] = [];
  for (const [modelCode, colorways] of groups) {
    const ordered = [...colorways].sort((left, right) => left.productUrl.localeCompare(right.productUrl, "en"));
    const categories = new Set(ordered.map((product) => product.category));
    if (categories.size !== 1 || !ordered[0]?.category) {
      throw new Error(`GIANVITO_ROSSI model ${modelCode} mixes silhouettes`);
    }
    const category = ordered[0].category;
    const primaryCategory = PRIMARY_BY_CATEGORY[category];
    if (category === "OTHER_FOOTWEAR" && primaryCategory !== "UNCLASSIFIED") {
      throw new Error(`GIANVITO_ROSSI unclassified footwear was narrowed: ${modelCode}`);
    }
    const canonicalName = canonicalModelName(ordered.map((product) => product.productName));
    const variants: ModelFamilyVariant[] = ordered.map((product) => {
      const productId = gianvitoRossiProductId(product.productUrl);
      const images = [...(product.images ?? [])];
      if ((GIANVITO_ROSSI_UNCLASSIFIED_COLORWAYS as readonly string[]).includes(productId)
        && category !== "OTHER_FOOTWEAR") {
        throw new Error(`GIANVITO_ROSSI unclassified colorway was narrowed: ${productId}`);
      }
      return {
        productId: product.productUrl,
        title: product.productName,
        url: product.productUrl,
        color: product.color,
        material: product.material,
        images,
        sku: productId,
        modelCode,
        sourceSizes: (product.sourceSizes ?? []).map((size) => ({
          size: size.size,
          displaySize: size.displaySize,
          sku: size.sku,
          selectable: size.selectable,
        })),
      };
    });
    const images = uniqueImages(variants.map((variant) => variant.images));
    for (const image of images) {
      const file = imageFile(image);
      if (!variants.some((variant) => variant.sku && file.startsWith(`${variant.sku}_`))) {
        throw new Error(`GIANVITO_ROSSI family gallery is not owned by ${modelCode}`);
      }
    }
    const sourceCategories = [...new Map(ordered.map((product) => [
      product.sourceCategoryId ?? GIANVITO_ROSSI_CATEGORY_ID,
      {
        categoryId: product.sourceCategoryId ?? GIANVITO_ROSSI_CATEGORY_ID,
        categoryName: product.sourceCategoryName ?? "Women's Shoes",
        categoryPath: product.sourceCategoryPath ?? GIANVITO_ROSSI_SHOES_PATH,
        categoryUrl: product.sourceCategoryUrl ?? GIANVITO_ROSSI_SHOES_URL,
      },
    ])).values()];
    families.push({
      modelFamilyId: `${GIANVITO_ROSSI_SLUG}--${modelCode.toLowerCase()}`,
      brand: GIANVITO_ROSSI_BRAND,
      canonicalName,
      category,
      primaryCategory,
      hybridInfluences: [],
      representativeProductId: variants[0]!.productId,
      representativeImage: images[0] ?? null,
      representativeImages: images,
      variantCount: variants.length,
      variants,
      allImages: images,
      sourceProductIds: variants.map((variant) => variant.productId),
      sourceCategoryRefs: sourceCategories.map((categoryRef) => ({
        sourceId: GIANVITO_ROSSI_SLUG,
        ...categoryRef,
      })),
      groupingConfidence: "HIGH",
      groupingReason: "official-model-code",
      modelFamilyFirstSeenAt: catalog.collectedAt,
      sourceSightings: [{
        sourceId: GIANVITO_ROSSI_SLUG,
        sourceLabel: GIANVITO_ROSSI_BRAND,
        sourceKind: "BRAND_OFFICIAL",
        firstSeenAt: catalog.collectedAt,
        lastSeenAt: catalog.collectedAt,
        newness: createNotVerifiedNewness(),
        sourceCategories,
      }],
    });
  }
  return families.sort((left, right) => left.modelFamilyId.localeCompare(right.modelFamilyId, "en"));
}

export function assertGianvitoRossiStagingEvidence(input: {
  catalog: GianvitoRossiCatalog;
  report: GianvitoRossiStagingEvidence;
  gitHead: string;
  mainSha: string;
}): GianvitoRossiGateReport {
  const digest = gianvitoRossiCatalogDigest(input.catalog);
  if (!input.report.catalogDigest || input.report.catalogDigest !== digest) {
    throw new Error("GIANVITO_ROSSI_CATALOG_DIGEST_MISMATCH");
  }
  if (!input.gitHead || !input.report.gitHead || input.report.gitHead !== input.gitHead) {
    throw new Error("GIANVITO_ROSSI_GIT_HEAD_MISMATCH");
  }
  if (!input.mainSha || !input.report.mainSha || input.report.mainSha !== input.mainSha) {
    throw new Error("GIANVITO_ROSSI_MAIN_SHA_MISMATCH");
  }
  const gates = evaluateGianvitoRossiGates(input.catalog);
  if (!gianvitoRossiDeliveryAllowed(gates)) {
    const failed = (Object.keys(gates) as Array<keyof GianvitoRossiGateReport>).filter((key) => !gates[key]);
    throw new Error(`GIANVITO_ROSSI_GATES_FAILED:${failed.join(",")}`);
  }
  return gates;
}

function evidenceMatches(input: {
  catalog: GianvitoRossiCatalog;
  evidence: GianvitoRossiStagingEvidence;
  gitHead: string;
  mainSha: string;
}): boolean {
  const digest = gianvitoRossiCatalogDigest(input.catalog);
  return Boolean(
    input.gitHead
    && input.mainSha
    && input.evidence.catalogDigest === digest
    && input.evidence.gitHead === input.gitHead
    && input.evidence.mainSha === input.mainSha,
  );
}

async function readOptional(path: string): Promise<Buffer | null> {
  try {
    return await readFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function atomicReplace(path: string, body: string | Buffer): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  await writeFile(tmp, body);
  await rename(tmp, path);
}

async function assertOtherShardsUnchanged(dir: string, before: ReadonlyMap<string, string>): Promise<void> {
  for (const [file, hash] of before) {
    const body = await readFile(join(dir, file));
    if (sha256(body) !== hash) {
      throw new Error(`GIANVITO_ROSSI delivery changed another shard: ${file}`);
    }
  }
}

/**
 * Replace only the Gianvito Rossi shard when every named gate passes and the
 * staged digest matches this checkout's HEAD and origin/main.
 * Any other run leaves the previous families and galleries on disk.
 */
export async function applyGianvitoRossiDelivery(input: {
  root: string;
  catalog: GianvitoRossiCatalog;
  evidence: GianvitoRossiStagingEvidence;
  gitHead: string;
  mainSha: string;
}): Promise<GianvitoRossiRefreshResult> {
  const gates = evaluateGianvitoRossiGates(input.catalog);
  const catalogDigest = gianvitoRossiCatalogDigest(input.catalog);
  const evidenceBound = evidenceMatches(input);
  const allowed = evidenceBound && gianvitoRossiDeliveryAllowed(gates);
  const dir = join(input.root, "data/multibrand/model-families");
  const shardPath = join(dir, GIANVITO_ROSSI_SHARD_FILE);
  const manifestPath = join(dir, "manifest.json");
  const previousShard = await readOptional(shardPath);
  const retained = {
    published: false,
    retainedPrevious: previousShard !== null,
    evidenceBound,
    gates,
    catalogDigest,
    familyCount: 0,
    colorwayCount: 0,
    verifiedNew: 0,
    blockedReason: evidenceBound ? gianvitoRossiBlockReason(input.catalog, gates) : "evidence" as const,
  };
  if (!allowed) return retained;

  let families: ModelFamily[];
  try {
    families = gianvitoRossiModelFamilies(input.catalog);
  } catch {
    return { ...retained, blockedReason: "partial" };
  }
  const verifiedNew = families.filter((family) =>
    family.sourceSightings?.some((sighting) => isVerifiedNew(sighting.newness)),
  ).length;
  if (verifiedNew !== 0) return { ...retained, blockedReason: "partial" };
  const narrowed = families.some((family) =>
    GIANVITO_ROSSI_UNCLASSIFIED_COLORWAYS.some((productId) =>
      family.variants.some((variant) => variant.sku === productId) && family.primaryCategory !== "UNCLASSIFIED",
    ),
  );
  if (narrowed) return { ...retained, blockedReason: "partial" };

  const manifestText = await readFile(manifestPath, "utf8");
  const manifest = JSON.parse(manifestText) as ModelFamilyDatasetManifest;
  const otherHashes = new Map<string, string>();
  for (const shard of manifest.shards) {
    if (shard.file === GIANVITO_ROSSI_SHARD_FILE) continue;
    otherHashes.set(shard.file, sha256(await readFile(join(dir, shard.file))));
  }
  const body = JSON.stringify(families);
  const bytes = Buffer.byteLength(body);
  const nextShards = manifest.shards.filter((shard) => shard.file !== GIANVITO_ROSSI_SHARD_FILE);
  const entry = { file: GIANVITO_ROSSI_SHARD_FILE, familyCount: families.length, bytes };
  const laterBrand = nextShards.findIndex((shard) =>
    shard.file.startsWith("brands/") && shard.file.localeCompare(GIANVITO_ROSSI_SHARD_FILE, "en") > 0,
  );
  nextShards.splice(laterBrand === -1 ? nextShards.length : laterBrand, 0, entry);
  const nextManifest: ModelFamilyDatasetManifest = {
    ...manifest,
    generatedAt: input.catalog.collectedAt,
    shards: nextShards,
    shardCount: nextShards.length,
    totalFamilies: nextShards.reduce((sum, shard) => sum + shard.familyCount, 0),
  };
  const nextManifestText = `${JSON.stringify(nextManifest, null, 2)}${manifestText.endsWith("\n") ? "\n" : ""}`;

  await atomicReplace(shardPath, body);
  let manifestReplaced = false;
  try {
    await atomicReplace(manifestPath, nextManifestText);
    manifestReplaced = true;
    await assertOtherShardsUnchanged(dir, otherHashes);
  } catch (error) {
    if (previousShard) await atomicReplace(shardPath, previousShard);
    else await rm(shardPath, { force: true });
    if (manifestReplaced) await atomicReplace(manifestPath, manifestText);
    throw error;
  }

  return {
    published: true,
    retainedPrevious: false,
    evidenceBound: true,
    gates,
    catalogDigest,
    familyCount: families.length,
    colorwayCount: families.reduce((sum, family) => sum + family.variantCount, 0),
    verifiedNew,
    blockedReason: null,
  };
}
