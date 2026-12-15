import { describe, expect, it } from "vitest";

import { decideAquazzuraPublish } from "../coverage";
import { collectAquazzuraWomensShoes } from "../collect";
import { aquazzuraModelFamilies, aquazzuraPilotProducts } from "../delivery";
import { mapAquazzuraListingItem, officialProductPageAgrees, parseAquazzuraListing } from "../parse";
import { aquazzuraListingUrl } from "../scope";
import type { AquazzuraHttp } from "../types";

function shoe(id: number, overrides: Record<string, unknown> = {}) {
  const sku = `SGRHIGP0-EYS-LLO${id}`;
  return {
    id,
    sku,
    name: `Sugar Pump ${id}`,
    status: 1,
    visibility: 4,
    type_id: "configurable",
    url_key: `sugar-pump-${id}-green-${sku.toLowerCase()}`,
    master_sku: "SGRHIGP0",
    model_color_sku: sku,
    aqa_is_new_arrival: "0",
    category_ids: ["3", "14", "73"],
    colorData: { platformAttributeLabel: "GREEN" },
    aqa_product_size_guideData: { platformAttributeLabel: "shoes" },
    aqa_taccoData: { platformAttributeLabel: "105" },
    aqa_tacco_classeData: { platformAttributeLabel: "HIGH" },
    denormalization: { minPrice: 1195 },
    news_from_date: "2026-11-18 00:00:00",
    news_to_date: "2026-12-31 00:00:00",
    media_gallery_entries: [
      { disabled: false, media_type: "image", file: `/S/G/${sku}_01.jpg`, position: 1 },
      { disabled: false, media_type: "image", file: "/S/G/OTHER-COLOR_02.jpg", position: 2 },
    ],
    childProducts: [
      {
        sku: `${sku}380`,
        model_color_sku: sku,
        aqa_ean: "8056660150342",
        is_salable: true,
        sizeData: { platformAttributeLabel: "38" },
      },
      {
        sku: `${sku}390`,
        model_color_sku: "OTHER-COLOR",
        sizeData: { platformAttributeLabel: "39" },
      },
    ],
    masterSkuData: [
      {
        sku: "SGRHIGP0-EYS-WND",
        url_key: "sugar-pump-warm-nude-sgrhigp0-eys-wnd",
        colorSwatch: { label: "BEIGE" },
        image: { file: "/S/G/SGRHIGP0-EYS-WND_02.jpg" },
      },
    ],
    ...overrides,
  };
}

function transport(
  pages: Record<number, { items: unknown[]; total: number }>,
  options: { blockStatus?: number; blockPage?: number; endTotal?: number; redirectTo?: string } = {},
): AquazzuraHttp {
  let pageOneCalls = 0;
  return {
    async fetchText(url) {
      const parsed = new URL(url);
      const page = Number(parsed.searchParams.get("page"));
      if (options.blockStatus && (options.blockPage ?? 1) === page) {
        return { ok: false, status: options.blockStatus, text: "", url: options.redirectTo ?? url };
      }
      if (page === 1) pageOneCalls += 1;
      const payload = pages[page] ?? { items: [], total: pages[1]?.total ?? 0 };
      const total = page === 1 && pageOneCalls > 1 && options.endTotal !== undefined ? options.endTotal : payload.total;
      return {
        ok: true,
        status: 200,
        url: options.redirectTo ?? url,
        text: JSON.stringify({ items: payload.items, total_count: total }),
      };
    },
  };
}

