import { describe, expect, it } from "vitest";

import type { OnboardingHttp, OnboardingHttpResult } from "../../onboarding/http";
import { collectCandidateToStaging } from "../../onboarding/collect";
import { probeBrandSource } from "../../onboarding/probe";
import { auditFootwearLeakage } from "../../onboarding/validate";
import {
  GIANVITO_ROSSI_ORIGIN,
  GIANVITO_ROSSI_SHOES_URL,
  collectGianvitoRossi,
  gianvitoRossiRefreshDecision,
} from "../gianvitoRossi";

const AJAX = "https://www.gianvitorossi.com/on/demandware.store/Sites-gianvitorossi-global-Site/en_MT/Search-ShowAjax?cgid=WOMAN_SHOES&pmin=0.01";

interface Card {
  pid: string;
  name: string;
  model: string;
  color: string;
  category: string;
  path: string;
  short: string;
  sizes?: string[];
  images?: string[];
  badges?: unknown;
  longExtra?: string;
  variationId?: string;
  sizeChartId?: string | null;
}

function card(overrides: Partial<Card> = {}): Card {
  const color = overrides.color ?? "PZSNERO";
  const model = overrides.model ?? "G22344.85RIC";
  return {
    pid: overrides.pid ?? `${model}.${color}`,
    name: overrides.name ?? "CLAUDIA",
    model,
    color,
    category: overrides.category ?? "WOMAN_SHOES_PUMPS",
    path: overrides.path ?? `/mt_en/woman/shoes/pumps/claudia/${overrides.pid ?? `${model}.${color}`}.html`,
    short: overrides.short ?? "Claudia is a pointed-toe pump with a 85mm stiletto heel.",
    sizes: overrides.sizes,
    images: overrides.images,
    badges: overrides.badges,
    longExtra: overrides.longExtra,
    variationId: overrides.variationId,
    sizeChartId: overrides.sizeChartId,
  };
}

function shoesDocument(total: number, category = "WOMAN_SHOES"): string {
  return `<div data-category="${category}" data-querystring="cgid=${category}" data-show-ajax-url="${AJAX.replace(/&/g, "&amp;")}"></div>
    <div class="b-plp_actions-results_count">${total} products found</div>
    <a data-href="/on/demandware.store/Sites-gianvitorossi-global-Site/en_MT/Search-ShowAjax?pmin=0%2c01&amp;prefn1=size&amp;prefv1=34%2e5">34.5</a>
    <a data-href="/on/demandware.store/Sites-gianvitorossi-global-Site/en_MT/Search-ShowAjax?pmin=0%2c01&amp;prefn1=heelHeight&amp;prefv1=HIGH%20HEEL">High heel</a>`;
}

function grid(cards: Card[], total: number, viewed: number): string {
  const tiles = cards.map((item) => `<section class="b-product_tile" data-pid="${item.pid}" data-product-name="${item.name}" data-analytics="{&quot;id&quot;:&quot;${item.model}&quot;,&quot;name&quot;:&quot;${item.name}&quot;,&quot;category&quot;:&quot;${item.category}&quot;,&quot;variant&quot;:&quot;${item.color}&quot;}"><a href="${item.path}">${item.name}</a></section>`).join("");
  return `${shoesDocument(total)}<div>You've viewed ${viewed} of ${total} products</div><div data-ref="productGrid">${tiles}</div>`;
}

function variation(item: Card): string {
  const sizes = item.sizes ?? ["34", "34.5", "35"];
  const images = item.images ?? [1, 2].map((index) =>
    `https://www.gianvitorossi.com/on/demandware.static/-/Sites-ggr-master-catalog/default/dw${index}/images/large/${item.pid}_${index}.jpg?sw=710&q=85`);
  const height = item.longExtra ?? "4.1 inches / 105 mm";
  return JSON.stringify({
    product: {
      id: item.variationId ?? item.pid,
      productName: item.name,
      link: `https://www.gianvitorossi.com${item.path}`,
      selectedProductUrl: item.path,
      shortDescription: item.short,
      longDescription: `<ul><li>Composition: 100% CALF</li><li>Heel Height: ${height}</li><li>Model Code: ${item.model}</li></ul>`,
      badges: item.badges ?? [],
      sizeChartId: item.sizeChartId === undefined ? "sizechart-women" : item.sizeChartId,
      gtmInfo: { id: item.model, name: item.name, category: item.category, variant: item.color },
      images: { large: images.map((url) => ({ url, alt: item.name })) },
      variationAttributes: [
        { id: "color", values: [{ value: item.color, displayValue: "BLACK - CALF", selected: true }] },
        {
          id: "size",
          values: sizes.map((size) => ({ value: size, displayValue: size, selectable: size !== "34" })),
        },
      ],
    },
  });
}

