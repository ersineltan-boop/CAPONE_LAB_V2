import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { refreshChieMihara } from "../../../scripts/refresh-chie-mihara";
import { MODEL_FAMILY_DATASET_DIR_REPO, MODEL_FAMILY_SHARD_SCHEMA } from "../../modelFamily/dataset";
import type { ModelFamily } from "../../modelFamily/types";
import type { ChieProduct } from "../chieMihara";
import { CHIE_ROOT } from "../chieMiharaListing";
import { evaluatePremiumCatalog, type PremiumCatalog } from "../premiumDelivery";

const model = "KELIS#48";
const checkout = { gitHead: "a".repeat(40), mainSha: "b".repeat(40) };

function product(id:number, stamp:string): ChieProduct {
  const color = id===100 ? "Black" : "White";
  const handle = "kelis-" + color.toLowerCase();
  const origin = "https://www.chiemihara.com";
  const productName = "KELIS " + color.toUpperCase();
  const images = [0,1].map(i => origin + "/" + (id*10+i) + "-large_default/" + handle + ".jpg");
  const sourceSizes = ["34","34.5","35"].map(size =>
    ({size,displaySize:size.replace(".5","½"),sku:null,selectable:size!=="34.5"}));
  return {
    source:"chie-mihara", brand:"CHIE MIHARA", productName, productUrl:origin+"/en/chie-mihara-sandals/"+id+"-208761-"+handle+".html",
    officialReference:model+"_"+id, sourceModelCode:model, colorId:String(id), color, category:"SANDAL",
    material:null, heelType:null, heelHeight:null, toeShape:null, details:null,
    collectionPath:"/en/footwear-57", collectionLabel:"Footwear", sourceCategoryUrl:CHIE_ROOT,
    sourceCategoryId:"chie-mihara-sandals", sourceCategoryName:"Sandals", sourceVerifiedAt:stamp, discoveredAt:stamp,
    imageUrl:images[0]!, images, sourceSizes, hasNewBadge:false, isNewArrivalsCollection:false,
    variants:sourceSizes.map(s=>({title:productName+" "+s.displaySize,color,sku:null,imageUrl:images[0]})),
  };
}

type Catalog = Omit<PremiumCatalog,"products"> & {products:ChieProduct[]};
function catalog(stamp = new Date().toISOString()):Catalog {
  return { slug:"chie-mihara",brand:"CHIE MIHARA",root:CHIE_ROOT,collectedAt:stamp,total:2,endTotal:2,
    products:[product(100,stamp),product(101,stamp)],excluded:[],errors:[],paginationExhausted:true };
}

describe("Chie Mihara delivery", () => {
  const cases: [string, (p:ChieProduct,c:Catalog)=>void][] = [
    ["failed page",(_,c)=>{c.paginationExhausted=false;}],
    ["wrong site",p=>{p.productUrl=p.productUrl.replace("www.chiemihara.com","other.test");}],
    ["unrelated article",p=>{p.officialReference="KELIS#49_100";}],
    ["duplicate article",(p,c)=>{p.officialReference=c.products[1]!.officialReference;}],
    ["duplicate product URL",(p,c)=>{p.productUrl=c.products[1]!.productUrl;}],
    ["foreign category",p=>{p.sourceCategoryId="footwear";}],
    ["invented newness",p=>{p.hasNewBadge=true;}],
    ["wrong colour",p=>{p.color="Grey";}],
    ["missing colour id",p=>{p.colorId="";}],
    ["gallery borrowed from another article",(p,c)=>{p.images[1]=c.products[1]!.images[1]!;}],
    ["single photo",p=>{p.images.pop();}],
    ["missing option",p=>{p.variants.pop();}],
    ["duplicate size",p=>{p.sourceSizes![1]=p.sourceSizes![0]!;}],
    ["non-shoe",p=>{p.productName="Black handbag";}],
    ["non-size",p=>{p.sourceSizes![0]!.size="XXL";}],
    ["invented size SKU",p=>{p.sourceSizes![0]!.sku="34";}],
  ];
  it.each(cases)("blocks %s",(_,mutate)=>{
    const c=catalog();
    mutate(c.products[0]! as ChieProduct,c);
    expect(()=>evaluatePremiumCatalog(c)).toThrow();
  });
});

