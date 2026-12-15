import { looksLikeBotChallenge } from "../onboarding/platforms";
import { defaultOnboardingHttp, type OnboardingHttp, type OnboardingHttpResult } from "../onboarding/http";
import type { ProbeResult } from "../onboarding/types";
import type { CollectionAttemptResult } from "./collectWithFallback";
import type { FootwearCategory, PilotProduct } from "./types";

export const REIKE_NEN_SLUG = "reike-nen";
export const REIKE_NEN_BRAND = "REIKE NEN";
export const REIKE_NEN_ORIGIN = "https://en.reikenen.com";
export const REIKE_NEN_SHOES_PATH = "/category/shoes/42/";
export const REIKE_NEN_VIEW_ALL_PATH = "/category/view-all/43/";
export const REIKE_NEN_PRODUCT_CAP = 400;

const SHOES_TITLE = "SHOES - - REIKE NEN";
const VIEW_ALL_TITLE = "SHOES - VIEW ALL - REIKE NEN";
export const REIKE_NEN_SHOES_TITLE = SHOES_TITLE;
export const REIKE_NEN_VIEW_ALL_TITLE = VIEW_ALL_TITLE;
const IMAGE_URL =
  /^https:\/\/ecimg\.cafe24img\.com\/pg1152b99573041068\/reikenen001\/web\/product\/(?:big|extra\/(?:big|small))\/\d{8}\/([a-f0-9]{32})\.jpg$/i;
const PAGE_LIMIT = 40;
const CATALOG_HEADERS = {
  Accept: "text/html",
  "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
};

const SUBCATEGORIES = [
  { id: "flats", label: "FLATS", path: "/category/flats/47/", kind: "FLAT" },
  { id: "mules", label: "MULES", path: "/category/mules/49/", kind: "MULE" },
  { id: "sandals", label: "SANDALS", path: "/category/sandals/50/", kind: "SANDAL" },
  { id: "heels", label: "HEELS", path: "/category/heels/46/", kind: "HEEL" },
  { id: "loafers", label: "LOAFERS", path: "/category/loafers/48/", kind: "LOAFER" },
  { id: "boots", label: "BOOTS", path: "/category/boots/45/", kind: "BOOT" },
  { id: "slip-on", label: "SLIP-ON", path: "/category/slip-on/59/", kind: "SLIP_ON" },
] as const;

type SubcategoryId = (typeof SUBCATEGORIES)[number]["id"];
type SubcategoryKind = (typeof SUBCATEGORIES)[number]["kind"];
type NameNoun =
  | "MARY_JANE"
  | "SLINGBACK"
  | "CLOG"
  | "MULE"
  | "SANDAL"
  | "LOAFER"
  | "ANKLE_BOOT"
  | "BOOT"
  | "PUMP"
  | "HEEL"
  | "FLAT";

const SUBCATEGORY_BY_ID = Object.fromEntries(SUBCATEGORIES.map((category) => [category.id, category])) as Record<
  SubcategoryId,
  (typeof SUBCATEGORIES)[number]
>;

const NOUN_COMPATIBILITY: Record<NameNoun, readonly SubcategoryKind[]> = {
  MARY_JANE: ["FLAT"],
  SLINGBACK: ["FLAT"],
  CLOG: ["MULE"],
  MULE: ["MULE"],
  SANDAL: ["SANDAL"],
  LOAFER: ["LOAFER"],
  ANKLE_BOOT: ["BOOT"],
  BOOT: ["BOOT"],
  PUMP: ["HEEL"],
  HEEL: ["HEEL"],
  FLAT: ["FLAT"],
};

const NOUN_RESULT: Record<NameNoun, { category: FootwearCategory; label: string }> = {
  MARY_JANE: { category: "MARY_JANE", label: "Mary Jane" },
  SLINGBACK: { category: "SLINGBACK", label: "Slingback" },
  CLOG: { category: "MULE", label: "Clogs" },
  MULE: { category: "MULE", label: "Mules" },
  SANDAL: { category: "SANDAL", label: "Sandals" },
  LOAFER: { category: "LOAFER", label: "Loafers" },
  ANKLE_BOOT: { category: "ANKLE_BOOT", label: "Ankle Boots" },
  BOOT: { category: "BOOT", label: "Boots" },
  PUMP: { category: "PUMP", label: "Pumps" },
  HEEL: { category: "PUMP", label: "Heels" },
  FLAT: { category: "BALLERINA", label: "Flats" },
};

const KIND_RESULT: Partial<Record<SubcategoryKind, { category: FootwearCategory; label: string }>> = {
  FLAT: { category: "BALLERINA", label: "Flats" },
  MULE: { category: "MULE", label: "Mules" },
  SANDAL: { category: "SANDAL", label: "Sandals" },
  HEEL: { category: "PUMP", label: "Heels" },
  LOAFER: { category: "LOAFER", label: "Loafers" },
  BOOT: { category: "BOOT", label: "Boots" },
};

