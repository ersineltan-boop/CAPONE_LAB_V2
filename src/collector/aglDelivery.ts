import { imageDedupeKey } from "../images/resolveImageQuality";
import type { ModelFamily, ModelFamilyVariant } from "../modelFamily/types";
import { aglCategoryOf, AGL_ROOT } from "./agl";
import type { FootwearCategory, PilotProduct } from "./types";

export const AGL_DELIVERY = {
  brand: "AGL", root: AGL_ROOT, cdn: "https://cdn.shopify.com/s/files/1/1009/9140/2371/",
  sizes: /^(?:3[3-9]|4[0-4])(?:\.5)?$/,
};

function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Error("AGL delivery blocked: " + reason);
}

// Only these two abbreviated filenames have a Shopify product_id match on record.
// Never let an arbitrary file bearing a nine-character model prefix cross finishes.
const abbreviated = new Map([
  ["D173501PGMOSS.0000_03.JPG", "D173501PGMOSSS0000"],
  ["D925503PGKV240G14_06.JPG", "D925503PGKV240G141"],
]);

const normalize = (text: string) => text.normalize("NFD").replace(/[\p{M}'’]/gu, "").trim().replace(/\s+/g, " ").toLowerCase();

export function aglArticle(p: PilotProduct): string {
  check("sourceArticleCode" in p && typeof p.sourceArticleCode === "string", "missing article");
  return p.sourceArticleCode;
}

export function validateAglProduct(p: PilotProduct): void {
  check(p.sourceProductTags?.includes("EU") && p.sourceCategoryPath === "/collections/shoes" &&
    p.category === aglCategoryOf({ handle: p.productUrl.split("/").pop()!, title: p.productName,
      product_type: p.sourceProductType ?? "", tags: p.sourceProductTags }), "market or silhouette");
}

// Replay the identity, size and image checks for both new and archived rows.
export function aglFamilyCategory(code: string, name: string, variants: ModelFamilyVariant[]): FootwearCategory {
  const categories = new Set<FootwearCategory>();
  check(variants.length && normalize(name), "missing model");
  for (const v of variants) {
    const { styleCode: article, color, sourceSizes, images } = v;
    check(article && /^D\d{6}[A-Z]{2}[A-Z0-9]{9}$/.test(article) && code === article.slice(0, 9) &&
      v.modelCode === code && v.url === v.productId && /^https:\/\/www\.agl\.com\/products\/[a-z0-9-]+$/.test(v.url) &&
      v.url.endsWith("-" + article.toLowerCase()), "article or model mismatch");
    check(color && /^[\p{L}][\p{L} '’&.\/-]{0,74}$/u.test(color) && color === color.trim() &&
      !/^(?:select|choose|unknown|undefined|null|not available|sold out|n\/a)\b/i.test(color) &&
      v.title.endsWith(" - " + color) && normalize(v.title.slice(0, -(3 + color.length))) === normalize(name),
      "unverified name or colour " + article);
    categories.add(aglCategoryOf({ handle: v.url.split("/").pop()!, title: v.title, product_type: "", tags: [] }));
    check(sourceSizes?.length && new Set(sourceSizes.map(s => s.size)).size === sourceSizes.length &&
      sourceSizes.every(s => AGL_DELIVERY.sizes.test(s.size) && s.displaySize === s.size &&
        (s.selectable === null || typeof s.selectable === "boolean") && s.sku === article + "-" + s.size.replace(".5", "M")),
      "size SKU mismatch " + article);
    check(images.length >= 2 && new Set(images.map(imageDedupeKey)).size === images.length, "incomplete gallery " + article);
    for (const image of images) {
      const file = image.slice(AGL_DELIVERY.cdn.length).match(/^files\/([\w.-]+\.jpg)(?:\?v=\d+)?$/i)?.[1]?.toUpperCase();
      check(image.startsWith(AGL_DELIVERY.cdn) && file && (file.startsWith(article) || abbreviated.get(file) === article),
        "gallery owner mismatch " + article);
    }
  }
  if (categories.size === 1) return [...categories][0]!;
  if (categories.size === 2 && categories.has("ANKLE_BOOT") && categories.has("BOOT")) return "ANKLE_BOOT";
  if (categories.size === 2 && categories.has("SNEAKER") && categories.has("OTHER_FOOTWEAR")) return "SNEAKER";
  throw new Error("AGL delivery blocked: conflicting silhouettes " + code);
}

export function validateAglArchive(families: ModelFamily[]): void {
  const articles = new Set<string>(), photos = new Set<string>(), ids = new Set<string>();
  for (const family of families) {
    const code = family.variants[0]?.modelCode;
    check(code && family.modelFamilyId === "agl--" + code && !ids.has(code) &&
      family.category === aglFamilyCategory(code, family.canonicalName, family.variants), "archive model mismatch");
    ids.add(code);
    for (const v of family.variants) {
      check(v.styleCode && !articles.has(v.styleCode), "duplicate archived article");
      articles.add(v.styleCode);
      for (const url of v.images) {
        const key = imageDedupeKey(url);
        check(!photos.has(key), "shared archived gallery");
        photos.add(key);
      }
    }
  }
}
