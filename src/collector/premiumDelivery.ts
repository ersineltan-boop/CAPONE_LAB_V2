import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { imageDedupeKey, looksLikeLowResolutionShopifyUrl } from "../images/resolveImageQuality";
import {
  isTrackedModelFamilyDatasetPath, MODEL_FAMILY_DATASET_DIR_REPO, MODEL_FAMILY_SHARD_MAX_BYTES,
  MODEL_FAMILY_SHARD_SCHEMA, sortModelFamiliesForPersistence, type ModelFamilyDatasetManifest,
} from "../modelFamily/dataset";
import { retainModelFamilyArchive, withFamilyVariants } from "../modelFamily/refreshIdentity";
import type { ModelFamily, ModelFamilyVariant } from "../modelFamily/types";
import { createNotVerifiedNewness, isVerifiedNew } from "../newArrivals/newness";
import type { PrimaryFootwearCategory } from "../taxonomy/types";
import { AGL_DELIVERY, aglArticle, aglFamilyCategory, validateAglArchive, validateAglProduct } from "./aglDelivery";
import { ESSEN_MODELS, ESSEN_ROOT } from "./essen";
import { evaluateFootwearProduct } from "./footwearGate";
import { labucqIdentity } from "./labucq";
import {
  LABUCQ_DELIVERY, labucqArticle, validateLabucqArchive, validateLabucqExclusion, validateLabucqProduct,
} from "./labucqDelivery";
import {
  chieFamilyCategory, chieVariant, validateChieArchive, validateChieCatalog,
} from "./chieMiharaDelivery";
import { chloeVariant, validateChloeArchive, validateChloeCatalog } from "./chloeDelivery";
import { charlotteStoneVariant, mergeCharlotteStoneSize, validateCharlotteStoneArchive, validateCharlotteStoneCatalog } from "./charlotteStoneDelivery";
import { miuName } from "./miuMiu";
import { miuVariant, validateMiuMiuArchive, validateMiuMiuCatalog } from "./miuMiuDelivery";
import { pradaName } from "./prada";
import { pradaVariant, validatePradaArchive, validatePradaCatalog } from "./pradaDelivery";
import type { FootwearCategory, PilotProduct } from "./types";

export interface PremiumCatalog {
  slug: string;
  brand: string;
  root: string;
  collectedAt: string;
  total: number;
  endTotal: number;
  paginationExhausted: boolean;
  products: PilotProduct[];
  excluded: Array<{ url: string; reason: string }>;
  errors: string[];
}

// An adapter must be approved here before it can address any shard.
const shopifySources = new Map([
  ["agl", AGL_DELIVERY],
  ["labucq", LABUCQ_DELIVERY],
  ["essen-the-label", {
    brand: "ESSĒN", root: ESSEN_ROOT,
    cdn: "https://cdn.shopify.com/s/files/1/0881/8988/",
    sizes: /^(?:3[3-9]|4[0-5])(?:\.5)?$/,
  }],
]);
const primary: Record<FootwearCategory, PrimaryFootwearCategory> = {
  BOOT: "BOOT", ANKLE_BOOT: "BOOT", SNEAKER: "SNEAKER", SANDAL: "SANDAL", THONG: "SANDAL",
  WEDGE: "SANDAL", MULE: "MULE", LOAFER: "LOAFER", PUMP: "PUMP", SLINGBACK: "PUMP",
  BALLERINA: "BALLET_FLAT", MARY_JANE: "BALLET_FLAT", OTHER_FOOTWEAR: "UNCLASSIFIED",
};

function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Error("Premium delivery blocked: " + reason);
}

function unique(set: Set<string>, id: string, kind: string): void {
  const key = id.trim().toLowerCase();
  check(key && !set.has(key), "missing or duplicate " + kind + " " + id);
  set.add(key);
}

function modelName(p: PilotProduct): string {
  if (p.source === "chie-mihara") return p.sourceModelCode!;
  if (p.source === "chlo" || p.source === "charlotte-stone") return p.productName;
  if (p.source === "miu-miu") return miuName(p.productName, p.color);
  if (p.source === "prada") return pradaName(p.productName, p.color);
  if (p.source === "labucq") return labucqIdentity(labucqArticle(p)).style;
  return p.productName.split(" - ")[0]!.trim();
}

