/** Miu Miu publishes an article SKU and an EU size list. Neither is a per-size inventory feed. */
import { imageDedupeKey } from "../images/resolveImageQuality";
import type { ModelFamily, ModelFamilyVariant } from "../modelFamily/types";
import { evaluateFootwearProduct } from "./footwearGate";
import {
  MIU_ROOT, MIU_SIZE, miuNonNumericSize, miuShoeCategory, miuCategoryOf, miuGallery, miuIdentity, miuName,
} from "./miuMiu";
import type { PremiumCatalog } from "./premiumDelivery";
import type { FootwearCategory, PilotProduct } from "./types";

const path = new URL(MIU_ROOT).pathname;
const normalized = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();

function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Error("MIU MIU delivery blocked: " + reason);
}

function identities() {
  return { articles: new Set<string>(), photos: new Set<string>(), models: new Map<string, string>() };
}

export function miuVariant(p: PilotProduct): ModelFamilyVariant {
  check("sourceArticleCode" in p && typeof p.sourceArticleCode === "string", "missing article SKU");
  return {
    productId: p.productUrl, url: p.productUrl, title: p.productName, color: p.color, material: p.material,
    sku: p.sourceArticleCode, styleCode: p.sourceArticleCode, modelCode: p.sourceModelCode,
    images: p.images ?? [], sourceSizes: p.sourceSizes,
  };
}

function validateVariant(v: ModelFamilyVariant, category: FootwearCategory | null, seen: ReturnType<typeof identities>) {
  const { article, model, handle } = miuIdentity(v.url);
  check(v.productId === v.url && v.sku === article && v.styleCode === article && v.modelCode === model &&
    !seen.articles.has(article), "duplicate or conflicting product SKU " + article);
  seen.articles.add(article);
  const name = miuName(v.title, v.color);
  const key = handle + "|" + normalized(name);
  check((!seen.models.has(model) || seen.models.get(model) === key) && category === miuCategoryOf(handle),
    "conflicting silhouette or name " + model);
  seen.models.set(model, key);
  for (const image of miuGallery(article, v.images)) {
    const photo = imageDedupeKey(image);
    check(!seen.photos.has(photo), "duplicate gallery photo " + article);
    seen.photos.add(photo);
  }
  // A size belongs to this specific article. The same EU size on another colour is distinct.
  const sizes = new Set<string>();
  check(v.sourceSizes?.length && v.sizes === undefined && v.soldOut === undefined, "unknown stock or missing sizes");
  const labels = v.sourceSizes.map(row => row.displaySize);
  for (const [i, row] of v.sourceSizes.entries()) {
    check(typeof row.size === "string" &&
      (MIU_SIZE.test(row.size) || miuNonNumericSize(article, labels, i)) && row.displaySize === row.size.replace(".", ",") &&
      row.size.includes("/") === v.sourceSizes[0]!.size.includes("/") &&
      row.sku === null && row.selectable === null && !sizes.has(row.size), "unverified size or inventory " + article);
    sizes.add(row.size);
  }
  return { model, name };
}

export function validateMiuMiuCatalog(catalog: PremiumCatalog): void {
  check(catalog.brand === "MIU MIU" && catalog.slug === "miu-miu" && catalog.root === MIU_ROOT && !catalog.excluded.length,
    "unapproved official collection");
  const seen = identities();
  for (const p of catalog.products) {
    check(p.source === "miu-miu" && p.brand === "MIU MIU" && p.sourceCategoryUrl === MIU_ROOT &&
      p.collectionPath === path && p.sourceCategoryPath === path && p.sourceCategoryId === "10207US" &&
      p.sourceCategoryName === "Shoes" && p.collectionLabel === "Shoes" && miuShoeCategory(p.sourceProductType) &&
      !p.hasNewBadge && !p.isNewArrivalsCollection && p.sourceVerifiedAt === catalog.collectedAt && p.discoveredAt === catalog.collectedAt, "scope or verification timestamp");
    const gate = evaluateFootwearProduct({
      title: p.productName, productType: p.sourceProductType, tags: p.sourceProductTags,
      handle: p.productUrl, collectionPath: path, fromVerifiedFootwearCollection: true,
    });
    check(gate.decision === "ACCEPT_FOOTWEAR" && !/\b(mens?|kids?|children|boys?|girls?)\b/i.test(
      [p.productName, p.productUrl, p.sourceProductType, ...(p.sourceProductTags ?? [])].join(" ")), "non-women's footwear");
    const variant = miuVariant(p);
    validateVariant(variant, p.category, seen);
    check(p.imageUrl === variant.images[0] && Array.isArray(p.variants) && p.variants.length === p.sourceSizes!.length &&
      p.variants.every((v, i) => v.sku === null && v.color === p.color && v.title === p.productName + " " + p.sourceSizes![i]!.size &&
        v.imageUrl === p.imageUrl && (v.images ?? []).every(image => variant.images.includes(image))), "size or gallery mismatch");
  }
}

export function validateMiuMiuArchive(families: ModelFamily[]): void {
  const seen = identities(), ids = new Set<string>();
  for (const f of families) {
    check(f.brand === "MIU MIU" && !ids.has(f.modelFamilyId) && f.variantCount > 0 && f.variantCount === f.variants.length,
      "duplicate or incomplete archive model");
    ids.add(f.modelFamilyId);
    for (const v of f.variants) {
      const { model, name } = validateVariant(v, f.category, seen);
      check(f.modelFamilyId === "miu-miu--" + model && normalized(f.canonicalName) === normalized(name), "archive identity");
    }
  }
}
