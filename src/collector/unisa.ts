import { defaultOnboardingHttp, type OnboardingHttp } from "../onboarding/http";
import type { ProbeResult } from "../onboarding/types";
import type { CollectionAttemptResult } from "./collectWithFallback";
import { inferFootwearCategoryFromSignals } from "./footwearGate";
import type { FootwearCategory, PilotProduct } from "./types";

/** Official storefront locale for this catalog: English, United Kingdom. */
export const UNISA_ORIGIN = "https://www.unisa-europa.com";
export const UNISA_LOCALE = "en-GB";
export const UNISA_FOOTWEAR_PATH = `/${UNISA_LOCALE}/women-shoes/`;
export const UNISA_LISTING_URL = `${UNISA_ORIGIN}${UNISA_FOOTWEAR_PATH}`;
export const UNISA_REQUEST_CAP = 1600;
export const UNISA_BUDGET_MS = 420_000;

const CATEGORY_BY_PATH: Readonly<Record<string, FootwearCategory>> = {
  "/en-GB/women-shoes/ballerinas/": "BALLERINA",
  "/en-GB/women-shoes/Mary-Jane/": "MARY_JANE",
  "/en-GB/women-shoes/court-shoes/": "PUMP",
  "/en-GB/women-shoes/Slingbacks/": "SLINGBACK",
  "/en-GB/women-shoes/Loafers/": "LOAFER",
  "/en-GB/women-shoes/ankle-boots/": "ANKLE_BOOT",
  "/en-GB/women-shoes/boots/": "BOOT",
  "/en-GB/women-shoes/Over-the-knee boots/": "BOOT",
  "/en-GB/hottest/rubber-boots/": "BOOT",
  "/en-GB/women-shoes/Sneakers/": "SNEAKER",
  "/en-GB/women-shoes/sandals/": "SANDAL",
  "/en-GB/women-shoes/heeled-sandals/": "SANDAL",
  "/en-GB/women-shoes/flat-sandals/": "SANDAL",
  "/en-GB/women-shoes/Wedges/": "WEDGE",
  "/en-GB/women-shoes/Mules/": "MULE",
  "/en-GB/women-shoes/Espadrilles/": "OTHER_FOOTWEAR",
};

const CATEGORY_BY_LABEL: Readonly<Record<string, FootwearCategory>> = {
  Ballerinas: "BALLERINA",
  "Mary Jane": "MARY_JANE",
  Pumps: "PUMP",
  Slingbacks: "SLINGBACK",
  Loafers: "LOAFER",
  "Ankle boots": "ANKLE_BOOT",
  Boots: "BOOT",
  "Over-the-knee boots": "BOOT",
  "Rubber Boots": "BOOT",
  Sneakers: "SNEAKER",
  Sandals: "SANDAL",
  "Heeled Sandals": "SANDAL",
  "Flat Sandals": "SANDAL",
  Wedges: "WEDGE",
  Mules: "MULE",
  Espadrilles: "OTHER_FOOTWEAR",
};

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&", quot: "\"", apos: "'", lt: "<", gt: ">", nbsp: " ",
};

export interface UnisaHttp {
  fetchText(url: string): Promise<{ ok: boolean; status: number; url: string; text: string }>;
}

export function unisaStorefrontHttp(http: OnboardingHttp): UnisaHttp {
  return {
    fetchText: (url) => http.fetchText(url, {
      headers: { Cookie: "_lang=en; _pais=GB", "Accept-Language": "en-GB,en;q=0.9" },
      timeoutMs: 25_000,
    }),
  };
}

export async function probeUnisa(http: OnboardingHttp): Promise<ProbeResult> {
  const response = await unisaStorefrontHttp(http).fetchText(UNISA_LISTING_URL);
  const blocked = unisaAccessStopped(response.status, response.text);
  const locale = !blocked && response.ok ? localeError(response.url, response.text, true) : null;
  const listing = !blocked && response.ok && !locale ? parseUnisaListing(response.text) : null;
  const verified = Boolean(listing?.models.size && !listing.errors.length);
  return {
    platform: "EXISTING CAPONE ADAPTER",
    strategy: "html-listing",
    status: verified ? "VALIDATING" : "PRIORITY_BLOCKED",
    sourceUrl: UNISA_ORIGIN,
    locale: UNISA_LOCALE,
    collectionPaths: verified ? [UNISA_FOOTWEAR_PATH] : [],
    footwearPaths: verified ? [UNISA_FOOTWEAR_PATH] : [],
    products: [],
    blocker: verified ? null : blocked
      ? `UNISA_ACCESS:${response.status}`
      : locale ?? listing?.errors[0] ?? `UNISA listing unavailable (HTTP ${response.status})`,
    notes: "Official en-GB women's footwear. Full collection verifies exact product galleries.",
  };
}

export interface UnisaMenuLink {
  label: string;
  path: string;
  href: string;
}

export interface UnisaListingColor {
  colorId: number;
  nameUrl: string;
  discounted: boolean;
}

export interface UnisaListingModel {
  id: number;
  name: string;
  url: string;
  colors: Map<number, UnisaListingColor>;
  newBadge: boolean;
}

export interface UnisaListing {
  models: Map<number, UnisaListingModel>;
  orderedCards: Array<{ id: number; colorId: number | null }>;
  productsLeftOrder: number[];
  productsLeftPresent: boolean;
  signature: string;
  errors: string[];
}

