import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { marketplaceRetryPause, recordSourceRetry } from "../../collector/sourceRetry";
import { mergeMarketplaceAttempts } from "../marketplaceAttempts";

const start = Date.parse("2026-12-25T13:53:16.973Z");
const at = new Date(start).toISOString();
const retryAt = new Date(start + 7 * 86400_000).toISOString();
const denied = { at, outcome: "access" as const, retryAt };
let dir: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "capone-retry-")); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

describe("persistent marketplace retry windows", () => {
  it("shares an isolated denial with a fresh runner without dating it as a new check", async () => {
    const gate = { sourceId: "farfetch", accepted: false, coverageStatus: "FAILED" as const,
      retryWindow: { probedThisRun: true, checkedAt: at, retryAt }, collectorErrors: ["HTTP 403"] };
    const attempts = mergeMarketplaceAttempts({}, { gates: [gate], finishedAt: retryAt }, false);
    expect(attempts.farfetch).toEqual(denied);
    const now = start + 2000;
    const pause = await marketplaceRetryPause(dir, "farfetch", attempts.farfetch, now);
    expect(pause).toMatchObject({ checkedAt: at, retryAt });
    const paused = { ...gate, retryWindow: { ...gate.retryWindow, probedThisRun: false } };
    expect(mergeMarketplaceAttempts(attempts, { gates: [paused], finishedAt: retryAt }, true)).toEqual(attempts);
    expect(await marketplaceRetryPause(dir, "farfetch", denied, Date.parse(retryAt))).toBeNull();
  });
  it("honors the later active restriction and a newer successful publication", async () => {
    const cached = await recordSourceRetry(dir, "farfetch", ["HTTP 403"], start + 1000);
    expect(await marketplaceRetryPause(dir, "farfetch", denied, start + 2000)).toEqual(cached);
    const updated = { at: new Date(start + 1500).toISOString(), outcome: "updated" as const };
    expect(await marketplaceRetryPause(dir, "farfetch", updated, start + 2000)).toBeNull();
    const earlier = await recordSourceRetry(dir, "farfetch", ["HTTP 429"], start - 1000);
    expect(earlier.retryAt).not.toBe(retryAt);
    expect(await marketplaceRetryPause(dir, "farfetch", denied, start + 2000)).toMatchObject({ retryAt });
  });
  it("does not extend short throttles, infer an interval, or accept an invalid duration", async () => {
    const short = { ...denied, retryAt: new Date(start + 3600_000).toISOString() };
    expect(await marketplaceRetryPause(dir, "farfetch", short, start + 3600_000)).toBeNull();
    for (const end of [undefined, "bad", at, new Date(start + 8 * 86400_000).toISOString()]) {
      expect(await marketplaceRetryPause(dir, "farfetch", { ...denied, retryAt: end }, start)).toBeNull();
    }
    expect(await marketplaceRetryPause(dir, "farfetch", denied, start - 1000)).toBeNull();
  });
});
