import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadBrandUpdateEvidence } from "../../../scripts/load-brand-update-evidence";

describe("published collector evidence", () => {
  it("uses per-brand verified deliveries only, preserving the last accepted date after failure", async () => {
    const root = await mkdtemp(join(tmpdir(), "capone-evidence-"));
    try {
      const dir = join(root, "data/multibrand");
      await mkdir(dir, { recursive: true });
      const verifiedAt = "2026-01-02T11:00:00.000Z";
      const checkedAt = "2026-01-04T11:00:00.000Z";
      const ids = ["one", "two", "three", "four", "five", "six"];
      expect((await loadBrandUpdateEvidence(root, ids)).size).toBe(0);
      await writeFile(join(dir, "collection-report.json"), JSON.stringify({
        runFinishedAt: checkedAt,
        sources: [
          { brandId: "one", verifiedAt, checkedAt, status: "failed" },
          { brandId: "two", checkedAt, status: "partial" },
          { brandId: "three", verifiedAt, checkedAt: "2026-01-01" },
          { brandId: "four", verifiedAt: "2026-02-30", checkedAt: "2026-03-05" },
          { brandId: "five", verifiedAt, checkedAt: "2999-03-05" },
          { brandId: "six", status: "success" },
          { brandId: "inactive", verifiedAt, checkedAt },
        ],
      }));
      const result = await loadBrandUpdateEvidence(root, ids);
      expect([...result.keys()]).toEqual(["one"]);
      expect(result.get("one")?.cloudVerifiedAt).toBe(verifiedAt);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});
