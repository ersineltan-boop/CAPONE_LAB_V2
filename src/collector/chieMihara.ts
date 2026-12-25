/** Standalone, read-only Chie Mihara adapter. No registry, refresh or publication side effects. */
import { CHIE_ORIGIN, CHIE_ROOT, listChieMihara, type ChieListing } from "./chieMiharaListing";
import type { CollectionAttemptResult } from "./collectWithFallback";
import type { FootwearCategory, PilotProduct } from "./types";
import type { OnboardingHttp } from "../onboarding/http";

const entities: Record<string, string> = { quot: '"', apos: "'", lt: "<", gt: ">", amp: "&", nbsp: " ", frac12: "½" };
function decode(s: string) {
  return s.replace(/&(quot|apos|lt|gt|amp|nbsp|frac12|#\d+|#x[a-f\d]+);/gi, (_, key: string) =>
    entities[key.toLowerCase()] ?? String.fromCodePoint(Number(key.slice(1).replace(/^x/i, "0x"))));
}
function attr(tag: string, name: string) {
  const m = tag.match(new RegExp("\\s" + name + "\\s*=\\s*([\"'])([\\s\\S]*?)\\1", "i"));
  return decode(m?.[2] ?? "").trim();
}
function requireField(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error("Chie Mihara: " + message);
}
function shoeSize(label: string) {
  const size = label.replace(/\s*½$/, ".5").replace(",", ".");
  requireField(/^(?:3[3-9]|4[0-4])(?:\.5)?$/.test(size), "invalid shoe size");
  return size;
}

// The shop renders a commented radio for unavailable sizes. Only real inputs are selectable.
function sizeOptions(markup: string, group: string, variant?: ShopProduct["attributes"][string]) {
  // A default combination can describe a size (e.g. 34) absent from the visible list.
  // Never synthesize that size or transfer its availability to a different radio.
  const defaultSize = variant ? shoeSize(variant.name) : null;
  if (variant) requireField(/^\d+$/.test(variant.id_attribute), "invalid default size identity");
  requireField(/^\d+$/.test(group), "invalid size group");
  const lists = [...markup.matchAll(/(<ul\b[^>]*>)([\s\S]*?)<\/ul>/gi)]
    .filter(m => attr(m[1], "id") === "group_" + group);
  requireField(lists.length === 1, "missing or ambiguous size list");
  const sizes: NonNullable<PilotProduct["sourceSizes"]> = [];
  const ids = new Set<string>();
  for (const [, row] of lists[0][2].matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
    const span = row.match(/<span\b[^>]*class=["'][^"']*\bradio-label\b[^"']*["'][^>]*>([^<]*)<\/span>/i);
    const displaySize = decode(span?.[1] ?? "").trim();
    const size = shoeSize(displaySize);
    const radios = [...row.matchAll(/<input\b[^>]*>/gi)].map(m => m[0]);
    requireField(radios.length <= 1 && !sizes.some(s => s.size === size), "duplicate size");
    const input = radios[0];
    if (input) {
      const value = attr(input, "value");
      requireField(attr(input, "name") === "group[" + group + "]" && attr(input, "type") === "radio" &&
        /^\d+$/.test(value) && !ids.has(value), "ambiguous size control");
      if (variant) requireField((size === defaultSize) === (value === variant.id_attribute), "contradictory size identity");
      else requireField(attr(input, "data-product-attribute") === group, "ambiguous size attribute");
      ids.add(value);
    }
    sizes.push({ size, displaySize, sku: null, selectable: !!input && !/\sdisabled(?:\s|=|\/?>)/i.test(input) });
  }
  requireField(sizes.length > 0, "empty size list");
  return sizes;
}

interface ShopProduct {
  id_product: number;
  id_product_attribute: number;
  name: string;
  reference: string;
  link_rewrite: string;
  category: string;
  category_name: string;
  attributes: Record<string, { name: string; group: string; id_attribute: string; reference?: string }>;
  images: Array<{ id_image: string; large: { url: string } }>;
  cover: { id_image: string };
}

function ownImages(p: ShopProduct) {
  requireField(Array.isArray(p.images) && p.images.length >= 2, "missing product gallery");
  const ids = new Set<string>();
  const images = p.images.map(image => {
    const id = String(image.id_image);
    const url = image.large?.url;
    requireField(/^\d+$/.test(id) && !ids.has(id) &&
      url === CHIE_ORIGIN + "/" + id + "-large_default/" + p.link_rewrite + ".jpg", "foreign or duplicate gallery image");
    ids.add(id);
    return url;
  });
  const cover = p.images.findIndex(i => i.id_image === p.cover?.id_image);
  requireField(cover >= 0, "missing gallery cover");
  return [images[cover], ...images.filter((_, i) => i !== cover)];
}

const categoryMap = new Map<string, FootwearCategory>([
  ["chie-mihara-sandals", "SANDAL"], ["chie-mihara-boots", "BOOT"],
  ["chie-mihara-ankle-boots", "ANKLE_BOOT"], ["chie-mihara-shoes", "OTHER_FOOTWEAR"],
  ["see-full-collection", "OTHER_FOOTWEAR"], ["full-collection", "OTHER_FOOTWEAR"],
  ["boots", "BOOT"], ["footwear", "OTHER_FOOTWEAR"],
  ["chie-mihara--tienda-oficial-fall-winter-26-27", "OTHER_FOOTWEAR"],
  ["chie-mihara-tienda-oficial-colección-primavera-verano-26", "OTHER_FOOTWEAR"],
]);

export function chieCategory(key: string) {
  return categoryMap.get(decodeURIComponent(key));
}

export type ChieProduct = PilotProduct & { officialReference: string; colorId: string; images: string[] };

export function parseChieMiharaProduct(item: ChieListing, html: string, now: string): ChieProduct {
  const markup = html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
  const base = item.url.replace("/" + item.id + "-" + item.combination + "-", "/" + item.id + "-");
  const canonicals = [...markup.matchAll(/<link\b[^>]*>/gi)].map(m => m[0]).filter(t => attr(t, "rel") === "canonical");
  requireField(canonicals.length > 0 && canonicals.every(t => new URL(attr(t, "href"), CHIE_ROOT).href === base), "canonical mismatch");
  const forms = [...markup.matchAll(/<input\b[^>]*>/gi)].map(m => m[0]).filter(t => attr(t, "name") === "id_product");
  requireField(forms.length > 0 && forms.every(t => attr(t, "value") === item.id), "product form mismatch");
  const rows = [...markup.matchAll(/\sdata-product\s*=\s*(["'])([\s\S]*?)\1/gi)]
    .map(m => JSON.parse(decode(m[2])) as ShopProduct)
    .filter(p => String(p?.id_product) === item.id);
  requireField(rows.length === 1 && String(rows[0].id_product_attribute) === item.combination, "combination mismatch");
  const p = rows[0];
  const categoryKey = decodeURIComponent(p.category);
  const category = chieCategory(p.category);
  requireField(category && !/\b(bags?|handbags?|accessories|kids?|children|men|wallets?)\b/i.test(p.category_name + " " + p.name), "unverified footwear scope");
  requireField(/^[\w-]+$/.test(p.link_rewrite) &&
    decodeURIComponent(base) === CHIE_ORIGIN + "/en/" + categoryKey + "/" + item.id + "-" + p.link_rewrite + ".html", "product URL mismatch");
  const reference = p.reference?.trim();
  requireField(reference && p.name?.trim(), "unverified model reference");
  const attributes = Object.entries(p.attributes ?? {});
  const sizes = attributes.filter(([, a]) => a.group === "Shoe size");
  const colors = attributes.filter(([, a]) => a.group === "Colour");
  requireField(sizes.length <= 1 && colors.length === 1 && colors[0][1].name?.trim() &&
    /^\d+$/.test(colors[0][1].id_attribute), "missing shoe size or colour identity");
  let sourceSizes: NonNullable<PilotProduct["sourceSizes"]>;
  if (sizes.length) {
    sourceSizes = sizeOptions(markup, sizes[0][0], sizes[0][1]);
  } else {
    // The legacy BESSY combination carries a colour and an article-size
    // reference but no default size attribute. Check the group-2 picker
    // independently. Never turn the reference suffix into a selected size.
    const [group, shade] = colors[0];
    const prefix = reference + "-";
    requireField(attributes.length === 1 && group === "3" && !!shade.reference?.startsWith(prefix) &&
      /^[A-Za-z0-9.-]+_\d+$/.test(reference), "missing shoe size identity");
    const suffix = shoeSize(shade.reference!.slice(prefix.length));
    sourceSizes = sizeOptions(markup, "2");
    requireField(sourceSizes.length > 1 && sourceSizes.some(s => s.selectable) &&
      sourceSizes.some(s => s.size === suffix), "unverified picker size identity");
  }
  const images = ownImages(p);
  // Keep the exact official colour and the complete commercial name, even if the labels differ.
  const color = colors[0][1].name.trim();
  // Some articles have a numeric suffix after #. Retain it as part of
  // the model code. Older entries can use an exact MODEL COLOUR reference.
  const code = reference.match(/^([A-Za-z0-9][A-Za-z0-9.-]*(?:#(?:\d{2})?)?)_(\d+)$/)?.[1];
  const name = p.name.trim();
  const namedArticle = /^[A-Z0-9][A-Z0-9-]*$/.test(name) &&
    p.link_rewrite === name.toLowerCase() && reference === name + " " + color.toUpperCase();
  requireField(code || namedArticle, "unverified model reference");
  return {
    source: "chie-mihara", brand: "CHIE MIHARA", sourceVerifiedAt: now, discoveredAt: now,
    sourceModelCode: code ?? name, productName: p.name.trim(), productUrl: item.url, color, sourceSizes,
    officialReference: reference, colorId: colors[0][1].id_attribute,
    imageUrl: images[0], images, category, material: null, toeShape: null, heelHeight: null, heelType: null,
    details: null, collectionPath: "/en/footwear-57", collectionLabel: "Footwear",
    sourceCategoryId: p.category, sourceCategoryName: p.category_name, sourceCategoryUrl: CHIE_ROOT,
    hasNewBadge: false, isNewArrivalsCollection: false,
    variants: sourceSizes.map(s => ({ title: p.name + " " + s.displaySize, color, sku: null, imageUrl: images[0] })),
  };
}

const publicHttp: OnboardingHttp = {
  async fetchText(url) {
    const r = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(22_000) });
    return { url: r.url, text: r.ok ? await r.text() : "", status: r.status, ok: r.ok };
  },
};

export function assertChieResponse(url: string, result: Awaited<ReturnType<OnboardingHttp["fetchText"]>>) {
  requireField(result.ok && result.status === 200 && result.url === url, "HTTP " + result.status + " or redirect");
  requireField(result.text.trim().length > 0, "empty source response");
  requireField(!/<title[^>]*>\s*(?:just a moment|access denied|attention required|security check|verify|maintenance|vercel security checkpoint)|cf-chl-|cf-challenge|access denied|attention required|verify (?:that )?you are (?:a )?human/i.test(result.text), "access restricted");
  return result.text;
}

export async function collectChieMihara(http: OnboardingHttp = publicHttp): Promise<CollectionAttemptResult & { closingTotal: number | null }> {
  const now = new Date().toISOString();
  let calls = 0;
  const result: CollectionAttemptResult & { closingTotal: number | null } = {
    closingTotal: null,
    method: "custom-adapter", products: [], errors: [], discoveredLinks: new Set(), pagesTraversed: 0,
    paginationExhausted: false, sourceReportedProductCount: null, collectionsCrawled: [CHIE_ROOT],
  };
  async function load(url: string) {
    requireField(new URL(url).origin === CHIE_ORIGIN && calls < 1250, "URL or request limit");
    if (calls && http === publicHttp) await new Promise(resolve => setTimeout(resolve, 1250));
    result.pagesTraversed = ++calls;
    return assertChieResponse(url, await http.fetchText(url));
  }
  try {
    const { items, total } = await listChieMihara(load);
    result.sourceReportedProductCount = total;
    result.rawProductUrlsDiscovered = items.length;
    result.discoveredLinks = new Set(items.map(i => i.url));
    const products: PilotProduct[] = [];
    const references = new Set<string>();
    const imageIds = new Set<string>();
    requireField(items.length === total && total <= 1200, "invalid listing total");
    for (const item of items) {
      const p = parseChieMiharaProduct(item, await load(item.url), now);
      const reference = p.officialReference;
      requireField(!references.has(reference), "repeated product reference " + reference);
      references.add(reference);
      for (const image of p.images) {
        const id = new URL(image).pathname.split("-")[0];
        requireField(!imageIds.has(id), "gallery image reused by another listing");
        imageIds.add(id);
      }
      products.push(p);
    }
    // The 19-page store can change while details are being read. Recheck the
    // full ordered listing including colour combinations, not just the count.
    const end = await listChieMihara(load);
    requireField(end.total === total && JSON.stringify(end.items) === JSON.stringify(items),
      "listing changed during detail collection");
    result.closingTotal = end.total;
    result.paginationExhausted = true;
    result.products = products;
  } catch (e) {
    result.errors.push(e instanceof Error ? e.message : String(e));
  }
  return result;
}
