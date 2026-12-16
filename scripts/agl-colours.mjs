// src/collector/agl.ts
var origin = "https://www.agl.com";
var path = "/collections/shoes";
var root = origin + path;
var articlePattern = /-(d\d{6}[a-z]{2}[a-z0-9]{9})$/;
var sizePattern = /^(?:3[3-9]|4[0-4])(?:\.5)?$/;
var maxPages = 40;
var maxFeedPages = 8;
function check(ok, reason) {
  if (!ok) throw new Error("AGL: " + reason);
}
var publicHttp = {
  async fetchText(url, options) {
    if (options?.delayMs) await new Promise((resolve) => setTimeout(resolve, options.delayMs));
    const r = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(25e3) });
    return { ok: r.ok, status: r.status, url: r.url, text: r.ok ? await r.text() : "" };
  }
};
function reader(http) {
  let calls = 0;
  return async (url) => {
    check(new URL(url).origin === origin, "foreign URL");
    const r = await http.fetchText(url, { delayMs: calls++ ? 1250 : 0, timeoutMs: 25e3 });
    check(r.ok && r.status === 200 && r.url === url, "HTTP " + r.status + " or redirect: " + url);
    check(
      r.text.trim() && !/<title[^>]*>\s*(?:just a moment|security check|verify|maintenance|vercel security checkpoint)|cf-chl-|cf-challenge|access denied|attention required|verify (?:that )?you are (?:a )?human/i.test(r.text),
      "empty or restricted response: " + url
    );
    return r.text;
  };
}
function clean(html) {
  return html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ");
}
function aglDetailColor(productUrl, html) {
  const url = new URL(productUrl);
  const article = url.pathname.match(articlePattern)?.[1].toUpperCase();
  check(article && url.origin === origin && url.pathname.startsWith("/products/"), "invalid detail URL");
  const text = clean(html).replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/gi, " ").replace(/\s+/g, " ");
  const details = text.match(/\bDetails\b(.+?)(?:Product care|Fitting guide|Order information|$)/i)?.[1];
  const codes = new Set(details?.match(/\bD\d{6}[A-Z]{2}[A-Z0-9]{9}\b/g) ?? []);
  check(codes.size === 1 && codes.has(article), "article missing or inconsistent in product details");
  const labels2 = [...text.matchAll(/\bColou?r\s*:\s*([^:]{1,75}?)\s+Size\s*:/gi)].map((m) => m[1].replaceAll("&amp;", "&").trim());
  check(
    labels2.length > 0 && new Set(labels2).size === 1 && /^[\p{L}][\p{L} '&.\/-]*$/u.test(labels2[0]),
    "unverified detail colour: " + article
  );
  return labels2[0];
}
function listing(html) {
  const pages = /* @__PURE__ */ new Set();
  const links = /* @__PURE__ */ new Set();
  for (const [tag] of clean(html).matchAll(/<(?:a|link)\s(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)) {
    const href = [...tag.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].find((m) => m[1].toLowerCase() === "href");
    if (!href) continue;
    const value = (href[2] ?? href[3]).replaceAll("&amp;", "&");
    if (!value.includes("/products/") && !value.includes("page=")) continue;
    const link = new URL(value, root);
    if (link.origin !== origin || link.username || link.password) continue;
    if (link.pathname === path && /^\?page=[1-9]\d*$/.test(link.search)) {
      pages.add(Number(link.searchParams.get("page")));
    }
    const match = link.pathname.match(/^\/(?:collections\/shoes\/)?products\/([a-z0-9-]+)\/?$/);
    if (match && /^<a\s/i.test(tag)) links.add(match[1]);
  }
  check(links.size, "missing footwear links");
  return { pages, links };
}
async function storefront(get) {
  const handles = /* @__PURE__ */ new Set();
  const perPage = [];
  let last = 1;
  for (let number = 1; number <= last; number++) {
    const { pages, links } = listing(await get(number === 1 ? root : root + "?page=" + number));
    if (number === 1) last = Math.max(1, ...pages);
    check(last <= maxPages && Math.max(number, ...pages) === last, "inconsistent pagination");
    check(number === last || pages.has(number + 1), "missing next page");
    const before = handles.size;
    for (const handle of links) handles.add(handle);
    check(handles.size > before, "repeated listing page");
    perPage.push([...links]);
  }
  return { handles, perPage };
}
function categoryOf(row) {
  const scope = [row.handle, row.title, row.product_type, ...row.tags].join(" ");
  check(
    !/\b(?:bags?|handbags?|wallets?|belts?|socks|shoe-care|accessories|clothing|gift-card|men|mens|boys?|kids?|children)\b/i.test(scope),
    "non-footwear or out of scope: " + row.handle
  );
  const name = row.handle;
  if (/\bslingbacks?\b/.test(name)) return "SLINGBACK";
  if (/\b(?:sneakers?|sneakerina)\b/.test(name)) return "SNEAKER";
  if (/\b(?:loafer|moccasin)s?\b/.test(name)) return "LOAFER";
  if (/\bballet\b/.test(name)) return "BALLERINA";
  if (/\b(?:ankle-boot|bootie|low-boot|chelsea-boot|beatle-boot)s?\b/.test(name)) return "ANKLE_BOOT";
  if (/\bboots?\b/.test(name)) return "BOOT";
  if (/\bpumps?\b/.test(name)) return "PUMP";
  if (/\bsandals?\b/.test(name)) return "SANDAL";
  if (/\bmules?\b/.test(name)) return "MULE";
  check(/\b(?:slipper|shoe|flat)s?\b/.test(name), "unverified footwear: " + name);
  return "OTHER_FOOTWEAR";
}
function uniqueId(ids, id, kind) {
  check(Number.isSafeInteger(id) && id > 0 && !ids.has(id), "missing or duplicate " + kind + " ID");
  ids.add(id);
}
function identitySets() {
  return {
    productIds: /* @__PURE__ */ new Set(),
    variantIds: /* @__PURE__ */ new Set(),
    imageIds: /* @__PURE__ */ new Set(),
    imagePaths: /* @__PURE__ */ new Set(),
    articles: /* @__PURE__ */ new Set(),
    modelNames: /* @__PURE__ */ new Map()
  };
}
function product(row, ids, now) {
  uniqueId(ids.productIds, row.id, "product");
  check(["AGL STORE", "AGL Shoes"].includes(row.vendor) && row.title?.trim() && Array.isArray(row.tags) && row.tags.includes("EU"), "unverified vendor or market");
  const category = categoryOf(row);
  const article = row.handle.match(articlePattern)?.[1]?.toUpperCase();
  check(article && !ids.articles.has(article), "missing or duplicate article: " + row.handle);
  ids.articles.add(article);
  const model = article.slice(0, 9);
  const name = row.title.normalize("NFD").replace(/[\p{M}'’]/gu, "").trim().replace(/\s+/g, " ").toLowerCase();
  check(!ids.modelNames.has(model) || ids.modelNames.get(model) === name, "conflicting model identity: " + model);
  ids.modelNames.set(model, name);
  const option = row.options[0];
  check(
    row.options.length === 1 && option.name === "Size" && option.position === 1 && Array.isArray(option.values) && option.values.length === row.variants.length && row.variants.length > 0,
    "missing or mixed options: " + article
  );
  const sizes = new Set(option.values);
  const here = /* @__PURE__ */ new Set();
  const sourceSizes = row.variants.map((v) => {
    uniqueId(ids.variantIds, v.id, "variant");
    here.add(v.id);
    const size = v.option1;
    check(typeof size === "string" && sizePattern.test(size) && sizes.delete(size) && v.title === size && v.option2 == null && v.option3 == null && typeof v.available === "boolean" && v.sku === article + "-" + size.replace(".5", "M"), "size/SKU mismatch: " + article);
    return { size, displaySize: size, sku: v.sku, selectable: v.available };
  });
  check(row.images.length >= 2, "missing gallery: " + article);
  const images = row.images.map((image) => {
    uniqueId(ids.imageIds, image.id, "gallery");
    const url = new URL(image.src);
    const filename = url.pathname.split("/").pop()?.toUpperCase() ?? "";
    const explicitCode = filename.match(/^D\d{6}[A-Z]{2}[A-Z0-9]{9}/)?.[0];
    check(
      image.product_id === row.id && image.variant_ids.every((id) => here.has(id)) && url.origin === "https://cdn.shopify.com" && !url.username && !url.password && !url.hash && /^(?:\?v=\d+)?$/.test(url.search) && /^\/s\/files\/1\/1009\/9140\/2371\/files\/[\w.-]+\.jpg$/i.test(url.pathname) && filename.startsWith(model) && (!explicitCode || explicitCode === article) && !ids.imagePaths.has(url.pathname),
      "unverified or duplicate image: " + article
    );
    ids.imagePaths.add(url.pathname);
    return image.src;
  });
  return {
    source: "agl",
    brand: "AGL",
    sourceModelCode: model,
    productName: row.title.trim(),
    productUrl: origin + "/products/" + row.handle,
    color: article,
    sourceSizes,
    images,
    imageUrl: images[0],
    category,
    material: null,
    toeShape: null,
    heelType: null,
    heelHeight: null,
    details: null,
    sourceProductType: row.product_type || category.replaceAll("_", " "),
    sourceProductTags: row.tags,
    sourceVerifiedAt: now,
    discoveredAt: now,
    collectionPath: path,
    collectionLabel: "Shoes",
    sourceCategoryName: "Shoes",
    sourceCategoryId: "shoes",
    sourceCategoryPath: path,
    sourceCategoryUrl: root,
    hasNewBadge: false,
    isNewArrivalsCollection: false,
    variants: sourceSizes.map((s) => ({ title: row.title + " " + s.size, sku: s.sku, color: article, imageUrl: images[0] }))
  };
}
async function collectAgl(http = publicHttp) {
  const collectedAt = (/* @__PURE__ */ new Date()).toISOString();
  const get = reader(http);
  const result = {
    slug: "agl",
    brand: "AGL",
    root,
    collectedAt,
    products: [],
    excluded: [],
    paginationExhausted: false,
    total: 0,
    endTotal: 0,
    errors: []
  };
  try {
    const start = await storefront(get);
    result.total = start.handles.size;
    const ids = identitySets();
    const missing = new Set(start.handles);
    const products = [];
    for (let page = 1; ; page++) {
      check(page <= maxFeedPages, "product feed page limit");
      const data = JSON.parse(await get(root + "/products.json?limit=250&page=" + page));
      check(Array.isArray(data.products) && data.products.length <= 250, "malformed feed");
      if (!data.products.length) break;
      for (const row of data.products) {
        check(missing.delete(row.handle), "unexpected or repeated handle: " + row.handle);
        products.push(product(row, ids, collectedAt));
      }
    }
    check(!missing.size, "incomplete feed: " + missing.size + " missing handles");
    const end = await storefront(get);
    result.endTotal = end.handles.size;
    check(JSON.stringify(start.perPage) === JSON.stringify(end.perPage), "storefront changed during collection");
    result.paginationExhausted = true;
    result.products = products;
  } catch (e) {
    result.errors.push(e instanceof Error ? e.message : "AGL collection failed");
  }
  return result;
}

// agl-check.ts
import { writeFile, mkdir } from "node:fs/promises";
var c = await collectAgl();
console.log(JSON.stringify({ status: c.errors.length ? "INCOMPLETE" : "LISTING OK", total: c.total, end: c.endTotal, errors: c.errors, count: c.products.length }));
if (c.errors.length) throw Error(c.errors.join(","));
if (c.products.length > 320) throw Error("Reassess collection size");
var labels = {};
for (const p of c.products) {
  await new Promise((r) => setTimeout(r, 1250));
  const res = await fetch(p.productUrl, { redirect: "manual", signal: AbortSignal.timeout(25e3) });
  if (res.status !== 200 || res.url !== p.productUrl) throw Error("STOP HTTP " + res.status);
  const html = await res.text();
  if (!html.trim() || /<title[^>]*>\s*(?:Just a moment|access denied|attention required|security check|verify|maintenance)|cf-chl-|cf-challenge|verify (?:that )?you are (?:a )?human/i.test(html)) throw Error("STOP unclear response");
  try {
    const color = aglDetailColor(p.productUrl, html);
    labels[p.productUrl] = color;
    if (Object.keys(labels).length <= 3 || Object.keys(labels).length % 20 === 0) console.log("verified", Object.keys(labels).length, p.color, color);
  } catch (e) {
    const plain = html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
    console.log(p.productUrl, plain.match(/\bColou?r\b.{0,130}/ig)?.slice(-3), plain.match(/.{0,24}\bD\d{6}[A-Z]{2}[A-Z0-9]{9}\b.{0,45}/g)?.slice(-3));
    throw e;
  }
}
await mkdir("evidence", { recursive: true });
await writeFile("evidence/agl-colors.json", JSON.stringify({ collectedAt: c.collectedAt, labels }));
console.log("DONE", Object.keys(labels).length);
