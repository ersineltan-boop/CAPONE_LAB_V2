import { imageDedupeKey, looksLikeLowResolutionShopifyUrl } from "../images/resolveImageQuality";
import type { ModelFamily, ModelFamilyVariant } from "../modelFamily/types";
import { LABUCQ_ROOT, labucqExclusion, labucqIdentity } from "./labucq";
import type { PilotProduct } from "./types";

export const LABUCQ_DELIVERY = {
  brand: "LABUCQ", root: LABUCQ_ROOT, cdn: "https://cdn.shopify.com/s/files/1/0042/6596/7734/",
  sizes: /^(?:3[5-9]|4[0-3])$/,
};
const productRoot = "https://labucq.com/products/";

function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Error("LABUCQ delivery blocked: " + reason);
}

// Storefront handles retained after the merchant renamed an accessory.
const legacy = new Map([
  ["Everyday Belt Black", "blair-belt-black"], ["Everyday Belt Ivory", "blair-belt-ivory"],
  ["Slim Eyelet Belt Black", "bluff-eyelet-belt-black"], ["Slim Belt Black Solid", "slim-belt-black"],
  ["Wide Belt Black", "pierre-belt-black"], ["Labucq Gift Card", "labucq-gift-card-1"], ["Leather Insole", "insole-1"],
]);

export function validateLabucqExclusion(row: { url: string; reason: string }): void {
  check("title" in row && typeof row.title === "string" && "productType" in row && typeof row.productType === "string",
    "missing exclusion evidence");
  const handle = legacy.get(row.title) ?? row.title.toLowerCase().replaceAll(" ", "-");
  const reason = labucqExclusion({ title: row.title, product_type: row.productType, handle });
  check(reason && reason === row.reason && /^[a-z0-9-]+$/.test(handle) && row.url === productRoot + handle,
    "unverified exclusion " + row.url);
}

export function labucqArticle(p: PilotProduct): string {
  check("sourceArticleCode" in p && typeof p.sourceArticleCode === "string", "missing article");
  return p.sourceArticleCode;
}

function validateArticle(v: Pick<ModelFamilyVariant, "styleCode" | "modelCode" | "url" | "title" | "color" | "sourceSizes" | "images">) {
  const { styleCode: article, sourceSizes, images } = v;
  check(article, "missing article");
  const identity = labucqIdentity(article);
  check(v.modelCode === article.slice(0, -2) && v.title === identity.title && v.color === identity.color &&
    v.url === productRoot + identity.handle, "model, finish or URL mismatch " + article);
  check(sourceSizes?.length === 9 && new Set(sourceSizes.map(s => s.size)).size === 9 &&
    sourceSizes.every(s => typeof s.size === "string" && LABUCQ_DELIVERY.sizes.test(s.size) &&
      s.displaySize === s.size && s.sku === article + "-" + s.size && (s.selectable === null || typeof s.selectable === "boolean")),
    "incomplete or conflicting sizes " + article);
  const stem = (identity.type === "FBC" ? identity.style : identity.type).split(" ")[0]!.toLowerCase();
  const prefix = LABUCQ_DELIVERY.cdn + "files/";
  check(images.length >= 2 && new Set(images.map(imageDedupeKey)).size === images.length, "incomplete gallery " + article);
  for (const image of images) {
    const name = image.slice(prefix.length).toLowerCase();
    check(image.startsWith(prefix) && /^[\w.+-]+\.(?:jpe?g|png)(?:\?v=\d+)?$/.test(name) && name.startsWith(stem) &&
      !/placeholder|swatch|no[-_]?image/.test(name) && !looksLikeLowResolutionShopifyUrl(image), "invalid gallery " + article);
  }
  return identity;
}

export function validateLabucqProduct(p: PilotProduct): void {
  const identity = validateArticle({ styleCode: labucqArticle(p), modelCode: p.sourceModelCode, url: p.productUrl,
    title: p.productName, color: p.color, images: p.images ?? [], sourceSizes: p.sourceSizes });
  check(p.category === identity.category && p.sourceProductType === identity.type &&
    p.sourceCategoryPath === "/collections/shop-all-1" && p.sourceCategoryId === "shop-all-1" &&
    p.sourceCategoryName === "Shop All" && Array.isArray(p.sourceProductTags) &&
    !/\b(?:mens?|boys?|kids?|girls?|children|accessories|bags?|socks?|belts?)\b/i.test(p.sourceProductTags.join(" ")),
    "unverified footwear or category");
}

export function validateLabucqArchive(families: ModelFamily[]): void {
  const ids = new Set<string>(), articles = new Set<string>(), photos = new Set<string>();
  for (const f of families) {
    check(f.variantCount > 0 && f.variantCount === f.variants.length && !ids.has(f.modelFamilyId), "invalid archived family");
    ids.add(f.modelFamilyId);
    for (const v of f.variants) {
      const identity = validateArticle(v);
      check(v.styleCode && !articles.has(v.styleCode) && v.url === v.productId && f.modelFamilyId === "labucq--" + v.modelCode &&
        f.canonicalName === identity.style && f.category === identity.category, "archived identity mismatch");
      articles.add(v.styleCode);
      for (const image of v.images) {
        const key = imageDedupeKey(image);
        check(!photos.has(key), "shared archived photo");
        photos.add(key);
      }
    }
  }
}
