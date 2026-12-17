import { describe, expect, it } from "vitest";
import { mergeMarketplaceAttempts } from "../marketplaceAttempts";

const at = "2026-12-16T12:00:00Z", finishedAt = "2026-12-16T12:10:00Z";
const browns = { source: "browns" as const, published: true, outcome: "updated" as const, collectedAt: at };
const gate = {
  sourceId: "farfetch", accepted: false, coverageStatus: "FAILED" as const,
  retryWindow: { probedThisRun: false, checkedAt: at },
};
const prior = { browns: { at, outcome: "updated" as const } };

describe("marketplace attempt history", () => {
  it("does not erase the dedicated Browns delivery or date paused sources as newly checked", () => {
    const attempts = mergeMarketplaceAttempts(prior, { gates: [gate], finishedAt }, true);
    expect(attempts).toEqual({ ...prior, farfetch: { at, outcome: "access" } });
    expect(mergeMarketplaceAttempts(attempts, browns, true)).toEqual(attempts);
  });
  it("never replaces a newer verified delivery with an old pause or invents a check time", () => {
    const existing = { farfetch: { at: finishedAt, outcome: "updated" as const } };
    expect(mergeMarketplaceAttempts(existing, { gates: [gate], finishedAt }, false)).toEqual(existing);
    const paused = { ...gate, retryWindow: { probedThisRun: false } };
    expect(mergeMarketplaceAttempts({}, { gates: [paused], finishedAt }, true)).toEqual({});
  });
  it("keeps Free People's real check date while Product Catalog access is pending", () => {
    const existing = { "free-people": { at, outcome: "access" as const } };
    const pending = {
      sourceId: "free-people", accepted: false, coverageStatus: "FAILED" as const,
      collectorErrors: ["AUTHORIZATION_PENDING"],
      retryWindow: { probedThisRun: false, reason: "AUTHORIZATION_PENDING" },
    };
    expect(mergeMarketplaceAttempts(existing, { gates: [pending], finishedAt }, true)).toEqual(existing);
  });
  it("keeps the timestamp of an accepted category before later access denial", () => {
    const accepted = { ...gate, accepted: true, coverageStatus: "PARTIAL" as const, retryWindow: { probedThisRun: true, checkedAt: at } };
    const blocked = { ...gate, retryWindow: { probedThisRun: true, checkedAt: finishedAt }, collectorErrors: ["HTTP 403"] };
    expect(mergeMarketplaceAttempts({}, { gates: [accepted, blocked], finishedAt }, true).farfetch).toEqual({ at, outcome: "updated" });
    expect(mergeMarketplaceAttempts({}, { gates: [accepted], finishedAt }, false).farfetch.outcome).toBe("error");
    expect(mergeMarketplaceAttempts({}, { gates: [blocked], finishedAt }, false).farfetch.outcome).toBe("access");
  });
  it("records failed validation and rolled back Browns attempts without claiming success", () => {
    expect(mergeMarketplaceAttempts({}, browns, false).browns).toEqual({ at, outcome: "error" });
    expect(mergeMarketplaceAttempts({}, { ...browns, published: false, outcome: "access" }, false).browns.outcome).toBe("access");
    expect(mergeMarketplaceAttempts({}, { gates: [{ ...gate, coverageStatus: "PARTIAL", retryWindow: undefined }], finishedAt }, false).farfetch)
      .toEqual({ at: finishedAt, outcome: "verification" });
  });
});
