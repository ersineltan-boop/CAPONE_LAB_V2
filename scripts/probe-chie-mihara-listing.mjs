// Read-only listing census for #287. Never writes or activates a catalog.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

const origin = "https://www.chiemihara.com";
const root = origin + "/en/footwear-57";
let requests = 0;
async function load(url) {
  assert.equal(new URL(url).origin, origin);
  if (requests++) await delay(1250);
  const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(22000) });
  console.log("GET", response.status, url, new Date().toISOString());
  if (response.status !== 200) throw new Error("STOP_HTTP_" + response.status);
  const html = await response.text();
  if (/<title[^>]*>\s*(?:Just a moment|Access denied|Attention required|Security check|Verify|Vercel security checkpoint)|cf-chl-|verify (?:that )?you are (?:a )?human/i.test(html)) throw new Error("STOP_HUMAN_VERIFICATION");
  return html;
}
function parse(html) {
  const text = html.replace(/<script\b[\s\S]*?<\/script>/gi," ").replace(/<[^>]*>/g, " ").replace(/&nbsp;|&#160;/g," ").replace(/\s+/g," ");
  const ranges = [...text.matchAll(/Showing\s+([\d,]+)\s*[-–]\s*([\d,]+)\s+of\s+([\d,]+)/gi)].map(m=>m.slice(1).map(v=>Number(v.replace(/,/g,""))));
  assert.ok(ranges.length, "Missing official range");
  for (const r of ranges) assert.deepEqual(r, ranges[0]);
  const [start,end,total] = ranges[0];
  const rawLinks = new Map();
  const pages = new Map();
  for (const match of html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi)) {
    let url;
    try { url = new URL(match[1].replace(/&amp;/g,"&"), root); } catch { continue; }
    if (url.origin !== origin) continue;
    if (url.pathname === "/en/footwear-57" && /^\d+$/.test(url.searchParams.get("page")??"") && [...url.searchParams].length===1) pages.set(Number(url.searchParams.get("page")),url.href);
    const m = url.pathname.match(/^\/en\/[^/]+\/(\d+)(?:-(\d+))?-[^/]+\.html$/i);
    if (m) rawLinks.set(url.origin + url.pathname, { id:m[1], combination:m[2]??null });
  }
  // Labels may add a second link without the default combination ID.
  // A title-only tile must be confirmed independently on the official product page.
  // Never collapse two combination URLs or infer a color from the listing ID.
  const links = new Map();
  const baseLinks = new Set();
  for (const [url, entry] of rawLinks) {
    if (!entry.combination) continue;
    const base = url.replace("/" + entry.id + "-" + entry.combination + "-", "/" + entry.id + "-");
    assert.ok(![...links.values()].some(v => v.id === entry.id), "Multiple combinations for one listing");
    const paired = rawLinks.get(base)?.id === entry.id;
    if (paired) baseLinks.add(base);
    else console.log("VERIFY_SINGLE",url);
    links.set(url,{...entry,paired});
  }
  console.log(JSON.stringify({start,end,total,raw:rawLinks.size,uniqueLinks:links.size,pages:[...pages.keys()]}));
  assert.equal(rawLinks.size, baseLinks.size + links.size, "Unmatched base URL");
  assert.equal(links.size, end-start+1, "Listing needs tighter URL scoping");
  return {start,end,total,links,pages};
}
const first = parse(await load(root));
assert.equal(first.start,1);
const all = new Map();
let page = first, number = 1;
while (true) {
  assert.equal(page.total,first.total);
  assert.equal(page.start,all.size+1);
  for (const [url,ids] of page.links) {
    assert.ok(!all.has(url), "Repeated product URL");
    all.set(url,ids);
  }
  assert.equal(page.end,all.size);
  if (page.end === page.total) {
    assert.ok(!page.pages.has(number+1), "Unexpected next page");
    break;
  }
  assert.ok(number < 30 && page.pages.has(number+1), "Missing next page or safety limit");
  page = parse(await load(page.pages.get(++number)));
}
const final = parse(await load(root));
assert.equal(final.total,first.total);
assert.deepEqual([...final.links], [...first.links]);
const urls = [...all.keys()];
console.log("LISTING_ONLY",JSON.stringify({pages:number, total:all.size, uniqueIds:new Set([...all.values()].map(v=>v.id)).size, withCombination:[...all.values()].filter(v=>v.combination).length}));
const singles = urls.flatMap((u,i) => all.get(u).paired ? [] : [i]);
assert.equal(new Set([...all.values()].map(v=>v.id)).size,all.size,"Repeated listing ID across pages");
assert.ok(singles.length<=12,"Manual review needed for unexpectedly many unpaired URLs");
for (const idx of new Set([...singles,0,Math.floor(urls.length/2),urls.length-1])) {
  const url = urls[idx], html = await load(url);
  if (!all.get(url).paired) {
    const id = all.get(url).id;
    const productForm = [...html.matchAll(/<input\b[^>]+>/gi)].some(([tag]) =>
      /\bname=["']id_product["']/i.test(tag) && tag.match(/\bvalue=["'](\d+)["']/)?.[1] === id);
    const ownMetadata = html.includes(url + "#/shoe_size-") || html.includes(url + "#/colour-");
    const confirmed = productForm || ownMetadata;
    console.log("SINGLE_CONFIRMATION", { id, productForm, ownMetadata, confirmed });
    assert.ok(confirmed, "Cannot confirm single URL on its official product page");
  }
  const canonical = html.match(/<link\b[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["']/i)?.[1];
  const schema = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].flatMap(m=>{ try {const o=JSON.parse(m[1]);return o["@graph"]??[o]} catch {return []} });
  const product=schema.find(s=>s?.["@type"]==="Product");
  console.log("SAMPLE_ONLY", JSON.stringify({id:all.get(url).id,canonical,productSchema:!!product,fields:Object.keys(product??{}),sizesForm:/group\[\d+\]/.test(html),hasDataProduct:/data-product=["']/.test(html),galleryImageIds:new Set([...html.matchAll(/\/(\d+)-large_default\//g)].map(m=>m[1])).size}));
}
console.log("NO_ACTIVATION: individual color, size, gallery and scope validation still required");
