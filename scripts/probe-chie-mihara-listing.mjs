// src/collector/chieMiharaListing.ts
var CHIE_ORIGIN = "https://www.chiemihara.com";
var CHIE_ROOT = CHIE_ORIGIN + "/en/footwear-57";
var PAGE_LIMIT = 30;
var UNPAIRED_LIMIT = 12;
function parsePage(html) {
  const markup = html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ");
  const text = markup.replace(/<[^>]*>|&nbsp;|&#160;/gi, " ");
  const ranges = [...text.matchAll(/\bShowing\s+([\d,]+)\s*[-–]\s*([\d,]+)\s+of\s+([\d,]+)\b/gi)].map((m) => m.slice(1).map((n) => /^(?:[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)$/.test(n) ? Number(n.replaceAll(",", "")) : NaN));
  const [start, end, total2] = ranges[0] ?? [];
  if (!Number.isSafeInteger(total2) || !(start <= end && end <= total2) || ranges.some(([s, e, t]) => s !== start || e !== end || t !== total2)) {
    throw new Error("Chie Mihara: missing, invalid or conflicting listing range");
  }
  const pages2 = /* @__PURE__ */ new Set();
  const titles = /* @__PURE__ */ new Set();
  const tiles = /* @__PURE__ */ new Map();
  for (const [tag] of markup.matchAll(/<a\s(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)) {
    const href = [...tag.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].find((attr2) => attr2[1].toLowerCase() === "href");
    if (!href) continue;
    let link;
    try {
      link = new URL((href[2] ?? href[3]).replaceAll("&amp;", "&"), CHIE_ROOT);
    } catch {
      continue;
    }
    if (link.origin !== CHIE_ORIGIN || link.username || link.password) continue;
    const url = link.origin + link.pathname;
    if (url === CHIE_ROOT && /^\?page=[1-9]\d*$/.test(link.search)) {
      pages2.add(Number(link.searchParams.get("page")));
    }
    if (!link.pathname.startsWith("/en/") || !link.pathname.endsWith(".html")) continue;
    const product = decodeURIComponent(link.pathname).match(/^\/en\/[\p{L}\d_-]+\/([1-9]\d*)-(?:([1-9]\d*)-)?[\p{L}\d_-]+\.html$/u);
    if (!product || link.search) continue;
    const [, id, combination] = product;
    if (!combination) titles.add(url);
    else tiles.set(url, { id, combination, title: url.replace(`/${id}-${combination}-`, `/${id}-`) });
  }
  const items2 = [...tiles].map(([url, { id, combination, title }]) => ({ url, id, combination, paired: titles.delete(title) }));
  if (titles.size || items2.length !== end - start + 1) {
    throw new Error("Chie Mihara: unmatched title or incomplete listing page");
  }
  return { start, end, total: total2, items: items2, pages: pages2 };
}
async function listChieMihara(load2) {
  const first = parsePage(await load2(CHIE_ROOT));
  const { total: total2 } = first;
  const items2 = /* @__PURE__ */ new Map();
  let unpaired = 0;
  let page = first;
  let pages2 = 1;
  while (true) {
    if (page.total !== total2 || page.start !== items2.size + 1) {
      throw new Error("Chie Mihara: non-contiguous range or changed total");
    }
    for (const item of page.items) {
      if (items2.has(item.id)) throw new Error(`Chie Mihara: repeated listing ID ${item.id}`);
      if (!item.paired && ++unpaired > UNPAIRED_LIMIT) throw new Error("Chie Mihara: too many unpaired URLs");
      items2.set(item.id, item);
    }
    if (page.end === total2) {
      if ([...page.pages].some((n) => n > pages2)) throw new Error("Chie Mihara: unexpected next page");
      break;
    }
    if (pages2 >= PAGE_LIMIT || !page.pages.has(pages2 + 1)) throw new Error("Chie Mihara: missing next page or page limit");
    pages2++;
    page = parsePage(await load2(`${CHIE_ROOT}?page=${pages2}`));
  }
  const final = parsePage(await load2(CHIE_ROOT));
  if (final.total !== total2 || final.start !== 1 || JSON.stringify(final.items) !== JSON.stringify(first.items)) {
    throw new Error("Chie Mihara: first page changed during collection");
  }
  return { items: [...items2.values()], pages: pages2, total: total2 };
}

// src/collector/chieMihara.ts
var entities = { quot: '"', apos: "'", lt: "<", gt: ">", amp: "&", nbsp: " ", frac12: "\xBD" };
function decode(s) {
  return s.replace(/&(quot|apos|lt|gt|amp|nbsp|frac12|#\d+|#x[a-f\d]+);/gi, (_, key) => entities[key.toLowerCase()] ?? String.fromCodePoint(Number(key.slice(1).replace(/^x/i, "0x"))));
}
function attr(tag, name) {
  const m = tag.match(new RegExp("\\s" + name + `\\s*=\\s*(["'])([\\s\\S]*?)\\1`, "i"));
  return decode(m?.[2] ?? "").trim();
}
function requireField(ok, message) {
  if (!ok) throw new Error("Chie Mihara: " + message);
}
function shoeSize(label) {
  const size = label.replace(/\s*½$/, ".5").replace(",", ".");
  requireField(/^(?:3[3-9]|4[0-4])(?:\.5)?$/.test(size), "invalid shoe size");
  return size;
}
function sizeOptions(markup, group) {
  requireField(/^\d+$/.test(group), "invalid size group");
  const lists = [...markup.matchAll(/(<ul\b[^>]*>)([\s\S]*?)<\/ul>/gi)].filter((m) => attr(m[1], "id") === "group_" + group);
  requireField(lists.length === 1, "missing or ambiguous size list");
  const sizes = [];
  const ids = /* @__PURE__ */ new Set();
  for (const [, row] of lists[0][2].matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
    const span = row.match(/<span\b[^>]*class=["'][^"']*\bradio-label\b[^"']*["'][^>]*>([^<]*)<\/span>/i);
    const displaySize = decode(span?.[1] ?? "").trim();
    const size = shoeSize(displaySize);
    const radios = [...row.matchAll(/<input\b[^>]*>/gi)].map((m) => m[0]);
    requireField(radios.length <= 1 && !sizes.some((s) => s.size === size), "duplicate size");
    const input = radios[0];
    if (input) {
      const value = attr(input, "value");
      requireField(attr(input, "name") === "group[" + group + "]" && attr(input, "type") === "radio" && /^\d+$/.test(value) && !ids.has(value), "ambiguous size control");
      ids.add(value);
    }
    sizes.push({ size, displaySize, sku: null, selectable: !!input && !/\sdisabled(?:\s|=|>)/i.test(input) });
  }
  requireField(sizes.length > 0, "empty size list");
  return sizes;
}
function ownImages(p) {
  requireField(Array.isArray(p.images) && p.images.length >= 2, "missing product gallery");
  const ids = /* @__PURE__ */ new Set();
  const images = p.images.map((image) => {
    const id = String(image.id_image);
    const url = image.large?.url;
    requireField(/^\d+$/.test(id) && !ids.has(id) && url === CHIE_ORIGIN + "/" + id + "-large_default/" + p.link_rewrite + ".jpg", "foreign or duplicate gallery image");
    ids.add(id);
    return url;
  });
  const cover = p.images.findIndex((i) => i.id_image === p.cover?.id_image);
  requireField(cover >= 0, "missing gallery cover");
  return [images[cover], ...images.filter((_, i) => i !== cover)];
}
var categoryMap = /* @__PURE__ */ new Map([
  ["chie-mihara-sandals", "SANDAL"],
  ["chie-mihara-boots", "BOOT"],
  ["chie-mihara-ankle-boots", "ANKLE_BOOT"],
  ["chie-mihara-shoes", "OTHER_FOOTWEAR"],
  ["see-full-collection", "OTHER_FOOTWEAR"],
  ["chie-mihara-tienda-oficial-colecci\xF3n-primavera-verano-26", "OTHER_FOOTWEAR"]
]);
function parseChieMiharaProduct(item, html, now) {
  const markup = html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
  const base = item.url.replace("/" + item.id + "-" + item.combination + "-", "/" + item.id + "-");
  const canonicals = [...markup.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).filter((t) => attr(t, "rel") === "canonical");
  requireField(canonicals.length > 0 && canonicals.every((t) => new URL(attr(t, "href"), CHIE_ROOT).href === base), "canonical mismatch");
  const forms = [...markup.matchAll(/<input\b[^>]*>/gi)].map((m) => m[0]).filter((t) => attr(t, "name") === "id_product");
  requireField(forms.length > 0 && forms.every((t) => attr(t, "value") === item.id), "product form mismatch");
  const rows = [...markup.matchAll(/\sdata-product\s*=\s*(["'])([\s\S]*?)\1/gi)].map((m) => JSON.parse(decode(m[2]))).filter((p2) => String(p2?.id_product) === item.id);
  requireField(rows.length === 1 && String(rows[0].id_product_attribute) === item.combination, "combination mismatch");
  const p = rows[0];
  const categoryKey = decodeURIComponent(p.category);
  const category = categoryMap.get(categoryKey);
  requireField(category && !/\b(bags?|handbags?|accessories|kids?|children|men|wallets?)\b/i.test(p.category_name + " " + p.name), "unverified footwear scope");
  requireField(/^[\w-]+$/.test(p.link_rewrite) && decodeURIComponent(base) === CHIE_ORIGIN + "/en/" + categoryKey + "/" + item.id + "-" + p.link_rewrite + ".html", "product URL mismatch");
  const ref = p.reference?.trim().match(/^([A-Za-z0-9.-]+)_(\d+)$/);
  requireField(ref && p.name?.trim(), "unverified model reference");
  const attributes = Object.entries(p.attributes ?? {});
  const sizes = attributes.filter(([, a]) => a.group === "Shoe size");
  const colors = attributes.filter(([, a]) => a.group === "Colour");
  requireField(sizes.length === 1 && colors.length === 1 && colors[0][1].name?.trim() && /^\d+$/.test(colors[0][1].id_attribute), "missing shoe size or colour identity");
  shoeSize(sizes[0][1].name);
  const sourceSizes = sizeOptions(markup, sizes[0][0]);
  const images = ownImages(p);
  const color = colors[0][1].name.trim();
  return {
    source: "chie-mihara",
    brand: "CHIE MIHARA",
    sourceVerifiedAt: now,
    discoveredAt: now,
    sourceModelCode: ref[1],
    productName: p.name.trim(),
    productUrl: item.url,
    color,
    sourceSizes,
    sourceProductTags: [p.reference, "Colour ID " + colors[0][1].id_attribute],
    imageUrl: images[0],
    images,
    category,
    material: null,
    toeShape: null,
    heelHeight: null,
    heelType: null,
    details: null,
    collectionPath: "/en/footwear-57",
    collectionLabel: "Footwear",
    sourceCategoryId: p.category,
    sourceCategoryName: p.category_name,
    sourceCategoryUrl: CHIE_ROOT,
    hasNewBadge: false,
    isNewArrivalsCollection: false,
    variants: sourceSizes.map((s) => ({ title: p.name + " " + s.displaySize, color, sku: null, imageUrl: images[0] }))
  };
}
function assertChieResponse(url, result) {
  requireField(result.ok && result.status === 200 && result.url === url, "HTTP " + result.status + " or redirect");
  requireField(!/<title[^>]*>\s*(?:just a moment|access denied|attention required|security check|verify|maintenance|vercel security checkpoint)|cf-chl-|verify (?:that )?you are (?:a )?human/i.test(result.text), "access restricted");
  return result.text;
}

// sample.mjs
var samples = ["https://www.chiemihara.com/en/chie-mihara-sandals/15257-182198-lorvina-lavender-top-10.html", "https://www.chiemihara.com/en/chie-mihara-shoes/14549-195642-quesin-black-and-grape.html", "https://www.chiemihara.com/en/see-full-collection/17740-214564-bri-dedua_off_white.html", "https://www.chiemihara.com/en/chie-mihara-sandals/16943-206195-utrile-yellow.html", "https://www.chiemihara.com/en/see-full-collection/17676-213910-ryejo_off_white.html"];
samples.push("https://www.chiemihara.com/en/chie-mihara-tienda-oficial-colecci%C3%B3n-primavera-verano-26/16658-201951-yura-black.html");
var calls = 0;
async function load(url) {
  if (++calls > 36 || new URL(url).origin !== "https://www.chiemihara.com") throw Error("stop");
  if (calls > 1) await new Promise((r) => setTimeout(r, 1250));
  const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(22e3) });
  console.log("GET", response.status, url);
  return assertChieResponse(url, { url: response.url, ok: response.ok, status: response.status, text: response.ok ? await response.text() : "" });
}
var problems = 0;
for (const url of samples) {
  const [, id, combination] = url.match(/\/(\d+)-(\d+)-/);
  const html = await load(url);
  try {
    const p = parseChieMiharaProduct({ id, combination, url, paired: false }, html, (/* @__PURE__ */ new Date()).toISOString());
    console.log("SAMPLE", id, p.sourceModelCode, p.sourceSizes.length, p.sourceSizes.filter((s) => s.selectable).length, p.images.length, p.category);
  } catch (e) {
    problems++;
    console.log("PROBLEM", id, e.message);
    console.log("SOURCE", [...html.matchAll(/<link\b[^>]*canonical[^>]*>/gi)].map((m) => m[0]), [...html.replaceAll("&quot;", '"').matchAll(/"(?:category|category_name|reference|link_rewrite)":"([^"]{1,120})"/g)].slice(0, 8).map((m) => m[0]));
    const visible = html.replace(/<!--[\s\S]*?-->/g, "");
    console.log("GROUPS", [...visible.matchAll(/<ul[^>]+id="group_2"[\s\S]*?<\/ul>/g)].map((m) => m[0].replace(/<[^>]*>/g, " ").trim().replace(/\s+/g, " ")));
    console.log("IMAGES", [...new Set([...html.matchAll(/\/(\d+-large_default\/[^"<>]+\.jpg)"/g)].map((m) => m[1]))].slice(0, 8));
  }
}
var { items, total, pages } = await listChieMihara(load);
console.log("OFFICIAL_LIST", pages, total, new Set(items.map((x) => x.id)).size, items.filter((x) => !x.paired).length);
console.log("SCOPE", JSON.stringify([...new Set(items.map((x) => x.url.split("/")[4]))]));
console.log("BY_CATEGORY", JSON.stringify(Object.fromEntries([...new Set(items.map((x) => x.url.split("/")[4]))].map((k) => [k, items.find((x) => x.url.split("/")[4] === k).url]))));
if (problems) throw Error("unverified details: " + problems);
