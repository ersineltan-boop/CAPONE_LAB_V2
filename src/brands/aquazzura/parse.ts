import type { FootwearCategory } from "../../collector/types";
import {
  AQUAZZURA_NEW_ARRIVALS_SHOES_CATEGORY_ID,
  AQUAZZURA_SCOPE,
  AQUAZZURA_SHOE_CATEGORIES,
  aquazzuraImageUrl,
  aquazzuraProductUrl,
  departmentForCategoryIds,
  shoeSilhouetteIds,
} from "./scope";
import type { AquazzuraColorway, AquazzuraExclusion, AquazzuraExclusionReason, AquazzuraSize } from "./types";

export interface AquazzuraListingPage {
  totalCount: number | null;
  items: unknown[];
}

const FOOTWEAR_NAME =
  /\b(pumps?|sandals?|mules?|boots?|booties|flats?|loafers?|mocassins?|moccasins?|ballets?|ballerinas?|slings?|wedges?|platforms?|plateaus?|slides?|espadrilles?|sneakers?|venetians?|heels?|mary\s*janes?)\b/i;
const NON_FOOTWEAR_NAME =
  /\b(bags?|clutch(?:es)?|pouches?|totes?|wallets?|rings?|earrings?|necklaces?|bracelets?|sunglasses|placemats?|glassware|dinnerware|charms?|hats?)\b/i;
