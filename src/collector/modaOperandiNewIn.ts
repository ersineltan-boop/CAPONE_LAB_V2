import { evaluateFootwearProduct, inferFootwearCategoryFromSignals } from "./footwearGate";
import { sleep } from "./http";
import { extractJsonLdBlocks } from "./schemaOrg";
import type { FootwearCategory, PilotProduct } from "./types";

const ORIGIN = "https://www.modaoperandi.com";
const CDN = "https://cdn.modaoperandi.com";
const SCOPE_PATH = "/women/products/new/shoes";
export const MODA_OPERANDI_NEW_IN_URL = `${ORIGIN}${SCOPE_PATH}`;
const SOURCE = "moda-operandi";
const ALL_SHOES_PATH = "/women/products/shoes";
export const MODA_OPERANDI_ALL_SHOES_URL = `${ORIGIN}${ALL_SHOES_PATH}`;
const ALL_SHOES_NAME = "Women's Shoes";
const PAGE_SIZE = 180;
const MAX_PRODUCTS = PAGE_SIZE;
const SCOPE_NAME = "Women's Shoes New";
const REQUEST_TIMEOUT_MS = 20_000;
const MAX_BUDGET_MS = 12 * 60_000;

const AVAILABILITY = {
  preorder: "https://schema.org/PreOrder",
  instock: "https://schema.org/InStock",
  out: "https://schema.org/OutOfStock",
} as const;

const EXACT_BREADCRUMB_CATEGORY: Record<string, FootwearCategory> = {
  Sandals: "SANDAL",
  Mules: "MULE",
  Slingback: "SLINGBACK",
  Pumps: "PUMP",
  Boots: "BOOT",
  Sneakers: "SNEAKER",
};

export interface ModaOperandiListedVariant {
  id: string;
  productId: string;
  url: string;
  designerName: string;
  designerSlug: string;
  productSlug: string;
  name: string;
  color: string;
  subcategories: string[];
  availability: "1" | "3" | "5";
  label: string;
}

export interface ModaOperandiListingFacets {
  availableNow: number;
  preorder: number;
  trunkshow: number;
  designers: Array<{ name: string; slug: string; totalItems: number }>;
}

export interface ModaOperandiListingPage extends ModaOperandiListingFacets {
  sourceTotal: number;
  pageName: string;
  products: ModaOperandiListedVariant[];
  catalogProducts?: PilotProduct[];
}

export interface ModaOperandiPreorderCounts {
  sandals: number;
  mules: number;
  slingbacks: number;
}

export interface ModaOperandiNewInReport {
  sourceId: typeof SOURCE;
  scope: typeof MODA_OPERANDI_NEW_IN_URL;
  scopeName: typeof SCOPE_NAME;
  status: "FULL" | "PARTIAL" | "FAILED";
  categoryCoverage: "LIMITED_SCOPE";
  completeCategoryCoverage: false;
  checkedAt: string;
  sourceTotal: number | null;
  rawCollected: number;
  pagesTraversed: number;
  paginationExhausted: boolean;
  listingReplayed: boolean;
  pageSize: typeof PAGE_SIZE;
  productBound: typeof MAX_PRODUCTS;
  availability: { availableNow: number; preorder: number; trunkshow: number } | null;
  preorder: ModaOperandiPreorderCounts | null;
  errors: string[];
  products: PilotProduct[];
}

type FetchPage = (url: string, signal: AbortSignal) => Promise<{
  status: number;
  url: string;
  html: string;
}>;

type JsonObject = Record<string, unknown>;

function asObject(value: unknown): JsonObject | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : null;
}

function asText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function exactStringList(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.some((item) => typeof item !== "string" || !item.trim())) {
    return null;
  }
  return value.map((item) => item.trim());
}

function positiveInt(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
}

function sameOrigin(value: unknown): URL | null {
  if (typeof value !== "string" || !value) return null;
  try {
    const parsed = new URL(value, ORIGIN);
    return parsed.origin === ORIGIN && !parsed.username && !parsed.password && !parsed.hash ? parsed : null;
  } catch {
    return null;
  }
}

