import { describe, expect, it } from "vitest";
import type { OnboardingHttp, OnboardingHttpResult } from "../../onboarding/http";
import { CHLOE_ROOT, collectChloe, chloeGallery, chloeIdentity, chloeSizes } from "../chloe";

const base="https://www.chloe.com";
const ld=(node:unknown)=>'<script type="application/ld+json">'+JSON.stringify(node)+'</script>';
const model="CH27S22V3J";
function row(i:number){
  const article=model+String(i+1).padStart(3,"0"),url=base+"/en-us/p/shoes/ballerinas/"+article+".html";
  const images=["a","b","c"].map((x,j)=>base+"/dw/image/v2/BLMX_PRD/on/demandware.static/-/Sites-chloe-master/default/dw0a"+j+"/images/all-images/"+article+"/"+x+"_abc.jpeg?sw=1440&sfrm=png&q=90");
  const video=base+"/dw/image/v2/BLMX_PRD/on/demandware.static/-/Sites-chloe-master/default/dw56a0b52f/videos/all-videos/"+article+"/f1XGH0tHSS-yKLfeuzFzSg_1199b8bf.jpeg?sw=1440&sfrm=mp4&q=90";
  const videoSrc=base+"/on/demandware.static/-/Sites-chloe-master/default/dw56a0b52f/videos/all-videos/"+article+"/f1XGH0tHSS-yKLfeuzFzSg_1199b8bf.mp4";
  return {article,url,images,video,videoSrc,color:i===0?"WHITE":"COLOR_"+i};
}
function picker(article:string) {
  return ["35","355","36"].map(raw=>{
    const display=raw.length===3?raw.slice(0,2)+".5":raw;
    return '<label class="radio-size attribute-item"><input class="radio-size__input options-select" type="radio" name="attribute-radio-size" id="attribute-item-'+raw+'" value="'+raw+'" data-attr-value="'+raw+'"><span for="attribute-item-'+raw+'" class="radio-size__label attribute-value">'+display+'</span>'+
      (raw==="355"?'<button class="radio-size__hint notify-me-size-link" data-pid="'+article+raw+'W">Notify me</button>':"")+"</label>";
  }).join("");
}
function detail(i:number){
  const x=row(i);
  return '<link rel="canonical" href="'+x.url+'">'+ld({
    "@type":"Product",name:"Penny ballerina",sku:x.article,url:x.url,brand:{"@type":"Brand",name:"chloe"},image:[...x.images,x.video],offers:{"@type":"Offer",url:x.url},color:x.color,
  })+ld({"@type":"BreadcrumbList",itemListElement:[{name:"Shoes",item:CHLOE_ROOT},{name:"Penny ballerina",item:x.url}]})+
    '<div class="product-detail page-pdp" data-pid="'+x.article+'" data-master-id="'+model+'"></div>'+
    '<a class="pdp-swatch__link--selected" data-vg-id="'+x.article+'" data-attr-value="'+x.color+'" href="'+x.url+'"></a>'+
    '<source src="'+x.videoSrc+'" type="video/mp4">'+picker(x.article);
}
const pageUrl=(page:number)=>page===1?CHLOE_ROOT:CHLOE_ROOT+"?page="+page+"&start=0&sz="+page*24;
function listing(total:number,page:number){
  const entries=Array.from({length:Math.min(total,page*24)},(_,i)=>row(i));
  return '<title>Designer Shoes for Women: Sneakers, Boots &amp; Sandals by Chloé</title>'+
    '<div>You have viewed '+entries.length+' products of '+total+'</div><button>Show '+total+' Results</button>'+
    ld({"@type":"ItemList",itemListElement:entries.map((x,i)=>({"@type":"ListItem",position:i+1,item:{"@type":"Product",url:x.url}}))})+
    entries.map(x=>'<a href="'+x.url+'"></a>').join("")+
    (entries.length<total?'<a href="'+pageUrl(page+1).replaceAll("&","&amp;")+'">Load more</a>':"");
}
type Edit=(r:OnboardingHttpResult,i:number)=>void;
function fixture(total=2,edit?:Edit){
  const docs=new Map<string,string>(),pages:string[]=[],urls:string[]=[],calls:string[]=[];
  for(let page=1;page<=Math.ceil(total/24);page++){
    pages.push(pageUrl(page));docs.set(pageUrl(page),listing(total,page));
  }
  for(let i=0;i<total;i++){const x=row(i);docs.set(x.url,detail(i));urls.push(x.url)}
  const http:OnboardingHttp={async fetchText(url,options){
    const i=calls.length;calls.push(url);expect(options?.delayMs).toBe(i?1550:0);
    const r={url,status:200,ok:true,text:docs.get(url)!};edit?.(r,i);return r;
  }};
  return {http,calls,pages,urls};
}
async function blocked(at:number,edit:Edit,total=2){
  const f=fixture(total,(r,i)=>{if(i===at)edit(r,i)});
  const result=await collectChloe(f.http);
  expect(result.products).toEqual([]);expect(result.errors).toHaveLength(1);expect(result.paginationExhausted).toBe(false);expect(f.calls).toHaveLength(at+1);
}
describe("Chloé official women's footwear",()=>{
  it("reconciles cumulative pages twice, keeps separate color articles and verifies exact sizes and still images",async()=>{
    const f=fixture(25);const r=await collectChloe(f.http);
    expect(r.errors).toEqual([]);expect(r).toMatchObject({slug:"chlo",total:25,endTotal:25,paginationExhausted:true,excluded:[]});
    expect(f.calls).toEqual([...f.pages,...f.urls,...f.pages]);
    expect(r.products).toHaveLength(25);
    const p=r.products[0];
    expect(p).toMatchObject({source:"chlo",brand:"CHLOÉ",sourceArticleCode:row(0).article,sourceModelCode:model,category:"BALLERINA",images:row(0).images,hasNewBadge:false,isNewArrivalsCollection:false});
    expect(p.sourceSizes).toEqual([{size:"35",displaySize:"35",sku:null,selectable:null},{size:"35.5",displaySize:"35.5",sku:row(0).article+"355W",selectable:null},{size:"36",displaySize:"36",sku:null,selectable:null}]);
    expect(r.products[1].sourceModelCode).toBe(model);expect(r.products[1].images).toEqual(row(1).images);
  });
  it("does not count a verified video as a photo or discard foreign media",()=>{
    const x=row(0);
    expect(chloeGallery(x.article,[...x.images,x.video],'<source src="'+x.videoSrc+'" type="video/mp4">')).toEqual(x.images);
    expect(()=>chloeGallery(x.article,[...x.images,x.video],"")).toThrow();
    expect(()=>chloeGallery(x.article,[...x.images,row(1).video],'<source src="'+row(1).videoSrc+'" type="video/mp4">')).toThrow();
    expect(()=>chloeGallery(x.article,[...x.images,row(1).images[0]],"")).toThrow();
    expect(()=>chloeGallery(x.article,[x.images[0],x.images[0].replace("sw=1440","sw=900")],"")).toThrow();
    expect(()=>chloeGallery(x.article,[x.video],'<source src="'+x.videoSrc+'" type="video/mp4">')).toThrow();
  });
  it("rejects missing, mismatched or duplicate source size labels and foreign SKUs",()=>{
    const x=row(0),markup=picker(x.article);
    for(const change of [markup.replace('>35.5<','>36<'),markup.replace('data-attr-value="355"','data-attr-value="36"'),markup+markup,markup.replace(x.article+"355W",row(1).article+"355W"),markup.replace('for="attribute-item-355"','for="attribute-item-36"')]){
      expect(()=>chloeSizes(change,x.article)).toThrow();
    }
  });
  it("keeps an officially displayed size when its Notify me button literally has data-pid null",()=>{
    const x=row(0),markup=picker(x.article);
    const result=chloeSizes(markup.replace(x.article+"355W","null"),x.article);
    expect(result[1]).toEqual({size:"35.5",displaySize:"35.5",sku:null,selectable:null});
    for(const invalid of ["", "undefined", row(1).article+"355W", x.article+"365W"]){
      expect(()=>chloeSizes(markup.replace(x.article+"355W",invalid),x.article)).toThrow();
    }
  });
  it("rejects changed totals, repeated cumulative articles, missing next link and closing drift",async()=>{
    await blocked(0,r=>{r.text=r.text.replace(/<a href="[^"]+page=2[^"]+">Load more<\/a>/,"")},25);
    await blocked(0,r=>{r.text=r.text.replaceAll(row(1).article,row(0).article)});
    await blocked(1,r=>{r.text=r.text.replaceAll("of 25","of 26").replaceAll("Show 25","Show 26")},25);
    await blocked(3,r=>{r.text=r.text.replaceAll(row(1).article,row(2).article)});
    await blocked(0,r=>{r.text=r.text.replace("Shoes for Women","Shoes for Men")});
  });
  it("withholds every row after product/color/master/breadcrumb/gallery conflict",async()=>{
    for(const [a,b] of [
      ['"sku":"'+row(0).article,'"sku":"'+row(1).article],
      ['data-master-id="'+model,'data-master-id="WRONG'],
      ['data-vg-id="'+row(0).article,'data-vg-id="'+row(1).article],
      ['data-attr-value="WHITE"','data-attr-value="BLACK"'],
      ['"name":"Shoes"','"name":"Bags"'],
      [row(0).images[0],row(1).images[0]],
      ['type="video/mp4"','type="image/jpeg"'],
    ])await blocked(1,r=>{r.text=r.text.replace(a,b)});
    await blocked(1,r=>{r.text=r.text.replaceAll('Penny ballerina','Leather bag')});
  });
  it("stops without retry on access controls, redirect or foreign scope",async()=>{
    for(const status of [401,403,429,302,500])await blocked(1,r=>{r.status=status;r.ok=false});
    await blocked(0,r=>{r.text="<title>Just a moment</title>"+r.text});
    await blocked(1,r=>{r.url=r.url.replace("/en-us/","/en-gb/")});
    for(const bad of [row(0).url.replace("/shoes/","/bags/"),row(0).url.replace("/ballerinas/","/kids-shoes/"),row(0).url.replace("www.chloe.com","foreign.example")])expect(()=>chloeIdentity(bad)).toThrow();
  });
});