export function evaluatePremiumCatalog(catalog: PremiumCatalog): void {
  const { slug, brand, root, products, total, collectedAt } = catalog;
  check(Number.isFinite(Date.parse(collectedAt)) && new Date(collectedAt).toISOString() === collectedAt, "timestamp");
  // Only the mixed LABUCQ storefront permits exclusions. Every URL needs independent evidence.
  check(catalog.paginationExhausted === true && Array.isArray(catalog.errors) && catalog.errors.length === 0 &&
    Array.isArray(catalog.excluded) && (slug === "labucq" || catalog.excluded.length === 0) &&
    Array.isArray(products) && products.length > 0 && total === catalog.endTotal &&
    total === products.length + catalog.excluded.length, "incomplete collection");
  if (slug === "chie-mihara") return validateChieCatalog(catalog);
  if (slug === "chlo") return validateChloeCatalog(catalog);
  if (slug === "charlotte-stone") return validateCharlotteStoneCatalog(catalog);
  if (slug === "miu-miu") return validateMiuMiuCatalog(catalog);
  if (slug === "prada") return validatePradaCatalog(catalog);
  const source = shopifySources.get(slug);
  check(source && source.brand === brand && source.root === root, "unapproved source");
  if (slug === "agl") check("detailLabelsVerified" in catalog && catalog.detailLabelsVerified === true,
    "AGL requires verified product pages");
  const { origin, pathname } = new URL(root);
  const urls = new Set<string>(), colors = new Set<string>(), photos = new Set<string>(), skus = new Set<string>();
  for (const row of catalog.excluded) {
    validateLabucqExclusion(row);
    unique(urls, row.url, "excluded URL");
  }
  for (const p of products) {
    const { sourceModelCode: code, category, productUrl, color, images, sourceSizes } = p;
    check(p.source === slug && p.brand === brand && p.collectionPath === pathname &&
      p.sourceCategoryUrl === root && (!p.sourceCategoryPath || p.sourceCategoryPath === pathname) &&
      p.discoveredAt === collectedAt && p.sourceVerifiedAt === collectedAt, "source mismatch");
    check(productUrl.startsWith(origin + "/products/") && /^\/products\/[a-z0-9-]+$/.test(productUrl.slice(origin.length)), "product URL");
    unique(urls, productUrl, "product URL");
    if (slug === "agl") {
      validateAglProduct(p);
      unique(colors, aglArticle(p), "article");
    } else if (slug === "labucq") {
      validateLabucqProduct(p);
      unique(colors, labucqArticle(p), "article");
    } else {
      check(code && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(code) && code === modelName(p).toLowerCase().replace(/[^a-z0-9]+/g, "-") &&
        color?.trim() && p.productName.split(" - ")[1] === color, "model or color " + productUrl);
      unique(colors, code + "|" + color, "colorway");
      check(ESSEN_MODELS.get(code.replace(/^the-/, "").replaceAll("-", " ")) === category, "unexpected model or silhouette " + code);
    }
    const gate = evaluateFootwearProduct({
      title: p.productName, productType: p.sourceProductType, tags: p.sourceProductTags,
      handle: productUrl, collectionPath: pathname, fromVerifiedFootwearCollection: slug !== "labucq",
    });
    // A LABUCQ product_type may just be its model name. The exact reviewed article above supplies its silhouette.
    const accepted = gate.decision === "ACCEPT_FOOTWEAR" ||
      (slug === "labucq" && gate.decision === "EXCLUDE_UNCERTAIN_PRODUCT_TYPE");
    check(category && Object.hasOwn(primary, category) && accepted &&
      !/\b(mens?|kids?|children|boys?|girls?)\b/i.test([p.productName, p.sourceProductType, productUrl, ...(p.sourceProductTags ?? [])].join(" ")),
      "non-women's footwear " + productUrl);
    check(Array.isArray(images) && images.length >= 2 && p.imageUrl === images[0], "missing gallery " + productUrl);
    for (const image of images) {
      check(image.startsWith(source.cdn) && /^(?:files|products)\/[\w.+-]+\.(?:jpe?g|png|webp|avif)(?:\?v=\d+)?$/i.test(image.slice(source.cdn.length)) &&
        !/placeholder|swatch|no[-_]?image/i.test(image) && !looksLikeLowResolutionShopifyUrl(image), "gallery URL " + image);
      unique(photos, imageDedupeKey(image), "gallery photo");
    }
    check(Array.isArray(sourceSizes) && sourceSizes.length > 0, "size run " + productUrl);
    const sizes = new Set<string>();
    for (const row of sourceSizes) {
      check(typeof row.size === "string" && source.sizes.test(row.size) && typeof row.selectable === "boolean" &&
        (row.displaySize === null || typeof row.displaySize === "string"), "size row " + productUrl);
      unique(sizes, row.size, "size");
      if (row.sku !== null) unique(skus, row.sku, "size SKU");
    }
    check(Array.isArray(p.variants) && p.variants.length === sourceSizes.length &&
      p.variants.every((variant, i) => variant.sku === sourceSizes[i]!.sku && variant.color === color &&
        variant.title === p.productName + " " + sourceSizes[i]!.size &&
        (!variant.imageUrl || images.includes(variant.imageUrl)) && (variant.images ?? []).every(image => images.includes(image))),
      "variant ownership " + productUrl);
  }
  if (slug === "agl") modelFamilies(catalog); // Check each article and reconcile silhouettes before staging.
}

