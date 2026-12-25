import { describe, expect, it } from "vitest";
import { slimFamilyForDelivery } from "../slimFamily";
import { createNotVerifiedNewness } from "../../newArrivals/newness";
import type { ModelFamily } from "../../modelFamily/types";
const images=Array.from({length:11},(_,i)=>"https://cdn.shopify.com/s/files/1/0019/8036/6914/files/pic-"+i+".jpg?v=1");
const url="https://charlotte-stone.com/products/sample-black";
const stamp="2026-12-25T19:07:32.296Z";
function family():ModelFamily {
  return {modelFamilyId:"charlotte-stone--sample",brand:"CHARLOTTE STONE",canonicalName:"Sample",category:"SNEAKER",groupingReason:"official-model-code",
    representativeProductId:url,representativeImage:images[0]!,representativeImages:images,allImages:images,sourceProductIds:[url],
    groupingConfidence:"HIGH",variantCount:1,sourceSightings:[{sourceId:"charlotte-stone",sourceLabel:"CHARLOTTE STONE",sourceKind:"BRAND_OFFICIAL",firstSeenAt:stamp,lastSeenAt:stamp,newness:createNotVerifiedNewness()}],
    variants:[{productId:url,url,title:"Sample",color:"Black",material:null,images,sourceSizes:[{size:"5",displaySize:"5",sku:null,selectable:true,sourceVariantId:"70000001"}]}]};
}
describe("Charlotte Stone verified own color gallery delivery",()=>{
  it("delivers every source image, including articles longer than the generic 8-image cap, with size IDs preserved",()=>{
    const f=slimFamilyForDelivery(family());
    expect(f.variants[0]!.images).toHaveLength(11);
    expect(f.variants[0]!.sourceSizes![0]!.sourceVariantId).toBe("70000001");
  });
  it("does not change the generic gallery cap for other brands",()=>{
    const f=family();f.brand="OTHER";
    expect(slimFamilyForDelivery(f).variants[0]!.images).toHaveLength(8);
  });
});
