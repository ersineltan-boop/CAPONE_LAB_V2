/** Chloé US collection: article, master, explicit size SKU and own still gallery. */
import { imageDedupeKey } from "../images/resolveImageQuality";
import type { ModelFamily, ModelFamilyVariant } from "../modelFamily/types";
import { evaluateFootwearProduct } from "./footwearGate";
import {
  CHLOE_ROOT, chloeGallery, chloeIdentity,
} from "./chloe";
import type { PremiumCatalog } from "./premiumDelivery";
import type { FootwearCategory, PilotProduct } from "./types";

const path = new URL(CHLOE_ROOT).pathname;
const normalized = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();

function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Error("CHLOÉ delivery blocked: " + reason);
}

function identities() {
  return { articles: new Set<string>(), photos: new Set<string>(), sizeSkus: new Set<string>(), colors: new Set<string>(), models: new Map<string, string>() };
}

export function chloeVariant(p: PilotProduct): ModelFamilyVariant {
  check("sourceArticleCode" in p && typeof p.sourceArticleCode === "string", "missing article SKU");
  return {
    productId: p.productUrl, url: p.productUrl, title: p.productName, color: p.color, material: p.material,
    sku: p.sourceArticleCode, styleCode: p.sourceArticleCode, modelCode: p.sourceModelCode,
    images: p.images ?? [], sourceSizes: p.sourceSizes,
  };
}

const categories: Record<string, FootwearCategory> = {
  ballerinas: "BALLERINA", pumps: "PUMP", sneakers: "SNEAKER", sandals: "SANDAL", "flat-sandals": "SANDAL",
  mules: "MULE", "ankle-boots": "ANKLE_BOOT", boots: "BOOT", "over-the-knee-boots": "BOOT",
  flats: "OTHER_FOOTWEAR", slides: "OTHER_FOOTWEAR", clogs: "OTHER_FOOTWEAR",
};

function validateVariant(v: ModelFamilyVariant, category: FootwearCategory | null, seen: ReturnType<typeof identities>) {
  const { article, category: handle, url } = chloeIdentity(v.url);
  const model = v.modelCode!;
  check(url === v.url && typeof model === "string" && /^[A-Z0-9]+$/.test(model) &&
    article.startsWith(model) && article.length === model.length + 3, "invalid master model " + article);
  check(v.productId === v.url && v.sku === article && v.styleCode === article && v.modelCode === model &&
    !seen.articles.has(article), "duplicate or conflicting product SKU " + article);
  seen.articles.add(article);
  const name = v.title;
  check(typeof name === "string" && name.trim() === name && name.length > 0 &&
    typeof v.color === "string" && v.color.trim() === v.color && v.color.length > 0 &&
    !/^(?:unknown|undefined|null|n\/a)$/i.test(v.color) &&
    !/\b(?:mens?|boys?|girls?|kids?|children|bags?|socks|wallets?|belts?|shoe-care)\b/i.test(name), "missing or non-footwear name or colour");
  const colorKey = model + "|" + normalized(v.color);
  check(!seen.colors.has(colorKey), "conflicting model colour " + colorKey);
  seen.colors.add(colorKey);
  const key = category + "|" + normalized(name);
  check((!seen.models.has(model) || seen.models.get(model) === key) && category === categories[handle],
    "conflicting silhouette or name " + model);
  seen.models.set(model, key);
  for (const image of chloeGallery(article, v.images, "")) {
    const photo = imageDedupeKey(image);
    check(!seen.photos.has(photo), "duplicate gallery photo " + article);
    seen.photos.add(photo);
  }
  // A size belongs to this specific article. The same EU size on another colour is distinct.
  const sizes = new Set<string>();
  check(v.sourceSizes?.length && v.sizes === undefined && v.soldOut === undefined, "unknown stock or missing sizes");
  for (const row of v.sourceSizes) {
    check(typeof row.size === "string" && /^(?:3[0-9]|4[0-9])(?:\.5)?$/.test(row.size) &&
      row.displaySize === row.size && row.selectable === null && !sizes.has(row.size), "unverified size or inventory " + article);
    if (row.sku !== null) {
      check(typeof row.sku === "string" && row.sku.startsWith(article) &&
        new RegExp("^" + row.size.replace(".", "") + "[A-Z]?$").test(row.sku.slice(article.length)) &&
        !seen.sizeSkus.has(row.sku), "unverified or duplicate size SKU " + article);
      seen.sizeSkus.add(row.sku);
    }
    sizes.add(row.size);
  }
  return { model, name };
}

export function validateChloeCatalog(catalog: PremiumCatalog): void {
  check(catalog.brand === "CHLOÉ" && catalog.slug === "chlo" && catalog.root === CHLOE_ROOT && !catalog.excluded.length,
    "unapproved official collection");
  const seen = identities();
  for (const p of catalog.products) {
    check(p.source === "chlo" && p.brand === "CHLOÉ" && p.sourceCategoryUrl === CHLOE_ROOT &&
      p.collectionPath === path && p.sourceCategoryPath === path && p.sourceCategoryId === "shoes" &&
      p.sourceCategoryName === "Shoes" && p.collectionLabel === "Shoes" && p.sourceProductType === "Shoes > " + chloeIdentity(p.productUrl).category &&
      !p.hasNewBadge && !p.isNewArrivalsCollection && p.sourceVerifiedAt === catalog.collectedAt && p.discoveredAt === catalog.collectedAt, "scope or verification timestamp");
    const gate = evaluateFootwearProduct({
      title: p.productName, productType: p.sourceProductType, tags: p.sourceProductTags,
      handle: p.productUrl, collectionPath: path, fromVerifiedFootwearCollection: true,
    });
    check(gate.decision === "ACCEPT_FOOTWEAR" && !/\b(mens?|kids?|children|boys?|girls?)\b/i.test(
      [p.productName, p.productUrl, p.sourceProductType, ...(p.sourceProductTags ?? [])].join(" ")), "non-women's footwear");
    const variant = chloeVariant(p);
    validateVariant(variant, p.category, seen);
    check(p.imageUrl === variant.images[0] && Array.isArray(p.variants) && p.variants.length === p.sourceSizes!.length &&
      p.variants.every((v, i) => v.sku === p.sourceSizes![i]!.sku && v.color === p.color && v.title === p.productName + " " + p.sourceSizes![i]!.size &&
        v.imageUrl === p.imageUrl && (v.images ?? []).every(image => variant.images.includes(image))), "size or gallery mismatch");
  }
}

export function validateChloeArchive(families: ModelFamily[]): void {
  const seen = identities(), ids = new Set<string>();
  for (const f of families) {
    check(f.brand === "CHLOÉ" && !ids.has(f.modelFamilyId) && f.variantCount > 0 && f.variantCount === f.variants.length,
      "duplicate or incomplete archive model");
    ids.add(f.modelFamilyId);
    for (const v of f.variants) {
      const { model, name } = validateVariant(v, f.category, seen);
      check(f.modelFamilyId === "chlo--" + model && normalized(f.canonicalName) === normalized(name), "archive identity");
    }
  }
}
