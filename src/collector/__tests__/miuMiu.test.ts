import { describe, expect, it } from "vitest";
import type { OnboardingHttp, OnboardingHttpResult } from "../../onboarding/http";
import { collectMiuMiu, MIU_CDN, MIU_ROOT, miuIdentity, miuCategoryOf } from "../miuMiu";

const base = "https://www.miumiu.com/us/en/p/nappa-leather-ballet-flats/";
const name = "Nappa leather ballet flats";
const ld = (node: unknown) => '<script type="application/ld+json">' + JSON.stringify(node) + "</script>";

function article(i: number) {
  const color = i === 0 ? "Black" : "Chalk " + i;
  const shade = "F" + String(i + 2).padStart(4, "0");
  const sku = "5F851E_EFX_" + shade + "_F_005";
  const url = base + sku;
  return {
    "@type": "Product", name, color, sku, mpn: sku, size: ["34", "34,5", "35"],
    image: ["SLR", "SLS", "MDL"].map(view =>
      MIU_CDN + "5/5F8/5F851E/EFX" + shade + "/" + sku + "_" + view + ".jpg"),
    offers: { "@type": "Offer", url, availability: "https://schema.org/InStock" },
  };
}

function detail(i: number) {
  const p = article(i), url = p.offers.url;
  const picker = p.size.map(s => '<button aria-label="Select size ' + s + '"></button>').join("");
  return '<link rel="canonical" href="' + url + '">' + ld({
    "@type": "ProductGroup", url, name, productGroupID: "5F851E_EFX",
    brand: { "@type": "Brand", name: "Miu Miu" }, category: ["Shoes","Ballerinas"],
    variesBy: ["https://schema.org/color"], hasVariant: [article(i + 1), p],
  }) + picker + picker + '<template><button aria-label="Select size 44"></button></template>';
}

function listing(total: number, page: number) {
  const url = page === 1 ? MIU_ROOT : MIU_ROOT + "/page/" + page;
  const rows = Array.from({ length: Math.min(12, total - (page - 1) * 12) }, (_, i) => ({
    "@type": "ListItem", name, position: i + 1, url: article(i + (page - 1) * 12).offers.url,
  }));
  return ld({ "@type": "ItemList", url, name: "Shoes", numberOfItems: total, itemListElement: rows }) +
    rows.map(r => '<a href="' + r.url + '"></a>').join("") +
    (page * 12 < total ? '<link rel="next" href="' + MIU_ROOT + '/page/' + (page + 1) + '">' : "");
}

type Edit = (doc: OnboardingHttpResult, i: number) => void;

function fixture(total = 2, edit?: Edit) {
  const docs = new Map<string,string>();
  const pages: string[] = [], urls: string[] = [], calls: string[] = [];
  for (let i = 0; i < total; i++) {
    if (i % 12 === 0) {
      const page = 1 + i / 12;
      pages.push(page === 1 ? MIU_ROOT : MIU_ROOT + "/page/" + page);
      docs.set(pages[page - 1]!, listing(total,page));
    }
    const url = article(i).offers.url;
    urls.push(url);
    docs.set(url,detail(i));
  }
  const http: OnboardingHttp = {
    async fetchText(url, options) {
      const i = calls.length;
      calls.push(url);
      expect(options?.delayMs).toBe(i ? 1550 : 0);
      const doc = { url, ok: true, status: 200, text: docs.get(url)! };
      edit?.(doc,i);
      return doc;
    },
  };
  return { http, calls, pages, urls };
}

async function blocked(at: number, edit: Edit, total = 2) {
  const f = fixture(total,(r,i) => { if (i === at) edit(r,i); });
  const result = await collectMiuMiu(f.http);
  expect(result.errors).toHaveLength(1);
  expect(result.products).toEqual([]);
  expect(result.paginationExhausted).toBe(false);
  expect(f.calls).toHaveLength(at + 1);
}