const MENS_NAME = /\b(men's|mens|homme)\b/i;
const KIDS_NAME = /\b(kids?|children|toddler|baby)\b/i;
const WOMENS_NAME = /\b(women|women's|womens|ladies|lady)\b/i;

export function parseAquazzuraListing(text: string): AquazzuraListingPage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = parsed as { items?: unknown; total_count?: unknown };
  if (!Array.isArray(record.items)) return null;
  const total = record.total_count;
  const totalCount = typeof total === "number" && Number.isInteger(total) && total >= 0 ? total : null;
  return { totalCount, items: record.items };
}

export function mapAquazzuraListingItem(raw: unknown):
  | { kind: "accepted"; colorway: AquazzuraColorway }
  | { kind: "excluded"; exclusion: AquazzuraExclusion } {
  const record = asRecord(raw);
  if (!record) {
    return excluded(null, "missing-identity", "Listing item is not an object");
  }
  const id = integerId(record.id);
  const sku = asString(record.sku);
  const name = asString(record.name);
  const urlKey = asString(record.url_key);
  const modelCode = asString(record.master_sku);
  const colorwayCode = asString(record.model_color_sku) ?? sku;
  const categoryIds = stringList(record.category_ids);
  const productUrl = urlKey ? aquazzuraProductUrl(urlKey) : null;
  const base = { productId: id === null ? "unknown" : String(id), sku, productName: name, productUrl };

  if (
    id === null ||
    !sku ||
    !name ||
    !urlKey ||
    !modelCode ||
    !colorwayCode ||
    !productUrl ||
    !urlKey.toLowerCase().includes(sku.toLowerCase())
  ) {
    return excluded(base, "missing-identity", "Official id, SKU, model code, or product URL is missing");
  }

  const status = record.status;
  const visibility = record.visibility;
  if (status !== 1 && status !== "1") {
    return excluded({ ...base, productId: String(id) }, "not-visible", `status ${String(status)}`);
  }
  if (visibility !== 4 && visibility !== "4") {
    return excluded({ ...base, productId: String(id) }, "not-visible", `visibility ${String(visibility)}`);
  }
  const typeId = asString(record.type_id);
  if (typeId !== "configurable" && typeId !== "simple") {
    return excluded({ ...base, productId: String(id) }, "ambiguous-product-type", `type_id ${typeId ?? "missing"}`);
  }

  const sizeGuide = attributeLabel(record.aqa_product_size_guideData);
  const footwearName = FOOTWEAR_NAME.test(name);
  const nonFootwearName = NON_FOOTWEAR_NAME.test(name) && !footwearName;
  const silhouettes = shoeSilhouetteIds(categoryIds);
  const department = departmentForCategoryIds(categoryIds);
  const inShoes = categoryIds.includes(AQUAZZURA_SCOPE.shoesCategoryId);

  if (department) {
    const conflictsWithShoe = sizeGuide === "shoes" || footwearName || silhouettes.length > 0;
    if (conflictsWithShoe) {
      return excluded(
        { ...base, productId: String(id) },
        "ambiguous-product-type",
        `Shoes evidence overlaps ${department.reason} category ${department.id}`,
      );
    }
    return excluded(
      { ...base, productId: String(id) },
      department.reason,
      `Official ${department.reason} category ${department.id}`,
    );
  }

  if (sizeGuide && sizeGuide !== "shoes") {
    if (footwearName || silhouettes.length > 0 || inShoes) {
      return excluded(
        { ...base, productId: String(id) },
        "ambiguous-product-type",
        `Size guide ${sizeGuide} disagrees with shoes listing evidence`,
      );
    }
    return excluded(
      { ...base, productId: String(id) },
      nonFootwearName ? "non-footwear" : "ambiguous-product-type",
      `Size guide ${sizeGuide}`,
    );
  }

  if (!inShoes) {
    return excluded(
      { ...base, productId: String(id) },
      "ambiguous-product-type",
      "Shoes endpoint item is not in official shoes category 3",
    );
  }

  const provenShoe = sizeGuide === "shoes" || silhouettes.length > 0 || footwearName;
  if (!provenShoe) {
    return excluded(
      { ...base, productId: String(id) },
      "ambiguous-product-type",
      "No size guide, silhouette category, or footwear name",
    );
  }

  if (MENS_NAME.test(name) && !WOMENS_NAME.test(name)) {
    return excluded({ ...base, productId: String(id) }, "mens", "Product name is men's");
  }
  if (KIDS_NAME.test(name) && !WOMENS_NAME.test(name)) {
    return excluded({ ...base, productId: String(id) }, "kids", "Product name is kids");
  }
  if ((MENS_NAME.test(name) || KIDS_NAME.test(name)) && WOMENS_NAME.test(name)) {
    return excluded(
      { ...base, productId: String(id) },
      "ambiguous-product-type",
      "Product name mixes women's and men's or kids audience",
    );
  }

  const category = inferCategory(name, silhouettes);
  const silhouetteId = pickSilhouette(silhouettes, category);
  const silhouette = silhouetteId ? AQUAZZURA_SHOE_CATEGORIES[silhouetteId] : AQUAZZURA_SHOE_CATEGORIES["3"];
  const images = ownGallery(record.media_gallery_entries, sku);
  if (images.length === 0) {
    return excluded({ ...base, productId: String(id) }, "missing-gallery", "No enabled image belongs to this colorway SKU");
  }
  const sizes = ownSizes(record.childProducts, colorwayCode);
  if (sizes.length === 0) {
    return excluded({ ...base, productId: String(id) }, "missing-size", "No size SKU belongs to this colorway");
  }
  const color = attributeLabel(record.colorData) ?? colorFromOfficialUrl(name, urlKey, sku);
  if (!color) {
    return excluded({ ...base, productId: String(id) }, "missing-color", "Color label is missing from the attribute and the official URL");
  }

  const colorway: AquazzuraColorway = {
    productId: String(id),
    sku,
    modelCode,
    colorwayCode,
    productName: name,
    productUrl,
    color,
    category,
    sourceCategoryId: silhouetteId ?? AQUAZZURA_SCOPE.shoesCategoryId,
    sourceCategoryName: silhouette?.name ?? "Shoes",
    sourceCategoryPath: silhouette?.path ?? AQUAZZURA_SCOPE.shoesPath,
    categoryIds,
    images,
    sizes,
    heelHeight: attributeLabel(record.aqa_taccoData),
    heelClass: attributeLabel(record.aqa_tacco_classeData),
    sizeGuide,
    priceEur: priceEur(record.denormalization),
    isNew: explicitNewFlag(record.aqa_is_new_arrival),
    hasNewBadge: explicitNewFlag(record.aqa_is_new_arrival),
    listedInNewArrivalsShoes: categoryIds.includes(AQUAZZURA_NEW_ARRIVALS_SHOES_CATEGORY_ID),
    relatedColorways: relatedColorways(record.masterSkuData, sku),
  };
  return { kind: "accepted", colorway };
}

export function officialProductPageAgrees(
  html: string,
  colorway: Pick<AquazzuraColorway, "productUrl" | "sku" | "images" | "sizes">,
): string[] {
  const reasons: string[] = [];
  const canonical = `rel="canonical" href="${colorway.productUrl}"`;
  if (!html.includes(canonical)) reasons.push("CANONICAL_MISMATCH");
  if (!html.includes(colorway.sku)) reasons.push("SKU_MISSING");
  for (const image of colorway.images) {
    const file = image.slice(AQUAZZURA_SCOPE.mediaRoot.length);
    if (!file || !html.includes(file)) reasons.push(`GALLERY_MISSING:${file || image}`);
  }
  for (const size of colorway.sizes) {
    if (!html.includes(size.sku)) reasons.push(`SIZE_SKU_MISSING:${size.sku}`);
  }
  return reasons;
}

function pickSilhouette(ids: readonly string[], category: FootwearCategory): string | null {
  const matched = ids.find((id) => AQUAZZURA_SHOE_CATEGORIES[id]?.category === category);
  if (matched) return matched;
  const priority = ["14", "8", "139", "41", "18", "22", "128", "40", "127", "129", "15", "20", "35"];
  return priority.find((id) => ids.includes(id)) ?? null;
}

function inferCategory(name: string, silhouetteIds: readonly string[]): FootwearCategory {
  if (/\bslings?\b/i.test(name)) return "SLINGBACK";
  if (/\bbooties?\b|\bankle boots?\b/i.test(name)) return "ANKLE_BOOT";
  if (/\bboots?\b/i.test(name)) return "BOOT";
  if (/\bwedges?\b/i.test(name)) return "WEDGE";
  if (/\bmules?\b|\bslides?\b/i.test(name)) return "MULE";
  if (/\bsandals?\b|\bespadrilles?\b/i.test(name)) return "SANDAL";
  if (/\bballets?\b|\bballerinas?\b/i.test(name)) return "BALLERINA";
  if (/\bloafers?\b|\bmocassins?\b|\bmoccasins?\b|\bvenetians?\b/i.test(name)) return "LOAFER";
  if (/\bmary\s*janes?\b/i.test(name)) return "MARY_JANE";
  if (/\bthongs?\b/i.test(name)) return "THONG";
  if (/\bsneakers?\b|\btrainers?\b/i.test(name)) return "SNEAKER";
  if (/\bpumps?\b/i.test(name)) return "PUMP";
  for (const id of silhouetteIds) {
    const category = AQUAZZURA_SHOE_CATEGORIES[id]?.category;
    if (category) return category;
  }
  return "OTHER_FOOTWEAR";
}

function ownGallery(value: unknown, sku: string): string[] {
  if (!Array.isArray(value)) return [];
  const images: Array<{ position: number; url: string }> = [];
  for (const entry of value) {
    const record = asRecord(entry);
    if (!record || record.disabled === true || record.media_type !== "image") continue;
    const file = asString(record.file);
    if (!file || !fileBelongsToSku(file, sku)) continue;
    const url = aquazzuraImageUrl(file);
    if (!url) continue;
    const position = typeof record.position === "number" ? record.position : images.length;
    images.push({ position, url });
  }
  images.sort((a, b) => a.position - b.position);
  return [...new Set(images.map((image) => image.url))];
}

function ownSizes(value: unknown, colorwayCode: string): AquazzuraSize[] {
  if (!Array.isArray(value)) return [];
  const sizes: AquazzuraSize[] = [];
  const seen = new Set<string>();
  for (const child of value) {
    const record = asRecord(child);
    if (!record) continue;
    const childColorway = asString(record.model_color_sku);
    if (childColorway && childColorway !== colorwayCode) continue;
    const label = attributeLabel(record.sizeData);
    const sku = asString(record.sku);
    if (!label || !sku || seen.has(label)) continue;
    seen.add(label);
    const salable = record.is_salable;
    sizes.push({
      size: label,
      displaySize: label,
      sku,
      ean: asString(record.aqa_ean),
      selectable: typeof salable === "boolean" ? salable : null,
    });
  }
  return sizes;
}

function relatedColorways(value: unknown, sku: string): AquazzuraColorway["relatedColorways"] {
  if (!Array.isArray(value)) return [];
  const related: AquazzuraColorway["relatedColorways"] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    const record = asRecord(entry);
    if (!record) continue;
    const relatedSku = asString(record.sku);
    const urlKey = asString(record.url_key);
    if (!relatedSku || !urlKey || relatedSku === sku || seen.has(relatedSku)) continue;
    if (!urlKey.toLowerCase().includes(relatedSku.toLowerCase())) continue;
    seen.add(relatedSku);
    const swatch = asRecord(record.colorSwatch);
    related.push({
      sku: relatedSku,
      productUrl: aquazzuraProductUrl(urlKey),
      color: swatch ? asString(swatch.label) : null,
    });
  }
  return related;
}

