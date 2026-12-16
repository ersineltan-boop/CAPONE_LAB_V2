// src/collector/prada.ts
var origin = "https://www.prada.com";
var path = "/us/en/womens/shoes/c/10070US";
var PRADA_ROOT = origin + path;
var PRADA_CDN = origin + "/content/dam/pradabkg_products/";
var PRADA_SIZE = /^(?:3[3-9]|4[0-6])(?:\.5)?$/;
var pageSize = 24;
var maxProducts = 320;
var articlePattern = /^([A-Z0-9]{6})_([A-Z0-9]{3,4})_(F[A-Z0-9]{4})_F_([A-Z0-9]{3,5})$/;
function check(ok, reason) {
  if (!ok) throw new Error("PRADA: " + reason);
}
var publicHttp = {
  async fetchText(url, options) {
    if (options?.delayMs) await new Promise((resolve) => setTimeout(resolve, options.delayMs));
    const r = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(25e3) });
    return { ok: r.ok, status: r.status, url: r.url, text: r.ok ? await r.text() : "" };
  }
};
function reader(http) {
  let calls2 = 0;
  return async (url) => {
    check(new URL(url).origin === origin, "foreign URL");
    const r = await http.fetchText(url, { delayMs: calls2++ ? 1750 : 0, timeoutMs: 25e3 });
    check(r.ok && r.status === 200 && r.url === url, "HTTP " + r.status + " or redirect: " + url);
    check(
      r.text.trim() && !/<title[^>]*>\s*(?:just a moment|security check|verify|maintenance|access denied|attention required|pardon our interruption|vercel security checkpoint)|cf-chl-|cf-challenge|verify (?:that )?you are (?:a )?human|captcha-delivery/i.test(r.text),
      "empty or restricted response: " + url
    );
    return r.text;
  };
}
function pradaIdentity(url) {
  const parts = url.slice(origin.length).match(/^\/us\/en\/p\/([a-z0-9-]+)\/([A-Z0-9_]+)$/);
  check(url.startsWith(origin) && parts, "invalid product URL: " + url);
  const [, handle, article] = parts;
  const fields = article.match(articlePattern);
  check(fields, "invalid article: " + article);
  const model = [fields[1], fields[2], "F", fields[4]].join("_");
  return { article, model, handle };
}
function pradaCategoryOf(handle) {
  check(
    !/\b(?:mens?|boys?|girls?|kids?|children|bags?|socks|wallets?|belts?|accessories|shoe-care)\b/i.test(handle),
    "out of scope: " + handle
  );
  if (/\bsneakers?\b/.test(handle)) return "SNEAKER";
  if (/\b(?:ankle-boots?|booties|bootie)\b/.test(handle)) return "ANKLE_BOOT";
  if (/\bboots?\b/.test(handle)) return "BOOT";
  if (/\bballerinas?\b/.test(handle)) return "BALLERINA";
  if (/\bslingbacks?\b/.test(handle)) return "SLINGBACK";
  if (/\bpumps?\b/.test(handle)) return "PUMP";
  if (/\bloafers?\b/.test(handle)) return "LOAFER";
  if (/\bmules?\b/.test(handle)) return "MULE";
  if (/\bthong-sandals?\b/.test(handle)) return "THONG";
  if (/\bwedge-sandals?\b/.test(handle)) return "WEDGE";
  if (/\b(?:sandals?|slides?)\b/.test(handle)) return "SANDAL";
  check(/\b(?:lace-up-shoes?|slippers?)\b/.test(handle), "unverified footwear: " + handle);
  return "OTHER_FOOTWEAR";
}
function pradaName(name, color) {
  check(typeof color === "string" && /^[\p{L}][\p{L}\d +&'’.,/-]*$/u.test(color) && color === color.trim() && !/^(?:select|choose|unknown|undefined|null|not available|n\/a)\b/i.test(color), "invalid colour");
  const suffix = " - " + color;
  check(typeof name === "string" && name.endsWith(suffix), "name/colour mismatch");
  const title = name.slice(0, -suffix.length).trim();
  check(
    title && !/[<>\r\n]|\b(?:mens?|kids?|boys?|girls?|children|bags?|socks|belts?|wallets?|accessories)\b/i.test(title),
    "unverified product name"
  );
  return title;
}
function pradaGallery(article, images) {
  const parts = article.match(articlePattern);
  check(
    parts && Array.isArray(images) && images.length >= 2 && new Set(images).size === images.length,
    "missing or duplicate gallery: " + article
  );
  const [, style, fabric, shade] = parts;
  const prefix = PRADA_CDN + [style[0], style.slice(0, 3), style, fabric + shade, article].join("/") + "_";
  for (const url of images) {
    check(typeof url === "string" && url.startsWith(prefix) && /^[A-Z0-9]{2,8}\.jpg$/.test(url.slice(prefix.length)) && !/swatch|noimage/i.test(url), "unverified gallery photo: " + article);
  }
  return images;
}
function attr(tag, key) {
  const pair = [...tag.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].find((m) => m[1].toLowerCase() === key);
  return pair ? (pair[2] ?? pair[3]).replaceAll("&amp;", "&") : "";
}
function pageData(html) {
  const nodes = [];
  function visit(value) {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!value || typeof value !== "object") return;
    const node = value;
    nodes.push(node);
    visit(node["@graph"]);
    visit(node.mainEntity);
  }
  const markup = html.replace(/<!--[\s\S]*?-->|<(style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ").replace(/(<script\b[^>]*>)([\s\S]*?)<\/script\s*>/gi, (_, tag, raw) => {
    if (attr(tag, "type").toLowerCase() === "application/ld+json") visit(JSON.parse(raw));
    return " ";
  });
  return { nodes, markup };
}
var listingUrl = (page) => page === 1 ? PRADA_ROOT : PRADA_ROOT + "/page/" + page;
function listing(html, page) {
  const { nodes, markup } = pageData(html);
  const counts = nodes.filter((n) => "numberOfItems" in n).map((n) => n.numberOfItems);
  const plain = markup.replace(/<[^>]*>/g, " ").replace(/&nbsp;|&#160;/gi, " ");
  const visible = [...plain.matchAll(/\b(\d+)\s+Products?\b/gi)].map((m) => m[1]);
  const total = Number(counts[0]);
  check(counts.length && visible.length && Number.isSafeInteger(total) && total > 0 && total <= maxProducts && [...counts, ...visible].every((n) => n === total || n === String(total)), "unverified total on page " + page);
  const last = Math.ceil(total / pageSize);
  const links = /* @__PURE__ */ new Set();
  let next = false;
  for (const [tag] of markup.matchAll(/<(?:a|link)\s(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)) {
    const href = attr(tag, "href");
    if (!href.includes("/us/en/p/") && !href.includes(path + "/page/")) continue;
    const url = new URL(href, PRADA_ROOT);
    check(url.origin === origin && !url.username && !url.password, "foreign listing link");
    if (url.pathname.startsWith("/us/en/p/")) {
      links.add(origin + url.pathname);
    } else if (url.pathname.startsWith(path + "/page/")) {
      const number = Number(url.pathname.slice((path + "/page/").length));
      check(
        Number.isInteger(number) && number >= 2 && number <= last && url.href === listingUrl(number),
        "invalid pagination on page " + page
      );
      if (number === page + 1) next = true;
    }
  }
  check(next === page < last, "missing or unexpected next page " + page);
  check(links.size === Math.min(pageSize, total - (page - 1) * pageSize), "wrong item count on page " + page);
  return { total, urls: [...links] };
}
async function storefront(get, start) {
  const pages = [];
  const articles = /* @__PURE__ */ new Set();
  const handles = /* @__PURE__ */ new Map();
  let total = 0;
  for (let page = 1; page === 1 || articles.size < total; page++) {
    const result = listing(await get(listingUrl(page)), page);
    if (page === 1) total = result.total;
    check(total === result.total && (!start || total === start.total), "total changed on page " + page);
    if (start) check(JSON.stringify(start.pages[page - 1]) === JSON.stringify(result.urls), "listing changed on page " + page);
    for (const url of result.urls) {
      const { article, model, handle } = pradaIdentity(url);
      pradaCategoryOf(handle);
      check(!articles.has(article), "repeated article: " + article);
      check(!handles.has(model) || handles.get(model) === handle, "conflicting model URLs: " + model);
      articles.add(article);
      handles.set(model, handle);
    }
    pages.push(result.urls);
  }
  check(articles.size === total && (!start || start.pages.length === pages.length), "incomplete storefront");
  return { pages, total };
}
function sizesFor(sizes, markup, article) {
  const labels = [];
  for (const [tag] of markup.matchAll(/<[a-z][\w-]*\s(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)) {
    if (!/aria-label/i.test(tag)) continue;
    const label = attr(tag, "aria-label");
    if (/^Select size\s+\d/i.test(label)) labels.push(label.replace(/^Select size\s+/i, ""));
  }
  check(Array.isArray(sizes) && sizes.length > 0 && labels.length === sizes.length, "missing size evidence: " + article);
  return sizes.map((size, i) => {
    check(typeof size === "string" && PRADA_SIZE.test(size) && (!i || Number(size) > Number(sizes[i - 1])) && labels[i] === size.replace(".", ","), "size mismatch or duplicate: " + article);
    return { size, displaySize: labels[i], sku: null, selectable: null };
  });
}
function product(html, url, now, titles) {
  const { nodes, markup } = pageData(html);
  const { article, handle, model } = pradaIdentity(url);
  const products = nodes.filter((n) => n["@type"] === "Product");
  const p = products[0];
  check(
    products.length === 1 && p.url === url && p.sku === article && p.mpn === article,
    "ambiguous or mismatched product: " + article
  );
  for (const [tag] of markup.matchAll(/<link\s(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)) {
    if (/\bcanonical\b/i.test(attr(tag, "rel"))) {
      check(new URL(attr(tag, "href"), origin).href === url, "conflicting canonical: " + article);
    }
  }
  const brand = p.brand, audience = p.audience;
  check(brand?.["@type"] === "Brand" && brand.name === "PRADA" && audience?.["@type"] === "PeopleAudience" && audience.suggestedGender === "female" && typeof p.category === "string" && /^Womens > Shoes > \S/.test(p.category) && !/\b(?:mens?|kids?|boys?|girls?|children|bags?|accessories)\b/i.test(p.category), "unverified scope: " + article);
  const title = pradaName(p.name, p.color);
  check(!titles.has(model) || titles.get(model) === title, "conflicting model names: " + model);
  titles.set(model, title);
  const productName = p.name, color = p.color;
  const images = pradaGallery(article, p.image);
  const sourceSizes = sizesFor(p.size, markup, article);
  return {
    source: "prada",
    brand: "PRADA",
    sourceModelCode: model,
    sourceArticleCode: article,
    productName,
    productUrl: url,
    color,
    category: pradaCategoryOf(handle),
    sourceProductType: p.category,
    sourceProductTags: [],
    sourceSizes,
    images,
    imageUrl: images[0],
    material: null,
    toeShape: null,
    heelHeight: null,
    heelType: null,
    details: null,
    sourceVerifiedAt: now,
    discoveredAt: now,
    collectionPath: path,
    collectionLabel: "Shoes",
    sourceCategoryName: "Shoes",
    sourceCategoryId: "10070US",
    sourceCategoryPath: path,
    sourceCategoryUrl: PRADA_ROOT,
    hasNewBadge: false,
    isNewArrivalsCollection: false,
    variants: sourceSizes.map((s) => ({ title: productName + " " + s.size, color, sku: null, imageUrl: images[0] }))
  };
}
async function collectPrada(http = publicHttp) {
  const collectedAt = (/* @__PURE__ */ new Date()).toISOString();
  const result = {
    slug: "prada",
    brand: "PRADA",
    root: PRADA_ROOT,
    collectedAt,
    total: 0,
    endTotal: 0,
    paginationExhausted: false,
    products: [],
    excluded: [],
    errors: []
  };
  const get = reader(http);
  try {
    const start = await storefront(get);
    result.total = start.total;
    const products = [];
    const titles = /* @__PURE__ */ new Map();
    for (const url of start.pages.flat()) {
      products.push(product(await get(url), url, collectedAt, titles));
    }
    const end = await storefront(get, start);
    result.endTotal = end.total;
    check(end.total === start.total && products.length === end.total, "storefront total changed");
    result.paginationExhausted = true;
    result.products = products;
  } catch (error) {
    result.errors.push(error instanceof Error ? error.message : "PRADA collection failed");
  }
  return result;
}

// prada-sample.ts
var calls = 0;
var c = await collectPrada({ async fetchText(url) {
  if (calls++ >= 14) throw Error("sample cap");
  if (calls > 1) await new Promise((r) => setTimeout(r, 1800));
  const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(25e3) });
  if (!response.ok || response.url !== url || response.status !== 200) throw Error("STOP HTTP " + response.status);
  const text = await response.text();
  if (!text.trim() || /<title[^>]*>\s*(?:just a moment|security check|verify|maintenance|access denied|attention required|pardon our interruption)|cf-chl-|cf-challenge|verify (?:that )?you are (?:a )?human|captcha-delivery/i.test(text)) throw Error("STOP verification");
  console.log("page", url, "size labels", (text.match(/aria-label="Select size \d/g) || []).length, "counts", (text.match(/"numberOfItems"\s*:\s*"?\d+/gi) || []).slice(0, 2), "canonical", text.match(/<link\b[^>]*rel="canonical"[^>]*>/i)?.[0]?.slice(0, 177));
  if (calls === 1) console.log("list data", text.match(/.{0,110}"numberOfItems".{0,35}/)?.[0]);
  return { url, ok: true, status: 200, text };
} });
console.log("checked", calls - 1, c.total, c.errors);
if (calls < 15 || c.errors[0] !== "sample cap") throw Error(c.errors[0] ?? "review");