const hash = (text: string | Buffer) => createHash("sha256").update(text).digest("hex");

export function premiumDigest(catalog: PremiumCatalog): string {
  return hash(JSON.stringify(catalog));
}

function modelFamilies({ slug, brand, root, collectedAt, products }: PremiumCatalog): ModelFamily[] {
  const groups = new Map<string, PilotProduct[]>();
  for (const product of products) {
    const code = product.sourceModelCode!;
    if (!groups.has(code)) groups.set(code, []);
    groups.get(code)!.push(product);
  }
  return [...groups].map(([code, rows]) => {
    rows.sort((a, b) => a.productUrl.localeCompare(b.productUrl, "en"));
    const first = rows[0]!;
    const variants: ModelFamilyVariant[] = rows.map(p =>
      slug === "chie-mihara" ? chieVariant(p) :
      slug === "chlo" ? chloeVariant(p) :
      slug === "charlotte-stone" ? charlotteStoneVariant(p) :
      slug === "miu-miu" ? miuVariant(p) :
      slug === "prada" ? pradaVariant(p) : ({
      productId: p.productUrl, url: p.productUrl, title: p.productName, color: p.color,
      material: p.material, modelCode: code, images: p.images!, sourceSizes: p.sourceSizes,
      ...(slug === "agl" ? { styleCode: aglArticle(p) } : {}),
      ...(slug === "labucq" ? { styleCode: labucqArticle(p) } : {}),
    }));
    const category = slug === "chie-mihara" ? chieFamilyCategory(variants) :
      slug === "agl" ? aglFamilyCategory(code, modelName(first), variants) : first.category!;
    const images = variants.flatMap(v => v.images);
    const ref = { categoryId: first.sourceCategoryId || "shoes", categoryName: first.sourceCategoryName || "Women's Shoes",
      categoryPath: new URL(root).pathname, categoryUrl: root };
    return {
      modelFamilyId: slug + "--" + code, brand, canonicalName: modelName(first), category,
      primaryCategory: primary[category], hybridInfluences: [], representativeProductId: first.productUrl,
      representativeImage: images[0]!, representativeImages: images, allImages: images,
      variants, variantCount: variants.length, sourceProductIds: variants.map(v => v.productId),
      sourceCategoryRefs: [{ sourceId: slug, ...ref }], groupingConfidence: "HIGH", groupingReason: slug === "essen-the-label" ? "official-model-title" : "official-model-code",
      modelFamilyFirstSeenAt: collectedAt,
      sourceSightings: [{
        sourceId: slug, sourceLabel: brand, sourceKind: "BRAND_OFFICIAL",
        firstSeenAt: collectedAt, lastSeenAt: collectedAt, newness: createNotVerifiedNewness(), sourceCategories: [ref],
      }],
    };
  });
}