const COLOR_WORDS = new Set([
  "BLACK", "BEIGE", "LEOPARD", "IVORY", "CHESTNUT", "RED", "CLAY", "BROWN", "SILVER", "PINK",
  "OFF", "WHITE", "GOLD", "MINT", "SEQUIN", "BLUE", "GREEN", "NAVY", "GREY", "GRAY", "TAN",
  "NUDE", "ORANGE", "YELLOW", "PURPLE", "BURGUNDY", "CAMEL", "SAND", "CREAM", "MULTI", "CLEAR",
  "KHAKI", "TAUPE", "ECRU", "CHOCOLATE", "COGNAC", "BORDEAUX", "WINE", "CORAL",
]);

interface ListingCard {
  id: string;
  name: string;
  images: string[];
  soldOut: boolean;
  hasNewBadge: boolean;
}

interface ListingPage {
  total: number;
  cards: ListingCard[];
  pages: number;
}

interface SizeRow {
  sku: string;
  label: string;
  selectable: boolean;
}

interface ParsedPdp {
  name: string;
  code: string;
  soldOut: boolean;
  url: string;
  images: string[];
  sizes: SizeRow[];
  material: string | null;
  details: string | null;
}

function sameOfficialOrigin(url: string): boolean {
  try {
    return new URL(url).origin === REIKE_NEN_ORIGIN;
  } catch {
    return false;
  }
}

function assertReadable(response: OnboardingHttpResult, context: string): string {
  if (response.status === 401 || response.status === 403 || response.status === 429) {
    throw new Error(`REIKE_NEN_ACCESS_DENIED:${response.status}`);
  }
  if (response.status === 0) {
    throw new Error(/timeout|timed out|aborted/i.test(response.error ?? "")
      ? "REIKE_NEN_TIMEOUT"
      : "REIKE_NEN_HTTP:0");
  }
  if (looksLikeBotChallenge(response.text.slice(0, 5_000), response.status)) {
    throw new Error("REIKE_NEN_ACCESS_DENIED:challenge");
  }
  if (!response.ok) throw new Error(`REIKE_NEN_HTTP:${response.status}`);
  if (!sameOfficialOrigin(response.url)) throw new Error(`REIKE_NEN_REDIRECT:${context}`);
  return response.text;
}

function categoryPageUrl(path: string, page: number): string {
  const url = new URL(path, REIKE_NEN_ORIGIN);
  if (page > 1) url.searchParams.set("page", String(page));
  return url.toString();
}

function pdpUrl(productNo: string): string {
  const url = new URL("/product/detail.html", REIKE_NEN_ORIGIN);
  url.searchParams.set("product_no", productNo);
  url.searchParams.set("cate_no", "42");
  url.searchParams.set("display_group", "1");
  return url.toString();
}

function decodeHtml(value: string): string {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, digits: string) => String.fromCharCode(Number(digits)))
    .replace(/\s+/g, " ")
    .trim();
}

function decodeJsString(value: string): string {
  return value.replace(/\\(u[0-9a-fA-F]{4}|.)/g, (_, token: string) => {
    if (token.startsWith("u") && token.length === 5) return String.fromCharCode(Number.parseInt(token.slice(1), 16));
    if (token === "n") return "\n";
    if (token === "r") return "\r";
    if (token === "t") return "\t";
    return token;
  });
}

function readJsVar(html: string, name: string): string {
  const marker = `var ${name} = '`;
  const starts: number[] = [];
  let from = 0;
  while (from < html.length) {
    const found = html.indexOf(marker, from);
    if (found < 0) break;
    starts.push(found);
    from = found + marker.length;
  }
  if (starts.length !== 1) throw new Error(`REIKE_NEN_PRODUCT_IDENTITY:${name}`);
  let raw = "";
  for (let index = starts[0]! + marker.length; index < html.length; index += 1) {
    const character = html[index]!;
    if (character === "\\") {
      raw += character + (html[index + 1] ?? "");
      index += 1;
      continue;
    }
    if (character === "'") return decodeJsString(raw);
    raw += character;
  }
  throw new Error(`REIKE_NEN_PRODUCT_IDENTITY:${name}`);
}

function pageTitle(html: string): string {
  const match = html.match(/<title[^>]*>([^<]*)<\/title>/i);
  if (!match?.[1]) throw new Error("REIKE_NEN_TITLE_MISSING");
  return match[1].replace(/\s+/g, " ").trim();
}

