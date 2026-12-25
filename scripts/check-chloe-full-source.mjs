import { setTimeout as delay } from "node:timers/promises";
import { writeFile } from "node:fs/promises";

const origin = "https://www.chloe.com";
const root = origin + "/en-us/c/shoes";
const report = { source: root, startedAt: new Date().toISOString(), pages: [], urls: [], samples: [], errors: [] };
const MAX_CALLS = 400;
let calls = 0;
const check = (v, m) => { if (!v) throw new Error(m); };
const log = (label, x) => console.log(label, JSON.stringify(x));
const decode = (s) => s.replaceAll("&amp;", "&").replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&nbsp;", " ");
const plain = s => decode(s.replace(/<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>|<!--[\s\S]*?-->/gi, " ").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ");
const ld = (html) => [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map(m => JSON.parse(m[1])).flat().flatMap(x => [x, ...(x?.["@graph"] ?? []), x?.mainEntity].filter(Boolean));
const url = value => new URL(decode(value), origin);
const productIdentity = value => {
  const u = url(value);
  const match = u.pathname.match(/^\/en-us\/p\/shoes\/([a-z0-9-]+)\/([A-Z0-9]+)\.html$/);
  check(u.origin === origin && !u.search && !u.hash && match, "unexpected product URL " + u.href);
  return { url: u.href, category: match[1], article: match[2] };
};
async function get(u) {
  check(url(u).origin === origin && ++calls <= MAX_CALLS, "request bound");
  if (calls > 1) await delay(1550);
  const r = await fetch(u, { redirect: "manual", signal: AbortSignal.timeout(25000) });
  check(r.status === 200 && r.url === u, "HTTP " + r.status + " or redirect " + u + " " + new Date().toISOString());
  const html = await r.text();
  check(!r.headers.has("x-vercel-mitigated") && !/<title[^>]*>\s*(?:just a moment|attention required|security check|verify|maintenance|access denied|pardon our interruption)|cf-chl-|cf-challenge|verify (?:that )?you are (?:a )?human|captcha-delivery|checking your browser|unusual traffic/i.test(html), "Access control " + u + " " + new Date().toISOString());
  return html;
}
function listing(html, expectedPage, expectedSize) {
  const text = plain(html);
  const counts = [...text.matchAll(/\b(?:viewed\s+[\d,]+\s+products?\s+of\s+|Show\s+)([\d,]+)(?:\s+Results)?\b/gi)].map(x => Number(x[1].replaceAll(",", "")));
  check(counts.length && new Set(counts).size === 1 && counts[0] > 0 && counts[0] <= 360, "missing/contradictory count " + counts);
  const total = counts[0];
  const lists = ld(html).filter(x => x["@type"] === "ItemList");
  check(lists.length === 1 && Array.isArray(lists[0].itemListElement), "missing authoritative ItemList");
  const rows = lists[0].itemListElement.map((x,i) => {
    check(x.position === i+1 && x.item?.["@type"] === "Product", "invalid list position or type");
    return productIdentity(x.item.url);
  });
  check(rows.length === Math.min(total,expectedSize), "cumulative page length mismatch " + rows.length + "/" + Math.min(total,expectedSize));
  check(new Set(rows.map(x=>x.url)).size===rows.length && new Set(rows.map(x=>x.article)).size===rows.length, "duplicate URLs/article identities");
  const hrefs = [...new Set([...html.matchAll(/\bhref=["']([^"']+)["']/gi)].map(m => decode(m[1])).filter(s => s.startsWith("/") || s.startsWith(origin)).map(s=>url(s).href))];
  const next = hrefs.filter(h => {
    const u = url(h);
    return u.origin === origin && u.pathname === "/en-us/c/shoes" && u.searchParams.get("page") === String(expectedPage+1) && u.searchParams.get("start") === "0" && u.searchParams.get("sz") === String(expectedSize + 24);
  });
  check(rows.length === total ? next.length === 0 : next.length === 1, "terminal/next link not reconciled: " + next.length);
  return { total, rows, next: next[0] ?? null };
}
async function traverse() {
  let current = root, previous = [], total = null;
  for (let page = 1; page <= 15; page++) {
    const data = listing(await get(current), page, page*24);
    check(total === null || total===data.total, "count changed");
    total = data.total;
    check(previous.every((row,i) => row.url === data.rows[i].url), "cumulative page prefix drift");
    report.pages.push({ url: current, total, length: data.rows.length, next: data.next, first: data.rows[0], last: data.rows.at(-1) });
    log("LIST_PAGE", report.pages.at(-1));
    previous = data.rows;
    if (!data.next) {
      check(previous.length===total,"incomplete listing");
      report.urls=previous;
      return;
    }
    current = data.next;
  }
  throw Error("page cap reached");
}
async function sample(entry) {
  const html=await get(entry.url);
  const objects=ld(html);
  const products=objects.filter(x=>x["@type"]==="Product");
  check(products.length===1,"ambiguous product " + entry.url);
  const p=products[0];
  check(p.sku===entry.article && productIdentity(p.url).url===entry.url && String(p.brand?.name).toLowerCase()==="chloe","PDP identity mismatch " + entry.url);
  const images=Array.isArray(p.image)?p.image:[p.image];
  check(images.length && images.every(v=>typeof v==="string" && url(v).origin===origin && url(v).pathname.includes("/images/all-images/"+entry.article+"/")),"foreign/missing gallery "+entry.url);
  const tags=[...html.matchAll(/<(?:button|option|input|a|select|div|span)\b[^>]*>/gi)].map(m=>decode(m[0]));
  const sizeTags=tags.filter(s=>/^<input\b/i.test(s)&&/\bname=["']attribute-radio-size["']/i.test(s));
  check(sizeTags.length>0 && sizeTags.length<=80,"missing/oversized picker "+entry.url);
  const labels=[...html.matchAll(/<label\b[^>]*\bfor=["']attribute-item-[^"']+["'][^>]*>[\s\S]*?<\/label>/gi)].map(x=>x[0].slice(0,1000));
  const sizeHints=tags.filter(s=>/\bclass=["'][^"']*notify-me-size-link/.test(s)&&s.includes(entry.article));
  const idTags=tags.filter(s=>/\bdata-master-id=["']/.test(s)&&/\bdata-pid=["']/.test(s));
  const masterTags=idTags.filter(s=>s.match(/\bdata-pid=["']([^"']+)["']/)?.[1]===entry.article);
  const masterIds=masterTags.map(s=>s.match(/\bdata-master-id=["']([^"']+)["']/)?.[1]);
  check(masterIds.length>0 && masterIds.every(v=>typeof v==="string" && /^[A-Z0-9]+$/.test(v) && entry.article.startsWith(v)) && new Set(masterIds).size===1,"missing or contradictory master "+entry.url);
  const breadcrumb=objects.filter(x=>x["@type"]==="BreadcrumbList").map(x=>x.itemListElement?.map(b=>({name:b.name,item:b.item})));
  check(breadcrumb.length===1 && breadcrumb[0]?.some(b=>b.name==="Shoes"&&b.item===root) && breadcrumb[0]?.some(b=>b.item===entry.url),"wrong breadcrumb "+entry.url);
  check(typeof p.name==="string"&&p.name.trim()&&typeof p.color==="string"&&p.color.trim(),"missing name/color "+entry.url);
  const out={entry,master:masterIds[0],name:p.name,color:p.color,description:p.description,images,offer:p.offers?.availability,breadcrumb,sizeTags,labels,sizeHints};
  report.samples.push(out);
  log("PDP", {article:entry.article,category:entry.category,master:out.master,name:out.name,color:out.color,photos:images.length,radioValues:sizeTags.map(t=>t.match(/\bvalue=["']([^"']+)["']/)?.[1]),labelCount:labels.length,notifyCount:sizeHints.length});
}
try {
  await traverse();
  const initial=report.urls.slice();
  const initialPages=report.pages.slice();
  for (const x of initial) await sample(x);
  check(report.samples.length===initial.length,"incomplete PDP coverage");
  const allImages=report.samples.flatMap(x=>x.images);
  check(new Set(allImages).size===allImages.length,"reused gallery image");
  report.pages=[]; await traverse();
  check(JSON.stringify(report.urls)===JSON.stringify(initial)&&JSON.stringify(report.pages)===JSON.stringify(initialPages),"closing listing traversal disagreed");
  report.startPages=initialPages; report.endTotal=report.urls.length;
  log("FULL_SOURCE_EVIDENCE", {total:report.urls.length,categories:[...new Set(report.urls.map(x=>x.category))],articles:report.samples.length,models:new Set(report.samples.map(x=>x.master)).size,photos:allImages.length,endTotal:report.endTotal,diagnosticOnly:true});
} catch(e) {
  report.errors.push(String(e));
  log("BLOCKER", {error:String(e),calls,at:new Date().toISOString()});
  process.exitCode=1;
} finally {
  report.finishedAt=new Date().toISOString();
  report.requests=calls;
  await writeFile("chloe-full-source-evidence.json",JSON.stringify(report,null,2));
}