// The live run is complete, but discontinued finishes and sizes still belong to the archive.
// Retain their identity without attributing current stock to a size no longer listed.
function mergeArchive(catalog: PremiumCatalog, previous: ModelFamily[]): ModelFamily[] {
  if (catalog.slug === "prada") validatePradaArchive(previous);
  if (catalog.slug === "chlo") validateChloeArchive(previous);
  if (catalog.slug === "charlotte-stone") validateCharlotteStoneArchive(previous);
  if (catalog.slug === "miu-miu") validateMiuMiuArchive(previous);
  if (catalog.slug === "chie-mihara") validateChieArchive(previous);
  if (catalog.slug === "agl") validateAglArchive(previous);
  if (catalog.slug === "labucq") validateLabucqArchive(previous);
  const live = new Set(catalog.products.map(p => p.productUrl));
  const prior = new Map(previous.flatMap(f => f.variants.map(v => [v.url, v] as const)));
  const seen = new Set<string>(), colors = new Set<string>(), skus = new Set<string>(), photos = new Set<string>();
  const merged = retainModelFamilyArchive(modelFamilies(catalog), previous);
  function mergeVariant(f: ModelFamily, v: ModelFamilyVariant): ModelFamilyVariant {
    check(f.modelFamilyId === catalog.slug + "--" + v.modelCode && v.productId === v.url, "archive identity changed");
    unique(seen, v.url, "archived product");
    unique(colors, catalog.slug === "essen-the-label" ? v.modelCode + "|" + v.color : v.styleCode!, "archived colorway");
    if (catalog.slug === "charlotte-stone") {
      const old = prior.get(v.url);
      check(!old || (old.styleCode === v.styleCode && old.modelCode === v.modelCode && old.color === v.color), "Charlotte Stone article identity changed");
    }
    const sourceSizes = (v.sourceSizes ?? []).map(row => live.has(v.url) ? row : { ...row, selectable: null });
    for (const old of prior.get(v.url)?.sourceSizes ?? []) {
      const index = sourceSizes.findIndex(row => row.size === old.size);
      if (index < 0) sourceSizes.push({ ...old, selectable: null });
      else if (catalog.slug === "charlotte-stone") sourceSizes[index] = mergeCharlotteStoneSize(sourceSizes[index]!, old);
      else if (catalog.slug === "chlo" && old.sku) {
        const current = sourceSizes[index]!;
        check(current.sku === null || current.sku === old.sku, "conflicting previously verified Chloé size SKU");
        sourceSizes[index] = { ...current, sku: old.sku, selectable: null };
      }
    }
    for (const row of sourceSizes) if (row.sku) unique(skus, row.sku, "archived SKU");
    // Current images precede older CDN versions of the same asset.
    const gallery = new Map<string, string>();
    for (const image of v.images) {
      const key = imageDedupeKey(image);
      if (!gallery.has(key)) gallery.set(key, image);
    }
    for (const key of gallery.keys()) unique(photos, key, "archived photo");
    return { ...v, images: [...gallery.values()], sourceSizes };
  }
  const families = merged.map(f => {
    const family = withFamilyVariants(f, f.variants.map(v => mergeVariant(f, v)));
    if (catalog.slug === "chie-mihara") {
      const category = chieFamilyCategory(family.variants);
      return { ...family, category, primaryCategory: primary[category] };
    }
    if (catalog.slug === "agl") {
      const category = aglFamilyCategory(family.variants[0]!.modelCode!, family.canonicalName, family.variants);
      return { ...family, category, primaryCategory: primary[category] };
    }
    return family;
  });
  if (catalog.slug === "prada") validatePradaArchive(families);
  if (catalog.slug === "chlo") validateChloeArchive(families);
  if (catalog.slug === "charlotte-stone") validateCharlotteStoneArchive(families);
  if (catalog.slug === "miu-miu") validateMiuMiuArchive(families);
  if (catalog.slug === "chie-mihara") validateChieArchive(families);
  if (catalog.slug === "labucq") validateLabucqArchive(families);
  return sortModelFamiliesForPersistence(families);
}

async function replace(path: string, body: string): Promise<void> {
  const tmp = path + "." + randomUUID() + ".tmp";
  try {
    await writeFile(tmp, body, { flag: "wx" });
    await rename(tmp, path);
  } finally {
    await rm(tmp, { force: true });
  }
}