function reportedTotal(html: string): number {
  const matches = [...html.matchAll(/prdCount">\s*total of\s*<strong class="txtEm">(\d+)<\/strong>\s*products\./gi)];
  if (matches.length !== 1) throw new Error("REIKE_NEN_SOURCE_TOTAL_MISSING");
  const total = Number(matches[0]![1]);
  if (!Number.isSafeInteger(total) || total < 0) throw new Error("REIKE_NEN_SOURCE_TOTAL_MISSING");
  if (total > REIKE_NEN_PRODUCT_CAP) throw new Error(`REIKE_NEN_PAGE_CAP:${total}`);
  return total;
}

function imageFile(url: string): string | null {
  return imageUrl(url)?.match(IMAGE_URL)?.[1] ?? null;
}

function imageUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const absolute = trimmed.startsWith("//") ? `https:${trimmed}` : trimmed;
  return IMAGE_URL.test(absolute) ? absolute : null;
}

function parseCards(html: string): ListingCard[] {
  const chunks = html.split('<li class="item swiper-slide xans-record-">').slice(1);
  return chunks.map((chunk) => {
    const card = chunk.split("</li>")[0] ?? chunk;
    const ids = [...new Set([...card.matchAll(/product_no=(\d+)/g)].map((match) => match[1]!))];
    const names = [...new Set(
      [...card.matchAll(/class="\s*name"[^>]*>\s*<span[^>]*>([^<]*)<\/span>/gi)].map((match) => decodeHtml(match[1] ?? "")),
    )].filter(Boolean);
    if (ids.length !== 1 || !/^[1-9]\d*$/.test(ids[0]!) || names.length !== 1) {
      throw new Error(`REIKE_NEN_PRODUCT_IDENTITY:${ids[0] ?? "missing"}`);
    }
    const badges = [...card.matchAll(/<div class="soldout_icon">([^<]*)<\/div>/gi)].map((match) => (match[1] ?? "").trim());
    if (badges.length !== 1 || (badges[0] !== "" && badges[0] !== "SOLD OUT")) {
      throw new Error(`REIKE_NEN_STOCK_BADGE:${ids[0]}`);
    }
    const seen = new Set<string>();
    const images: string[] = [];
    for (const match of card.matchAll(/(?:https?:)?\/\/ecimg\.cafe24img\.com\/[^"'\\\s<>]+/g)) {
      const absolute = imageUrl(match[0]);
      if (!absolute) throw new Error(`REIKE_NEN_GALLERY_FOREIGN:${ids[0]}`);
      const file = imageFile(absolute);
      if (!file || seen.has(file)) continue;
      seen.add(file);
      images.push(absolute.replace("/extra/small/", "/extra/big/"));
    }
    if (images.length < 2) throw new Error(`REIKE_NEN_GALLERY_MISSING:${ids[0]}`);
    const hasNewBadge = /class="[^"]*\bicon_new\b/i.test(card)
      || /alt="NEW"/i.test(card)
      || /<span[^>]*>\s*NEW\s*<\/span>/i.test(card);
    return { id: ids[0]!, name: names[0]!, images, soldOut: badges[0] === "SOLD OUT", hasNewBadge };
  });
}

/** Official listing census. The same parser the collector uses for the shoes total and cards. */
export function readReikeNenListingPage(html: string, expectedTitle: string): { total: number; cards: number } {
  if (pageTitle(html) !== expectedTitle) throw new Error(`REIKE_NEN_TITLE:${expectedTitle}`);
  return { total: reportedTotal(html), cards: parseCards(html).length };
}

async function fetchOfficial(http: OnboardingHttp, url: string, context: string, delayMs: number): Promise<string> {
  return assertReadable(await http.fetchText(url, { delayMs, headers: CATALOG_HEADERS }), context);
}

async function collectListing(
  http: OnboardingHttp,
  path: string,
  title: string,
  context: string,
  delayOf: () => number,
): Promise<ListingPage> {
  let total: number | null = null;
  const cards: ListingCard[] = [];
  const seen = new Set<string>();
  let pages = 0;
  for (let page = 1; page <= PAGE_LIMIT; page += 1) {
    const html = await fetchOfficial(http, categoryPageUrl(path, page), context, delayOf());
    pages += 1;
    if (pageTitle(html) !== title) throw new Error(`REIKE_NEN_TITLE:${context}`);
    const pageTotal = reportedTotal(html);
    if (total === null) total = pageTotal;
    else if (pageTotal !== total) throw new Error("REIKE_NEN_STOREFRONT_CHANGED");
    const pageCards = parseCards(html);
    if (pageCards.length === 0) {
      if (cards.length !== total) throw new Error(`REIKE_NEN_PAGINATION:${context}:${cards.length}/${total}`);
      return { total, cards, pages };
    }
    const signature = pageCards.map((card) => card.id).join(",");
    if (seen.has(signature)) throw new Error(`REIKE_NEN_REPEATED_PAGE:${context}`);
    seen.add(signature);
    cards.push(...pageCards);
    if (cards.length > total) throw new Error(`REIKE_NEN_PAGINATION:${context}:${cards.length}/${total}`);
  }
  throw new Error(`REIKE_NEN_PAGE_CAP:${total ?? "unknown"}`);
}

function nameNouns(name: string): NameNoun[] {
  const text = name.replace(/[_-]+/g, " ").toUpperCase();
  const found = new Set<NameNoun>();
  const patterns: Array<[NameNoun, RegExp]> = [
    ["MARY_JANE", /\bMARY\s*JANES?\b/],
    ["SLINGBACK", /\bSLINGBACKS?\b/],
    ["CLOG", /\bCLOGS?\b/],
    ["MULE", /\bMULES?\b/],
    ["SANDAL", /\bSANDALS?\b/],
    ["LOAFER", /\bLOAFERS?\b/],
    ["ANKLE_BOOT", /\bANKLE BOOTS?\b/],
    ["BOOT", /\bBOOTS?\b/],
    ["PUMP", /\bPUMPS?\b/],
    ["HEEL", /\bHEELS?\b/],
    ["FLAT", /\bFLATS?\b/],
  ];
  for (const [noun, pattern] of patterns) if (pattern.test(text)) found.add(noun);
  if (found.has("ANKLE_BOOT")) found.delete("BOOT");
  if (found.has("BOOT")) found.delete("HEEL");
  if (found.has("MARY_JANE") || found.has("SLINGBACK")) found.delete("FLAT");
  if (found.has("PUMP")) found.delete("HEEL");
  return [...found];
}

function exclusionReason(name: string): string | null {
  const text = name.replace(/[_-]+/g, " ");
  if (/\b(?:kids?|children|child|infant|toddler)\b/i.test(text)) return "children";
  if (/\b(?:men|mens)\b/i.test(text) && !/\bwomen\b/i.test(text)) return "men";
  const nonFootwear = text.match(/\b(bags?|handbags?|totes?|clutch(?:es)?|wallets?|jewelry|jewellery|earrings?|necklaces?|bracelets?|scar(?:f|ves)|hats?|dresses|skirts?|candles?)\b/i);
  if (!nonFootwear) return null;
  return nameNouns(name).length === 0 ? nonFootwear[1]!.toLowerCase() : `mixed:${nonFootwear[1]!.toLowerCase()}`;
}

function proveType(name: string, membership: readonly SubcategoryId[]): { category: FootwearCategory; label: string } | null {
  const nouns = nameNouns(name);
  if (nouns.length > 1) return null;
  const noun = nouns[0] ?? null;
  const real = membership.filter((id) => id !== "slip-on");
  if (noun && real.length === 0) return NOUN_RESULT[noun];
  if (!noun && real.length === 1) return KIND_RESULT[SUBCATEGORY_BY_ID[real[0]!].kind] ?? null;
  if (noun && real.length > 0) {
    const matches = real.filter((id) => NOUN_COMPATIBILITY[noun].includes(SUBCATEGORY_BY_ID[id].kind));
    if (matches.length === 1) return NOUN_RESULT[noun];
    // Flats is a broad listing bucket. It does not disprove an explicit mule name.
    if (noun === "MULE" && real.length === 1 && real[0] === "flats") return NOUN_RESULT.MULE;
  }
  return null;
}

function colorFromName(name: string): string | null {
  const suffix = name.includes("_")
    ? name.slice(name.indexOf("_") + 1).trim()
    : name.includes("-") ? name.slice(name.lastIndexOf("-") + 1).trim() : "";
  const words = suffix.toUpperCase().split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.some((word) => !COLOR_WORDS.has(word))) return null;
  return words.join(" ");
}

function productNumberFromPath(pathname: string): string | null {
  return pathname.match(/\/product\/[^/]+\/(\d+)\/?$/)?.[1] ?? null;
}

function officialProductUrl(link: string, productNo: string): string {
  const pathname = link.replace(/\/display\/\d+\/?$/, "/");
  let url: URL;
  try {
    url = new URL(pathname, REIKE_NEN_ORIGIN);
  } catch {
    throw new Error(`REIKE_NEN_PRODUCT_IDENTITY:${productNo}`);
  }
  if (url.origin !== REIKE_NEN_ORIGIN || productNumberFromPath(url.pathname) !== productNo) {
    throw new Error(`REIKE_NEN_PRODUCT_IDENTITY:${productNo}`);
  }
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  url.search = "";
  url.hash = "";
  return url.toString();
}

function jsonLdBlocks(html: string): unknown[] {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)].map((match) => {
    try {
      return JSON.parse(match[1] ?? "") as unknown;
    } catch {
      throw new Error("REIKE_NEN_INVALID_JSON");
    }
  });
}