interface ProductColor {
  colorId: number;
  token: string;
  images: string[];
  material: string | null;
  heelHeight: string | null;
  toeShape: string | null;
}

interface ParsedProduct {
  id: number;
  sku: string;
  name: string;
  crumbs: string[];
  colors: ProductColor[];
  selectedColorId: number | null;
  errors: string[];
}

export interface UnisaExcludedColorway {
  modelId: number;
  sku: string;
  colorId: number;
  color: string;
  url: string;
  name: string;
  reason: "outlet-only" | "not-footwear";
  galleryImages: number;
  crumbs: string[];
}

export interface UnisaCollectionResult extends CollectionAttemptResult {
  requests: number;
  accessStopped: boolean;
  firstPageConfirmed: boolean;
  listingModels: number;
  listingColorways: number;
  footwearListingColorways: number;
  excludedBags: number;
  excludedCare: number;
  excludedByProductPage: number;
  excludedColorways: UnisaExcludedColorway[];
  salePricedListingColorways: number;
  outlet: SurfaceCount;
  blackFriday: SurfaceCount;
  newIn: SurfaceCount;
  shoeCareModels: number;
  officialCategories: Array<{ label: string; path: string; models: number; colorways: number }>;
}

interface SurfaceCount {
  models: number;
  colorways: number;
  overlapModels: number;
  onlyModels: number;
}

interface CollectState {
  requests: number;
  accessStopped: boolean;
  errors: string[];
  stop: boolean;
}

const emptySurface = (): SurfaceCount => ({ models: 0, colorways: 0, overlapModels: 0, onlyModels: 0 });

function decode(value: string): string {
  return value.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
    if (!name.startsWith("#")) return ENTITIES[name.toLowerCase()] ?? entity;
    const code = /^#x/i.test(name) ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  });
}