function readApolloState(html: string): JsonObject {
  const marker = "window.__APOLLO_STATE__ = ";
  const start = html.indexOf(marker);
  const end = start < 0 ? -1 : html.indexOf("window.__ENV__ =", start + marker.length);
  if (start < 0 || end < 0 || html.indexOf(marker, start + marker.length) !== -1) {
    throw new Error("Public catalog state is missing");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(html.slice(start + marker.length, end).trim().replace(/;$/, ""));
  } catch {
    throw new Error("Public catalog state could not be read");
  }
  const state = asObject(parsed);
  const queries = asObject(state?.readOnlyQueryData);
  if (!queries) throw new Error("Public catalog state is missing");
  return queries;
}

function queryVariables(key: string, name: string): JsonObject {
  const prefix = `${name}(`;
  if (!key.startsWith(prefix) || !key.endsWith(")")) throw new Error(`${name} variables are missing`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(key.slice(prefix.length, -1));
  } catch {
    throw new Error(`${name} variables are missing`);
  }
  const variables = asObject(parsed);
  if (!variables) throw new Error(`${name} variables are missing`);
  return variables;
}

function nodesOfType(html: string, type: string): JsonObject[] {
  return extractJsonLdBlocks(html).flatMap((block) => {
    const object = asObject(block);
    const graph = object && Array.isArray(object["@graph"]) ? object["@graph"] : [block];
    return graph.flatMap((entry) => {
      const item = asObject(entry);
      return item?.["@type"] === type ? [item] : [];
    });
  });
}

function canonicalUrls(html: string): string[] {
  return [...html.matchAll(/<link\b[^>]*>/gi)].flatMap((match) => {
    const tag = match[0];
    const rel = tag.match(/\srel=["']([^"']+)["']/i)?.[1]?.toLowerCase().split(/\s+/) ?? [];
    const href = tag.match(/\shref=["']([^"']+)["']/i)?.[1]?.replace(/&amp;/g, "&");
    return rel.includes("canonical") && href ? [href] : [];
  });
}

function sameModelCanonical(href: string, listed: ModaOperandiListedVariant): boolean {
  const url = sameOrigin(href);
  const match = url?.pathname.match(/^\/women\/p\/([a-z0-9-]+)\/([a-z0-9-]+)\/(\d+)$/);
  // A multi-color product page can canonicalize to another color of the same model.
  // The selected variant id below remains the listed color.
  return Boolean(match && match[1] === listed.designerSlug && match[2] === listed.productSlug && url?.search === "");
}

export function modaOperandiListingUrl(page: number): string {
  if (!Number.isSafeInteger(page) || page < 1) throw new Error("Listing page is outside the bounded public pagination");
  return page === 1 ? MODA_OPERANDI_NEW_IN_URL : `${MODA_OPERANDI_NEW_IN_URL}?page=${page}`;
}

function productUrl(designerSlug: string, productSlug: string, id: string): string {
  return `${ORIGIN}/women/p/${designerSlug}/${productSlug}/${id}`;
}

function availabilityCode(value: unknown): "1" | "3" | "5" | null {
  const text = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : typeof value === "string" ? value : "";
  return text === "1" || text === "3" || text === "5" ? text : null;
}

function listedLabelAgrees(label: string, availability: "1" | "3" | "5"): boolean {
  if (label === "preorder") return availability === "3";
  if (label === "trunkshow") return availability === "5";
  return availability === "1" && (label === "" || /^only [1-9]\d* left$/.test(label));
}