function offerAvailability(value: unknown): boolean {
  if (value === "https://schema.org/InStock") return true;
  if (value === "https://schema.org/OutOfStock") return false;
  throw new Error("REIKE_NEN_SIZE_STOCK");
}

function isOfficialBrand(value: unknown): boolean {
  return Boolean(value) && typeof value === "object" && (value as { name?: unknown }).name === REIKE_NEN_BRAND;
}

function readOffers(html: string, productNo: string, gallery: Set<string>, officialUrl: string): Map<string, boolean> {
  const blocks = jsonLdBlocks(html).filter((block): block is Record<string, unknown> => Boolean(block) && typeof block === "object");
  const group = blocks.find((block) => block["@type"] === "ProductGroup");
  const product = blocks.find((block) => block["@type"] === "Product");
  const chosen = group ?? product;
  if (!chosen || (group && product) || chosen.name !== readJsVar(html, "product_name")) {
    throw new Error(`REIKE_NEN_PRODUCT_IDENTITY:${productNo}`);
  }
  const variants = Array.isArray(chosen.hasVariant) ? chosen.hasVariant as Array<Record<string, unknown>> : [chosen];
  const offers = new Map<string, boolean>();
  const officialPath = new URL(officialUrl).pathname;
  for (const variant of variants) {
    if (!isOfficialBrand(variant.brand) && !isOfficialBrand(chosen.brand)) {
      throw new Error(`REIKE_NEN_PRODUCT_IDENTITY:${productNo}`);
    }
    const offer = variant.offers as { url?: string; availability?: string } | undefined;
    if (!offer?.url) throw new Error(`REIKE_NEN_SIZE_IDENTITY:${productNo}`);
    const offerUrl = new URL(offer.url);
    if (offerUrl.origin !== REIKE_NEN_ORIGIN || offerUrl.pathname !== officialPath) {
      throw new Error(`REIKE_NEN_PRODUCT_IDENTITY:${productNo}`);
    }
    const files = (Array.isArray(variant.image) ? variant.image : [variant.image])
      .map((image) => typeof image === "string" ? imageFile(image) : null);
    if (files.length === 0 || files.some((file) => !file || !gallery.has(file))) {
      throw new Error(`REIKE_NEN_GALLERY_FOREIGN:${productNo}`);
    }
    const sku = offerUrl.searchParams.get("item_code") ?? "__product__";
    if (offers.has(sku)) throw new Error(`REIKE_NEN_SIZE_IDENTITY:${productNo}`);
    offers.set(sku, offerAvailability(offer.availability));
  }
  return offers;
}