function colorFromOfficialUrl(name: string, urlKey: string, sku: string): string | null {
  const nameSlug = slug(name);
  const skuSlug = sku.toLowerCase();
  if (!urlKey.startsWith(`${nameSlug}-`)) return null;
  const rest = urlKey.slice(nameSlug.length + 1);
  const suffix = `-${skuSlug}`;
  if (!rest.endsWith(suffix)) return null;
  const color = rest.slice(0, -suffix.length).replace(/^-|-$/g, "");
  if (!color) return null;
  return color.split("-").filter(Boolean).map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ");
}

function explicitNewFlag(value: unknown): boolean {
  return value === 1 || value === "1" || value === true;
}

function fileBelongsToSku(file: string, sku: string): boolean {
  const base = file.split("/").pop() ?? "";
  return base.startsWith(`${sku}_`) || base.startsWith(`${sku}.`);
}

function priceEur(value: unknown): number | null {
  const record = asRecord(value);
  const price = record?.minPrice;
  return typeof price === "number" && Number.isFinite(price) ? price : null;
}

function attributeLabel(value: unknown): string | null {
  const record = asRecord(value);
  return record ? asString(record.platformAttributeLabel) : null;
}

function excluded(
  base: { productId: string; sku: string | null; productName: string | null; productUrl: string | null } | null,
  reason: AquazzuraExclusionReason,
  detail: string,
): { kind: "excluded"; exclusion: AquazzuraExclusion } {
  return {
    kind: "excluded",
    exclusion: {
      productId: base?.productId ?? "unknown",
      sku: base?.sku ?? null,
      productName: base?.productName ?? null,
      productUrl: base?.productUrl ?? null,
      reason,
      detail,
    },
  };
}

function slug(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function integerId(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => (typeof item === "number" || typeof item === "string" ? String(item) : "")).filter(Boolean);
}
