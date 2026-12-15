import { describe, expect, it } from "vitest";

import {
  evaluateFootwearProduct,
  evaluateStoredPilotProduct,
} from "../footwearGate";
import { shopifyProductToPilot } from "../shopify";
import type { PilotSourceConfig } from "../types";

const config: PilotSourceConfig = {
  id: "test",
  brand: "TEST",
  baseUrl: "https://example.com",
  collectionPaths: ["/collections/womens-shoes"],
  verifiedFootwearPaths: ["/collections/womens-shoes"],
  maxProducts: 30,
};

describe("footwear gate", () => {
  it('treats TOP VENTAS as a sales badge while still rejecting clothing tops', () => {
    expect(evaluateFootwearProduct({ title: 'INGELS', productType: 'Boot', tags: ['TOP VENTAS'] }).decision).toBe('ACCEPT_FOOTWEAR');
    expect(evaluateFootwearProduct({ title: 'Silk Top', productType: 'Top', tags: ['TOP VENTAS'] }).decision).toBe('EXCLUDE_NON_FOOTWEAR');
    expect(evaluateFootwearProduct({ title: 'Mystery', tags: ['TOP VENTAS'] }).decision).toBe('EXCLUDE_UNCERTAIN_PRODUCT_TYPE');
  });
  it("accepts Cecilie shoe types under a broad ACCESSORIES tag while retaining raw source tags", () => {
    const raw = {
      id: 1, title: "CBBLAISE | SOFT SNEAKERS SUEDE / NYLON NAVY",
      handle: "3-26ftw30004-cbblaise-soft-sneakers-suede-nylon-navy",
      product_type: "SHOES", tags: ["ACCESSORIES", "FW26", "label:New"],
      body_html: "<p>Suede sneakers</p>", images: [{ src: "https://example.com/shoe.jpg" }],
    };
    const shoe = shopifyProductToPilot(raw, { ...config, brand: "CECILIE BAHNSEN" }, "2026-10-03T11:00:00Z", "/collections/shoes-accessories");
    expect(shoe?.category).toBe("SNEAKER");
    expect(shoe?.sourceProductTags).toEqual(raw.tags);
    expect(evaluateFootwearProduct({ title: "CBBLANCA | FLORA BOOTS SUEDE NAVY", productType: "SHOES", tags: ["ACCESSORIES"] }).category).toBe("BOOT");
  });

  it.each([
    { title: "AUDREY BASE CAMP DUFFEL BAG", productType: "BAG", tags: ["ACCESSORIES"] },
    { title: "SUN | VEIL ORGANZA WHITE", productType: "VEIL", tags: ["ACCESSORIES"] },
    { title: "Shoe Care Kit", productType: "SHOES", tags: ["ACCESSORIES"] },
    { title: "Leather Sneakers", productType: "SHOES", tags: ["ACCESSORIES", "HANDBAG"] },
    { title: "Leather Sneakers", tags: ["ACCESSORIES"] },
  ])("keeps conflicting or unproven accessories excluded: $title", (input) => {
    expect(evaluateFootwearProduct({ ...input, fromVerifiedFootwearCollection: true }).decision).toBe("EXCLUDE_NON_FOOTWEAR");
  });

  it("handbag excluded", () => {
    expect(
      evaluateFootwearProduct({
        title: "Alys Black Suede",
        productType: "Clutch",
        tags: ["Category~Handbags"],
        handle: "bagalys-black-suede",
      }).decision,
    ).toBe("EXCLUDE_NON_FOOTWEAR");
  });

  it("perfume excluded", () => {
    expect(
      evaluateFootwearProduct({
        title: "Eau de Parfum",
        productType: "Fragrance",
        tags: ["PERFUME"],
        handle: "parfum",
      }).decision,
    ).toBe("EXCLUDE_NON_FOOTWEAR");
  });

  it("dress excluded", () => {
    expect(
      evaluateFootwearProduct({
        title: "Slouch waist dress",
        productType: "Dress",
        tags: ["Dresses"],
        handle: "slouch-waist-dress",
      }).decision,
    ).toBe("EXCLUDE_NON_FOOTWEAR");
  });

  it("women's pump accepted via product_type", () => {
    const gate = evaluateFootwearProduct({
      title: "Valerie Low Pump",
      productType: "Pumps",
      tags: ["Heels"],
      handle: "valerie-low-pump",
    });
    expect(gate.decision).toBe("ACCEPT_FOOTWEAR");
    expect(gate.category).toBe("PUMP");
  });

  it("sandal accepted", () => {
    expect(
      evaluateFootwearProduct({
        title: "Phoebe Sandal",
        productType: "Sandals",
        tags: ["Sandals"],
        handle: "phoebe-sandal",
      }).category,
    ).toBe("SANDAL");
  });

  it("ballet flat accepted", () => {
    expect(
      evaluateFootwearProduct({
        title: "Classic Ballet Flat",
        productType: "Flats",
        tags: ["BALLET FLATS"],
        handle: "classic-ballet-flat",
      }).category,
    ).toBe("BALLERINA");
  });

  it("boot accepted", () => {
    expect(
      evaluateFootwearProduct({
        title: "Cindy Boot",
        productType: "Boots",
        tags: ["Boots"],
        handle: "cindy-boot",
      }).category,
    ).toBe("BOOT");
  });

  it("sneaker accepted", () => {
    expect(
      evaluateFootwearProduct({
        title: "Retro Sneaker",
        productType: "Sneakers",
        tags: ["SNEAKERS"],
        handle: "retro-sneaker",
      }).category,
    ).toBe("SNEAKER");
  });

  it("ambiguous product excluded", () => {
    expect(
      evaluateFootwearProduct({
        title: "Ribbed waist skirt",
        productType: "Skirt",
        tags: ["Skirts"],
        handle: "ribbed-waist-skirt",
      }).decision,
    ).toBe("EXCLUDE_NON_FOOTWEAR");
  });

  it("footwear collection product accepted with title support", () => {
    expect(
      evaluateFootwearProduct({
        title: "Soft Loafer",
        productType: "",
        tags: [],
        handle: "soft-loafer",
        collectionPath: "/collections/womens-shoes",
        fromVerifiedFootwearCollection: true,
      }).decision,
    ).toBe("ACCEPT_FOOTWEAR");
  });

  it("non-footwear product from same brand excluded in stored review", () => {
    expect(
      evaluateStoredPilotProduct({
        productName: "T-lock python-embossed crossbody",
        productUrl: "https://example.com/products/t-lock-crossbody",
        category: "PUMP",
      }).decision,
    ).toBe("EXCLUDE_NON_FOOTWEAR");
  });

  it("other footwear without title support excluded in stored review", () => {
    expect(
      evaluateStoredPilotProduct({
        productName: "Soie Malaquais",
        productUrl: "https://example.com/products/001-099009",
        category: "OTHER_FOOTWEAR",
      }).decision,
    ).toBe("EXCLUDE_UNCERTAIN_PRODUCT_TYPE");
  });

  it("accepts an official Gianvito Rossi women's shoe with an unclassified silhouette", () => {
    const productUrl = "https://www.gianvitorossi.com/mt_en/woman/shoes/sandals-and-mules/pasha/G15450.85CUO.CLNCUOI.html";
    expect(evaluateStoredPilotProduct({
      productName: "PASHA",
      productUrl,
      category: "OTHER_FOOTWEAR",
      sourceProductType: "OTHER FOOTWEAR",
      collectionPath: "/mt_en/woman/shoes/",
    })).toMatchObject({
      decision: "ACCEPT_FOOTWEAR",
      category: "OTHER_FOOTWEAR",
      matchedSignals: ["official-gianvito-rossi-womens-shoes"],
    });
    expect(evaluateStoredPilotProduct({
      productName: "PASHA",
      productUrl,
      category: "OTHER_FOOTWEAR",
      collectionPath: "/collections/shoes",
    }).decision).toBe("EXCLUDE_UNCERTAIN_PRODUCT_TYPE");
    expect(evaluateStoredPilotProduct({
      productName: "PASHA",
      productUrl: "https://www.gianvitorossi.com/mt_en/bags/sienna-22/B00051.RIBBK.VP1CUNT.html",
      category: "OTHER_FOOTWEAR",
      collectionPath: "/mt_en/woman/shoes/",
    }).decision).toBe("EXCLUDE_UNCERTAIN_PRODUCT_TYPE");
    expect(evaluateStoredPilotProduct({
      productName: "Lipstick duo",
      productUrl,
      category: "OTHER_FOOTWEAR",
      collectionPath: "/mt_en/woman/shoes/",
    }).decision).toBe("EXCLUDE_NON_FOOTWEAR");
  });
  it("accepts OTHER only when an exact product-detail footwear category is stored", () => {
    expect(evaluateStoredPilotProduct({productName:'Awar lace up',productUrl:'https://www.24s.com/p',category:'OTHER_FOOTWEAR',
      sourceCategoryPath:'/en-us/women/shoes/oxfords-derbies'})).toMatchObject({decision:'ACCEPT_FOOTWEAR',matchedSignals:['exact-source-product-category']});
    expect(evaluateStoredPilotProduct({productName:'Ponti',productUrl:'https://www.24s.com/p',category:'OTHER_FOOTWEAR',
      sourceCategoryPath:'/en-us/women/shoes'}).decision).toBe('EXCLUDE_UNCERTAIN_PRODUCT_TYPE');
  });

  it("lipstick excluded in stored review", () => {
    expect(
      evaluateStoredPilotProduct({
        productName: "Lipstick duo set",
        productUrl: "https://example.com/products/lipstick-set",
        category: "OTHER_FOOTWEAR",
      }).decision,
    ).toBe("EXCLUDE_NON_FOOTWEAR");
  });

  it("scarf-named slingback accepted when footwear title signal exists", () => {
    expect(
      evaluateFootwearProduct({
        title: "Scarf nappa slingbacks black/ecru",
        productType: "Shoes",
        tags: ["Slingbacks"],
        handle: "scarf-nappa-slingbacks",
      }).decision,
    ).toBe("ACCEPT_FOOTWEAR");
  });
});

