import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import type { BrandAutomationReport } from "../../brands/automation/run";
import type { OfficialBrandEvidence } from "../../brands/officialShopify/collect";
import { recordUnchangedShopifyCheck, readOfficialChecks, recordOfficialChecks, verifiedOfficialCheck } from "../officialChecks";

const first = "2025-11-01T00:00:00.000Z";
const later = "2025-11-02T00:00:00.000Z";
const row = {
  slug: "example", brand: "EXAMPLE", status: "FULL_PUBLISHED", blocker: null,
  origin: "LAST_GOOD", collected: 1, families: 1, deliveryFamilies: 1, unresolvedFamilies: 0,
  lastGoodChanged: true, lastGoodRetained: false, catalogDiffNewProducts: 0, baselineProtected: false,
} as const;
const url = "https://example.com/shoes";
const proof = {
  ...row, products: 1, matched: 1, unmatchedTitles: [], collectedAt: first,
  coverage: { sourceTotal: 1, collected: 1, missing: 0, coverage: 100, excluded: 0, paginationExhausted: true,
    galleryComplete: 1, taxonomyPassed: true, womenFootwearOnly: true, sampleOnly: false },
};
const unchanged = { ...row, status: "FULL_NO_CHANGE", lastGoodChanged: false, lastGoodRetained: true } as const;

describe("official brand checks", () => {
  it("requires current full proof and distinguishes a check from a changed catalog", () => {
    const prior = verifiedOfficialCheck(row, first, proof);
    expect(prior).toEqual({ checkedAt: first, verifiedAt: first });
    expect(verifiedOfficialCheck(unchanged, later, proof, prior)).toEqual({ checkedAt: later, verifiedAt: first });
    expect(verifiedOfficialCheck(unchanged, later, proof)?.verifiedAt).toBeUndefined();
    expect(verifiedOfficialCheck(row, later, proof)).toBeUndefined();
    expect(verifiedOfficialCheck(unchanged, first, proof, prior)).toBeUndefined();
    expect(verifiedOfficialCheck({ ...row, blocker: "blocked" }, first, proof)).toBeUndefined();
    expect(verifiedOfficialCheck({ ...row, unresolvedFamilies: 1 }, first, proof)).toBeUndefined();
    expect(verifiedOfficialCheck(row, first, { ...proof, coverage: { ...proof.coverage, sampleOnly: true } })).toBeUndefined();
  });

  it("requires matching official URLs in the delivery and keeps older checks on failures", async () => {
    const root = await mkdtemp(join(tmpdir(), "capone-checks-"));
    try {
      const dir = "data/multibrand/model-families";
      const wave = "data/brands/wave50/last-good";
      await mkdir(join(root, dir, "brands"), { recursive: true });
      await mkdir(join(root, wave), { recursive: true });
      const put = (file: string, data: unknown) => writeFile(join(root, file), JSON.stringify(data));
      await put(dir + "/manifest.json", { shards: [{ file: "brands/example.json", familyCount: 1 }] });
      await put(wave + "/example.json", { ...proof, productUrls: [url], families: [{ variants: [{ title: "Pumps", productUrl: url }] }] });
      const deliver = (at: string, productUrl: string) => put(dir + "/brands/example.json", [{
        brand: "EXAMPLE", variants: [{ url: productUrl }],
        sourceSightings: [{ sourceId: "example", sourceKind: "BRAND_OFFICIAL", lastSeenAt: at }],
      }]);
      const report = { version: 1, dryRun: false, candidates: 1, outcomes: [row], generatedAt: first } as BrandAutomationReport;
      await deliver(first, url + "/other");
      await recordOfficialChecks(root, report, ["example"], first);
      await deliver(first, url);
      await recordOfficialChecks(root, { ...report, dryRun: true }, ["example"], first);
      await recordOfficialChecks(root, report, ["example"], later);
      expect(await readOfficialChecks(root)).toEqual({});
      await recordOfficialChecks(root, report, ["example"], first);
      const next = { ...report, generatedAt: later, outcomes: [unchanged] };
      await recordOfficialChecks(root, next, ["example"], later);
      await deliver(later, url);
      await recordOfficialChecks(root, { ...next, outcomes: [{ ...row, status: "LAST_GOOD_BLOCKED" }] }, ["example"], later);
      expect((await readOfficialChecks(root)).example).toEqual({ checkedAt: first, verifiedAt: first });
      const shop = { slug: "example", brand: "EXAMPLE", collectedAt: later, refresh: true, status: "FULL",
        paginationExhausted: true, blocker: null, quarantined: 0, acceptedFootwear: 1, fetchedProducts: 1,
        storefrontProductCount: 1, modelFamilies: 1 } as OfficialBrandEvidence;
      await recordUnchangedShopifyCheck(root, { ...shop, status: "PARTIAL" });
      await recordUnchangedShopifyCheck(root, { ...shop, quarantined: 1 });
      await deliver(later, url + "/other");
      await recordUnchangedShopifyCheck(root, shop);
      expect((await readOfficialChecks(root)).example).toEqual({ checkedAt: first, verifiedAt: first });
      await deliver(later, url);
      await recordUnchangedShopifyCheck(root, shop);
      expect((await readOfficialChecks(root)).example).toEqual({ checkedAt: later, verifiedAt: first });
      await put(dir + "/official-checks.json", { example: { checkedAt: first, verifiedAt: first } });
      await recordOfficialChecks(root, next, ["example"], later);
      expect((await readOfficialChecks(root)).example).toEqual({ checkedAt: later, verifiedAt: first });
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});