describe("Miu Miu US women's shoes", () => {
  it("reconciles both full twelve-page passes and selects the article even when a sibling comes first", async () => {
    const f = fixture(135);
    const result = await collectMiuMiu(f.http);
    expect(result.errors).toEqual([]);
    expect(result).toMatchObject({ total: 135, endTotal: 135, paginationExhausted: true, excluded: [] });
    expect(result.products).toHaveLength(135);
    expect(f.calls).toEqual([...f.pages,...f.urls,...f.pages]);
    const p = result.products[0]!;
    expect(p).toMatchObject({ brand:"MIU MIU", source:"miu-miu", sourceModelCode:"5F851E_EFX_F_005",
      sourceArticleCode:article(0).sku, category:"BALLERINA", color:"Black", images:article(0).image,
      isNewArrivalsCollection:false, hasNewBadge:false });
    expect(p.sourceSizes?.[1]).toEqual({size:"34.5", displaySize:"34,5", sku:null, selectable:null});
    expect(result.products[1]!.sourceModelCode).toBe(p.sourceModelCode);
    expect(result.products[1]!.images).toEqual(article(1).image);
    expect(miuIdentity(p.productUrl.replace("_005", "_025")).model).not.toBe(p.sourceModelCode);
  });
  it("fails on a repeated or missing listing, an inconsistent total, or a shuffled final pass", async () => {
    await blocked(0, r => { r.text = r.text.replace(/<link rel="next"[^>]*>/,""); },13);
    await blocked(0, r => { r.text = r.text.replaceAll(article(1).sku,article(0).sku); });
    await blocked(1, r => { r.text = r.text.replace('"numberOfItems":13','"numberOfItems":14'); },13);
    await blocked(3, r => { r.text = r.text.replaceAll("F0002","TEMP").replaceAll("F0003","F0002").replaceAll("TEMP","F0003"); });
    await blocked(3, r => { r.text = r.text.replaceAll('www.miumiu.com','foreign.test'); });
  });
  it("does not take size, name, colour, offer or photo evidence from a sibling or different group", async () => {
    for (const [from,to] of [
      ['"productGroupID":"5F851E_EFX"','"productGroupID":"wrong"'],["Miu Miu","Unknown"],
      ['"Shoes","Ballerinas"','"Shoes","Kids"'],['"color":"Black"','"color":""'],
      [article(0).sku + '_SLR.jpg',article(1).sku + '_SLR.jpg'],
      [article(0).sku + '_SLR.jpg',article(0).sku + '_SLS.jpg'],
      ['"sku":"' + article(0).sku,'"sku":"wrong'],['"mpn":"' + article(0).sku,'"mpn":"wrong'],
      ['"Offer","url":"' + base + article(0).sku,'"Offer","url":"wrong'],
      ['Select size 34,5','Select size 35'],['rel="canonical" href="https://www.miumiu.com','rel="canonical" href="https://foreign.test'],
    ] as const) await blocked(1, r => { r.text = r.text.replace(from,to); });
    await blocked(1, r => { r.text = r.text.replaceAll(article(1).sku, article(0).sku); });
    await blocked(1, r => { r.text = r.text.replaceAll("34,5", "34"); });
  });
  it("rejects unrelated stock and category scopes", () => {
    for (const bad of ["shoe-care", "mens-shoes", "kids-boots", "leather-bag", "bags-and-loafers"])
      expect(() => miuCategoryOf(bad)).toThrow();
    expect(() => miuIdentity("https://foreign.test/us/en/p/boots/" + article(0).sku)).toThrow();
  });
  it("stops immediately on access denial, redirect, challenge or an inaccessible closing page", async () => {
    for (const status of [403,401,429,302,500]) {
      await blocked(1,r => { r.status=status; });
    }
    await blocked(0,r => { r.text = "<title>Just a moment</title>" + r.text; });
    await blocked(3,r => { r.url += "?other"; });
  });
});

describe("Miu Miu size markers", () => {
  const range = Array.from({length:25},(_,i) => String(34 + i/2).replace(".",","));
  async function run(change: (html:string)=>string) {
    const p = article(0);
    const url = p.offers.url.replace("5F851E","5E165E");
    const result = await collectMiuMiu({
      async fetchText(u) {
        const first = listing(1,1);
        const page = detail(0).replaceAll(JSON.stringify(p.size),JSON.stringify([...range,"NC"]))
          .replaceAll(/(?:<button[^>]*><\/button>){6}/g,
            [...range,"NC",...range,"NC"].map(size=>'<button aria-label="Select size '+size+'"></button>').join(""));
        const text = (u === MIU_ROOT ? first : change(page)).replaceAll("5F851E","5E165E").replaceAll("/5F8/","/5E1/");
        return {url:u,ok:u===url||u===MIU_ROOT,status:200,text};
      },
    });
    return result;
  }
  it("preserves the exact NC label only when both full 34–46 selectors include it", async () => {
    const result=await run(html=>html);
    expect(result.errors).toEqual([]);
    expect(result.products[0]?.sourceSizes?.map(s=>s.displaySize)).toEqual([...range,"NC"]);
    expect(result.products[0]?.sourceSizes?.at(-1)).toEqual({size:"NC", displaySize:"NC", sku:null, selectable:null});
    expect((await run(html=>html.replaceAll('<button aria-label="Select size NC"></button>',""))).products).toEqual([]);
    expect((await run(html=>html+'<button aria-label="Select size NC"></button>')).products).toEqual([]);
    expect((await run(html=>html.replaceAll('"NC"','"N/A"'))).products).toEqual([]);
    expect((await run(html=>html.replace('Select size 45,5','Select size 46'))).products).toEqual([]);
  });
});