export async function applyPremiumDelivery(input: {
  root: string;
  catalog: PremiumCatalog;
  evidence: { gitHead: string; mainSha: string; collectedAt: string; catalogDigest: string };
  gitHead: string;
  mainSha: string;
  beforeWrite?: () => void;
  finalize?: (result: { familyCount: number; colorwayCount: number; verifiedNew: number }) => Promise<void>;
}): Promise<{ familyCount: number; colorwayCount: number; verifiedNew: number }> {
  const { root, evidence, gitHead, mainSha } = input;
  const catalog = structuredClone(input.catalog);
  evaluatePremiumCatalog(catalog);
  const { slug, brand, collectedAt } = catalog;
  check([gitHead, mainSha].every(sha => /^[a-f0-9]{40}$/.test(sha)) &&
    evidence.gitHead === gitHead && evidence.mainSha === mainSha && evidence.collectedAt === collectedAt &&
    evidence.catalogDigest === premiumDigest(catalog), "stale staging evidence");

  const dir = join(root, MODEL_FAMILY_DATASET_DIR_REPO);
  const file = "brands/" + slug + ".json";
  const shardPath = join(dir, file), manifestPath = join(dir, "manifest.json");
  const original = await readFile(manifestPath, "utf8");
  const manifest = JSON.parse(original) as ModelFamilyDatasetManifest;
  const { shards } = manifest;
  check(manifest.schema === MODEL_FAMILY_SHARD_SCHEMA && manifest.version === 1 && manifest.shardCount === shards.length &&
    manifest.totalFamilies === shards.reduce((sum, s) => sum + s.familyCount, 0) &&
    new Set(shards.map(s => s.file)).size === shards.length && shards.every(s => s.file !== "manifest.json" &&
      isTrackedModelFamilyDatasetPath(MODEL_FAMILY_DATASET_DIR_REPO + "/" + s.file)), "invalid manifest");
  const existing = shards.find(s => s.file === file);
  const readShard = () => readFile(shardPath, "utf8").catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT") return null;
    throw e;
  });
  const old = await readShard();
  const previous: ModelFamily[] = old === null ? [] : JSON.parse(old);
  check((existing ? old !== null && existing.bytes === Buffer.byteLength(old) && existing.familyCount === previous.length : old === null) &&
    previous.every(f => f.brand === brand && f.modelFamilyId.startsWith(slug + "--") &&
      f.sourceSightings?.every(s => s.sourceId === slug && Date.parse(s.lastSeenAt) <= Date.parse(collectedAt))), "archive mismatch or older collection");

  const families = mergeArchive(catalog, previous);
  const verifiedNew = families.filter(f => f.sourceSightings?.some(s => isVerifiedNew(s.newness))).length;
  check(verifiedNew === 0, "unverified newness");
  const body = JSON.stringify(families);
  const entry = { file, familyCount: families.length, bytes: Buffer.byteLength(body) };
  check(entry.bytes <= MODEL_FAMILY_SHARD_MAX_BYTES, "oversized shard");
  const others = shards.filter(s => s.file !== file);
  const hashes = new Map<string, string>();
  for (const shard of others) hashes.set(shard.file, hash(await readFile(join(dir, shard.file))));
  const next = [...others];
  const index = next.findIndex(s => s.file.startsWith("brands/") && s.file.localeCompare(file, "en") > 0);
  next.splice(index < 0 ? next.length : index, 0, entry);
  const generatedAt = Date.parse(manifest.generatedAt) > Date.parse(collectedAt) ? manifest.generatedAt : collectedAt;
  const updated = { ...manifest, generatedAt, shards: next, shardCount: next.length,
    totalFamilies: next.reduce((sum, s) => sum + s.familyCount, 0) };
  const text = JSON.stringify(updated, null, 2) + (original.endsWith("\n") ? "\n" : "");
  check(await readShard() === old && await readFile(manifestPath, "utf8") === original, "concurrent delivery");
  input.beforeWrite?.();
  const result = { familyCount: families.length, colorwayCount: families.reduce((sum, f) => sum + f.variantCount, 0), verifiedNew };
  await mkdir(dirname(shardPath), { recursive: true });
  await replace(shardPath, body);
  let published = false;
  try {
    check(await readFile(manifestPath, "utf8") === original, "manifest changed during delivery");
    await replace(manifestPath, text);
    published = true;
    for (const [name, digest] of hashes) {
      check(hash(await readFile(join(dir, name))) === digest, "other shard changed " + name);
    }
    await input.finalize?.(result);
  } catch (error) {
    if (await readShard() === body) {
      if (old === null) await rm(shardPath, { force: true });
      else await replace(shardPath, old);
    }
    if (published && await readFile(manifestPath, "utf8") === text) await replace(manifestPath, original);
    throw error;
  }
  return result;
}