describe("shopifyProductToPilot strict gate", () => {
  it("excludes opaque products even when the Shopify collection is shoes", () => {
    expect(shopifyProductToPilot({
      id: 42,
      title: "Soie Malaquais",
      handle: "001-099009",
      product_type: "Shoes",
      tags: ["Shoes"],
    }, config, "2026-09-27T00:00:00.000Z", "/collections/womens-shoes")).toBeNull();
  });

  it("maps verified footwear shopify product", () => {
    const product = shopifyProductToPilot(
      {
        id: 1,
        title: "Lyra Sandal",
        handle: "lyra-sandal",
        body_html: "<p>Leather sandal</p>",
        product_type: "Sandals",
        tags: ["Sandals"],
        images: [{ src: "https://cdn.example.com/shoe.jpg" }],
        options: [{ name: "Color", values: ["Platinum"] }],
        variants: [{ title: "5 / Platinum", option1: "5", option2: "Platinum", sku: "SKU1" }],
      },
      config,
      "2026-08-18T00:00:00.000Z",
      "/collections/womens-shoes",
    );

    expect(product?.category).toBe("SANDAL");
  });

  it("rejects dress from footwear collection context", () => {
    const product = shopifyProductToPilot(
      {
        id: 2,
        title: "Ribbed waist skirt",
        handle: "ribbed-waist-skirt",
        product_type: "Skirt",
        tags: ["Skirts"],
      },
      config,
      "2026-08-18T00:00:00.000Z",
      "/collections/womens-shoes",
    );

    expect(product).toBeNull();
  });
});

