import { describe, expect, it } from "vitest";

import type { OnboardingHttp, OnboardingHttpResult } from "../../onboarding/http";
import { collectCandidateToStaging } from "../../onboarding/collect";
import { probeBrandSource } from "../../onboarding/probe";
import {
  PETITE_JOLIE_ORIGIN,
  collectPetiteJolie,
} from "../petiteJolie";

function product(id: string, name = "Sapatilha Petite Jolie Bloom Rosa PJ7001") {
  const model = name.match(/\bPJ\d+\b/)?.[0] ?? "PJ7001";
  const isChinelo = name.startsWith("Chinelo");
  const type = isChinelo ? "Chinelos" : "Sapatilhas";
  return {
    productId: id,
    productName: name,
    productReference: `${model}-0000-${id}`,
    brand: "Petite Jolie",
    link: `${PETITE_JOLIE_ORIGIN}/${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}/p`,
    categories: [`/Calçados/${type}/`, "/Calçados/"],
    categoryId: "17",
    description: "<p>Calçado feminino</p>",
    Cor: ["Rosa"],
    Gênero: ["Feminino"],
    Material: ["J-Lastic"],
    "Tipo de calçados": [type],
    items: ["34", "35"].map((size) => ({
      itemId: `${id}${size}`,
      name: size,
      referenceId: [{ Key: "RefId", Value: `${model}-${id}-${size}` }],
      Tamanho: [size],
      images: [1, 2, 3].map((position) => ({
        imageId: `${id}${position}`,
        imageLabel: `${name}_${position}`,
        imageUrl: `https://petitejolie.vteximg.com.br/arquivos/ids/${id}${position}/PJ7001_${position}.jpg`,
      })),
      sellers: [{ commertialOffer: { IsAvailable: size === "34" } }],
    })),
  };
}

function leakedShirt() {
  const item = product("103", "Sapatilha Petite Jolie Bloom Rosa PJ7001");
  return {
    ...item,
    productName: "Camiseta Petite Jolie Brasil Core TINS0049",
    productReference: "TINS0049-0000-70718",
    link: `${PETITE_JOLIE_ORIGIN}/camiseta-petite-jolie-brasil-core-tins0049/p`,
    categories: ["/Roupas/Camisetas/", "/Roupas/"],
    "Tipo de calçados": undefined,
  };
}

function response(url: string, text: string, status = 200): OnboardingHttpResult {
  return { ok: status >= 200 && status < 300, status, text, url };
}

function mockHttp(options: {
  total?: number;
  first?: ReturnType<typeof product>[];
  repeatedTotal?: number;
  repeatedFirst?: ReturnType<typeof product>[];
} = {}): OnboardingHttp {
  const total = options.total ?? 2;
  const first = options.first ?? [product("101"), product("102", "Chinelo Petite Jolie Pop Preto PJ7002")];
  let listingCalls = 0;
  let pageCalls = 0;
  return {
    async fetchText(url) {
      if (url.includes("?map=")) {
        listingCalls += 1;
        const reported = listingCalls > 1 ? (options.repeatedTotal ?? total) : total;
        return response(url, `<script>{"recordsFiltered":${reported}}</script><div>Mostrando 2 de ${reported}</div>`);
      }
      pageCalls += 1;
      const body = pageCalls > 1 && options.repeatedFirst ? options.repeatedFirst : first;
      return response(url, JSON.stringify(body), 206);
    },
  };
}

describe("Petite Jolie official VTEX women's footwear", () => {
  it("collects the exact source total with gallery, identity, sizes and baseline newness", async () => {
    const result = await collectPetiteJolie(mockHttp());
    expect(result.errors).toEqual([]);
    expect(result.sourceReportedProductCount).toBe(2);
    expect(result.products).toHaveLength(2);
    expect(result.discoveredLinks.size).toBe(2);
    expect(result.paginationExhausted).toBe(true);
    expect(result.products[0]).toMatchObject({
      brand: "PETITE JOLIE",
      category: "BALLERINA",
      color: "Rosa",
      material: "J-Lastic",
      sourceModelCode: "PJ7001",
      hasNewBadge: false,
      isNewArrivalsCollection: false,
    });
    expect(result.products[0]!.images).toHaveLength(3);
    expect(result.products[0]!.variants).toHaveLength(2);
    expect(result.products[0]!.sourceSizes).toEqual([
      { size: "34", displaySize: "34", sku: "PJ7001-101-34", selectable: true },
      { size: "35", displaySize: "35", sku: "PJ7001-101-35", selectable: false },
    ]);
    expect(result.products[1]!.category).toBe("THONG");
  });

  it("fails closed when the official total changes during collection", async () => {
    const result = await collectPetiteJolie(mockHttp({ repeatedTotal: 3 }));
    expect(result.errors).toEqual(["PETITE_JOLIE_STOREFRONT_CHANGED"]);
    expect(result.sourceReportedProductCount).toBeNull();
    expect(result.paginationExhausted).toBe(false);
  });

  it("fails closed on duplicate identity and incomplete galleries", async () => {
    const duplicated = await collectPetiteJolie(mockHttp({ first: [product("101"), product("101")] }));
    expect(duplicated.errors).toEqual(["PETITE_JOLIE_DUPLICATE_IDENTITY"]);

    const missing = product("101");
    missing.items[0]!.images = missing.items[0]!.images.slice(0, 1);
    missing.items[1]!.images = missing.items[1]!.images.slice(0, 1);
    const incomplete = await collectPetiteJolie(mockHttp({ total: 1, first: [missing] }));
    expect(incomplete.errors).toEqual(["PETITE_JOLIE_GALLERY_MISSING:101"]);
  });

  it("reports and excludes catalog contamination without counting it as missing footwear", async () => {
    const result = await collectPetiteJolie(mockHttp({
      total: 3,
      first: [product("101"), product("102", "Chinelo Petite Jolie Pop Preto PJ7002"), leakedShirt()],
    }));
    expect(result.errors).toEqual([]);
    expect(result.sourceReportedProductCount).toBe(2);
    expect(result.products).toHaveLength(2);
    expect(result.excludedOutOfScopeCount).toBe(1);
  });

  it("routes probe and staging collection only through the registered official origin", async () => {
    const http = mockHttp();
    const probe = await probeBrandSource({
      slug: "petite-jolie",
      brand: "PETITE JOLIE",
      sourceUrl: PETITE_JOLIE_ORIGIN,
      http,
    });
    expect(probe).toMatchObject({
      platform: "STRUCTURED-DATA CATALOG",
      strategy: "html-listing",
      status: "VALIDATING",
      sourceUrl: PETITE_JOLIE_ORIGIN,
    });
    expect(probe.products).toHaveLength(2);

    const collected = await collectCandidateToStaging({
      slug: "petite-jolie",
      brand: "PETITE JOLIE",
      sourceUrl: PETITE_JOLIE_ORIGIN,
      probe,
      http: mockHttp(),
    });
    expect(collected.products).toHaveLength(2);

    await expect(probeBrandSource({
      slug: "petite-jolie",
      brand: "PETITE JOLIE",
      sourceUrl: "https://example.com",
      http,
    })).rejects.toThrow("Unregistered Petite Jolie source");
  });
});