function facetCount(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export function parseModaOperandiListing(
  html: string,
  page = 1,
  scope: "new" | "shop" = "new",
  checkedAt = new Date().toISOString(),
): ModaOperandiListingPage {
  const allShoes = scope === "shop";
  const pageName = allShoes ? ALL_SHOES_NAME : SCOPE_NAME;
  const slug = allShoes ? "women/shoes" : "new/women/shoes";
  const catalogProducts: PilotProduct[] = [];
  const queries = readApolloState(html);
  const keys = Object.keys(queries).filter((key) => key.startsWith("ProductListPageCategoryQuery("));
  const variables = keys.length === 1 ? queryVariables(keys[0]!, "ProductListPageCategoryQuery") : null;
  const category = asObject(asObject(queries[keys[0] ?? ""])?.categoryResult);
  const expectedCursor = { page: page - 1, first: PAGE_SIZE, sort: "default" };
  let cursor: unknown;
  try {
    const bytes = Uint8Array.from(atob(asText(variables?.after)), char => char.charCodeAt(0));
    cursor = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    cursor = null;
  }
  const cursorObject = asObject(cursor);
  const cursorKeys = cursorObject ? Object.keys(cursorObject).sort().join(",") : "";
  if (!variables || variables.categoryPath !== "women/shoes" || variables.countryCode !== "US" ||
      variables.section !== scope || variables.slug !== slug ||
      cursorKeys !== "first,page,sort" || cursorObject?.page !== expectedCursor.page ||
      cursorObject?.first !== expectedCursor.first || cursorObject?.sort !== expectedCursor.sort) {
    throw new Error("Listing cursor does not match the public women's shoe listing page");
  }

  const availability = asObject(category?.availability);
  const availableNow = facetCount(availability?.availableNow);
  const preorder = facetCount(availability?.preorder);
  const trunkshow = facetCount(availability?.trunkshow);
  const designers = Array.isArray(category?.designers) ? category.designers : null;
  const sourceTotal = positiveInt(category?.totalItems);
  const edges = asObject(category?.variants)?.edges;
  const lists = nodesOfType(html, "ItemList");
  const listItems = lists.length === 1 && Array.isArray(lists[0]?.itemListElement) ? lists[0].itemListElement : null;
  if (!category || category.pageName !== pageName || category.redirectUrl != null || !sourceTotal ||
      availableNow === null || preorder === null || trunkshow === null ||
      availableNow + preorder + trunkshow !== sourceTotal || !designers || !Array.isArray(edges) || !listItems) {
    throw new Error("Official shoe total, page or availability evidence is missing");
  }

  const parsedDesigners = designers.map((entry) => {
    const designer = asObject(entry);
    const totalItems = positiveInt(designer?.totalItems);
    const name = asText(designer?.name);
    const slug = asText(designer?.slug);
    if (!designer || !name || !/^[a-z0-9-]+$/.test(slug) || !totalItems) {
      throw new Error("Designer facet is missing exact public identity");
    }
    return { name, slug, totalItems };
  });
  if ((!allShoes && parsedDesigners.reduce((sum, designer) => sum + designer.totalItems, 0) !== sourceTotal) ||
      new Set(parsedDesigners.map((designer) => designer.slug)).size !== parsedDesigners.length) {
    throw new Error("Designer facets do not reconcile to the official New In total");
  }

  const seen = new Set<string>();
  const products = edges.map((edge, index): ModaOperandiListedVariant => {
    const node = asObject(asObject(edge)?.node);
    const master = asObject(node?.masterVariant);
    const id = asText(node?.id);
    const productId = positiveInt(node?.productId);
    const availabilityValue = availabilityCode(node?.availability);
    const subcategories = exactStringList(node?.subcategory);
    const designerSlug = asText(node?.designerSlug);
    const productSlug = asText(node?.productSlug);
    const designerName = asText(node?.designerName);
    const name = asText(node?.name);
    const color = asText(master?.color);
    const label = typeof master?.label === "string" ? master.label : null;
    const url = productUrl(designerSlug, productSlug, id);
    const listItem = asObject(listItems[index]);
    const listedUrl = sameOrigin(listItem?.url);
    if (!node || !master || !/^\d+$/.test(id) || !productId || node.gender !== 0 ||
        !/^[a-z0-9-]+$/.test(designerSlug) || !/^[a-z0-9-]+$/.test(productSlug) ||
        !designerName || !name || !color || label === null || !availabilityValue || !subcategories ||
        JSON.stringify(node.category) !== JSON.stringify(["SHOES"]) || master.id !== id ||
        !listedLabelAgrees(label, availabilityValue) || seen.has(id) || listItem?.["@type"] !== "ListItem" ||
        listItem.position !== index + 1 || listedUrl?.href !== url) {
      throw new Error("Listing has missing, mismatched or duplicate source product identity");
    }
    seen.add(id);
    const listed: ModaOperandiListedVariant = {
      id,
      productId: String(productId),
      url,
      designerName,
      designerSlug,
      productSlug,
      name,
      color,
      subcategories,
      availability: availabilityValue,
      label,
    };
    if (allShoes) catalogProducts.push(productFromListing(listed, master, checkedAt));
    return listed;
  });
  if (listItems.length !== products.length) throw new Error("Public list identities do not match the catalog state");

  if (products.length === sourceTotal) {
    const codes = { "1": 0, "3": 0, "5": 0 };
    const labels = { preorder: 0, trunkshow: 0 };
    const bySlug = new Map<string, { name: string; count: number }>();
    for (const product of products) {
      codes[product.availability] += 1;
      if (product.label === "preorder" || product.label === "trunkshow") labels[product.label] += 1;
      const current = bySlug.get(product.designerSlug);
      if (current && current.name !== product.designerName) throw new Error("Designer identity changed within the public list");
      bySlug.set(product.designerSlug, { name: product.designerName, count: (current?.count ?? 0) + 1 });
    }
    const designersMatch = parsedDesigners.every((designer) => {
      const found = bySlug.get(designer.slug);
      return found?.name === designer.name && found.count === designer.totalItems;
    });
    if (codes["1"] !== availableNow || codes["3"] !== preorder || codes["5"] !== trunkshow ||
        labels.preorder !== preorder || labels.trunkshow !== trunkshow ||
        (!allShoes && (!designersMatch || bySlug.size !== parsedDesigners.length))) {
      throw new Error("Availability or designer counts do not reconcile to the public list");
    }
  } else if (products.length !== 0) {
    // A short page that is not the official total is returned to the collector and rejected there.
  } else if (products.length === 0 && page === 1) {
    throw new Error("Official New In total is missing");
  }

  return {
    sourceTotal,
    pageName,
    products,
    ...(allShoes ? { catalogProducts } : {}),
    availableNow,
    preorder,
    trunkshow,
    designers: parsedDesigners,
  };
}

function ownGallery(values: unknown, productId: string, variantId: string): string[] {
  if (!Array.isArray(values) || values.length === 0) return [];
  const images: string[] = [];
  for (const value of values) {
    let parsed: URL;
    try {
      parsed = new URL(String(value));
    } catch {
      return [];
    }
    const own = parsed.origin === CDN && !parsed.hash &&
      new RegExp(`^/assets/images/products/${productId}/${variantId}/(?:[a-z0-9]+/)?large_[^/]+\\.(?:jpe?g|png|webp)$`, "i").test(parsed.pathname) &&
      (parsed.search === "" || /^_v=\d+$/.test(parsed.search.slice(1)));
    if (!own) return [];
    if (!images.includes(parsed.href)) images.push(parsed.href);
  }
  return images;
}

function productFromListing(listed: ModaOperandiListedVariant, master: JsonObject, checkedAt: string): PilotProduct {
  const primary = asObject(master.primaryImageUrls)?.large;
  const primaryImages = ownGallery([primary], listed.productId, listed.id);
  const additional = Array.isArray(master.alternateImageUrls) ? master.alternateImageUrls : [];
  const images = [...new Set([...primaryImages, ...additional.flatMap(entry =>
    ownGallery([asObject(entry)?.large], listed.productId, listed.id))])];
  const sourceCategoryId = listed.subcategories[0]!.toLowerCase();
  const sourceCategoryName = sourceCategoryId[0]!.toUpperCase() + sourceCategoryId.slice(1);
  const signals = { title: listed.name, productType: sourceCategoryName };
  const category = inferFootwearCategoryFromSignals(signals) ?? EXACT_BREADCRUMB_CATEGORY[sourceCategoryName] ?? "OTHER_FOOTWEAR";
  const sizes = (Array.isArray(master.inventory) ? master.inventory : []).flatMap(entry => {
    const row = asObject(entry);
    const sku = asText(row?.sku);
    const size = asText(row?.size);
    return sku && size && typeof row?.canSell === "boolean"
      ? [{ sku, size, displaySize: size, selectable: row.canSell }]
      : [];
  });
  const tags = { "1": "available-now", "3": "preorder", "5": "trunkshow" };
  return {
    source: SOURCE,
    sourceVerifiedAt: checkedAt,
    sourceModelCode: listed.productId,
    sourceProductType: sourceCategoryName,
    sourceProductTags: [tags[listed.availability]],
    sourceSizes: sizes,
    brand: listed.designerName,
    productName: listed.name,
    productUrl: listed.url,
    imageUrl: primaryImages[0] ?? null,
    images: primaryImages.length ? images : [],
    category,
    color: listed.color,
    material: null,
    toeShape: null,
    heelType: null,
    heelHeight: null,
    details: null,
    discoveredAt: checkedAt,
    collectionPath: ALL_SHOES_PATH,
    collectionLabel: ALL_SHOES_NAME,
    sourceCategoryId,
    sourceCategoryName,
    sourceCategoryPath: `${ALL_SHOES_PATH}/${sourceCategoryId}`,
    sourceCategoryUrl: `${MODA_OPERANDI_ALL_SHOES_URL}/${sourceCategoryId}`,
    sourceCategories: [{
      categoryId: "shoes",
      categoryName: ALL_SHOES_NAME,
      categoryPath: ALL_SHOES_PATH,
      categoryUrl: MODA_OPERANDI_ALL_SHOES_URL,
    }],
    isNewArrivalsCollection: false,
    hasNewBadge: false,
    variants: sizes.map(({ sku, size }) => ({ title: `${listed.name} - ${listed.color}, Size ${size}`, sku, color: listed.color,
      imageUrl: primaryImages[0] ?? null, images: primaryImages.length ? images : [] })),
  };
}

function offerAvailability(value: unknown): string[] {
  const offers = Array.isArray(value) ? value : [value];
  return offers.flatMap((offer) => {
    const availability = asText(asObject(offer)?.availability);
    return availability ? [availability] : [];
  });
}

export function parseModaOperandiProduct(
  html: string,
  listed: ModaOperandiListedVariant,
  checkedAt: string,
): PilotProduct {
  const canonical = canonicalUrls(html).map((href) => sameOrigin(href)?.href ?? href);
  const groups = nodesOfType(html, "ProductGroup");
  const crumbs = nodesOfType(html, "BreadcrumbList");
  const queries = readApolloState(html);
  const keys = Object.keys(queries).filter((key) => key.startsWith("ProductDetailPageQuery("));
  const variables = keys.length === 1 ? queryVariables(keys[0]!, "ProductDetailPageQuery") : null;
  const variant = asObject(asObject(queries[keys[0] ?? ""])?.variant);
  const master = asObject(variant?.masterVariant);
  const group = groups[0];
  const crumbItems = crumbs.length === 1 && Array.isArray(crumbs[0]?.itemListElement) ? crumbs[0].itemListElement : [];
  const crumb = crumbItems.map((entry) => {
    const item = asObject(entry);
    return { name: asText(item?.name), url: sameOrigin(item?.item) };
  });
  const categoryName = crumb[2]?.name ?? "";
  const categorySlug = categoryName.toLowerCase();
  if (canonical.length !== 1 || !canonical[0] || !sameModelCanonical(canonical[0], listed) || groups.length !== 1 || !group ||
      asText(group.name) !== listed.name || asText(asObject(group.brand)?.name) !== listed.designerName ||
      asObject(group.brand)?.["@type"] !== "Brand" || !variables || variables.variantId !== listed.id ||
      variables.countryCode !== "US" || !variant || !master || asText(variant.id) !== listed.id ||
      String(positiveInt(variant.productId) ?? "") !== listed.productId || variant.gender !== 0 ||
      asText(variant.designerName) !== listed.designerName || asText(variant.designerSlug) !== listed.designerSlug ||
      asText(variant.productSlug) !== listed.productSlug || asText(variant.name) !== listed.name ||
      JSON.stringify(variant.subcategory) !== JSON.stringify(listed.subcategories) ||
      JSON.stringify(variant.category) !== JSON.stringify(["SHOES"]) || asText(master.id) !== listed.id ||
      asText(master.color) !== listed.color || crumb.length !== 4 || crumb[0]?.name !== "Women" ||
      crumb[0]?.url?.href !== `${ORIGIN}/` || crumb[1]?.name !== "Shoes" ||
      crumb[1]?.url?.href !== `${ORIGIN}/women/products/shoes` ||
      crumb[2]?.url?.pathname !== `/women/products/shoes/${categorySlug}` ||
      !listed.subcategories.includes(categoryName.toUpperCase()) || crumb[3]?.name !== listed.designerName ||
      crumb[3]?.url?.href !== `${ORIGIN}/women/designer/${listed.designerSlug}`) {
    throw new Error("PDP is missing its exact designer, model, color or women's category evidence");
  }

  const footwear = evaluateFootwearProduct({
    title: listed.name,
    productType: categoryName,
    handle: listed.productSlug,
    collectionPath: SCOPE_PATH,
    fromVerifiedFootwearCollection: true,
  });
  if (footwear.decision !== "ACCEPT_FOOTWEAR") throw new Error("PDP failed the women's footwear gate");

  const exactVariants = (Array.isArray(group.hasVariant) ? group.hasVariant : []).flatMap((entry) => {
    const value = asObject(entry);
    const url = sameOrigin(value?.url);
    return value?.["@type"] === "Product" && url?.pathname.endsWith(`/${listed.id}`) ? [value] : [];
  });
  const inventory = new Map((Array.isArray(master.inventory) ? master.inventory : []).flatMap((entry) => {
    const row = asObject(entry);
    const sku = asText(row?.sku);
    const size = asText(row?.size);
    return row && sku && size && typeof row.canSell === "boolean" ? [[sku, { size, canSell: row.canSell }]] : [];
  }));
  const seenSkus = new Set<string>();
  const variants: PilotProduct["variants"] = [];
  const sourceSizes: NonNullable<PilotProduct["sourceSizes"]> = [];
  const offerValues: string[] = [];
  let gallery: string[] | null = null;
  const listedPath = sameOrigin(listed.url)?.pathname;
  for (const value of exactVariants) {
    const sku = asText(value.sku);
    const size = asText(value.size);
    const offers = offerAvailability(value.offers);
    const images = ownGallery(value.image, listed.productId, listed.id);
    const stock = inventory.get(sku);
    const offer = asObject(Array.isArray(value.offers) ? value.offers[0] : value.offers);
    const offerUrl = sameOrigin(offer?.url);
    const available = offers.length === 1 ? offers[0] : "";
    const knownAvailability = available === AVAILABILITY.preorder || available === AVAILABILITY.instock || available === AVAILABILITY.out;
    const stockAgrees = available === AVAILABILITY.out ? stock?.canSell === false : stock?.canSell === true;
    if (!sku || !size || asText(value.color) !== listed.color || seenSkus.has(sku) || !stock ||
        stock.size !== size || images.length === 0 || (gallery && gallery.join("\n") !== images.join("\n")) ||
        !knownAvailability || !stockAgrees || offerUrl?.pathname !== listedPath) {
      throw new Error("Exact PDP variant lacks its own color, SKU or same-product gallery");
    }
    seenSkus.add(sku);
    if (!gallery) gallery = images;
    offerValues.push(available);
    variants.push({ title: asText(value.name) || `${listed.name} - ${listed.color}`, sku, color: listed.color, imageUrl: images[0], images });
    sourceSizes.push({ size, displaySize: size, sku, selectable: stock.canSell });
  }
  if (!gallery || variants.length === 0 || variants.length !== inventory.size) {
    throw new Error("Exact PDP variant lacks its own color, SKU or same-product gallery");
  }

  const tag = sourceAvailabilityTag(listed, variant, offerValues);
  return {
    source: SOURCE,
    sourceVerifiedAt: checkedAt,
    sourceModelCode: listed.productId,
    sourceProductType: categoryName,
    sourceProductTags: [tag],
    sourceSizes,
    brand: listed.designerName,
    productName: listed.name,
    productUrl: listed.url,
    imageUrl: gallery[0] ?? null,
    images: gallery,
    category: EXACT_BREADCRUMB_CATEGORY[categoryName] ?? "OTHER_FOOTWEAR",
    color: listed.color,
    material: null,
    toeShape: null,
    heelType: null,
    heelHeight: null,
    details: asText(group.description) || null,
    discoveredAt: checkedAt,
    collectionPath: SCOPE_PATH,
    collectionLabel: SCOPE_NAME,
    sourceCategoryId: categorySlug,
    sourceCategoryName: categoryName,
    sourceCategoryPath: `/women/products/shoes/${categorySlug}`,
    sourceCategoryUrl: `${ORIGIN}/women/products/shoes/${categorySlug}`,
    isNewArrivalsCollection: true,
    hasNewBadge: false,
    variants,
  };
}

function sourceAvailabilityTag(
  listed: ModaOperandiListedVariant,
  variant: JsonObject,
  offers: string[],
): "preorder" | "trunkshow" | "available-now" {
  const pdpAvailability = availabilityCode(variant.availability);
  const distinct = new Set(offers);
  const preorder = distinct.has(AVAILABILITY.preorder);
  const instock = distinct.has(AVAILABILITY.instock);
  const known = distinct.size > 0 && [...distinct].every((value) =>
    value === AVAILABILITY.preorder || value === AVAILABILITY.instock || value === AVAILABILITY.out);
  // Listing label is the public classification. A trunkshow record or deposit
  // price can appear on preorder and available-now variants, so it does not
  // replace that label. Schema.org PreOrder alone is also shared with trunkshows.
  if (!known || pdpAvailability !== listed.availability) {
    throw new Error("Preorder evidence does not agree with the linked product");
  }
  if (listed.label === "preorder" && preorder && !instock) return "preorder";
  if (listed.label === "trunkshow" && preorder && !instock) return "trunkshow";
  if ((listed.label === "" || /^only [1-9]\d* left$/.test(listed.label)) && instock && !preorder) return "available-now";
  throw new Error("Preorder evidence does not agree with the linked product");
}

export function modaOperandiPreorderCounts(products: readonly PilotProduct[]): ModaOperandiPreorderCounts {
  const counts = { sandals: 0, mules: 0, slingbacks: 0 };
  for (const product of products) {
    if (!product.sourceProductTags?.includes("preorder")) continue;
    if (product.sourceCategoryName === "Sandals") counts.sandals += 1;
    if (product.sourceCategoryName === "Mules") counts.mules += 1;
    if (product.sourceCategoryName === "Slingback") counts.slingbacks += 1;
  }
  return counts;
}

function sameListing(left: ModaOperandiListingPage, right: ModaOperandiListingPage): boolean {
  const facet = (page: ModaOperandiListingPage) => JSON.stringify({
    availableNow: page.availableNow,
    preorder: page.preorder,
    trunkshow: page.trunkshow,
    designers: [...page.designers].sort((a, b) => a.slug.localeCompare(b.slug)),
  });
  return left.sourceTotal === right.sourceTotal && left.pageName === right.pageName && facet(left) === facet(right);
}

function sameIdentities(left: ModaOperandiListedVariant[], right: ModaOperandiListedVariant[]): boolean {
  return left.length === right.length && left.every((item, index) => {
    const other = right[index];
    return other?.id === item.id && other.url === item.url && other.designerName === item.designerName &&
      other.name === item.name && other.color === item.color && other.label === item.label &&
      other.availability === item.availability && JSON.stringify(other.subcategories) === JSON.stringify(item.subcategories);
  });
}

const fetchPublicPage: FetchPage = async (url, signal) => {
  const response = await fetch(url, {
    signal,
    redirect: "manual",
    headers: {
      Accept: "text/html",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    },
  });
  return { status: response.status, url: response.url, html: response.status === 200 ? await response.text() : "" };
};

export async function collectModaOperandiNewIn(options: {
  fetchPage?: FetchPage;
  requestDelayMs?: number;
  budgetMs?: number;
} = {}): Promise<ModaOperandiNewInReport> {
  const report: ModaOperandiNewInReport = {
    sourceId: SOURCE,
    scope: MODA_OPERANDI_NEW_IN_URL,
    scopeName: SCOPE_NAME,
    status: "FAILED",
    categoryCoverage: "LIMITED_SCOPE",
    completeCategoryCoverage: false,
    checkedAt: new Date().toISOString(),
    sourceTotal: null,
    rawCollected: 0,
    pagesTraversed: 0,
    paginationExhausted: false,
    listingReplayed: false,
    pageSize: PAGE_SIZE,
    productBound: MAX_PRODUCTS,
    availability: null,
    preorder: null,
    errors: [],
    products: [],
  };
  const budget = options.budgetMs ?? MAX_BUDGET_MS;
  const requestDelay = options.requestDelayMs ?? 500;
  if (!Number.isSafeInteger(budget) || budget <= 0 || !Number.isSafeInteger(requestDelay) || requestDelay < 0) {
    report.errors.push("Invalid collection budget or request delay");
    return report;
  }

  const deadline = Date.now() + Math.min(budget, MAX_BUDGET_MS);
  const fetchPage = options.fetchPage ?? fetchPublicPage;
  let lastRequestStartedAt = 0;
  const load = async <T>(url: string, parse: (html: string) => T): Promise<T> => {
    const earliest = lastRequestStartedAt + requestDelay;
    try {
      if (earliest >= deadline) throw new Error("Collection budget exhausted");
      if (earliest > Date.now()) await sleep(earliest - Date.now());
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error("Collection budget exhausted");
      lastRequestStartedAt = Date.now();
      const response = await fetchPage(url, AbortSignal.timeout(Math.min(REQUEST_TIMEOUT_MS, remaining)));
      if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
      if (response.url !== url) throw new Error("Unexpected response URL");
      if (response.html.length < 15_000 && /captcha|access denied|verify (?:that )?you are human/i.test(response.html)) {
        throw new Error("Source requires access or human verification");
      }
      return parse(response.html);
    } catch (error) {
      throw new Error(`${url}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  try {
    const first = await load(modaOperandiListingUrl(1), (html) => parseModaOperandiListing(html, 1));
    report.sourceTotal = first.sourceTotal;
    report.rawCollected = first.products.length;
    report.pagesTraversed = 1;
    report.availability = { availableNow: first.availableNow, preorder: first.preorder, trunkshow: first.trunkshow };
    if (first.sourceTotal > MAX_PRODUCTS) throw new Error("Official New In scope exceeds the bounded page");
    if (first.products.length !== first.sourceTotal) {
      throw new Error(`Listing ended at ${first.products.length}/${first.sourceTotal} exact identities`);
    }

    const confirmation = await load(modaOperandiListingUrl(2), (html) => parseModaOperandiListing(html, 2));
    report.pagesTraversed = 2;
    if (confirmation.products.length !== 0 || !sameListing(first, confirmation)) {
      throw new Error("Public pagination did not reconcile to the bounded New In list");
    }
    report.paginationExhausted = true;

    for (const item of first.products) {
      report.products.push(await load(item.url, (html) => parseModaOperandiProduct(html, item, report.checkedAt)));
    }

    const replay = await load(modaOperandiListingUrl(1), (html) => parseModaOperandiListing(html, 1));
    if (!sameListing(first, replay) || !sameIdentities(first.products, replay.products)) {
      throw new Error("Official total or first-page identity changed during product validation");
    }
    report.listingReplayed = true;
    report.preorder = modaOperandiPreorderCounts(report.products);
    report.status = "FULL";
  } catch (error) {
    report.errors.push(error instanceof Error ? error.message : String(error));
    if (report.rawCollected > 0) report.status = "PARTIAL";
    report.preorder = null;
  }
  return report;
}

export async function collectModaOperandiAllShoes(
  fetchPage: FetchPage = fetchPublicPage,
): Promise<{ products: PilotProduct[]; checkedAt: string; sourceTotal: number }> {
  const checkedAt = new Date().toISOString();
  const load = async (page: number) => {
    const url = page === 1 ? MODA_OPERANDI_ALL_SHOES_URL : `${MODA_OPERANDI_ALL_SHOES_URL}?page=${page}`;
    const response = await fetchPage(url, AbortSignal.timeout(REQUEST_TIMEOUT_MS));
    if (response.status !== 200) throw new Error(`Women's shoes page ${page}: HTTP ${response.status}`);
    if (response.url !== url) throw new Error(`Women's shoes page ${page}: unexpected response URL`);
    if (response.html.length < 15_000 && /captcha|access denied|verify (?:that )?you are human/i.test(response.html)) {
      throw new Error("Source requires access or human verification");
    }
    return parseModaOperandiListing(response.html, page, "shop", checkedAt);
  };

  const first = await load(1);
  const expectedPages = Math.ceil(first.sourceTotal / PAGE_SIZE);
  if (expectedPages > 30) throw new Error("Women's shoes catalog exceeds the pagination bound");
  const pages = [first];
  for (let page = 2; page <= expectedPages + 1; page++) {
    await sleep(500);
    pages.push(await load(page));
  }

  const rows = pages.flatMap(page => page.products);
  const availability = { "1": 0, "3": 0, "5": 0 };
  for (const row of rows) availability[row.availability]++;
  if (pages.some((page, index) => !sameListing(first, page) ||
      page.products.length !== Math.min(PAGE_SIZE, Math.max(0, first.sourceTotal - index * PAGE_SIZE))) ||
      new Set(rows.map(row => row.id)).size !== first.sourceTotal ||
      availability["1"] !== first.availableNow || availability["3"] !== first.preorder || availability["5"] !== first.trunkshow) {
    throw new Error("Women's shoes page identities, counts or availability do not reconcile");
  }
  for (const [index, page] of pages.entries()) {
    await sleep(500);
    const replay = await load(index + 1);
    if (!sameListing(page, replay) || !sameIdentities(page.products, replay.products)) {
      throw new Error(`Women's shoes page ${index + 1} changed during collection`);
    }
  }
  return { products: pages.flatMap(page => page.catalogProducts ?? []), checkedAt, sourceTotal: first.sourceTotal };
}
