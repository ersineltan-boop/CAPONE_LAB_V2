import { describe, expect, it } from "vitest";

import {
  buildNewnessFromProductHints,
  isNewArrivalsCollectionPath,
  mergeSourceNewness,
} from "../detectNewness";
import { createNotVerifiedNewness, isVerifiedNew } from "../newness";
import { queryDiscoveredNewArrivals } from "../discoveredQuery";
import { queryVerifiedNewArrivals } from "../verifiedQuery";
import type { ModelFamily } from "../../modelFamily/types";
import audit from "../../../data/registry/source-newness-correction-audit.json";
import { applySourceEvidenceCorrections, hasSourceBadgeEvidence } from "../sourceEvidenceCorrections";

function baseFamily(overrides: Partial<ModelFamily> = {}): ModelFamily {
  return {
    modelFamilyId: "test--model",
    brand: "TEST",
    canonicalName: "Test Pump",
    category: "PUMP",
    primaryCategory: "PUMP",
    representativeProductId: "https://example.com/p",
    representativeImage: null,
    representativeImages: [],
    variantCount: 1,
    variants: [],
    allImages: [],
    sourceProductIds: ["https://example.com/p"],
    groupingConfidence: "HIGH",
    groupingReason: "test",
    modelFamilyFirstSeenAt: "2026-08-19T00:00:00.000Z",
    sourceSightings: [
      {
        sourceId: "test",
        sourceLabel: "TEST",
        firstSeenAt: "2026-08-19T00:00:00.000Z",
        lastSeenAt: "2026-08-19T00:00:00.000Z",
        newness: createNotVerifiedNewness(),
      },
    ],
    ...overrides,
  };
}

