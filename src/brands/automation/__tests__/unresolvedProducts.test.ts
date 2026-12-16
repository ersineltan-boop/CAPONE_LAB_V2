import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeModelFamilies } from "../../../modelFamily/dataset";
import { publishOfficialBrandCatalog } from "../../officialShopify/publish";
import type { OfficialBrandEvidence } from "../../officialShopify/collect";
import type { WaveCatalog } from "../../wave50/types";
import { describe, expect, it } from "vitest";
import type { ModelFamilyVariant } from "../../../modelFamily/types";
import { unresolvedOfficialProducts } from "../unresolvedProducts";

describe("official taxonomy review evidence", () => {
  it.each([
    ["https://naguisa.com", "cleta-negro-wild"],
    ["https://www.mascaro.com", "zapatos-abotinados-greta-marrones-tejidos-53653_001"],
  ])("reports only exact current product links for %s", (officialUrl, handle) => {
    const target = officialUrl + "/products/" + handle;
    const productUrls = [target, target + "?size=41", officialUrl + "/collections/all", "bad-url",
      "https://other.example/products/" + handle];
    const variants = [...productUrls, target, officialUrl + "/products/archived"]
      .map(url => ({ url } as ModelFamilyVariant));
    expect(unresolvedOfficialProducts({ officialUrl, productUrls }, [{ variants }])).toEqual([target]);
    expect(unresolvedOfficialProducts({ officialUrl, productUrls }, [])).toEqual([]);
  });

  it("keeps the publication gate closed while reporting the unclassified official product", async () => {
    const root = await mkdtemp(join(tmpdir(), "capone-unresolved-"));
    try {
      const rootDir = join(root, "data/multibrand");
      await writeModelFamilies([], { rootDir });
      const productUrl = "https://example.test/products/style-123";
      const catalog = {
        slug: "example", brand: "EXAMPLE", officialUrl: "https://example.test", collectedAt: "2026-12-01T00:00:00Z",
        productUrls: [productUrl], coverage: { womenFootwearOnly: true, paginationExhausted: true, sourceTotal: 1,
          collected: 1, missing: 0, taxonomyPassed: true, galleryComplete: 1, coverage: 100, sampleOnly: false },
        families: [{ canonicalName: "Style 123", category: "OTHER_FOOTWEAR", modelFamilyId: "example-style",
          images: ["https://example.test/a.jpg"], variants: [{ title: "Style 123", productType: "", productUrl,
            images: ["https://example.test/a.jpg"] }] }],
      } as WaveCatalog;
      const outcome = await publishOfficialBrandCatalog({
        root, catalog,
        evidence: { status: "FULL", baselineNewArrivals: 0, refresh: true, storefrontProductCount: 1 } as OfficialBrandEvidence,
        http: { fetchText: async url => ({ ok: false, url, status: 404, text: "" }) },
      });
      expect(outcome).toMatchObject({ published: false, blocker: "TAXONOMY_BLOCKED:1", unresolvedProductUrls: [productUrl] });
      await expect(readFile(join(root, "data/brands/wave50/last-good/example.json"))).rejects.toMatchObject({ code: "ENOENT" });
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});
