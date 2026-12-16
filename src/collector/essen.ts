/** ESSĒN's dedicated public shoe collection. The general Shop also contains jewellery. */
import type { OnboardingHttp } from "../onboarding/http";
import type { FootwearCategory, PilotProduct } from "./types";

export const ESSEN_ROOT = "https://essenthelabel.com/collections/shoes";
const ORIGIN = new URL(ESSEN_ROOT).origin;
const CDN = "https://cdn.shopify.com/s/files/1/0881/8988/";
const LIMIT = 500;
export const ESSEN_MODELS = new Map<string, FootwearCategory>([
  ["derby driver", "OTHER_FOOTWEAR"], ["foundation flat", "BALLERINA"], ["pointed flat", "BALLERINA"],
  ["modern moccasin", "LOAFER"], ["mary jane", "MARY_JANE"], ["riding boot", "BOOT"],
  ["glove boot", "ANKLE_BOOT"], ["city boot", "ANKLE_BOOT"], ["leather lug sole", "ANKLE_BOOT"],
  ["elevated essential", "SANDAL"], ["evening sandal", "SANDAL"], ["strappy sandal", "SANDAL"],
  ["sporty sandal", "SANDAL"], ["sporty slingback", "SLINGBACK"], ["slide", "SANDAL"],
  ["chunky slide", "SANDAL"], ["pool slide", "SANDAL"], ["perfect pump", "PUMP"], ["pump", "PUMP"],
  ["wedge", "WEDGE"],
]);

interface Row {
  id: number; handle: string; title: string; vendor: string; product_type: string; tags: string[];
  options: { name: string; position: number; values: string[] }[];
  variants: { id: number; option1: string; option2: string; option3: string; available: boolean; sku: string | null }[];
  images: { id: number; product_id: number; src: string; variant_ids: number[] }[];
}

function check(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new Error("ESSEN: " + reason);
}

export function essenStorefront(html: string) {
  const markup = html.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ");
  const plain = markup.replace(/<[^>]*>|&nbsp;/gi, " ").replace(/\s+/g, " ");
  const counts = new Set([...plain.matchAll(/\b(\d+)\s+products?\b/gi)].map(m => Number(m[1])));
  const [total] = counts;
  check(counts.size === 1 && total > 0 && total <= LIMIT, "missing or conflicting shoe count");
  const handles = new Set<string>();
  const pages = new Set<number>();
  for (const [, href] of markup.matchAll(/<a\b[^>]*?\shref=["']([^"']+)["']/gi)) {
    let url: URL;
    try { url = new URL(href.replaceAll("&amp;", "&"), ESSEN_ROOT); } catch { continue; }
    if (url.origin !== ORIGIN) continue;
    const handle = url.pathname.match(/\/products\/([\w-]+)\/?$/)?.[1];
    if (handle) handles.add(handle);
    if (url.pathname === "/collections/shoes" && /^\?page=\d+$/.test(url.search)) pages.add(Number(url.searchParams.get("page")));
  }
  return { total, handles, pages };
}

function signature(row: Row) {
  return [row.id, row.handle, row.variants.map(v => v.id), row.images.map(i => i.id)];
}

function model(value: string) {
  return value.toLowerCase().trim().replace(/^the /, "");
}

