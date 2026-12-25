import { mkdir,mkdtemp,readFile,rename,rm,writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach,beforeEach,describe,it,expect,vi } from "vitest";
import { refreshCharlotteStone } from "../../../scripts/refresh-charlotte-stone";
import { MODEL_FAMILY_DATASET_DIR_REPO,MODEL_FAMILY_SHARD_SCHEMA } from "../../modelFamily/dataset";
import { charlotteRetryEvent, persistCharlotteStoneRetry, assertCharlotteStoneRetryDue, CHARLOTTE_RETRY_PATH } from "../charlotteStoneRetry";
import { evaluatePremiumCatalog } from "../premiumDelivery";
import { verifyCharlotteStonePdp, type CharlotteStoneAudit } from "../charlotteStoneVerification";
import { CHARLOTTE_STONE_ROOT as rootUrl,type CharlotteStoneCatalog,type CharlotteStoneProduct } from "../charlotteStone";
import type { ModelFamily } from "../../modelFamily/types";
vi.mock("node:fs/promises",async importOriginal=>{const fs=await importOriginal<typeof import("node:fs/promises")>();return {...fs,rename:vi.fn(fs.rename)};});
const checkout={gitHead:"a".repeat(40),mainSha:"b".repeat(40)};
const path="/collections/all-shoes";
const earlier=new Date(Date.now()-60_000).toISOString();
function product(n:number,color:string,stamp:string):CharlotteStoneProduct {
  const productName="Sample",id=String(7000000+n),sku="sample-"+n,productUrl="https://charlotte-stone.com/products/sample-"+color.toLowerCase();
  const images=[1,2].map(i=>"https://cdn.shopify.com/s/files/1/0019/8036/6914/files/sample-"+color.toLowerCase()+"-"+i+".jpg?v=1");
  const sourceSizes=[{size:"5",displaySize:"5",sku:sku+"-5" as string|null,selectable:true},{size:"6",displaySize:"6",sku:null,selectable:false}];
  return {source:"charlotte-stone",brand:"CHARLOTTE STONE",sourceArticleCode:id,sourceModelCode:"sample",
    sourceSizeIds:[String(70000000+n*10+1),String(70000000+n*10+2)],sourceProductType:"Sneakers",
    sourceProductTags:["YGroup_Sample","product-type-sneakers"],productName,productUrl,color,category:"SNEAKER",imageUrl:images[0]!,images,
    sourceSizes,material:null,toeShape:null,heelType:null,heelHeight:null,details:"Leather sneaker with rubber outsole.",
    discoveredAt:stamp,sourceVerifiedAt:stamp,collectionPath:path,collectionLabel:"All Shoes",sourceCategoryId:"all-shoes",sourceCategoryName:"All Shoes",
    sourceCategoryPath:path,sourceCategoryUrl:rootUrl,hasNewBadge:false,isNewArrivalsCollection:false,
    variants:sourceSizes.map(s=>({title:productName+" "+s.size,color,sku:s.sku,imageUrl:images[0]}))};
}
function catalog(stamp=new Date().toISOString()):CharlotteStoneCatalog {
  return {slug:"charlotte-stone",brand:"CHARLOTTE STONE",root:rootUrl,collectedAt:stamp,total:2,endTotal:2,paginationExhausted:true,
    products:[product(1,"Black",stamp),product(2,"Red",stamp)],excluded:[],errors:[]};
}
function proof(c:CharlotteStoneCatalog):CharlotteStoneAudit {
  return {pdpProof:c.products.map(p=>({url:p.productUrl,articleId:p.sourceArticleCode,sizeIds:[...p.sourceSizeIds],photoUrls:[...p.images!],htmlSha:"a".repeat(64),womenEvidence:"official women's sneaker"})),photosVerified:c.products.reduce((n,p)=>n+p.images!.length,0)};
}
describe("Charlotte Stone catalog and PDP verification",()=>{
  it("accepts conservative source proof, including missing SKU with real platform ID",()=>expect(()=>evaluatePremiumCatalog(catalog())).not.toThrow());
  it.each([
    (c:CharlotteStoneCatalog)=>{c.paginationExhausted=false;},
    (c:CharlotteStoneCatalog)=>{c.products[0]!.sourceSizeIds[0]=c.products[1]!.sourceSizeIds[0]!;},
    (c:CharlotteStoneCatalog)=>{c.products[0]!.sourceProductTags!.push("kids");},
    (c:CharlotteStoneCatalog)=>{c.products[0]!.images![1]=c.products[1]!.images![1]!;},
    (c:CharlotteStoneCatalog)=>{c.products[0]!.hasNewBadge=true;},
    (c:CharlotteStoneCatalog)=>{c.products[0]!.category="PUMP";},
    (c:CharlotteStoneCatalog)=>{c.products[0]!.productUrl="https://foreign.test/products/sample";},
    (c:CharlotteStoneCatalog)=>{c.products[0]!.variants[0]!.sku="invented";},
  ])("rejects incomplete/incorrect source identity %#",mutate=>{
    const c=catalog();mutate(c);expect(()=>evaluatePremiumCatalog(c)).toThrow();
  });
  function pdp(p:CharlotteStoneProduct){
    const imgs=p.images!.map(u=>u.replace("https://cdn.shopify.com/s/files/1/0019/8036/6914/","//charlotte-stone.com/cdn/shop/"));
    const items=p.sourceSizes!.map((s,i)=>({productId:p.sourceArticleCode,variantId:p.sourceSizeIds[i],id:s.sku??p.sourceSizeIds[i],name:p.productName,brand:"charlotte-stone",category:p.sourceProductType,url:p.productUrl+"?variant="+p.sourceSizeIds[i]}));
    const rows=p.sourceSizes!.map((s,i)=>({id:Number(p.sourceSizeIds[i]),sku:s.sku,available:s.selectable,options:[p.color,s.size,p.color]}));
    return '<link rel="canonical" href="'+p.productUrl+'"><script id="elevar-product-view" type="application/json">'+JSON.stringify({currencyCode:"USD",items})+'</script><script data-product-variants>'+JSON.stringify(rows)+'</script><swiper-container id="Slider-Gallery-a">'+imgs.map(im=>'<dusk-picture data-image="'+im+'"><img alt="women sneaker"></dusk-picture>').join("")+"</swiper-container>";
  }
  const response=(body:string="",type="text/html")=>new Response(body,{status:200,headers:{"content-type":type}});
  it("rechecks exact PDP gallery and all images including null SKU",async()=>{
    const c=catalog(),request=vi.fn(async(u:string,method:"GET"|"HEAD")=>method==="HEAD"?response("","image/jpeg"):response(pdp(c.products.find(p=>p.productUrl===u)!)));
    const a=await verifyCharlotteStonePdp(c,request);
    expect(a.photosVerified).toBe(4);expect(a.pdpProof).toHaveLength(2);expect(request).toHaveBeenCalledTimes(6);
  });
  it("stops on foreign PDP gallery without making further source requests",async()=>{
    const c=catalog(),request=vi.fn(async()=>response(pdp(c.products[0]!).replace("sample-black-2.jpg","foreign.jpg")));
    await expect(verifyCharlotteStonePdp(c,request)).rejects.toThrow("gallery differs");
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("blocks a non-image response without delivering any staged data",async()=>{
    const c=catalog(),request=vi.fn(async(u:string,method:"GET"|"HEAD")=>method==="HEAD"?response("","text/html"):response(pdp(c.products.find(p=>p.productUrl===u)!)));
    await expect(verifyCharlotteStonePdp(c,request)).rejects.toThrow("not an actual gallery image");
    expect(request).toHaveBeenCalledTimes(3);
  });
});
describe("Charlotte Stone last-good isolated delivery",()=>{
  let root:string,dir:string,shard:string,manifest:string,last:string;
  const input=(c:CharlotteStoneCatalog,...args:string[])=>({root,args,revisions:()=>checkout,collect:vi.fn(async()=>c),audit:vi.fn(async()=>proof(c))});
  const state=()=>Promise.all([shard,manifest,last].map(p=>readFile(p,"utf8")));
  beforeEach(async()=>{
    vi.mocked(rename).mockReset();
    root=await mkdtemp(join(tmpdir(),"charlotte-stone-delivery-"));dir=join(root,MODEL_FAMILY_DATASET_DIR_REPO);
    manifest=join(dir,"manifest.json");shard=join(dir,"brands/charlotte-stone.json");last=join(root,"data/registry/charlotte-stone-staging-report.json");
    await mkdir(join(dir,"brands"),{recursive:true});await mkdir(join(root,"data/registry"),{recursive:true});
    await writeFile(join(dir,"brands/chlo.json"),"[]");
    await writeFile(manifest,JSON.stringify({schema:MODEL_FAMILY_SHARD_SCHEMA,version:1,generatedAt:earlier,shardCount:1,totalFamilies:0,
      shards:[{file:"brands/chlo.json",familyCount:0,bytes:2}]}));
  });
  afterEach(async()=>rm(root,{recursive:true,force:true}));
  it("keeps exact real identities (null SKU distinct), gallery, no NEW and other shard byte-identical",async()=>{
    const c=catalog(earlier),staged=await refreshCharlotteStone(input(c,"--stage-only","stage"));
    expect(staged).toMatchObject({accepted:2,models:1,galleries:2,pdpVerified:2,photosVerified:4,sizeIds:4,sizeSkus:2});
    await expect(readFile(shard)).rejects.toMatchObject({code:"ENOENT"});
    const next=input(catalog(),"--publish-staged","stage");
    expect(await refreshCharlotteStone(next)).toMatchObject({familyCount:1,colorwayCount:2,verifiedNew:0,published:true});
    expect(next.collect).not.toHaveBeenCalled();expect(next.audit).not.toHaveBeenCalled();
    const [f]=JSON.parse(await readFile(shard,"utf8")) as ModelFamily[];
    expect(f!.modelFamilyId).toBe("charlotte-stone--sample");
    expect(f!.variants[0]!.sourceSizes![1]).toEqual({size:"6",displaySize:"6",sku:null,selectable:false,sourceVariantId:c.products[0]!.sourceSizeIds[1]});
    expect(await readFile(join(dir,"brands/chlo.json"),"utf8")).toBe("[]");
  });
  it("preserves withdrawn colors/sizes, images and size identity, with unknown stock for absent rows",async()=>{
    await refreshCharlotteStone(input(catalog(earlier)));
    const c=catalog();c.products.pop();c.total=c.endTotal=1;
    c.products[0]!.sourceSizeIds.pop();c.products[0]!.sourceSizes!.pop();c.products[0]!.variants.pop();
    await refreshCharlotteStone(input(c));
    const [f]=JSON.parse(await readFile(shard,"utf8")) as ModelFamily[];
    expect(f!.variantCount).toBe(2);expect(f!.modelFamilyFirstSeenAt).toBe(earlier);
    expect(f!.variants[0]!.sourceSizes![1]!.selectable).toBeNull();expect(f!.variants[1]!.sourceSizes!.every(s=>s.selectable===null)).toBe(true);
    expect(f!.variants.flatMap(v=>v.sourceSizes!).map(s=>s.sourceVariantId)).toHaveLength(4);
  });
  it.each(["catalog","report","audit","main","head","PDP failure"])("preserves exact last-good when %s fails",async kind=>{
    await refreshCharlotteStone(input(catalog(earlier)));const before=await state();const c=catalog();
    await refreshCharlotteStone(input(c,"--stage-only","stage"));
    const i=input(c,"--publish-staged","stage");
    if(kind==="catalog"){c.products[0]!.details+=" amended";await writeFile(join(root,"stage/catalog.json"),JSON.stringify(c));}
    else if(kind==="report")await writeFile(join(root,"stage/report.json"),"{}");
    else if(kind==="audit"){const evidence=proof(c);evidence.pdpProof[0]!.htmlSha="b".repeat(64);await writeFile(join(root,"stage/audit.json"),JSON.stringify(evidence));}
    else if(kind==="main")i.revisions=()=>({...checkout,mainSha:"c".repeat(40)});
    else if(kind==="head")i.revisions=()=>({...checkout,gitHead:"d".repeat(40)});
    else {i.args=[];i.audit.mockRejectedValueOnce(Error("PDP failure"));}
    await expect(refreshCharlotteStone(i)).rejects.toThrow();expect(await state()).toEqual(before);
  });
  it.each([1,2])("rolls back shard/manifest/report if rename %s fails",async index=>{
    await refreshCharlotteStone(input(catalog(earlier)));const before=await state();
    const fs=await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    for(let j=0;j<index;j++)vi.mocked(rename).mockImplementationOnce(fs.rename);
    vi.mocked(rename).mockRejectedValueOnce(new Error("rename failed"));
    await expect(refreshCharlotteStone(input(catalog()))).rejects.toThrow("rename failed");expect(await state()).toEqual(before);
  });
  it("keeps last-good, records a 7-day block and suppresses further source calls",async()=>{
    await refreshCharlotteStone(input(catalog(earlier)));const before=await state();const blocked=input(catalog());
    blocked.audit.mockRejectedValueOnce(Error("HTTP 403"));
    await expect(refreshCharlotteStone(blocked)).rejects.toThrow("HTTP 403");
    expect(await state()).toEqual(before);
    const event=JSON.parse(await readFile(join(root,CHARLOTTE_RETRY_PATH),"utf8"));
    expect(Date.parse(event.retryAt)-Date.parse(event.generatedAt)).toBe(7*86400_000);
    const next=input(catalog());await expect(refreshCharlotteStone(next)).rejects.toThrow("cooldown");
    expect(next.collect).not.toHaveBeenCalled();
  });
  it("records one hour for 429 and cannot shorten the stricter access cooldown",async()=>{
    const now=new Date(Date.now()-1000),access=charlotteRetryEvent(Error("HTTP 403"),now)!;
    const rate=charlotteRetryEvent(Error("HTTP 429"),now)!;
    expect(Date.parse(rate.retryAt)-Date.parse(rate.generatedAt)).toBe(3600_000);
    await persistCharlotteStoneRetry(root,access);await persistCharlotteStoneRetry(root,rate);
    await expect(assertCharlotteStoneRetryDue(root,Date.parse(rate.retryAt)+1)).rejects.toThrow("cooldown");
  });
  it("rejects a changed source size ID instead of losing historic one",async()=>{
    await refreshCharlotteStone(input(catalog(earlier)));const before=await state();const c=catalog();
    c.products[0]!.sourceSizeIds[0]="80000001";
    await expect(refreshCharlotteStone(input(c))).rejects.toThrow("previous platform size ID changed");expect(await state()).toEqual(before);
  });
});
