import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cycleModelIds } from "../cycleCatalogSnapshot";
import { retainArchivedModels } from "../retainArchivedModels";
import { transactionalRefreshLane } from "../transactionalLane";

const brand = "gianvito-rossi";
const dir = "data/multibrand/model-families";
const file = "brands/gianvito-rossi.json";
function family(code: string, date = "2026-12-20") {
  return {
    brand: "GIANVITO ROSSI", modelFamilyId: brand + "--" + code,
    variants: [{ url: "https://example.com/" + code, images: [code + ".jpg"], sourceSizes: [{ size: "37" }] }],
    sourceSightings: [{ sourceKind: "BRAND_OFFICIAL", sourceId: brand, lastSeenAt: date, newness: { status: "NOT_VERIFIED" } }],
  };
}
const rhea = family("g10222.45ric");
const existing = family("existing");
const updated = family("existing", "2026-12-23");
const added = family("added", "2026-12-23");

describe("refresh model archive", () => {
  let root: string;
  const path = (name: string) => join(root, dir, name);
  const readIds = () => cycleModelIds(root);
  async function publish(rows: ReturnType<typeof family>[]) {
    const body = JSON.stringify(rows);
    const shard = { file, familyCount: rows.length, bytes: Buffer.byteLength(body) };
    await writeFile(path(file), body);
    await writeFile(path("manifest.json"), JSON.stringify({ totalFamilies: rows.length, shards: [shard], shardCount: 1 }));
  }
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "capone-archive-"));
    await mkdir(path("brands"), { recursive: true });
    await publish([rhea, existing]);
  });
  afterEach(async () => { await rm(root, { recursive: true, force: true }); });

  it("retains the missing #51 identity exactly once, keeping the original evidence until it returns", async () => {
    const refresh = async (rows: ReturnType<typeof family>[], expected: string[]) => {
      const previousModels = await readIds();
      let retained: string[] | undefined;
      const ok = await transactionalRefreshLane(root, [dir], async snapshot => {
        await publish(rows);
        const result = await retainArchivedModels({ root, snapshot, brands: [brand], previousModels, readIds });
        retained = result.retainedModelIds;
        return true;
      });
      expect(ok).toBe(true);
      expect(retained).toEqual(expected);
    };
    for (let i = 0; i < 2; i++) {
      await refresh([updated, added], [rhea.modelFamilyId]);
      const body = await readFile(path(file));
      const rows = JSON.parse(body.toString("utf8"));
      expect(rows).toHaveLength(3);
      expect(rows).toEqual(expect.arrayContaining([rhea, updated, added]));
      const manifest = JSON.parse(await readFile(path("manifest.json"), "utf8"));
      expect(manifest).toMatchObject({ totalFamilies: 3, shards: [{ file, familyCount: 3, bytes: body.length }] });
    }
    const returning = family("g10222.45ric", "2026-12-27");
    await refresh([returning, updated, added], []);
    expect(JSON.parse(await readFile(path(file), "utf8"))).toEqual([returning, updated, added]);
  });

  it.each(["conflicting URL", "unrelated lane", "incomplete repair", "bad manifest"])(
    "isolates unsafe changes (%s) without losing the previous lane", async reason => {
      const previousModels = await readIds();
      const before = await readFile(path(file));
      const manifest = await readFile(path("manifest.json"));
      const ok = await transactionalRefreshLane(root, [dir], async snapshot => {
        const next = family("other");
        if (reason === "conflicting URL") next.variants[0]!.url = rhea.variants[0]!.url + "/";
        await publish([updated, next]);
        if (reason === "bad manifest") await writeFile(path(file), "[]");
        await retainArchivedModels({
          root, snapshot, brands: reason === "unrelated lane" ? [] : [brand], previousModels,
          readIds: reason === "incomplete repair" ? async () => [updated.modelFamilyId, next.modelFamilyId] : readIds,
        });
        return true;
      });
      expect(ok).toBe(false);
      expect(await readFile(path(file))).toEqual(before);
      expect(await readFile(path("manifest.json"))).toEqual(manifest);
    },
  );
});