function readOptions(html: string, productNo: string, code: string, gallery: Set<string>): Array<{ sku: string; label: string; soldOut: boolean }> {
  const parsed = JSON.parse(readJsVar(html, "option_stock_data")) as Record<string, {
    option_value?: string;
    is_auto_soldout?: string;
    is_selling?: string;
    is_display?: string;
    item_image_file?: string | null;
  }>;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error(`REIKE_NEN_SIZE_IDENTITY:${productNo}`);
  const stem = code.slice(0, -4);
  return Object.entries(parsed).map(([sku, option]) => {
    const label = option.option_value?.trim() ?? "";
    if (!label || !sku.startsWith(stem) || option.is_selling !== "T" || option.is_display !== "T") {
      throw new Error(`REIKE_NEN_SIZE_IDENTITY:${productNo}`);
    }
    if (option.is_auto_soldout !== "T" && option.is_auto_soldout !== "F") throw new Error(`REIKE_NEN_SIZE_STOCK:${productNo}`);
    if (typeof option.item_image_file === "string" && option.item_image_file) {
      const file = imageFile(option.item_image_file) ?? option.item_image_file.match(/([a-f0-9]{32})\.jpg/i)?.[1] ?? null;
      if (!file || !gallery.has(file)) throw new Error(`REIKE_NEN_GALLERY_FOREIGN:${productNo}`);
    }
    return { sku, label, soldOut: option.is_auto_soldout === "T" };
  });
}

function readDetails(html: string): { material: string | null; details: string | null } {
  const match = html.match(/class="detail_tab_button_contents active">([\s\S]*?)<\/div>\s*<div class="detail_tab_button_contents"/i);
  if (!match?.[1]) return { material: null, details: null };
  const text = decodeHtml(match[1].replace(/<br\s*\/?>/gi, "\n")).replace(/\s+/g, " ").trim();
  const material = text.match(/Material\s*[·•]?\s*(.+?)(?:Product Information|$)/i)?.[1]?.replace(/^[·•]\s*/, "").trim() ?? "";
  const details = text.match(/Product Information:?\s*(.+?)(?:\*\s*Sale|\*\s*Most|$)/i)?.[1]?.trim() ?? "";
  return { material: material || null, details: details || null };
}