function response(url: string, text: string, status = 200): OnboardingHttpResult {
  return { ok: status >= 200 && status < 300, status, text, url };
}

function mockHttp(cards: Card[], options: {
  total?: number;
  repeatedTotal?: number;
  category?: string;
  repeatPage?: boolean;
  status?: number;
  gatewayFailures?: number;
  calls?: string[];
  denyPid?: string;
  denyStatus?: number;
} = {}): OnboardingHttp {
  const total = options.total ?? cards.length;
  let listings = 0;
  let gateways = 0;
  return {
    async fetchText(url) {
      options.calls?.push(url);
      if (options.denyPid && url.includes("Product-Variation") && new URL(url).searchParams.get("pid") === options.denyPid) {
        return response(url, "access denied", options.denyStatus ?? 403);
      }
      if ((options.gatewayFailures ?? 0) > gateways && url.includes("Search-ShowAjax")) {
        gateways += 1;
        return response(url, "bad gateway", 502);
      }
      if (options.status && listings === 0 && !url.includes("Product-Variation") && !url.includes("Search-ShowAjax")) {
        listings += 1;
        return response(url, "access denied", options.status);
      }
      if (url.includes("Product-Variation")) {
        const pid = new URL(url).searchParams.get("pid");
        const item = cards.find((card) => card.pid === pid);
        return response(url, item ? variation(item) : "{}", item ? 200 : 404);
      }
      if (url.includes("Search-ShowAjax")) {
        const start = Number(new URL(url).searchParams.get("start") ?? "0");
        if (start >= cards.length) return response(url, "", 204);
        if (options.repeatPage && start > 0) return response(url, grid(cards.slice(0, 24), total, 24), 200);
        const slice = cards.slice(start, start + 24);
        return response(url, grid(slice, total, start + slice.length), 200);
      }
      listings += 1;
      const reported = listings > 1 && options.repeatedTotal ? options.repeatedTotal : total;
      return response(url, shoesDocument(reported, options.category));
    },
  };
}