describe("true new arrivals", () => {
  it("corrects audited historical badges without changing model data or suppressing fresh source evidence", () => {
    const correction = audit.changedFamilies[0]!;
    const family = baseFamily({ modelFamilyId: correction.modelFamilyId });
    const sighting = family.sourceSightings![0]!;
    sighting.sourceId = correction.sourceId;
    sighting.newness = { ...createNotVerifiedNewness(), status: "VERIFIED_NEW", evidenceType: "NEW_BADGE", effectiveNewAt: "2026-09-01T00:00:00.000Z", lastVerifiedAt: "2026-09-01T00:00:00.000Z" };
    const corrected = applySourceEvidenceCorrections(family);
    expect(isVerifiedNew(corrected.sourceSightings![0]!.newness)).toBe(false);
    expect(corrected.variants).toBe(family.variants);
    expect(corrected.allImages).toBe(family.allImages);
    expect(isVerifiedNew(sighting.newness)).toBe(true);
    sighting.newness.lastVerifiedAt = new Date(Date.parse(audit.verifiedAt) + 86400000).toISOString();
    expect(applySourceEvidenceCorrections(family)).toBe(family);
    const revoked = audit.sourceChecks.find((check) => !check.confirmedTag)!;
    expect(hasSourceBadgeEvidence({ productUrl: revoked.url, hasNewBadge: true })).toBe(false);
    expect(hasSourceBadgeEvidence({ productUrl: revoked.url, hasNewBadge: true, sourceProductTags: ["NEW IN"] })).toBe(true);
  });
  it("rejects historical catalog-diff and date-only NEW for every source scope", () => {
    for (const evidenceType of ["CATALOG_DIFF", "EXPLICIT_DATE"] as const) {
      const newness = { ...createNotVerifiedNewness(), status: "VERIFIED_NEW" as const, evidenceType, effectiveNewAt: "2026-08-19T00:00:00.000Z" };
      expect(isVerifiedNew(newness)).toBe(false);
      const family = baseFamily();
      family.sourceSightings![0]!.newness = newness;
      for (const scope of [{ type: "ALL" }, { type: "BRAND", brand: "TEST" }, { type: "SOURCE", sourceId: "test" }] as const) {
        expect(queryVerifiedNewArrivals([family], { scope, period: "90D", referenceDate: "2026-08-20T00:00:00.000Z" })).toHaveLength(0);
      }
      expect(isVerifiedNew(mergeSourceNewness(newness, createNotVerifiedNewness(), "2026-08-20T00:00:00.000Z"))).toBe(false);
      expect(isVerifiedNew(mergeSourceNewness(undefined, newness, "2026-08-20T00:00:00.000Z"))).toBe(false);
    }
  });
  it("CAPONE firstSeen alone does not create VERIFIED_NEW", () => {
    const family = baseFamily();
    expect(queryVerifiedNewArrivals([family], { scope: { type: "ALL" }, period: "90D" })).toHaveLength(0);
  });

  it("NEW_ARRIVALS_COLLECTION evidence creates VERIFIED_NEW", () => {
    const newness = buildNewnessFromProductHints(
      {
        collectionPath: "/collections/new-arrivals",
        isNewArrivalsCollection: true,
        productUrl: "https://example.com/p",
      },
      "2026-08-21T00:00:00.000Z",
    );
    expect(isVerifiedNew(newness)).toBe(true);
    expect(newness.evidenceType).toBe("NEW_ARRIVALS_COLLECTION");
  });

  it("NEW badge evidence creates VERIFIED_NEW", () => {
    const newness = buildNewnessFromProductHints(
      { hasNewBadge: true, productUrl: "https://example.com/p" },
      "2026-08-21T00:00:00.000Z",
    );
    expect(isVerifiedNew(newness)).toBe(true);
    expect(newness.evidenceType).toBe("NEW_BADGE");
  });

  it("explicit release date works with NEW badge context", () => {
    const newness = buildNewnessFromProductHints(
      {
        hasNewBadge: true,
        publishedAt: "2026-08-01T00:00:00.000Z",
        productUrl: "https://example.com/p",
      },
      "2026-08-21T00:00:00.000Z",
    );
    expect(newness.evidenceType).toBe("NEW_BADGE");
    expect(newness.effectiveNewAt).toBe("2026-08-01T00:00:00.000Z");
  });

  it("discovered query uses modelFamilyFirstSeenAt", () => {
    const results = queryDiscoveredNewArrivals(
      [baseFamily()],
      { scope: { type: "ALL" }, period: "90D", referenceDate: "2026-08-20T00:00:00.000Z" },
    );
    expect(results).toHaveLength(1);
  });

  it("shows a newly observed marketplace source without claiming source-verified newness", () => {
    const sourceSighting = {
      sourceId: "farfetch",
      sourceLabel: "Farfetch",
      firstSeenAt: "2026-12-16T00:00:00.000Z",
      lastSeenAt: "2026-12-17T00:00:00.000Z",
      newness: createNotVerifiedNewness(),
    };
    const newToSource = baseFamily({
      modelFamilyId: "new-to-farfetch",
      sourceSightings: [sourceSighting],
    });
    const alreadyKnown = baseFamily({
      modelFamilyId: "already-known",
      sourceSightings: [{ ...sourceSighting, firstSeenAt: "2026-10-01T00:00:00.000Z" }],
    });
    const query = {
      scope: { type: "SOURCE" as const, sourceId: "farfetch" },
      period: "7D" as const,
      referenceDate: "2026-12-17T10:00:00.000Z",
    };

    expect(queryDiscoveredNewArrivals([alreadyKnown, newToSource], query).map((item) => item.modelFamilyId))
      .toEqual(["new-to-farfetch"]);
    expect(queryVerifiedNewArrivals([alreadyKnown, newToSource], query)).toHaveLength(0);
  });

  it("preserves FORMERLY_NEW when evidence disappears", () => {
    const verified = buildNewnessFromProductHints(
      { hasNewBadge: true, productUrl: "https://example.com/p" },
      "2026-08-01T00:00:00.000Z",
    );
    const merged = mergeSourceNewness(verified, createNotVerifiedNewness(), "2026-08-21T00:00:00.000Z");
    expect(merged.status).toBe("FORMERLY_NEW");
    expect(merged.firstVerifiedAt).toBe(verified.firstVerifiedAt);
  });

  it("global verified new dedupes same model family", () => {
    const family = baseFamily({
      sourceSightings: [
        {
          sourceId: "brand-a",
          sourceLabel: "Brand A",
          firstSeenAt: "2026-08-01T00:00:00.000Z",
          lastSeenAt: "2026-08-21T00:00:00.000Z",
          newness: buildNewnessFromProductHints(
            { hasNewBadge: true, productUrl: "https://a.com/p" },
            "2026-08-01T00:00:00.000Z",
          ),
        },
        {
          sourceId: "brand-b",
          sourceLabel: "Brand B",
          firstSeenAt: "2026-08-20T00:00:00.000Z",
          lastSeenAt: "2026-08-21T00:00:00.000Z",
          newness: buildNewnessFromProductHints(
            { hasNewBadge: true, productUrl: "https://b.com/p" },
            "2026-08-20T00:00:00.000Z",
          ),
        },
      ],
    });
    expect(
      queryVerifiedNewArrivals([family], {
        scope: { type: "ALL" },
        period: "90D",
        referenceDate: "2026-08-21T00:00:00.000Z",
      }),
    ).toHaveLength(1);
  });

  it("source-specific verified dates may differ", () => {
    const family = baseFamily({
      sourceSightings: [
        {
          sourceId: "ugg",
          sourceLabel: "UGG",
          firstSeenAt: "2026-08-01T00:00:00.000Z",
          lastSeenAt: "2026-08-21T00:00:00.000Z",
          newness: buildNewnessFromProductHints(
            { hasNewBadge: true, productUrl: "https://ugg.com/p" },
            "2026-08-01T00:00:00.000Z",
          ),
        },
        {
          sourceId: "mytheresa",
          sourceLabel: "Mytheresa",
          firstSeenAt: "2026-08-20T00:00:00.000Z",
          lastSeenAt: "2026-08-21T00:00:00.000Z",
          newness: buildNewnessFromProductHints(
            { hasNewBadge: true, productUrl: "https://mytheresa.com/p" },
            "2026-08-20T00:00:00.000Z",
          ),
        },
      ],
    });
    const ugg = queryVerifiedNewArrivals([family], {
      scope: { type: "SOURCE", sourceId: "ugg" },
      period: "90D",
      referenceDate: "2026-08-21T00:00:00.000Z",
    })[0];
    const mytheresa = queryVerifiedNewArrivals([family], {
      scope: { type: "SOURCE", sourceId: "mytheresa" },
      period: "90D",
      referenceDate: "2026-08-21T00:00:00.000Z",
    })[0];
    expect(Date.parse(ugg.effectiveNewAt)).toBeLessThan(Date.parse(mytheresa.effectiveNewAt));
  });

  it("clears false EXPLICIT_DATE backfill on merge", () => {
    const prior = {
      status: "VERIFIED_NEW" as const,
      evidenceType: "EXPLICIT_DATE" as const,
      firstVerifiedAt: "2026-08-19T00:00:00.000Z",
      lastVerifiedAt: "2026-08-19T00:00:00.000Z",
      effectiveNewAt: "2026-06-09T00:00:00.000Z",
    };
    const merged = mergeSourceNewness(prior, createNotVerifiedNewness(), "2026-08-21T00:00:00.000Z");
    expect(merged.status).toBe("NOT_VERIFIED");
  });

  it("detects new-arrivals collection paths", () => {
    expect(isNewArrivalsCollectionPath("/collections/new-arrivals")).toBe(true);
    expect(isNewArrivalsCollectionPath("/collections/all-shoes")).toBe(false);
    expect(isNewArrivalsCollectionPath("/women/shoes/new.html")).toBe(true);
    expect(isNewArrivalsCollectionPath("/women/shoes.html")).toBe(false);
  });
});