describe("Chie Mihara staged refresh", () => {
  let root: string, dir: string, manifest: string, shard: string;
  const earlier = new Date(Date.now() - 60_000).toISOString();
  const input = (c: Catalog, ...args: string[]) => ({ root, args, revisions: () => checkout, collect: vi.fn(async () => c) });
  const read = async (): Promise<ModelFamily[]> => JSON.parse(await readFile(shard, "utf8"));

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "chie-mihara-delivery-"));
    dir = join(root, MODEL_FAMILY_DATASET_DIR_REPO);
    manifest = join(dir, "manifest.json");
    shard = join(dir, "brands/chie-mihara.json");
    await mkdir(join(dir, "brands"), { recursive: true });
    await mkdir(join(root, "data/registry"), { recursive: true });
    const shards = ["agl", "essen-the-label", "labucq"].map(slug => ({ file: "brands/" + slug + ".json", familyCount: 0, bytes: 2 }));
    for (const s of shards) await writeFile(join(dir, s.file), "[]");
    await writeFile(manifest, JSON.stringify({ schema: MODEL_FAMILY_SHARD_SCHEMA, version: 1,
      generatedAt: earlier, totalFamilies: 0, shardCount: shards.length, shards }));
  });
  afterEach(async () => { await rm(root, { recursive: true, force: true }); });

  it("publishes only the staged Chie Mihara data with original references and official shoe size labels", async () => {
    const c = catalog(earlier);
    const report = await refreshChieMihara(input(c, "--stage-only", "stage"));
    expect(report).toMatchObject({ accepted: 2, models: 1, photos: 4, sizes: 6, articleReferences: 2, sizeSkus: 0, sizesWithPickerState: 6 });
    await expect(readFile(shard)).rejects.toMatchObject({ code: "ENOENT" });
    const args = input(catalog(), "--publish-staged", "stage");
    const summary = await refreshChieMihara(args);
    expect(summary).toMatchObject({ familyCount: 1, colorwayCount: 2, verifiedNew: 0, published: true });
    expect(args.collect).not.toHaveBeenCalled();
    const [f] = await read();
    expect(f).toMatchObject({ modelFamilyId: "chie-mihara--" + model, canonicalName: model, category: "SANDAL" });
    expect(f!.variants.map(v => v.styleCode).sort()).toEqual(c.products.map(p => (p as ChieProduct).officialReference).sort());
    for (const v of f!.variants) {
      expect(v.modelCode).toBe(model);
      expect(v.sku).toBeUndefined();
      expect(v.sourceSizes![1]).toEqual({ size: "34.5", displaySize: "34½", sku: null, selectable: false });
      expect(v.soldOut).toBeUndefined();
    }
    expect(JSON.parse(await readFile(join(root, "data/registry/chie-mihara-staging-report.json"), "utf8"))).toEqual(summary);
    for (const brand of ["agl", "essen-the-label", "labucq"]) expect(await readFile(join(dir, "brands", brand + ".json"), "utf8")).toBe("[]");
  });

  it("retains withdrawn articles and sizes without interpreting availability", async () => {
    await refreshChieMihara(input(catalog(earlier)));
    const c = catalog();
    c.products.shift();
    c.products[0]!.sourceSizes!.pop();
    c.products[0]!.variants.pop();
    c.total = c.endTotal = 1;
    await refreshChieMihara(input(c));
    const [family] = await read();
    expect(family).toMatchObject({ variantCount: 2, modelFamilyFirstSeenAt: earlier });
    expect(family!.variants.flatMap(v => v.sourceSizes!)).toHaveLength(6);
    expect(family!.variants.find(v=>v.styleCode===model+"_100")!.sourceSizes!.every(s=>s.selectable===null)).toBe(true);
    expect(family!.variants.find(v=>v.styleCode===model+"_101")!.sourceSizes!.find(s=>s.size==="35")!.selectable).toBeNull();
  });

  it("preserves the prior report and data on a changed checkout", async () => {
    await refreshChieMihara(input(catalog(earlier)));
    const before = await readFile(shard), metadata = await readFile(manifest);
    await refreshChieMihara(input(catalog(), "--stage-only", "stage"));
    const changed = { ...input(catalog(), "--publish-staged", "stage"), revisions: () => ({ ...checkout, mainSha: "d".repeat(40) }) };
    await expect(refreshChieMihara(changed)).rejects.toThrow("changed after staging");
    expect(await readFile(shard)).toEqual(before);
    expect(await readFile(manifest)).toEqual(metadata);
  });

  it.each(["catalog","report","head","missing-page"])("keeps the archive and report when %s changes", async kind => {
    await refreshChieMihara(input(catalog(earlier)));
    const last = join(root,"data/registry/chie-mihara-staging-report.json");
    const state = () => Promise.all([shard,manifest,last].map(f => readFile(f,"utf8")));
    const before = await state();
    const c = catalog();
    await refreshChieMihara(input(c, "--stage-only", "stage"));
    const staged = input(c, "--publish-staged", "stage");
    if (kind === "head") {
      staged.revisions = () => ({ ...checkout, gitHead:"e".repeat(40) });
    } else if (kind === "report") {
      await writeFile(join(root,"stage/report.json"), "{}");
    } else {
      if (kind === "catalog") c.products[0]!.material = "changed after staging";
      if (kind === "missing-page") c.paginationExhausted = false;
      await writeFile(join(root,"stage/catalog.json"), JSON.stringify(c));
    }
    await expect(refreshChieMihara(staged)).rejects.toThrow();
    expect(await state()).toEqual(before);
  });

  it("rejects a conflicting reference in an existing archive", async () => {
    await refreshChieMihara(input(catalog(earlier)));
    const rows = await read();
    rows[0]!.variants[0]!.styleCode = rows[0]!.variants[1]!.styleCode!;
    const broken = JSON.stringify(rows);
    await writeFile(shard, broken);
    await expect(refreshChieMihara(input(catalog()))).rejects.toThrow("duplicate product");
    expect(await readFile(shard, "utf8")).toBe(broken);
  });
});