describe("Gianvito Rossi official women's shoes", () => {
  it("keeps half sizes, separates heel height, and does not mix colourways", async () => {
    const thong = card({
      pid: "G32791.05CUO.NAPMOKA",
      model: "G32791.05CUO",
      color: "NAPMOKA",
      name: "JUPITER",
      category: "WOMAN_SHOES_SANDALS_AND_MULES",
      path: "/mt_en/woman/shoes/sandals-and-mules/jupiter/G32791.05CUO.NAPMOKA.html",
      short: "Jupiter is a round toe flat thong sandal with a 10mm low block heel.",
      longExtra: "0.2 inches / 5 mm",
    });
    const sibling = card({
      pid: "G32833.95RIC.NAPBIAN",
      model: "G32833.95RIC",
      color: "NAPBIAN",
      name: "NAOMI 95",
      category: "WOMAN_SHOES_SANDALS_AND_MULES",
      path: "/mt_en/woman/shoes/sandals-and-mules/naomi-95/G32833.95RIC.NAPBIAN.html",
      short: "",
    });
    const described = card({
      pid: "G32833.95RIC.METARGE",
      model: "G32833.95RIC",
      color: "METARGE",
      name: "NAOMI 95",
      category: "WOMAN_SHOES_SANDALS_AND_MULES",
      path: "/mt_en/woman/shoes/sandals-and-mules/naomi-95/G32833.95RIC.METARGE.html",
      short: "Naomi 95 is a round-toe sandal set on a 95mm stiletto heel.",
      badges: [{ displayValue: "New" }],
    });
    const result = await collectGianvitoRossi(mockHttp([thong, sibling, described]));
    expect(result.errors).toEqual([]);
    expect(result.paginationExhausted).toBe(true);
    expect(result.sourceReportedProductCount).toBe(3);
    expect(result.products.map((product) => product.category)).toEqual(["THONG", "SANDAL", "SANDAL"]);
    expect(result.products[0]).toMatchObject({
      brand: "GIANVITO ROSSI",
      sourceModelCode: "G32791.05CUO",
      heelHeight: "0.2 inches / 5 mm",
      heelType: "block",
      hasNewBadge: false,
      isNewArrivalsCollection: false,
      color: "BLACK - CALF",
    });
    expect(result.products[0]!.sourceSizes?.map((size) => size.size)).toEqual(["34", "34.5", "35"]);
    expect(result.products[0]!.sourceSizes?.every((size) => size.size !== "85" && size.size !== "HIGH HEEL")).toBe(true);
    expect(result.products[1]!.images?.every((image) => image.includes("G32833.95RIC.NAPBIAN_"))).toBe(true);
    expect(result.products[2]!.images?.every((image) => image.includes("G32833.95RIC.METARGE_"))).toBe(true);
    expect(result.products[2]!.hasNewBadge).toBe(true);
    expect(gianvitoRossiRefreshDecision(result)).toBe("accept");
  });

  it("excludes an official bag inside the shoes grid without counting it as a missing shoe", async () => {
    const shoe = card();
    const bag = card({
      pid: "B00051.RIBBK.VP1CUNT",
      model: "B00051.RIBBK",
      color: "VP1CUNT",
      name: "SIENNA 22",
      category: "BAGS",
      path: "/mt_en/bags/sienna-22/B00051.RIBBK.VP1CUNT.html",
      short: "Sienna 22 is a bucket bag with a top handle.",
      sizes: ["PZ"],
      variationId: "B00051.RIBBK.VP1CUNT_PZ",
    });
    const result = await collectGianvitoRossi(mockHttp([shoe, bag]));
    expect(result.errors).toEqual([]);
    expect(result.categoryTotal).toBe(2);
    expect(result.sourceReportedProductCount).toBe(1);
    expect(result.excludedOutOfScopeCount).toBe(1);
    expect(result.exclusions).toEqual([{
      productId: bag.pid,
      url: `${GIANVITO_ROSSI_ORIGIN}${bag.path}`,
      reason: "Official bag outside women's shoes",
    }]);
    expect(result.products).toHaveLength(1);
  });

  it("does not treat the mixed woman total as the shoe total", async () => {
    const result = await collectGianvitoRossi(mockHttp([card()], { total: 473, category: "WOMAN" }));
    expect(result.errors).toEqual(["GIANVITO_ROSSI_SCOPE_MISMATCH"]);
    expect(result.products).toEqual([]);
    expect(result.sourceReportedProductCount).toBeNull();
    expect(gianvitoRossiRefreshDecision(result)).toBe("retain-last-good");
  });

  it("closes publication when the total changes, a page repeats, or access is denied", async () => {
    const changed = await collectGianvitoRossi(mockHttp([card(), card({
      pid: "G80024.15RIC.PZSNERO",
      model: "G80024.15RIC",
      name: "MIA",
      category: "WOMAN_SHOES_BOOTS",
      path: "/mt_en/woman/shoes/boots/mia/G80024.15RIC.PZSNERO.html",
      short: "Mia is a pointed-toe knee boot with a 105mm stiletto heel.",
    })], { repeatedTotal: 9 }));
    expect(changed.errors).toEqual(["GIANVITO_ROSSI_STOREFRONT_CHANGED"]);
    expect(changed.products).toEqual([]);
    expect(gianvitoRossiRefreshDecision(changed)).toBe("retain-last-good");

    const repeatedCards = Array.from({ length: 48 }, (_, index) => card({
      pid: `G10000.85RIC.C${index}`,
      model: "G10000.85RIC",
      color: `C${index}`,
      path: `/mt_en/woman/shoes/pumps/claudia/G10000.85RIC.C${index}.html`,
    }));
    const repeated = await collectGianvitoRossi(mockHttp(repeatedCards, { total: 48, repeatPage: true }));
    expect(repeated.errors[0]).toBe("GIANVITO_ROSSI_REPEATED_PAGE:24");
    expect(repeated.paginationExhausted).toBe(false);

    const calls: string[] = [];
    const blocked = await collectGianvitoRossi(mockHttp([card()], { status: 403, calls }));
    expect(blocked.errors).toEqual(["GIANVITO_ROSSI_ACCESS_DENIED:403"]);
    expect(calls).toHaveLength(1);
    expect(gianvitoRossiRefreshDecision(blocked)).toBe("retain-last-good");

    const retried = await collectGianvitoRossi(mockHttp([card()], { gatewayFailures: 1 }));
    expect(retried.errors).toEqual([]);
    expect(retried.products).toHaveLength(1);

    const gateway = await collectGianvitoRossi(mockHttp([card()], { gatewayFailures: 8 }));
    expect(gateway.errors[0]).toBe("GIANVITO_ROSSI_HTTP:page-0:502");
    expect(gateway.products).toEqual([]);
    expect(gianvitoRossiRefreshDecision(gateway)).toBe("retain-last-good");
  });

  it("closes publication for a missing gallery, a heel value stored as a size, or an unproven silhouette", async () => {
    const missing = card({ images: [`https://www.gianvitorossi.com/on/demandware.static/-/Sites-ggr-master-catalog/default/dw/images/large/${card().pid}_1.jpg`] });
    const gallery = await collectGianvitoRossi(mockHttp([missing]));
    expect(gallery.errors).toEqual([`GIANVITO_ROSSI_GALLERY_MISSING:${missing.pid}`]);
    expect(gallery.products).toEqual([]);

    const heel = card({ sizes: ["36", "85"] });
    const sizes = await collectGianvitoRossi(mockHttp([heel]));
    expect(sizes.errors).toEqual([`GIANVITO_ROSSI_HEEL_MISREAD_AS_SIZE:${heel.pid}:85`]);

    const own = card().pid;
    const foreign = card({
      images: [
        `https://www.gianvitorossi.com/on/demandware.static/-/Sites-ggr-master-catalog/default/dw/images/large/${own}_1.jpg`,
        `https://www.gianvitorossi.com/on/demandware.static/-/Sites-ggr-master-catalog/default/dw/images/large/${own}_2.jpg`,
        `https://www.gianvitorossi.com/on/demandware.static/-/Sites-ggr-master-catalog/default/dw/images/large/G00000.85RIC.OTHER_1.jpg`,
      ],
    });
    const otherImage = await collectGianvitoRossi(mockHttp([foreign]));
    expect(otherImage.errors).toEqual([`GIANVITO_ROSSI_GALLERY_FOREIGN:${foreign.pid}`]);
    expect(otherImage.products).toEqual([]);

    const unproven = card({
      pid: "G15450.85CUO.CLNCUOI",
      model: "G15450.85CUO",
      color: "CLNCUOI",
      name: "PASHA",
      category: "WOMAN_SHOES_SANDALS_AND_MULES",
      path: "/mt_en/woman/shoes/sandals-and-mules/pasha/G15450.85CUO.CLNCUOI.html",
      short: "Pasha is a round toe style with an 85mm block heel.",
      sizeChartId: null,
    });
    const closed = await collectGianvitoRossi(mockHttp([card(), unproven]));
    expect(closed.products).toEqual([]);
    expect(closed.provenBeforeClose).toBe(1);
    expect(closed.unproven.map((item) => item.productId)).toEqual([unproven.pid]);
    expect(closed.sourceReportedProductCount).toBeNull();
    expect(gianvitoRossiRefreshDecision(closed)).toBe("retain-last-good");
  });

  it("classifies ambiguous official women's shoes as unclassified footwear", async () => {
    const rows = [
      card({
        pid: "G32733.05CUO.XNCMOBO",
        model: "G32733.05CUO",
        color: "XNCMOBO",
        name: "ZAIRA GLADIATOR",
        category: "WOMAN_SHOES_FLATS",
        path: "/mt_en/woman/shoes/flats/zaira-gladiator/G32733.05CUO.XNCMOBO.html",
        short: "Zaira Gladiator is a flat round toe knee-high style with a 10mm stacked leather heel.",
        longExtra: "0.2 inches / 5 mm",
      }),
      card({
        pid: "G15450.85CUO.CLNCUOI",
        model: "G15450.85CUO",
        color: "CLNCUOI",
        name: "PASHA",
        category: "WOMAN_SHOES_SANDALS_AND_MULES",
        path: "/mt_en/woman/shoes/sandals-and-mules/pasha/G15450.85CUO.CLNCUOI.html",
        short: "Pasha is a round toe style with an 85mm block heel.",
        longExtra: "3.3 inches / 85 mm",
      }),
      card({
        pid: "G93094.95RIC.NAPBABY",
        model: "G93094.95RIC",
        color: "NAPBABY",
        name: "RUBAN",
        category: "WOMAN_SHOES_SANDALS_AND_MULES",
        path: "/mt_en/woman/shoes/sandals-and-mules/ruban/G93094.95RIC.NAPBABY.html",
        short: "Ruban is a square-toe silhouette set on a 95mm stiletto heel.",
        longExtra: "3.8 inches / 95 mm",
      }),
      card({
        pid: "G10222.45RIC.NAPPRAL",
        model: "G10222.45RIC",
        color: "NAPPRAL",
        name: "RHEA",
        category: "WOMAN_SHOES_SANDALS_AND_MULES",
        path: "/mt_en/woman/shoes/sandals-and-mules/rhea/G10222.45RIC.NAPPRAL.html",
        short: "",
        longExtra: "1.8 inches / 45 mm",
      }),
      ...["NPSARGE", "NFCPRLP", "NXFBIAN"].map((color) => card({
        pid: `G25321.05GOM.${color}`,
        model: "G25321.05GOM",
        color,
        name: "VAULT",
        category: "WOMAN_SHOES_LOAFERS_ AND_BALLERINAS",
        path: `/mt_en/woman/shoes/loafers-and-ballerinas/vault/G25321.05GOM.${color}.html`,
        short: "Vault is a round toe flat sneaker ballerina style with tonal laces and a rubber sole.",
        longExtra: "0.2 inches / 5 mm",
      })),
    ];
    const result = await collectGianvitoRossi(mockHttp(rows));
    expect(result.errors).toEqual([]);
    expect(result.products).toHaveLength(7);
    expect(result.products.every((product) => product.category === "OTHER_FOOTWEAR")).toBe(true);
    expect(result.products.every((product) => product.hasNewBadge === false && product.isNewArrivalsCollection === false)).toBe(true);
    expect(result.products.map((product) => product.sourceModelCode)).toEqual([
      "G32733.05CUO", "G15450.85CUO", "G93094.95RIC", "G10222.45RIC", "G25321.05GOM", "G25321.05GOM", "G25321.05GOM",
    ]);
    expect(result.products[0]!.heelHeight).toBe("0.2 inches / 5 mm");
    expect(result.products[0]!.sourceSizes?.some((size) => size.size === "34.5")).toBe(true);
    expect(result.products.every((product) => product.images?.every((image) => image.includes(`${product.productUrl.split("/").pop()?.replace(".html", "")}_`)))).toBe(true);
    expect(auditFootwearLeakage(result.products)).toEqual([]);
    expect(gianvitoRossiRefreshDecision(result)).toBe("accept");
  });

  it("stops the remaining catalog requests after an access denial", async () => {
    const rows = Array.from({ length: 8 }, (_, index) => card({
      pid: `G22344.85RIC.C${index}`,
      color: `C${index}`,
      path: `/mt_en/woman/shoes/pumps/claudia/G22344.85RIC.C${index}.html`,
    }));
    const calls: string[] = [];
    const denied = await collectGianvitoRossi(mockHttp(rows, { calls, denyPid: rows[0]!.pid, denyStatus: 429 }));
    const variations = calls.filter((url) => url.includes("Product-Variation"));
    expect(denied.errors).toEqual(["GIANVITO_ROSSI_ACCESS_DENIED:429"]);
    expect(variations.length).toBeLessThanOrEqual(4);
    expect(variations.filter((url) => url.includes(rows[0]!.pid))).toHaveLength(1);
    expect(denied.products).toEqual([]);
    expect(denied.paginationExhausted).toBe(false);
    expect(gianvitoRossiRefreshDecision(denied)).toBe("retain-last-good");

    const timedCalls: string[] = [];
    const timed = await collectGianvitoRossi({
      async fetchText(url) {
        timedCalls.push(url);
        return { ok: false, status: 0, url, text: "", error: "The operation was aborted due to timeout" };
      },
    });
    expect(timed.errors).toEqual(["GIANVITO_ROSSI_TIMEOUT:listing"]);
    expect(timedCalls).toHaveLength(4);
    expect(timed.products).toEqual([]);
  });

  it("routes probe and collection only through the official origin", async () => {
    const http = mockHttp([card(), card({
      pid: "G80024.15RIC.PZSNERO",
      model: "G80024.15RIC",
      name: "MIA",
      category: "WOMAN_SHOES_BOOTS",
      path: "/mt_en/woman/shoes/boots/mia/G80024.15RIC.PZSNERO.html",
      short: "Mia is a pointed-toe knee boot.",
    })]);
    const probe = await probeBrandSource({
      slug: "gianvito-rossi",
      brand: "GIANVITO ROSSI",
      sourceUrl: GIANVITO_ROSSI_ORIGIN,
      http,
    });
    expect(probe).toMatchObject({
      platform: "SALESFORCE COMMERCE",
      strategy: "salesforce-public",
      status: "VALIDATING",
      sourceUrl: GIANVITO_ROSSI_ORIGIN,
    });
    expect(probe.products).toHaveLength(2);
    const collected = await collectCandidateToStaging({
      slug: "gianvito-rossi",
      brand: "GIANVITO ROSSI",
      sourceUrl: GIANVITO_ROSSI_ORIGIN,
      probe,
      http: mockHttp([card()]),
    });
    expect(collected.products).toHaveLength(1);
    await expect(probeBrandSource({
      slug: "gianvito-rossi",
      brand: "GIANVITO ROSSI",
      sourceUrl: "https://example.com",
      http,
    })).rejects.toThrow("Unregistered Gianvito Rossi source");
    expect(GIANVITO_ROSSI_SHOES_URL).toBe("https://www.gianvitorossi.com/mt_en/woman/shoes/");
  });
});