function textOf(value: string): string {
  return decode(value.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function parseHref(href: string): URL | null {
  try {
    return new URL(href.replace(/ /g, "%20"), UNISA_ORIGIN);
  } catch {
    return null;
  }
}

export function unisaLocalePath(href: string): string | null {
  const url = parseHref(href);
  if (!url || url.origin !== UNISA_ORIGIN) return null;
  const path = decodeURIComponent(url.pathname);
  if (!path.startsWith(`/${UNISA_LOCALE}/`)) return null;
  return path.endsWith("/") ? path : `${path}/`;
}

export function unisaImageUrl(value: string): string | null {
  const match = value.match(/\/uploads\/([^?#"]+)/i);
  if (!match?.[1]) return null;
  const file = decodeURIComponent(match[1]).replace(/^\/+/, "");
  if (!/\.(?:jpe?g|png|webp)$/i.test(file)) return null;
  if (/^-[0-9a-f]+\.(?:jpe?g|png|webp)$/i.test(file)) return null;
  return `${UNISA_ORIGIN}/uploads/${file}`;
}

export function isUnisaNonFootwear(name: string, url = ""): "bag" | "care" | null {
  if (/\/handbags\//i.test(url)) return "bag";
  if (/\/shoe-care\//i.test(url)) return "care";
  if (/\b(bags?|handbag|clutch|purse|wallet|shopper|tote|pouch|crossbody|hobo|scarves|scarf|hats?)\b/i.test(name)) return "bag";
  if (
    /\b(lotion|repairer|microfibre|waterproofing|polishing brush|shoe care|leather soles|cotton socks)\b/i.test(name) ||
    /\bcream to protect\b/i.test(name) ||
    /\b(cloth|brush)\b/i.test(name)
  ) return "care";
  return null;
}

export function unisaAccessStopped(status: number, text: string): boolean {
  if (status === 401 || status === 403 || status === 429) return true;
  if (status === 202 && /challenge/i.test(text)) return true;
  const title = text.match(/<title>([^<]*)<\/title>/i)?.[1] ?? "";
  if (/attention required|just a moment|access denied/i.test(title)) return true;
  return /cf-challenge|challenge-platform/i.test(text) && /verify you are human|attention required/i.test(text);
}

function localeError(url: string, text: string, html: boolean): string | null {
  const parsed = parseHref(url);
  if (!parsed || parsed.origin !== UNISA_ORIGIN || !decodeURIComponent(parsed.pathname).startsWith(`/${UNISA_LOCALE}/`)) {
    return "UNISA_LOCALE";
  }
  if (!html) return null;
  if (!/<html\b[^>]*\blang="en"/i.test(text)) return "UNISA_LOCALE";
  if (!/web_country:\s*"GB"/.test(text) || !/web_language:\s*"en"/.test(text)) return "UNISA_LOCALE";
  return null;
}

function submenu(html: string, parentHref: string): string {
  const anchor = html.indexOf(`class="titulo-box" href="${parentHref}"`);
  if (anchor < 0) return "";
  const box = html.indexOf("subelements-menu-box", anchor);
  if (box < 0 || box - anchor > 4000) return "";
  const next = html.indexOf('class="element-menu', box + 20);
  return html.slice(box, next < 0 ? box + 30000 : next);
}

function menuLinks(chunk: string): UnisaMenuLink[] {
  const links: UnisaMenuLink[] = [];
  const pattern = /<a\b(?=[^>]*\bclass="[^"]*titulo-submenu)[^>]*\bhref="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  for (const match of chunk.matchAll(pattern)) {
    const label = textOf(match[2]?.match(/class="titulo-value"[^>]*>([^<]*)/i)?.[1] ?? "");
    const href = match[1] ?? "";
    const path = unisaLocalePath(href);
    if (!label || !path) continue;
    links.push({ label, path, href: parseHref(href)?.href ?? href });
  }
  return links;
}

export function parseUnisaMenu(html: string): {
  footwear: UnisaMenuLink[];
  shoeCare: UnisaMenuLink | null;
  outlet: UnisaMenuLink[];
  blackFriday: UnisaMenuLink | null;
  newIn: UnisaMenuLink | null;
  errors: string[];
} {
  const errors: string[] = [];
  const women = menuLinks(submenu(html, `${UNISA_ORIGIN}/${UNISA_LOCALE}/women-shoes/`));
  if (!women.some((link) => link.label === "See all" && link.path === "/en-GB/women-shoes/")) {
    errors.push("UNISA_MENU_MISSING");
  }
  const footwear: UnisaMenuLink[] = [];
  let shoeCare: UnisaMenuLink | null = null;
  for (const link of women) {
    if (link.path === "/en-GB/women-shoes/" || link.label === "See all") continue;
    if (link.label === "Shoe Care" || link.path.includes("/shoe-care/")) {
      shoeCare = link;
      continue;
    }
    if (!CATEGORY_BY_PATH[link.path]) errors.push(`UNISA_UNMAPPED_CATEGORY:${link.path}`);
    else footwear.push(link);
  }
  const outlet = menuLinks(submenu(html, `${UNISA_ORIGIN}/${UNISA_LOCALE}/outlet/`)).filter((link) =>
    /women/i.test(link.path) && !/handbag/i.test(link.path) && !link.href.includes("param1="),
  );
  const blackFriday = html.includes(`/${UNISA_LOCALE}/hottest/black-friday/`)
    ? { label: "Black Friday", path: "/en-GB/hottest/black-friday/", href: `${UNISA_ORIGIN}/${UNISA_LOCALE}/hottest/black-friday/` }
    : null;
  const newInHref = html.match(/href="(https:\/\/www\.unisa-europa\.com\/en-GB\/hottest\/Hottest-this-month\/)"[\s\S]{0,240}?titulo-value"\s*>\s*New In/i)?.[1];
  const newIn = newInHref
    ? { label: "New In", path: "/en-GB/hottest/Hottest-this-month/", href: newInHref }
    : null;
  return { footwear, shoeCare, outlet, blackFriday, newIn, errors };
}

function jsonArrayAt(html: string, marker: string): { present: boolean; invalid: boolean; value: unknown[] } {
  let present = false;
  let invalid = false;
  let value: unknown[] = [];
  let from = 0;
  while (from < html.length) {
    const at = html.indexOf(marker, from);
    if (at < 0) break;
    let cursor = at + marker.length;
    while (html[cursor] === " " || html[cursor] === "\n") cursor += 1;
    if (html[cursor] !== "[") {
      from = at + marker.length;
      continue;
    }
    present = true;
    let depth = 0;
    let inString = false;
    let escaped = false;
    let end = -1;
    for (let index = cursor; index < html.length; index += 1) {
      const char = html[index];
      if (inString) {
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === "\"") inString = false;
        continue;
      }
      if (char === "\"") {
        inString = true;
        continue;
      }
      if (char === "[") depth += 1;
      else if (char === "]") {
        depth -= 1;
        if (depth === 0) {
          end = index + 1;
          break;
        }
      }
    }
    if (end > cursor) {
      try {
        value = JSON.parse(html.slice(cursor, end)) as unknown[];
      } catch {
        invalid = true;
      }
    }
    from = at + marker.length;
  }
  return { present, invalid, value };
}

function modelUrl(value: unknown, id: number): string {
  const raw = typeof value === "string" ? value.split("?")[0] ?? "" : "";
  const url = parseHref(raw);
  if (url && new RegExp(`-${id}/?$`).test(decodeURIComponent(url.pathname))) return url.href.split("?")[0] ?? url.href;
  return "";
}

function colorToken(value: string): string {
  const spaced = value.replace(/\+/g, " ");
  let decoded = spaced;
  try {
    decoded = decodeURIComponent(spaced);
  } catch {
    decoded = spaced;
  }
  return decoded.trim().replace(/\s+/g, " ").toUpperCase();
}

function rememberColor(
  model: UnisaListingModel,
  colorId: number,
  nameUrl: string,
  discounted: boolean,
  errors: string[],
): void {
  const token = colorToken(nameUrl);
  const current = model.colors.get(colorId);
  if (current && token && current.nameUrl && current.nameUrl !== token) {
    errors.push(`UNISA_COLOR_CONFLICT:${model.id}:${colorId}`);
  }
  model.colors.set(colorId, {
    colorId,
    nameUrl: token || current?.nameUrl || "",
    discounted: Boolean(current?.discounted || discounted),
  });
}

function ensureModel(models: Map<number, UnisaListingModel>, id: number): UnisaListingModel {
  const current = models.get(id);
  if (current) return current;
  const created: UnisaListingModel = { id, name: "", url: "", colors: new Map(), newBadge: false };
  models.set(id, created);
  return created;
}

export function parseUnisaListing(html: string): UnisaListing {
  const errors: string[] = [];
  const models = new Map<number, UnisaListingModel>();
  const orderedCards: Array<{ id: number; colorId: number | null }> = [];
  const parts = html.split(/<li id="product-(\d+)" class="([^"]*)">/);
  for (let index = 1; index + 2 < parts.length; index += 3) {
    const id = Number(parts[index]);
    const classes = parts[index + 1] ?? "";
    const body = parts[index + 2] ?? "";
    if (!classes.includes("product") || classes.includes("full-width")) continue;
    const href = body.match(/class="product-name-wrapper"\s+href="([^"]+)"/i)?.[1]
      ?? body.match(/class="image-wrapper[^"]*"\s+href="([^"]+)"/i)?.[1]
      ?? "";
    const name = textOf(body.match(/class="product-name">([\s\S]*?)<\/h3>/i)?.[1] ?? "");
    const colorMatch = body.match(/data-color="(\d+)"[^>]*data-colorname="([^"]*)"/i);
    const colorId = colorMatch ? Number(colorMatch[1]) : null;
    orderedCards.push({ id, colorId });
    const model = ensureModel(models, id);
    if (name) model.name = name;
    const resolved = modelUrl(href, id);
    if (resolved) model.url = resolved;
    if (colorId != null) {
      const query = parseHref(href)?.searchParams.get("color") ?? colorMatch?.[2] ?? "";
      rememberColor(model, colorId, query, /product-price discount/i.test(body), errors);
    } else if (!isUnisaNonFootwear(name, href)) {
      errors.push(`UNISA_CARD_COLOR:${id}`);
    }
    if (/\bclass="[^"]*\bnew\b/i.test(body) || />\s*New\s*</i.test(body)) model.newBadge = true;
  }

  const payload = jsonArrayAt(html, "productsLeft = ");
  const productsLeftOrder: number[] = [];
  if (payload.invalid) errors.push("UNISA_PRODUCTS_LEFT_INVALID");
  if (!payload.present) errors.push("UNISA_PRODUCTS_LEFT_MISSING");
  for (const entry of payload.value) {
    if (!entry || typeof entry !== "object") {
      errors.push("UNISA_PRODUCTS_LEFT_ENTRY");
      continue;
    }
    const record = entry as Record<string, unknown>;
    const id = Number(record.id);
    if (!Number.isInteger(id)) {
      errors.push("UNISA_PRODUCTS_LEFT_ENTRY");
      continue;
    }
    productsLeftOrder.push(id);
    const model = ensureModel(models, id);
    if (typeof record.name === "string" && record.name.trim()) model.name = textOf(record.name);
    const resolved = modelUrl(record.url, id);
    if (resolved) model.url = resolved;
    const tags = Array.isArray(record.tags) ? record.tags : [];
    if (tags.some((tag) => tag && typeof tag === "object" && textOf(String((tag as { text?: unknown }).text ?? "")) === "New")) {
      model.newBadge = true;
    }
    const price = record.price && typeof record.price === "object" ? record.price as { percent?: unknown } : {};
    const discounted = Number(price.percent) > 0;
    const colors = record.colors && typeof record.colors === "object" ? record.colors as Record<string, unknown> : {};
    for (const color of Object.values(colors)) {
      if (!color || typeof color !== "object") continue;
      const item = color as { idColor?: unknown; nameUrl?: unknown };
      const colorId = Number(item.idColor);
      if (!Number.isInteger(colorId)) continue;
      rememberColor(model, colorId, String(item.nameUrl ?? ""), discounted, errors);
    }
  }

  const signature = [
    orderedCards.map((card) => `${card.id}:${card.colorId ?? ""}`).join(","),
    productsLeftOrder.map((id) => {
      const colors = [...(models.get(id)?.colors.keys() ?? [])].sort((a, b) => a - b).join(".");
      return `${id}:${colors}`;
    }).join(","),
  ].join("#");
  return { models, orderedCards, productsLeftOrder, productsLeftPresent: payload.present, signature, errors };
}

function compositionFields(html: string): { material: string | null; heelHeight: string | null; toeShape: string | null; token: string } {
  const text = textOf(html.match(/js-composition[\s\S]*?<\/div>/i)?.[0] ?? html);
  const color = text.match(/Color:\s*([^(]+?)(?:\s*\(([^)]*)\))?\s*$/i);
  return {
    material: text.match(/Outer material:\s*([^]+?)(?:\s+Inner material:|\s+Sole:|\s+Heel height:|\s+Toecap:|\s+Color:|$)/i)?.[1]?.trim() ?? null,
    heelHeight: text.match(/Heel height:\s*([^]+?)(?:\s+Toecap:|\s+Color:|$)/i)?.[1]?.trim() ?? null,
    toeShape: text.match(/Toecap:\s*([^]+?)(?:\s+Color:|$)/i)?.[1]?.trim() ?? null,
    token: colorToken(color?.[1] ?? ""),
  };
}

function galleryFor(html: string, slug: string): string[] {
  const scoped = html.match(/<div class="images-product">([\s\S]*?)(?:<div class="product-detail"|$)/i)?.[1] ?? html;
  const images: string[] = [];
  for (const match of scoped.matchAll(/<a\b[^>]*\bhref="([^"]+)"/gi)) {
    const image = unisaImageUrl(match[1] ?? "");
    const file = image?.split("/").pop()?.toLowerCase() ?? "";
    if (!image || !file.includes(slug) || images.includes(image)) continue;
    images.push(image);
  }
  return images;
}

export function parseUnisaProductPage(html: string, pageUrl: string): ParsedProduct {
  const errors: string[] = [];
  const slug = decodeURIComponent(parseHref(pageUrl)?.pathname ?? "").match(/\/([a-z0-9-]+)-(\d+)\/?$/i);
  const id = Number(slug?.[2]);
  const expectedSku = (slug?.[1] ?? "").toUpperCase().replace(/-/g, "_");
  const sku = textOf(html.match(/itemprop="sku"\s+content="([^"]+)"/i)?.[1] ?? "");
  const reference = textOf(html.match(/class="product-reference">([^<]*)</i)?.[1] ?? "");
  const productId = Number(html.match(/id="idProduct"\s+value="(\d+)"/i)?.[1]);
  if (!slug || !Number.isInteger(id) || sku !== expectedSku || (reference && reference !== sku) || productId !== id) {
    errors.push(`UNISA_MODEL_CODE:${slug?.[2] ?? "missing"}`);
  }
  const crumbs = [...html.matchAll(/itemprop="name"[^>]*>([^<]*)</gi)].map((match) => textOf(match[1] ?? "")).filter(Boolean);
  const name = textOf(html.match(/<h1 class="product-title[^"]*">([^<]*)<\/h1>/i)?.[1] ?? "") || crumbs.at(-1) || "";
  const selectedColorId = Number(html.match(/class="[^"]*product-color[^"]*selected[^"]*"[^>]*data-id="(\d+)"/i)?.[1]
    ?? html.match(/data-id="(\d+)"[^>]*class="[^"]*product-color[^"]*selected/i)?.[1]);
  const colorIds = [...html.matchAll(/class="[^"]*\bproduct-color\b[^"]*"[^>]*data-id="(\d+)"/gi)].map((match) => Number(match[1]));
  const fields = compositionFields(html);
  const images = slug?.[1] ? galleryFor(html, slug[1].toLowerCase()) : [];
  const colors: ProductColor[] = Number.isInteger(selectedColorId) ? [{
    colorId: selectedColorId,
    token: fields.token,
    images,
    material: fields.material,
    heelHeight: fields.heelHeight,
    toeShape: fields.toeShape,
  }] : [];
  if (!colors.length || colorIds.length === 0) errors.push(`UNISA_COLORS:${id || "missing"}`);
  return {
    id,
    sku,
    name,
    crumbs,
    colors,
    selectedColorId: Number.isInteger(selectedColorId) ? selectedColorId : null,
    errors,
  };
}

function colorResponse(text: string): { imagesHtml: string; features: string } | null {
  if (!text.trim().startsWith("{")) return { imagesHtml: text, features: text };
  try {
    const parsed = JSON.parse(text) as { data?: { images?: unknown; features?: unknown } };
    return { imagesHtml: String(parsed.data?.images ?? ""), features: String(parsed.data?.features ?? "") };
  } catch {
    return null;
  }
}

/** Images the official color response actually contains, including a short gallery. */
export function countUnisaColorImages(text: string, slug: string): number {
  const response = colorResponse(text);
  return response ? galleryFor(response.imagesHtml, slug).length : 0;
}

export function parseUnisaColorAjax(text: string, slug: string, colorId: number): ProductColor | null {
  const response = colorResponse(text);
  if (!response) return null;
  const fields = compositionFields(response.features);
  const images = galleryFor(response.imagesHtml, slug);
  if (!fields.token || images.length < 2) return null;
  return { colorId, token: fields.token, images, material: fields.material, heelHeight: fields.heelHeight, toeShape: fields.toeShape };
}

function categoryFromCrumbs(crumbs: string[]): { label: string; category: FootwearCategory } | "exclude" | null {
  const labels = crumbs.filter((crumb) => crumb !== "Unisa" && crumb !== "Women's shoes");
  const silhouette = [...labels].reverse().find((label) => CATEGORY_BY_LABEL[label]);
  if (silhouette && CATEGORY_BY_LABEL[silhouette]) return { label: silhouette, category: CATEGORY_BY_LABEL[silhouette] };
  if (labels.some((label) => /handbag|shoe care|purse|wallet|outlet/i.test(label))) return "exclude";
  return null;
}

function listingIdentity(listing: UnisaListing): string {
  const ids = new Set<string>();
  for (const [id, model] of listing.models) {
    if (model.colors.size === 0) ids.add(`${id}:`);
    for (const colorId of model.colors.keys()) ids.add(`${id}:${colorId}`);
  }
  return [...ids].sort().join(",");
}

function countSurface(listing: UnisaListing, footwearIds: Set<number>): SurfaceCount {
  const ids = [...listing.models.keys()];
  return {
    models: ids.length,
    colorways: [...listing.models.values()].reduce((sum, model) => sum + model.colors.size, 0),
    overlapModels: ids.filter((id) => footwearIds.has(id)).length,
    onlyModels: ids.filter((id) => !footwearIds.has(id)).length,
  };
}

export function unisaRefreshDecision(input: {
  coverageFull: boolean;
  qualityOk: boolean;
  qualityCompleteness: string | null;
  firstPageConfirmed: boolean;
  accessStopped: boolean;
}): "accept" | "retain-last-good" {
  if (input.coverageFull && input.qualityOk && input.qualityCompleteness === "FULL" && input.firstPageConfirmed && !input.accessStopped) {
    return "accept";
  }
  return "retain-last-good";
}

function emptyResult(state: CollectState, extra: Partial<UnisaCollectionResult> = {}): UnisaCollectionResult {
  return {
    products: [],
    discoveredLinks: new Set(),
    errors: state.errors,
    method: "custom-adapter",
    pagesTraversed: 0,
    rawProductUrlsDiscovered: 0,
    duplicateCount: 0,
    paginationExhausted: false,
    sourceReportedProductCount: null,
    hitCollectionCrawlCap: state.errors.some((error) => error.startsWith("UNISA_REQUEST_BUDGET")),
    collectionsCrawled: [],
    requests: state.requests,
    accessStopped: state.accessStopped,
    firstPageConfirmed: false,
    listingModels: 0,
    listingColorways: 0,
    footwearListingColorways: 0,
    excludedBags: 0,
    excludedCare: 0,
    excludedByProductPage: 0,
    excludedColorways: [],
    salePricedListingColorways: 0,
    outlet: emptySurface(),
    blackFriday: emptySurface(),
    newIn: emptySurface(),
    shoeCareModels: 0,
    officialCategories: [],
    ...extra,
  };
}

export async function collectUnisa(options: {
  http?: UnisaHttp;
  concurrency?: number;
  requestCap?: number;
  budgetMs?: number;
  now?: () => number;
  log?: (message: string) => void;
} = {}): Promise<UnisaCollectionResult> {
  const http = options.http ?? unisaStorefrontHttp(defaultOnboardingHttp);
  const cap = options.requestCap ?? UNISA_REQUEST_CAP;
  const budgetMs = options.budgetMs ?? UNISA_BUDGET_MS;
  const started = (options.now ?? Date.now)();
  const now = options.now ?? Date.now;
  const state: CollectState = { requests: 0, accessStopped: false, errors: [], stop: false };

  const fetchPage = async (url: string, html: boolean, attempt = 0): Promise<{ url: string; text: string } | null> => {
    if (state.stop) return null;
    if (state.requests >= cap) {
      state.errors.push(`UNISA_REQUEST_BUDGET:${cap}`);
      state.stop = true;
      return null;
    }
    if (now() - started > budgetMs) {
      state.errors.push(`UNISA_TIME_BUDGET:${budgetMs}`);
      state.stop = true;
      return null;
    }
    state.requests += 1;
    const response = await http.fetchText(url);
    if (unisaAccessStopped(response.status, response.text)) {
      state.accessStopped = true;
      state.stop = true;
      state.errors.push(`UNISA_ACCESS:${response.status}`);
      return null;
    }
    if (!response.ok || !response.text.trim()) {
      if ((response.status === 0 || response.status >= 500) && attempt < 2) return fetchPage(url, html, attempt + 1);
      state.errors.push(`UNISA_HTTP:${response.status}:${url}`);
      state.stop = true;
      return null;
    }
    const locale = localeError(response.url || url, response.text, html && !response.text.trim().startsWith("{"));
    if (locale) {
      state.errors.push(`${locale}:${response.url || url}`);
      state.stop = true;
      return null;
    }
    return { url: response.url || url, text: response.text };
  };

  const listingPage = await fetchPage(UNISA_LISTING_URL, true);
  if (!listingPage) return emptyResult(state);
  const menu = parseUnisaMenu(listingPage.text);
  const listing = parseUnisaListing(listingPage.text);
  state.errors.push(...menu.errors, ...listing.errors);
  if (state.errors.length || state.stop) return emptyResult(state, { listingModels: listing.models.size });

  const listings = new Map<string, UnisaListing>([["/en-GB/women-shoes/", listing]]);
  for (const link of menu.footwear) {
    const page = await fetchPage(link.href, true);
    if (!page) return emptyResult(state);
    const parsed = parseUnisaListing(page.text);
    state.errors.push(...parsed.errors.map((error) => `${error}:${link.path}`));
    listings.set(link.path, parsed);
    if (state.stop) return emptyResult(state);
  }
  if (state.errors.length) return emptyResult(state);

  const exclusionPages: Array<{ key: "shoeCare" | "outlet" | "blackFriday" | "newIn"; href: string }> = [];
  if (menu.shoeCare) exclusionPages.push({ key: "shoeCare", href: menu.shoeCare.href });
  for (const link of menu.outlet) exclusionPages.push({ key: "outlet", href: link.href });
  if (menu.blackFriday) exclusionPages.push({ key: "blackFriday", href: menu.blackFriday.href });
  if (menu.newIn) exclusionPages.push({ key: "newIn", href: menu.newIn.href });
  const exclusionListings = { shoeCare: [] as UnisaListing[], outlet: [] as UnisaListing[], blackFriday: [] as UnisaListing[], newIn: [] as UnisaListing[] };
  for (const pageLink of exclusionPages) {
    const page = await fetchPage(pageLink.href, true);
    if (!page) return emptyResult(state);
    const parsed = parseUnisaListing(page.text);
    state.errors.push(...parsed.errors.map((error) => `${error}:${pageLink.href}`));
    exclusionListings[pageLink.key].push(parsed);
    if (state.stop) return emptyResult(state);
  }
  if (state.errors.length) return emptyResult(state);

  const merged = new Map<number, UnisaListingModel>();
  let duplicateCount = 0;
  for (const parsed of listings.values()) {
    for (const model of parsed.models.values()) {
      const target = ensureModel(merged, model.id);
      if (!target.name && model.name) target.name = model.name;
      if (!target.url && model.url) target.url = model.url;
      target.newBadge = target.newBadge || model.newBadge;
      for (const color of model.colors.values()) {
        if (target.colors.has(color.colorId)) duplicateCount += 1;
        rememberColor(target, color.colorId, color.nameUrl, color.discounted, state.errors);
      }
    }
  }
  if (state.errors.length) return emptyResult(state);

  let excludedBags = 0;
  let excludedCare = 0;
  const candidates: UnisaListingModel[] = [];
  for (const model of merged.values()) {
    const kind = isUnisaNonFootwear(model.name, model.url);
    if (kind === "bag") {
      excludedBags += 1;
      continue;
    }
    if (kind === "care") {
      excludedCare += 1;
      continue;
    }
    if (!model.url || model.colors.size === 0) {
      state.errors.push(`UNISA_IDENTITY:${model.id}`);
      continue;
    }
    candidates.push(model);
  }
  if (state.errors.length) return emptyResult(state, { excludedBags, excludedCare });

  const footwearIds = new Set(candidates.map((model) => model.id));
  const seenColorways = new Set<string>();
  let footwearListingColorways = 0;
  let salePricedListingColorways = 0;
  for (const model of candidates) {
    for (const color of model.colors.values()) {
      const key = `${model.id}:${color.colorId}`;
      if (seenColorways.has(key)) continue;
      seenColorways.add(key);
      footwearListingColorways += 1;
      if (color.discounted) salePricedListingColorways += 1;
    }
  }

  const products: PilotProduct[] = [];
  const discovered = new Set<string>();
  const excludedModels = new Set<number>();
  const excludedColorways: UnisaExcludedColorway[] = [];
  let excludedByProductPage = 0;
  const acceptedKeys = new Set<string>();
  const concurrency = Math.max(1, options.concurrency ?? 4);
  let cursor = 0;
  const discoveredAt = new Date(started).toISOString();

  const collectModel = async (model: UnisaListingModel): Promise<void> => {
    if (state.stop || state.errors.length >= 25) return;
    const page = await fetchPage(model.url, true);
    if (!page) return;
    const slug = decodeURIComponent(parseHref(model.url)?.pathname ?? "").match(/\/([a-z0-9-]+)-\d+\/?$/i)?.[1]?.toLowerCase() ?? "";
    const parsed = parseUnisaProductPage(page.text, page.url || model.url);
    if (parsed.errors.length || parsed.id !== model.id) {
      state.errors.push(...(parsed.errors.length ? parsed.errors : [`UNISA_MODEL_CODE:${model.id}`]));
      return;
    }
    const crumbCategory = categoryFromCrumbs(parsed.crumbs);
    const namedNonFootwear = isUnisaNonFootwear(parsed.name, model.url);
    if (crumbCategory === "exclude" || namedNonFootwear) {
      excludedModels.add(model.id);
      excludedByProductPage += 1;
      const outletOnly = parsed.crumbs.some((crumb) => /\boutlet\b/i.test(crumb)) && !namedNonFootwear;
      const reason = outletOnly ? "outlet-only" : "not-footwear";
      for (const [colorId, listed] of model.colors) {
        let galleryImages = colorId === parsed.selectedColorId ? parsed.colors[0]?.images.length ?? 0 : 0;
        if (colorId !== parsed.selectedColorId) {
          const ajax = await fetchPage(`${model.url}?color=${colorId}&type=ajax`, false);
          galleryImages = ajax ? countUnisaColorImages(ajax.text, slug) : 0;
          if (state.stop) return;
        }
        const token = listed.nameUrl || parsed.colors.find((color) => color.colorId === colorId)?.token || "";
        excludedColorways.push({
          modelId: model.id,
          sku: token ? `${parsed.sku}-${token}` : parsed.sku,
          colorId,
          color: token,
          url: token ? `${model.url}?color=${encodeURIComponent(token)}` : model.url,
          name: parsed.name,
          reason,
          galleryImages,
          crumbs: parsed.crumbs,
        });
      }
      return;
    }
    let category = crumbCategory?.category ?? null;
    let label = crumbCategory?.label ?? "Women's shoes";
    if (!category) {
      category = inferFootwearCategoryFromSignals({
        title: parsed.name,
        productType: "Women's shoes",
        collectionPath: "/en-GB/women-shoes/",
        fromVerifiedFootwearCollection: true,
      });
      if (!category) {
        state.errors.push(`UNISA_CATEGORY:${model.id}`);
        return;
      }
    }
    const colors = new Map<number, ProductColor>(parsed.colors.map((color) => [color.colorId, color]));
    for (const colorId of model.colors.keys()) {
      if (colors.has(colorId) || colorId === parsed.selectedColorId) continue;
      const ajax = await fetchPage(`${model.url}?color=${colorId}&type=ajax`, false);
      if (!ajax) return;
      const color = parseUnisaColorAjax(ajax.text, slug, colorId);
      if (!color) {
        state.errors.push(`UNISA_GALLERY:${model.id}:${colorId}`);
        return;
      }
      colors.set(colorId, color);
    }
    for (const [colorId, color] of colors) {
      const token = model.colors.get(colorId)?.nameUrl || color.token;
      if (color.images.length < 2 || !token) {
        state.errors.push(`UNISA_GALLERY:${model.id}:${colorId}`);
        continue;
      }
      const productUrl = `${model.url}?color=${encodeURIComponent(token)}`;
      const path = menu.footwear.find((link) => link.label === label)?.path ?? "/en-GB/women-shoes/";
      const product: PilotProduct = {
        source: "unisa",
        brand: "UNISA",
        productName: parsed.name,
        productUrl,
        imageUrl: color.images[0] ?? null,
        images: color.images,
        category,
        color: token,
        material: color.material,
        toeShape: color.toeShape,
        heelType: null,
        heelHeight: color.heelHeight,
        details: null,
        discoveredAt,
        sourceModelCode: parsed.sku,
        sourceProductType: label,
        sourceProductTags: ["Women"],
        sourceCategoryName: label,
        sourceCategoryPath: path,
        sourceCategoryUrl: `${UNISA_ORIGIN}${path.replace(/ /g, "%20")}`,
        collectionPath: path,
        collectionLabel: label,
        hasNewBadge: model.newBadge,
        isNewArrivalsCollection: false,
        variants: [{ title: parsed.name, color: token, sku: `${parsed.sku}-${token}`, imageUrl: color.images[0] ?? null, images: color.images }],
      };
      products.push(product);
      discovered.add(productUrl);
      acceptedKeys.add(`${model.id}:${colorId}`);
    }
  };

  const workers = Array.from({ length: Math.min(concurrency, candidates.length) }, async () => {
    while (cursor < candidates.length && !state.stop && state.errors.length < 25) {
      const model = candidates[cursor];
      cursor += 1;
      if (!model) return;
      await collectModel(model);
      if (options.log && products.length > 0 && products.length % 50 === 0) options.log(`verified ${products.length} colorways`);
    }
  });
  if (candidates.length) await Promise.all(workers);
  if (state.errors.length >= 25 && !state.errors.some((error) => error.startsWith("UNISA_ERROR_CAP"))) {
    state.errors.push("UNISA_ERROR_CAP:25");
  }

  let firstPageConfirmed = false;
  if (!state.stop && state.errors.length === 0) {
    const repeated = await fetchPage(UNISA_LISTING_URL, true);
    if (repeated) {
      const again = parseUnisaListing(repeated.text);
      firstPageConfirmed = listingIdentity(again) === listingIdentity(listing) && again.errors.length === 0;
      if (!firstPageConfirmed) state.errors.push("UNISA_FIRST_PAGE_CHANGED");
    }
  }

  for (const model of candidates) {
    if (state.errors.length || excludedModels.has(model.id)) continue;
    for (const colorId of model.colors.keys()) {
      if (!acceptedKeys.has(`${model.id}:${colorId}`)) state.errors.push(`UNISA_COLOR_NOT_ON_PRODUCT:${model.id}:${colorId}`);
    }
  }

  const officialCategories = menu.footwear.map((link) => {
    const parsed = listings.get(link.path);
    const ids = new Set([...(parsed?.models.keys() ?? [])].filter((id) => footwearIds.has(id)));
    const colorways = [...(parsed?.models.values() ?? [])]
      .filter((model) => footwearIds.has(model.id))
      .reduce((sum, model) => sum + model.colors.size, 0);
    return { label: link.label, path: link.path, models: ids.size, colorways };
  });
  const combine = (pages: UnisaListing[]): SurfaceCount => pages.reduce((sum, page) => {
    const next = countSurface(page, footwearIds);
    return {
      models: sum.models + next.models,
      colorways: sum.colorways + next.colorways,
      overlapModels: sum.overlapModels + next.overlapModels,
      onlyModels: sum.onlyModels + next.onlyModels,
    };
  }, emptySurface());

  const exhausted = state.errors.length === 0 && !state.stop && firstPageConfirmed;
  const hardFailure = state.accessStopped || state.errors.some((error) => error !== "UNISA_FIRST_PAGE_CHANGED");
  products.sort((a, b) => a.productUrl.localeCompare(b.productUrl));
  return {
    products: hardFailure ? [] : products,
    discoveredLinks: discovered,
    errors: state.errors,
    method: "custom-adapter",
    pagesTraversed: 1 + menu.footwear.length,
    rawProductUrlsDiscovered: exhausted ? products.length : 0,
    duplicateCount,
    paginationExhausted: exhausted,
    sourceReportedProductCount: exhausted ? products.length : null,
    hitCollectionCrawlCap: state.errors.some((error) => error.startsWith("UNISA_REQUEST_BUDGET")),
    collectionsCrawled: ["/en-GB/women-shoes/", ...menu.footwear.map((link) => link.path)],
    requests: state.requests,
    accessStopped: state.accessStopped,
    firstPageConfirmed,
    listingModels: merged.size,
    listingColorways: [...merged.values()].reduce((sum, model) => sum + model.colors.size, 0),
    footwearListingColorways,
    excludedBags,
    excludedCare,
    excludedByProductPage,
    excludedColorways: excludedColorways.sort((a, b) => a.url.localeCompare(b.url)),
    salePricedListingColorways,
    outlet: combine(exclusionListings.outlet),
    blackFriday: combine(exclusionListings.blackFriday),
    newIn: combine(exclusionListings.newIn),
    shoeCareModels: exclusionListings.shoeCare.reduce((sum, page) => sum + page.models.size, 0),
    officialCategories,
  };
}