function addGalleryFile(files: Map<string, string>, raw: string, productNo: string): void {
  const normalized = raw.trim().replace(/\\\//g, "/");
  if (!normalized) return;
  const file = imageFile(normalized);
  if (!file) {
    if (normalized.includes("ecimg.cafe24img.com")) throw new Error(`REIKE_NEN_GALLERY_FOREIGN:${productNo}`);
    return;
  }
  if (files.has(file)) return;
  const absolute = normalized.startsWith("//") ? `https:${normalized}` : normalized;
  const canonical = imageUrl(absolute.replace("/extra/small/", "/extra/big/"));
  if (!canonical) throw new Error(`REIKE_NEN_GALLERY_FOREIGN:${productNo}`);
  files.set(file, canonical);
}

function productGallery(html: string, productNo: string): Map<string, string> {
  const files = new Map<string, string>();
  for (const tag of html.matchAll(/<img\b[^>]*>/gi)) {
    const markup = tag[0];
    if (!/\b(?:ThumbImage|BigImage)\b/.test(markup)) continue;
    const src = markup.match(/\bsrc="([^"]*)"/i)?.[1] ?? "";
    if (src) addGalleryFile(files, src, productNo);
  }
  for (const block of jsonLdBlocks(html)) {
    if (!block || typeof block !== "object") continue;
    const record = block as Record<string, unknown>;
    const nodes = record["@type"] === "ProductGroup" && Array.isArray(record.hasVariant)
      ? record.hasVariant as unknown[]
      : record["@type"] === "Product" ? [record] : [];
    for (const node of nodes) {
      if (!node || typeof node !== "object") continue;
      const image = (node as { image?: unknown }).image;
      for (const url of Array.isArray(image) ? image : [image]) {
        if (typeof url === "string") addGalleryFile(files, url, productNo);
      }
    }
  }
  return files;
}

