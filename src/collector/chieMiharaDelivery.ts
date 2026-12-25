import type { ModelFamily, ModelFamilyVariant } from "../modelFamily/types";
import { collectChieMihara, chieCategory, type ChieProduct } from "./chieMihara";
import { CHIE_ROOT, CHIE_ORIGIN } from "./chieMiharaListing";
import { evaluateFootwearProduct } from "./footwearGate";
import type { PremiumCatalog } from "./premiumDelivery";
import type { FootwearCategory, PilotProduct } from "./types";

const path = new URL(CHIE_ROOT).pathname;
function check(value: unknown, message: string): asserts value {
  if (!value) throw new Error("Chie Mihara delivery blocked: " + message);
}
function identities() {
  return { ids: new Set<string>(), references: new Set<string>(), photos: new Set<string>() };
}

export async function collectChieCatalog(): Promise<PremiumCatalog> {
  const result = await collectChieMihara();
  const total = result.sourceReportedProductCount;
  const collectedAt = result.products[0]?.sourceVerifiedAt;
  check(!result.errors.length && result.paginationExhausted && collectedAt && total &&
    total === result.closingTotal && total === result.products.length && total === result.discoveredLinks.size,
    result.errors.join(", ") || "incomplete listing");
  return {
    slug:"chie-mihara", brand:"CHIE MIHARA", root:CHIE_ROOT, collectedAt,
    total, endTotal:result.closingTotal, paginationExhausted:true, products:result.products, excluded:[], errors:[],
  };
}

export function chieVariant(p: PilotProduct): ModelFamilyVariant {
  const detail = p as ChieProduct;
  check(typeof detail.officialReference === "string" && typeof detail.colorId === "string" &&
    /^\d+$/.test(detail.colorId), "missing article or colour ID");
  return {
    productId: p.productUrl, url:p.productUrl, title:p.productName, color:p.color, material:p.material,
    modelCode:p.sourceModelCode, styleCode:detail.officialReference, images:p.images ?? [], sourceSizes:p.sourceSizes,
  };
}

function sourceIdentity(url: string) {
  const u = new URL(url);
  const parts = u.pathname.match(/^\/en\/([^/]+)\/(\d+)-(\d+)-([\w-]+)\.html$/);
  check(parts && u.origin === CHIE_ORIGIN && u.href === url && !u.search && !u.hash &&
    !u.username && !u.password && url.startsWith(CHIE_ORIGIN + "/en/"), "product URL " + url);
  const category = chieCategory(parts[1]);
  check(category, "unrecognised product path " + parts[1]);
  return { id: parts[2], handle: parts[4], key: decodeURIComponent(parts[1]), category };
}

function validate(v: ModelFamilyVariant, seen: ReturnType<typeof identities>) {
  const {id,handle,category,key} = sourceIdentity(v.url);
  const code = v.modelCode, article = v.styleCode;
  check(v.productId === v.url && !seen.ids.has(id) && code && article && !seen.references.has(article) &&
    v.title.trim() && v.color?.trim() && !v.sku, "missing or duplicate product " + id);
  check((/^([A-Za-z0-9][A-Za-z0-9.-]*(?:#(?:\d{2})?)?)_\d+$/.exec(article)?.[1] === code) ||
    (/^[A-Z0-9][A-Z0-9-]*$/.test(code) && code === v.title && handle === code.toLowerCase() &&
      article === code + " " + v.color.toUpperCase()), "article identity " + id);
  seen.ids.add(id);
  seen.references.add(article);
  const gate = evaluateFootwearProduct({
    title: v.title, productType: key, handle:v.url, collectionPath:path, fromVerifiedFootwearCollection:true,
  });
  check(gate.decision === "ACCEPT_FOOTWEAR" &&
    !/\b(?:mens?|kids?|boys?|girls?|children|bags?|wallets?|accessories)\b/i.test(v.title + " " + handle),
    "out of scope " + v.url);
  check(v.images.length >= 2, "missing gallery " + id);
  for (const url of v.images) {
    const photo = url.match(/^https:\/\/www\.chiemihara\.com\/(\d+)-large_default\/([\w-]+)\.jpg$/);
    check(photo && photo[2] === handle && !seen.photos.has(photo[1]), "gallery ownership " + id);
    seen.photos.add(photo[1]);
  }
  check(v.sourceSizes?.length && v.sizes === undefined && v.soldOut === undefined, "missing size evidence " + id);
  const sizes = new Set<string>();
  for (const row of v.sourceSizes) {
    check(/^(?:3[3-9]|4[0-4])(?:\.5)?$/.test(row.size) && !sizes.has(row.size) &&
      row.displaySize?.replace(/\s*½$/, ".5").replace(",", ".") === row.size && row.sku === null &&
      (row.selectable === null || typeof row.selectable === "boolean"), "invalid shoe size " + id);
    sizes.add(row.size);
  }
  return {category,key};
}

export function chieFamilyCategory(variants: ModelFamilyVariant[]): FootwearCategory {
  const known = new Set(variants.map(v => sourceIdentity(v.url).category).filter(k => k !== "OTHER_FOOTWEAR"));
  check(known.size <= 1, "conflicting official shoe categories " + variants[0]?.modelCode);
  return [...known][0] ?? "OTHER_FOOTWEAR";
}

export function validateChieCatalog(c: PremiumCatalog) {
  check(c.slug === "chie-mihara" && c.brand === "CHIE MIHARA" && c.root === CHIE_ROOT &&
    c.total <= 1200 && !c.excluded.length, "wrong storefront");
  const seen = identities();
  for (const p of c.products) {
    const v = chieVariant(p);
    const {category,key} = validate(v,seen);
    check(p.source === c.slug && p.brand === c.brand && p.collectionPath === path &&
      p.sourceCategoryUrl === c.root && p.collectionLabel === "Footwear" && p.category === category &&
      p.sourceCategoryId && decodeURIComponent(p.sourceCategoryId) === key &&
      p.sourceVerifiedAt === c.collectedAt && p.discoveredAt === c.collectedAt &&
      p.hasNewBadge === false && p.isNewArrivalsCollection === false, "source mismatch " + v.url);
    check(p.imageUrl === v.images[0] && p.sourceSizes!.every(r => typeof r.selectable === "boolean") &&
      p.variants.length === v.sourceSizes!.length && p.variants.every((option,i) =>
        option.sku === null && option.color === p.color && option.title === p.productName + " " + p.sourceSizes![i]!.displaySize &&
        option.imageUrl === p.imageUrl && (option.images ?? []).every(img => v.images.includes(img))),
      "variant mismatch " + v.url);
  }
}

export function validateChieArchive(families: ModelFamily[]) {
  const seen = identities(), ids = new Set<string>();
  for (const f of families) {
    check(f.brand === "CHIE MIHARA" && !ids.has(f.modelFamilyId) && f.variantCount > 0 &&
      f.variantCount === f.variants.length && f.category === chieFamilyCategory(f.variants),
      "archive family " + f.modelFamilyId);
    ids.add(f.modelFamilyId);
    for (const v of f.variants) {
      validate(v,seen);
      check(f.modelFamilyId === "chie-mihara--" + v.modelCode, "archive model changed");
    }
  }
}