describe("localized footwear completeness", () => {
  it("accepts Portuguese shoe product types", () => {
    expect(
      evaluateFootwearProduct({
        title: "Soca Lisboa",
        productType: "Socas",
        tags: ["Calçado"],
        handle: "soca-lisboa",
      }).decision,
    ).toBe("ACCEPT_FOOTWEAR");
  });

  it("accepts products from a verified Portuguese footwear collection even without English terms", () => {
    expect(
      evaluateFootwearProduct({
        title: "Lisboa Preto",
        productType: "",
        tags: [],
        handle: "lisboa-preto",
        collectionPath: "/collections/socas-e-mules",
        fromVerifiedFootwearCollection: true,
      }).decision,
    ).toBe("ACCEPT_FOOTWEAR");
  });

  it("excludes shipping protection and thermal tights", () => {
    expect(
      evaluateFootwearProduct({
        title: "Shipping Protection by Route",
        handle: "routeins",
        fromVerifiedFootwearCollection: true,
      }).decision,
    ).toBe("EXCLUDE_NON_FOOTWEAR");
    expect(
      evaluateFootwearProduct({
        title: "Sheer Illusion Thermal Tights Black",
        handle: "sheer-illusion-thermal-tights-black",
        fromVerifiedFootwearCollection: true,
      }).decision,
    ).toBe("EXCLUDE_NON_FOOTWEAR");
  });

  it("does not exclude belt sandals or cap-toe footwear", () => {
    expect(
      evaluateFootwearProduct({
        title: "Double Belt Sandal",
        handle: "double-belt-sandal",
        fromVerifiedFootwearCollection: true,
      }).decision,
    ).toBe("ACCEPT_FOOTWEAR");
    expect(
      evaluateFootwearProduct({
        title: "Cap Toe Oxford",
        handle: "cap-toe-oxford",
        fromVerifiedFootwearCollection: true,
      }).decision,
    ).toBe("ACCEPT_FOOTWEAR");
    expect(
      evaluateFootwearProduct({
        title: "Autry Windspin Suede Low-Top Sneakers",
        handle: "autry-windspin-suede-low-top-sneakers",
        fromVerifiedFootwearCollection: true,
      }).decision,
    ).toBe("ACCEPT_FOOTWEAR");
    expect(
      evaluateFootwearProduct({
        title: "Treasures Toe Ring Sandals",
        handle: "treasures-toe-ring-sandals",
        fromVerifiedFootwearCollection: true,
      }).decision,
    ).toBe("ACCEPT_FOOTWEAR");
    expect(
      evaluateFootwearProduct({
        title: "Broken Heel ankle sock boots",
        handle: "broken-heel-ankle-sock-boots",
        fromVerifiedFootwearCollection: true,
      }).decision,
    ).toBe("ACCEPT_FOOTWEAR");
  });

  it("does not treat Shopify collection: merchandising tags as product type", () => {
    expect(
      evaluateFootwearProduct({
        title: "Nappa over-the-knee boots bark",
        productType: "Shoes",
        tags: ["collection:FW26_womenswear", "collection:tote", "collection: New in"],
        handle: "nappa-over-the-knee-boots-bark",
        fromVerifiedFootwearCollection: true,
      }).decision,
    ).toBe("ACCEPT_FOOTWEAR");
  });

  it("Portuguese sapatilha + explicit ténis in title classifies as sneaker", () => {
    expect(
      evaluateFootwearProduct({
        title: "TÉNIS EXE RUNNER WHITE",
        productType: "Shoes",
        tags: ["SAPATILHAS E TÉNIS"],
        handle: "tenis-exe-runner-white",
        collectionPath: "/collections/sapatilhas-e-tenis",
        fromVerifiedFootwearCollection: true,
      }).category,
    ).toBe("SNEAKER");
  });

  it("true ballet / ballerina evidence stays ballerina", () => {
    expect(
      evaluateFootwearProduct({
        title: "Classic Ballet Flat",
        productType: "Flats",
        tags: ["BALLET FLATS"],
        handle: "classic-ballet-flat",
      }).category,
    ).toBe("BALLERINA");
  });

  it("hybrid ballerina sneaker stays sneaker", () => {
    expect(
      evaluateFootwearProduct({
        title: "Leather ballerina sneakers",
        productType: "Sneakers",
        handle: "leather-ballerina-sneakers",
        fromVerifiedFootwearCollection: true,
      }).category,
    ).toBe("SNEAKER");
  });

  it("ambiguous sapatilha in mixed tenis collection stays conservative OTHER", () => {
    expect(
      evaluateFootwearProduct({
        title: "SAPATILHA EXE 134-10 GREY/BLACK",
        productType: "Shoes",
        handle: "sapatilha-exe-134-10-grey-black",
        collectionPath: "/collections/sapatilhas-e-tenis",
        tags: ["SAPATILHAS E TÉNIS"],
        fromVerifiedFootwearCollection: true,
      }).category,
    ).toBe("OTHER_FOOTWEAR");
  });

  it("sapatilha alone without mixed tenis collection stays ballerina", () => {
    expect(
      evaluateFootwearProduct({
        title: "SAPATILHA CLASSICA NUDE",
        productType: "Shoes",
        handle: "sapatilha-classica-nude",
        collectionPath: "/collections/sapatilhas",
        fromVerifiedFootwearCollection: true,
      }).category,
    ).toBe("BALLERINA");
  });

  it("excludes confirmed clothing such as jumpers and hoodies", () => {
    expect(
      evaluateFootwearProduct({
        title: "Merino Lace Up Hem Jumper",
        handle: "lmk15m-0660-black-black",
      }).decision,
    ).toBe("EXCLUDE_NON_FOOTWEAR");
    expect(
      evaluateFootwearProduct({
        title: "Boxy Pony Kid Print Hoodie",
        handle: "5498p73c-m-1364-black",
      }).decision,
    ).toBe("EXCLUDE_NON_FOOTWEAR");
  });

  it("does not exclude merino footwear when title names a shoe silhouette", () => {
    expect(
      evaluateFootwearProduct({
        title: "Merino shearling mules",
        handle: "merino-shearling-mules",
      }).decision,
    ).not.toBe("EXCLUDE_NON_FOOTWEAR");
  });

  it("treats Jeans Blue as an official Petite Jolie footwear color, not clothing", () => {
    for (const input of [
      { title: "Chinelo Petite Jolie Fresh Up Jeans Blue PJ7835", productType: "THONG", path: "/Calçados/Chinelos/", url: "https://www.petitejolie.com.br/chinelo-petite-jolie-fresh-up-jeans-blue-pj7835/p" },
      { title: "Tênis Petite Jolie Pump Jeans Blue/Limão PJ7535", productType: "SNEAKER", path: "/Calçados/Tênis/", url: "https://www.petitejolie.com.br/tenis-petite-jolie-pump-jeans-blue-limao-pj7535/p" },
    ]) {
      expect(evaluateFootwearProduct({
        title: input.title,
        productType: input.productType,
        handle: input.url,
        collectionPath: input.path,
        fromVerifiedFootwearCollection: true,
      }).decision).toBe("ACCEPT_FOOTWEAR");
      expect(evaluateStoredPilotProduct({
        productName: input.title,
        productUrl: input.url,
        category: input.productType as "THONG" | "SNEAKER",
        sourceProductType: input.productType,
        collectionPath: input.path,
        sourceCategoryPath: input.path,
      }).decision).toBe("ACCEPT_FOOTWEAR");
    }

    expect(evaluateFootwearProduct({
      title: "Petite Jolie Jeans Blue Shirt",
      productType: "SHIRT",
      handle: "https://www.petitejolie.com.br/petite-jolie-jeans-blue-shirt/p",
      collectionPath: "/Acessórios/Camisetas/",
      fromVerifiedFootwearCollection: false,
    }).decision).toBe("EXCLUDE_NON_FOOTWEAR");
  });

  it("recognizes Portuguese official footwear collection paths", () => {
    for (const path of ["/Calçados/Tênis/", "/Calçados/Tamancos/", "/Calçados/Clogs/"]) {
      expect(evaluateFootwearProduct({
        title: "Modelo feminino",
        productType: "SNEAKER",
        collectionPath: path,
        fromVerifiedFootwearCollection: true,
      }).decision).toBe("ACCEPT_FOOTWEAR");
    }
  });
});