function parsePdp(html: string, productNo: string, listImages: readonly string[]): ParsedPdp {
  const name = readJsVar(html, "product_name").trim();
  const codeValues = [...new Set([...html.matchAll(/"default_item_code":"([^"]+)"/g)].map((match) => match[1]!))];
  const code = codeValues[0] ?? "";
  if (!name || codeValues.length !== 1 || !/^P[0-9A-Z]{7}000A$/.test(code)) {
    throw new Error(`REIKE_NEN_MODEL_IDENTITY:${productNo}`);
  }
  const soldOutIcon = readJsVar(html, "is_soldout_icon");
  if (soldOutIcon !== "T" && soldOutIcon !== "F") throw new Error(`REIKE_NEN_STOCK_BADGE:${productNo}`);
  const url = officialProductUrl(readJsVar(html, "link_product_detail"), productNo);
  const gallery = productGallery(html, productNo);
  const listFiles = listImages.map((image) => imageFile(image));
  if (listFiles.some((file) => !file) || new Set(listFiles).size !== listFiles.length || listFiles.length < 2) {
    throw new Error(`REIKE_NEN_GALLERY_MISSING:${productNo}`);
  }
  if (listFiles.some((file) => !gallery.has(file!))) throw new Error(`REIKE_NEN_GALLERY_MISMATCH:${productNo}`);
  const images = [...listImages];
  for (const [file, image] of gallery) {
    if (!listFiles.includes(file)) images.push(image);
  }
  const galleryFiles = new Set(gallery.keys());
  const offers = readOffers(html, productNo, galleryFiles, url);
  const options = readOptions(html, productNo, code, galleryFiles);
  if (!options.length) throw new Error(`REIKE_NEN_SIZE_IDENTITY:${productNo}`);
  const sizes = options.map((option) => {
    const inStock = offers.get(options.length === 1 && offers.has("__product__") ? "__product__" : option.sku);
    if (inStock === undefined || inStock === option.soldOut) throw new Error(`REIKE_NEN_SIZE_STOCK:${productNo}`);
    return { sku: option.sku, label: option.label, selectable: inStock };
  });
  if ((soldOutIcon === "T") !== sizes.every((size) => !size.selectable)) {
    throw new Error(`REIKE_NEN_STOCK_BADGE:${productNo}`);
  }
  const details = readDetails(html);
  return { name, code, soldOut: soldOutIcon === "T", url, images, sizes, ...details };
}

function idsOf(cards: readonly ListingCard[]): string {
  return cards.map((card) => card.id).join(",");
}

function sameIdentity(left: ListingPage, right: ListingPage): boolean {
  return left.total === right.total && idsOf(left.cards) === idsOf(right.cards);
}

export async function collectReikeNen(
  http: OnboardingHttp = defaultOnboardingHttp,
): Promise<CollectionAttemptResult> {
  const products: PilotProduct[] = [];
  const discoveredLinks = new Set<string>();
  const errors: string[] = [];
  let pagesTraversed = 0;
  let hitCollectionCrawlCap = false;
  let excludedOutOfScopeCount = 0;
  const now = new Date().toISOString();
  let delayArmed = false;
  const delayOf = () => {
    if (!delayArmed) {
      delayArmed = true;
      return 0;
    }
    return 120;
  };

  try {
    const shoes = await collectListing(http, REIKE_NEN_SHOES_PATH, SHOES_TITLE, "shoes", delayOf);
    pagesTraversed += shoes.pages;
    const viewAll = await collectListing(http, REIKE_NEN_VIEW_ALL_PATH, VIEW_ALL_TITLE, "view-all", delayOf);
    pagesTraversed += viewAll.pages;
    if (shoes.total !== viewAll.total || idsOf(shoes.cards) !== idsOf(viewAll.cards)) {
      throw new Error(`REIKE_NEN_VIEW_ALL_MISMATCH:${viewAll.cards.length}/${shoes.cards.length}`);
    }
    if (new Set(shoes.cards.map((card) => card.id)).size !== shoes.cards.length) throw new Error("REIKE_NEN_DUPLICATE_IDENTITY");

    const membership = new Map<string, SubcategoryId[]>();
    for (const category of SUBCATEGORIES) {
      const listing = await collectListing(http, category.path, `SHOES - ${category.label} - REIKE NEN`, category.id, delayOf);
      pagesTraversed += listing.pages;
      const ids = listing.cards.map((card) => card.id);
      if (new Set(ids).size !== ids.length) throw new Error(`REIKE_NEN_DUPLICATE_IDENTITY:${category.id}`);
      for (const id of ids) {
        if (!shoes.cards.some((card) => card.id === id)) throw new Error(`REIKE_NEN_SUBCATEGORY_SCOPE:${category.id}:${id}`);
        membership.set(id, [...(membership.get(id) ?? []), category.id]);
      }
    }

    const parsed: Array<{ card: ListingCard; pdp: ParsedPdp; membership: SubcategoryId[] }> = [];
    const exclusions: string[] = [];
    for (const card of shoes.cards) {
      const reason = exclusionReason(card.name);
      if (reason?.startsWith("mixed:")) throw new Error(`REIKE_NEN_UNPROVEN_FOOTWEAR:${card.id}:${card.name}:${reason}`);
      if (reason) {
        exclusions.push(`${card.id}:${reason}`);
        excludedOutOfScopeCount += 1;
        continue;
      }
      const pdp = parsePdp(await fetchOfficial(http, pdpUrl(card.id), `pdp-${card.id}`, delayOf()), card.id, card.images);
      pagesTraversed += 1;
      if (pdp.name !== card.name || pdp.soldOut !== card.soldOut) throw new Error(`REIKE_NEN_PRODUCT_IDENTITY:${card.id}`);
      parsed.push({ card, pdp, membership: membership.get(card.id) ?? [] });
    }
    const imageOwner = new Map<string, string>();
    const urls = new Set<string>();
    const codes = new Set<string>();
    for (const item of parsed) {
      if (urls.has(item.pdp.url) || codes.has(item.pdp.code)) throw new Error(`REIKE_NEN_DUPLICATE_IDENTITY:${item.card.id}`);
      urls.add(item.pdp.url);
      codes.add(item.pdp.code);
      for (const image of item.pdp.images) {
        const file = imageFile(image)!;
        const owner = imageOwner.get(file);
        if (owner && owner !== item.card.id) throw new Error(`REIKE_NEN_GALLERY_FOREIGN:${item.card.id}`);
        imageOwner.set(file, item.card.id);
      }
    }

    const recheckedShoes = await collectListing(http, REIKE_NEN_SHOES_PATH, SHOES_TITLE, "shoes-recheck", delayOf);
    pagesTraversed += recheckedShoes.pages;
    const recheckedView = await collectListing(http, REIKE_NEN_VIEW_ALL_PATH, VIEW_ALL_TITLE, "view-all-recheck", delayOf);
    pagesTraversed += recheckedView.pages;
    if (!sameIdentity(shoes, recheckedShoes) || !sameIdentity(viewAll, recheckedView)) {
      throw new Error("REIKE_NEN_STOREFRONT_CHANGED");
    }

    const unproven: string[] = [];
    for (const item of parsed) {
      const proven = proveType(item.card.name, item.membership);
      if (!proven) {
        const nouns = nameNouns(item.card.name);
        unproven.push(`${item.card.id}:${item.card.name}:name=${nouns.join("+") || "none"}:categories=${item.membership.join("+") || "none"}`);
        continue;
      }
      const color = colorFromName(item.card.name);
      const categoryPath = item.membership.length === 1 ? SUBCATEGORY_BY_ID[item.membership[0]!]!.path : REIKE_NEN_SHOES_PATH;
      const mapped: PilotProduct = {
        source: REIKE_NEN_SLUG,
        sourceVerifiedAt: now,
        sourceModelCode: item.pdp.code,
        sourceSizes: item.pdp.sizes.map((size) => ({
          size: size.label,
          displaySize: size.label,
          sku: size.sku,
          selectable: size.selectable,
        })),
        sourceProductType: proven.label,
        sourceProductTags: ["Women", "Shoes", proven.label, ...(item.pdp.soldOut ? ["Sold out"] : [])],
        brand: REIKE_NEN_BRAND,
        productName: item.card.name,
        productUrl: item.pdp.url,
        imageUrl: item.pdp.images[0]!,
        images: item.pdp.images,
        category: proven.category,
        color,
        material: item.pdp.material,
        toeShape: null,
        heelType: null,
        heelHeight: null,
        details: item.pdp.details,
        discoveredAt: now,
        collectionPath: REIKE_NEN_SHOES_PATH,
        collectionLabel: "Shoes",
        sourceCategoryId: item.membership.length === 1 ? item.membership[0]! : "shoes",
        sourceCategoryName: proven.label,
        sourceCategoryPath: categoryPath,
        sourceCategoryUrl: new URL(categoryPath, REIKE_NEN_ORIGIN).toString(),
        sourceCategories: item.membership.map((id) => ({
          categoryId: id,
          categoryName: SUBCATEGORY_BY_ID[id].label,
          categoryPath: SUBCATEGORY_BY_ID[id].path,
          categoryUrl: new URL(SUBCATEGORY_BY_ID[id].path, REIKE_NEN_ORIGIN).toString(),
        })),
        isNewArrivalsCollection: false,
        hasNewBadge: item.card.hasNewBadge,
        variants: item.pdp.sizes.map((size) => ({
          title: `${item.card.name} ${size.label}`,
          color,
          sku: size.sku,
          imageUrl: item.pdp.images[0]!,
          images: item.pdp.images,
        })),
      };
      products.push(mapped);
      discoveredLinks.add(mapped.productUrl);
    }
    if (unproven.length > 0) {
      throw new Error(`REIKE_NEN_UNPROVEN_FOOTWEAR:${unproven.join("|")}:shoes=${shoes.total}:excluded=${excludedOutOfScopeCount}`);
    }
    const footwearTotal = shoes.total - excludedOutOfScopeCount;
    if (footwearTotal <= 0 || products.length !== footwearTotal || discoveredLinks.size !== footwearTotal) {
      throw new Error(`REIKE_NEN_SOURCE_TOTAL_MISMATCH:${products.length}/${footwearTotal}`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.startsWith("REIKE_NEN_PAGE_CAP:")) hitCollectionCrawlCap = true;
    errors.push(message);
    products.length = 0;
    discoveredLinks.clear();
  }

  return {
    products,
    discoveredLinks,
    errors,
    method: "custom-adapter",
    pagesTraversed,
    rawProductUrlsDiscovered: discoveredLinks.size,
    duplicateCount: 0,
    paginationExhausted: errors.length === 0,
    sourceReportedProductCount: errors.length === 0 ? products.length : null,
    hitCollectionCrawlCap,
    collectionsCrawled: [REIKE_NEN_SHOES_PATH, REIKE_NEN_VIEW_ALL_PATH, ...SUBCATEGORIES.map((category) => category.path)],
    excludedOutOfScopeCount,
  };
}

export async function probeReikeNen(http: OnboardingHttp = defaultOnboardingHttp): Promise<ProbeResult> {
  const paths = [REIKE_NEN_SHOES_PATH, ...SUBCATEGORIES.map((category) => category.path)];
  const base = {
    platform: "STRUCTURED-DATA CATALOG" as const,
    strategy: "html-listing" as const,
    sourceUrl: REIKE_NEN_ORIGIN,
    locale: "en-US",
    notes: "Official Cafe24 women's shoes catalog. First import is baseline, never bulk NEW. Sold-out products remain, with stock stored separately.",
  };
  try {
    const listing = await fetchOfficial(http, categoryPageUrl(REIKE_NEN_SHOES_PATH, 1), "shoes", 0);
    if (pageTitle(listing) !== SHOES_TITLE) throw new Error("REIKE_NEN_TITLE:shoes");
    const total = reportedTotal(listing);
    const cards = parseCards(listing).filter((card) => !exclusionReason(card.name));
    if (total <= 0 || cards.length === 0) throw new Error("REIKE_NEN_EMPTY_FOOTWEAR_CATALOG");
    const sample = cards[0]!;
    const pdp = parsePdp(await fetchOfficial(http, pdpUrl(sample.id), `pdp-${sample.id}`, 0), sample.id, sample.images);
    if (pdp.name !== sample.name) throw new Error(`REIKE_NEN_PRODUCT_IDENTITY:${sample.id}`);
    const proven = proveType(sample.name, []);
    if (!proven) throw new Error(`REIKE_NEN_UNPROVEN_FOOTWEAR:${sample.id}:${sample.name}`);
    return {
      ...base,
      status: "VALIDATING",
      collectionPaths: paths,
      footwearPaths: paths,
      products: [{
        productUrl: pdp.url,
        productName: pdp.name,
        imageUrl: pdp.images[0] ?? null,
        images: pdp.images,
        color: colorFromName(pdp.name),
        sku: pdp.code,
        sourceCategoryName: proven.label,
      }],
      blocker: null,
    };
  } catch (error) {
    return {
      ...base,
      status: "CUSTOM_ADAPTER_REQUIRED",
      collectionPaths: [],
      footwearPaths: [],
      products: [],
      blocker: error instanceof Error ? error.message : String(error),
    };
  }
}