describe("Aquazzura official EU women's shoes", () => {
  it("keeps each colorway gallery and size list on that colorway", () => {
    const mapped = mapAquazzuraListingItem(shoe(1));
    expect(mapped.kind).toBe("accepted");
    if (mapped.kind !== "accepted") return;
    expect(mapped.colorway.productUrl).toBe(
      "https://www.aquazzura.com/eu_en/sugar-pump-1-green-sgrhigp0-eys-llo1",
    );
    expect(mapped.colorway.images).toEqual([
      "https://media.aquazzura.com/media/catalog/product/S/G/SGRHIGP0-EYS-LLO1_01.jpg",
    ]);
    expect(mapped.colorway.sizes.map((size) => size.size)).toEqual(["38"]);
    const unprovenSize = mapAquazzuraListingItem(shoe(7, {
      childProducts: [
        {
          sku: "SGRHIGP0-EYS-LLO7380",
          model_color_sku: "SGRHIGP0-EYS-LLO7",
          sizeData: { platformAttributeLabel: "38" },
        },
        {
          sku: "SGRHIGP0-EYS-LLO7390",
          sizeData: { platformAttributeLabel: "39" },
        },
      ],
    }));
    expect(unprovenSize.kind).toBe("accepted");
    if (unprovenSize.kind === "accepted") {
      expect(unprovenSize.colorway.sizes.map((size) => size.sku)).toEqual(["SGRHIGP0-EYS-LLO7380"]);
    }
    const missingColorCode = mapAquazzuraListingItem(shoe(13, {
      childProducts: [
        {
          sku: "SGRHIGP0-EYS-LLO13380",
          model_color_sku: "",
          sizeData: { platformAttributeLabel: "38" },
        },
      ],
    }));
    expect(missingColorCode.kind).toBe("excluded");
    if (missingColorCode.kind === "excluded") {
      expect(missingColorCode.exclusion.reason).toBe("missing-size");
    }
    expect(mapped.colorway.relatedColorways.map((colorway) => colorway.sku)).toEqual(["SGRHIGP0-EYS-WND"]);
    expect(mapped.colorway.isNew).toBe(false);
    expect(mapped.colorway.hasNewBadge).toBe(false);
    expect(mapped.colorway.listedInNewArrivalsShoes).toBe(true);
    expect(mapped.colorway.category).toBe("PUMP");
    expect(mapped.colorway.modelCode).toBe("SGRHIGP0");
  });

  it("keeps the Dream Girl women's model and does not treat the name as kids", () => {
    const mapped = mapAquazzuraListingItem(shoe(8, {
      name: "Dream Girl Pump 105",
      sku: "DGLHIGP0-SFE-000",
      url_key: "dream-girl-pump-105-black-dglhigp0-sfe-000",
      model_color_sku: "DGLHIGP0-SFE-000",
      media_gallery_entries: [
        { disabled: false, media_type: "image", file: "/D/G/DGLHIGP0-SFE-000_01.jpg", position: 1 },
      ],
      childProducts: [
        {
          sku: "DGLHIGP0-SFE-000380",
          model_color_sku: "DGLHIGP0-SFE-000",
          sizeData: { platformAttributeLabel: "38" },
        },
      ],
    }));
    expect(mapped.kind).toBe("accepted");
    if (mapped.kind !== "accepted") return;
    expect(mapped.colorway.category).toBe("PUMP");
    const bootie = mapAquazzuraListingItem(shoe(12, {
      name: "Cotswold Bootie 65",
      category_ids: ["3", "128", "18"],
    }));
    expect(bootie.kind === "accepted" && bootie.colorway.category).toBe("ANKLE_BOOT");
  });

  it("accepts a bridal-flat moccasin when the size-guide attribute is empty", () => {
    const mapped = mapAquazzuraListingItem(shoe(9, {
      name: "Seafarer Mesh Mocassin",
      sku: "SFMFLAM0-NED-000",
      url_key: "seafarer-mesh-mocassin-black-sfmflam0-ned-000",
      master_sku: "SFMFLAM0",
      model_color_sku: "SFMFLAM0-NED-000",
      category_ids: ["3", "40", "20"],
      aqa_product_size_guideData: null,
      colorData: { platformAttributeLabel: "BLACK" },
      media_gallery_entries: [
        { disabled: false, media_type: "image", file: "/S/F/SFMFLAM0-NED-000_01.jpg", position: 1 },
      ],
      childProducts: [
        {
          sku: "SFMFLAM0-NED-000380",
          model_color_sku: "SFMFLAM0-NED-000",
          sizeData: { platformAttributeLabel: "38" },
          aqa_ean: "8056660915408",
        },
      ],
      masterSkuData: [],
    }));
    expect(mapped.kind).toBe("accepted");
    if (mapped.kind !== "accepted") return;
    expect(mapped.colorway.category).toBe("LOAFER");
    expect(mapped.colorway.sizeGuide).toBeNull();
    expect(mapped.colorway.sourceCategoryPath).toBe("/eu_en/shoes/flats");
  });

  it("excludes bags, jewelry, home, and sunglasses and refuses an ambiguous overlap", () => {
    const bag = mapAquazzuraListingItem(shoe(2, {
      name: "Cocoon Mini Pouch",
      category_ids: ["77"],
      aqa_product_size_guideData: { platformAttributeLabel: "no-size-guide" },
    }));
    const sunglasses = mapAquazzuraListingItem(shoe(3, {
      name: "Melrose",
      category_ids: ["132"],
      aqa_product_size_guideData: { platformAttributeLabel: "no-size-guide" },
    }));
    const overlap = mapAquazzuraListingItem(shoe(4, { category_ids: ["3", "14", "77"] }));
    const kids = mapAquazzuraListingItem(shoe(11, { name: "Baby Bootie" }));
    expect(bag.kind === "excluded" && bag.exclusion.reason).toBe("bag");
    expect(sunglasses.kind === "excluded" && sunglasses.exclusion.reason).toBe("accessory");
    expect(overlap.kind === "excluded" && overlap.exclusion.reason).toBe("ambiguous-product-type");
    expect(kids.kind === "excluded" && kids.exclusion.reason).toBe("kids");
  });

  it("reads color from the official URL only when the color attribute is empty", () => {
    const mapped = mapAquazzuraListingItem(shoe(5, {
      name: "Gia Sling 105",
      sku: "GGIHIGL0-SAT-ESZ",
      url_key: "gia-sling-105-emerald-seabreeze-ggihigl0-sat-esz",
      model_color_sku: "GGIHIGL0-SAT-ESZ",
      colorData: null,
      media_gallery_entries: [
        { disabled: false, media_type: "image", file: "/G/G/GGIHIGL0-SAT-ESZ_01.jpg", position: 1 },
      ],
      childProducts: [
        {
          sku: "GGIHIGL0-SAT-ESZ380",
          model_color_sku: "GGIHIGL0-SAT-ESZ",
          sizeData: { platformAttributeLabel: "38" },
        },
      ],
    }));
    expect(mapped.kind).toBe("accepted");
    if (mapped.kind !== "accepted") return;
    expect(mapped.colorway.color).toBe("Emerald Seabreeze");
    expect(mapped.colorway.category).toBe("SLINGBACK");
  });

  it("does not mark a colorway NEW from dates or the new-arrivals category alone", () => {
    expect(parseAquazzuraListing('{"items":[],"total_count":0}')?.totalCount).toBe(0);
    expect(parseAquazzuraListing("not-json")).toBeNull();
    const mapped = mapAquazzuraListingItem(shoe(6, { aqa_is_new_arrival: "1" }));
    expect(mapped.kind === "accepted" && mapped.colorway.isNew).toBe(true);
  });

  it("checks the official product page against the colorway gallery and size SKUs", () => {
    const mapped = mapAquazzuraListingItem(shoe(1));
    if (mapped.kind !== "accepted") throw new Error("expected shoe");
    const html = `<link rel="canonical" href="${mapped.colorway.productUrl}"/> ${mapped.colorway.sku} /S/G/${mapped.colorway.sku}_01.jpg ${mapped.colorway.sizes[0]?.sku}`;
    expect(officialProductPageAgrees(html, mapped.colorway)).toEqual([]);
    expect(officialProductPageAgrees("<html></html>", mapped.colorway).length).toBeGreaterThan(0);
  });

  it("reconciles a finished shoes listing to FULL without a collective NEW baseline", async () => {
    const catalog = await collectAquazzuraWomensShoes(transport({
      1: { items: [shoe(1), shoe(2, { sku: "SGRHIGP0-EYS-WND", model_color_sku: "SGRHIGP0-EYS-WND", url_key: "sugar-pump-2-beige-sgrhigp0-eys-wnd", colorData: { platformAttributeLabel: "BEIGE" }, media_gallery_entries: [{ disabled: false, media_type: "image", file: "/S/G/SGRHIGP0-EYS-WND_01.jpg", position: 1 }], childProducts: [{ sku: "SGRHIGP0-EYS-WND380", model_color_sku: "SGRHIGP0-EYS-WND", sizeData: { platformAttributeLabel: "38" } }] })], total: 3 },
      2: { items: [shoe(3, { name: "Seafarer Mesh Mocassin", category_ids: ["3", "40"], aqa_product_size_guideData: null })], total: 3 },
    }), { pageSize: 2, now: () => "2026-12-15T06:00:00.000Z" });

    expect(catalog.errors).toEqual([]);
    expect(catalog.status).toBe("FULL");
    expect(catalog.blocker).toBeNull();
    expect(catalog.sourceReportedTotal).toBe(3);
    expect(catalog.sourceReportedTotalAtEnd).toBe(3);
    expect(catalog.accepted).toHaveLength(3);
    expect(catalog.excluded).toHaveLength(0);
    expect(catalog.newProducts).toBe(0);
    expect(catalog.families).toBe(1);
    expect(catalog.paginationExhausted).toBe(true);
    expect(new Set(catalog.accepted.map((product) => product.productUrl)).size).toBe(3);
    expect(decideAquazzuraPublish({ previousAccepted: null, status: catalog.status, acceptedFootwear: catalog.accepted.length })).toEqual({
      publish: true,
      retainPrevious: false,
      blocker: null,
    });
  });

  it("fails closed on a repeated page, a changed total, a block, a missing gallery, and a collective NEW flag", async () => {
    const repeated = await collectAquazzuraWomensShoes(transport({
      1: { items: [shoe(1), shoe(2)], total: 4 },
      2: { items: [shoe(1), shoe(2)], total: 4 },
    }), { pageSize: 2 });
    expect(repeated.status).not.toBe("FULL");
    expect(repeated.errors.some((error) => error.startsWith("AQUAZZURA_REPEATED_PAGE"))).toBe(true);
    expect(decideAquazzuraPublish({ previousAccepted: 4, status: repeated.status, acceptedFootwear: repeated.accepted.length }).retainPrevious).toBe(true);

    const changed = await collectAquazzuraWomensShoes(transport({
      1: { items: [shoe(1)], total: 1 },
    }, { endTotal: 2 }), { pageSize: 2 });
    expect(changed.status).toBe("PARTIAL");
    expect(changed.blocker).toBe("SOURCE_TOTAL_CHANGED");

    const blocked = await collectAquazzuraWomensShoes(transport({}, { blockStatus: 403 }), { pageSize: 2 });
    expect(blocked.status).toBe("BLOCKED");
    expect(blocked.blocker).toBe("OFFICIAL_STOREFRONT_BLOCKED");
    expect(blocked.accepted).toHaveLength(0);

    const missingGallery = await collectAquazzuraWomensShoes(transport({
      1: { items: [shoe(1, { media_gallery_entries: [{ disabled: false, media_type: "image", file: "/S/G/OTHER_01.jpg", position: 1 }] })], total: 1 },
    }), { pageSize: 2 });
    expect(missingGallery.status).not.toBe("FULL");
    expect(missingGallery.excluded.map((item) => item.reason)).toContain("missing-gallery");

    const collectiveNew = await collectAquazzuraWomensShoes(transport({
      1: { items: [shoe(1, { aqa_is_new_arrival: "1" }), shoe(2, { aqa_is_new_arrival: 1 })], total: 2 },
    }), { pageSize: 2 });
    expect(collectiveNew.newProducts).toBe(2);
    expect(collectiveNew.blocker).toBe("BASELINE_COLLECTIVELY_NEW");

    const oneNew = await collectAquazzuraWomensShoes(transport({
      1: { items: [shoe(1, { aqa_is_new_arrival: "1" }), shoe(2)], total: 2 },
    }), { pageSize: 2 });
    expect(oneNew.status).toBe("FULL");
    expect(oneNew.newProducts).toBe(1);
  });

  it("delivers a baseline family without treating new-arrivals membership as NEW", async () => {
    const catalog = await collectAquazzuraWomensShoes(transport({
      1: {
        items: [
          shoe(1, { name: "Sugar Pump 105" }),
          shoe(2, { name: "Sugar Pump 105" }),
        ],
        total: 2,
      },
    }), { pageSize: 2 });
    expect(catalog.status).toBe("FULL");
    expect(catalog.listedInNewArrivalsShoes).toBe(2);
    expect(catalog.newProducts).toBe(0);
    const families = aquazzuraModelFamilies(catalog);
    expect(families.map((family) => family.modelFamilyId)).toEqual(["aquazzura--sgrhigp0"]);
    expect(families[0]?.variantCount).toBe(2);
    expect(families[0]?.sourceSightings?.[0]?.newness?.status).toBe("NOT_VERIFIED");
    for (const variant of families[0]?.variants ?? []) {
      expect(variant.images.every((image) => image.includes(`${variant.sku}_`))).toBe(true);
    }
    const products = aquazzuraPilotProducts(catalog);
    expect(products.every((product) => product.hasNewBadge === false && product.isNewArrivalsCollection === false)).toBe(true);
  });

  it("refuses a listing response that leaves the official EU shoes endpoint", async () => {
    const catalog = await collectAquazzuraWomensShoes(transport({
      1: { items: [shoe(1)], total: 1 },
    }, { redirectTo: "https://www.farfetch.com/aquazzura" }), { pageSize: 2 });
    expect(catalog.status).not.toBe("FULL");
    expect(catalog.accepted).toHaveLength(0);
    expect(aquazzuraListingUrl(1)).toBe(
      "https://www.aquazzura.com/magento/eu_en/filters?category_id=3&asc=popular&pageSize=48&page=1",
    );
  });
});