function convert(rows: Row[], now: string): PilotProduct[] {
  const owners = new Map<string, Set<number>>();
  for (const r of rows) for (const image of r.images) {
    const key = new URL(image.src).pathname;
    if (!owners.has(key)) owners.set(key, new Set());
    owners.get(key)!.add(r.id);
  }
  const variants = new Set<number>(), identities = new Set<string>(), skus = new Set<string>();
  return rows.map(r => {
    check(r.vendor === "ESSĒN" && Number.isSafeInteger(r.id) && r.id > 0 && /^[a-z0-9-]+$/.test(r.handle), "product identity");
    const [style, finish, ...suffix] = r.title.split(" - ");
    const name = model(style), category = ESSEN_MODELS.get(name);
    check(category && r.tags.some(tag => model(tag) === name) && finish?.trim() &&
      (!suffix.length || suffix.join(" - ") === "Limited Edition"), "unknown shoe or finish: " + r.title);
    check(!/\b(men|kids?|bags?|accessories|jewellery|earrings?|belts?|socks?|gift card)\b/i.test([r.product_type, r.title, r.handle].join(" ")), "outside shoes");
    const sourceModelCode = "the-" + name.replaceAll(" ", "-");
    const identity = sourceModelCode + "|" + finish.toLowerCase().trim();
    check(!identities.has(identity), "repeated model and finish");
    identities.add(identity);
    const opts = r.options;
    check(opts.map(o => o.name).join("|") === "Colour|Material|Size" &&
      opts.every((o, i) => o.position === i + 1) && opts[0].values.length === 1 && opts[1].values.length === 1, "option layout");
    const color = opts[0].values[0], material = opts[1].values[0], expected = new Set(opts[2].values);
    check(color?.trim() && material?.trim() && expected.size && expected.size === opts[2].values.length, "empty or duplicate options");
    const ownVariants = new Set<number>();
    const sourceSizes = r.variants.map(v => {
      const size = v.option3;
      check(v.option1 === color && v.option2 === material && typeof v.available === "boolean" &&
        Number.isSafeInteger(v.id) && v.id > 0 && !variants.has(v.id) && /^(3[3-9]|4[0-5])(?:\.5)?$/.test(size) && expected.delete(size),
        "invalid size identity: " + r.handle);
      variants.add(v.id);
      ownVariants.add(v.id);
      const sku = v.sku?.trim() || null;
      if (sku) { check(!skus.has(sku), "repeated SKU"); skus.add(sku); }
      return { size, displaySize: size, sku, selectable: v.available };
    });
    check(!expected.size, "missing sizes");
    const images: string[] = [];
    const paths = new Set<string>();
    for (const image of r.images) {
      const url = new URL(image.src);
      check(image.product_id === r.id && image.src.startsWith(CDN) && url.pathname.startsWith(new URL(CDN).pathname) &&
        image.variant_ids.every(id => ownVariants.has(id)), "image owner mismatch");
      // Some lifestyle photos are reused on different finishes. Never assign them to either gallery.
      if (owners.get(url.pathname)?.size !== 1 || paths.has(url.pathname) || !/\.(?:jpe?g|png|webp|avif)$/i.test(url.pathname)) continue;
      paths.add(url.pathname);
      images.push(image.src);
    }
    check(images.length >= 2, "incomplete gallery: " + r.handle);
    // Storefront finish distinguishes e.g. Burgundy and Red, both normalized to Red in the option.
    return {
      brand: "ESSĒN", source: "essen-the-label", sourceModelCode, sourceSizes, productName: r.title,
      productUrl: ORIGIN + "/products/" + r.handle, category, color: finish, material, imageUrl: images[0], images,
      sourceProductType: r.product_type || style, sourceProductTags: [style, color],
      toeShape: null, heelType: null, heelHeight: null, details: null, discoveredAt: now, sourceVerifiedAt: now,
      collectionPath: "/collections/shoes", collectionLabel: "Shoes", sourceCategoryName: "Shoes",
      sourceCategoryUrl: ESSEN_ROOT, sourceCategoryId: "shoes", hasNewBadge: false, isNewArrivalsCollection: false,
      variants: sourceSizes.map(s => ({ title: r.title + " " + s.size, color: finish, sku: s.sku, imageUrl: images[0] })),
    };
  });
}

const publicHttp: OnboardingHttp = {
  async fetchText(url) {
    const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(25_000) });
    return { url: response.url, status: response.status, ok: response.ok, text: response.ok ? await response.text() : "" };
  },
};

export async function collectEssen(http: OnboardingHttp = publicHttp) {
  const collectedAt = new Date().toISOString();
  let calls = 0;
  const result = {
    slug: "essen-the-label", brand: "ESSĒN", root: ESSEN_ROOT, collectedAt, total: 0, endTotal: 0,
    paginationExhausted: false, products: [] as PilotProduct[], excluded: [] as {url:string;reason:string}[], errors: [] as string[],
  };
  async function read(url: string) {
    if (calls++ && http === publicHttp) await new Promise(resolve => setTimeout(resolve, 1250));
    const r = await http.fetchText(url);
    check(r.status === 200 && r.ok && r.url === url, "HTTP " + r.status + " or redirect");
    check(r.text.trim() && !/<title[^>]*>\s*(just a moment|verify|security check|access denied|attention required)|cf-chl-|verify (?:that )?you are (?:a )?human/i.test(r.text), "empty or restricted response");
    return r.text;
  }
  const readPage = async (p: number) => {
    const { products } = JSON.parse(await read(ESSEN_ROOT + "/products.json?limit=250&page=" + p));
    check(Array.isArray(products) && products.length <= 250, "unexpected feed");
    return products as Row[];
  };
  try {
    const start = essenStorefront(await read(ESSEN_ROOT));
    result.total = start.total;
    const listed = new Set(start.handles);
    let next = start.pages;
    for (let page = 2; next.has(page); page++) {
      check(page <= 15, "listing cap");
      const group = essenStorefront(await read(ESSEN_ROOT + "?page=" + page));
      check(group.total === start.total, "listing total changed");
      group.handles.forEach(handle => listed.add(handle));
      next = group.pages;
    }
    const rows: Row[] = [];
    let first: Row[] = [];
    for (let page = 1; page <= 12; page++) {
      const batch = await readPage(page);
      if (page === 1) first = batch;
      if (!batch.length) { result.paginationExhausted = true; break; }
      rows.push(...batch);
      check(rows.length <= result.total, "collection overflow");
    }
    check(result.paginationExhausted && rows.length === result.total && new Set(rows.map(r => r.id)).size === result.total &&
      new Set(rows.map(r => r.handle)).size === result.total && rows.every(r => listed.has(r.handle)), "collection not reconciled");
    const products = convert(rows, collectedAt);
    const last = essenStorefront(await read(ESSEN_ROOT));
    result.endTotal = last.total;
    check(last.total === start.total && last.handles.size === start.handles.size &&
      [...last.handles].every(h => start.handles.has(h)), "storefront changed");
    check(JSON.stringify((await readPage(1)).map(signature)) === JSON.stringify(first.map(signature)), "feed changed");
    result.products = products;
  } catch (err) {
    result.errors.push(err instanceof Error ? err.message : String(err));
  }
  return result;
}
