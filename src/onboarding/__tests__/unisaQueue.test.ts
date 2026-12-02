import { describe, expect, it } from "vitest";

import { UNISA_ORIGIN } from "../../collector/unisa";
import { emptyQueueEntry, mergeQueueWithUniverseCandidates } from "../queue";
import { SCHEDULED_ONBOARDING_MAX_ATTEMPTS, selectQueueCandidates } from "../selection";
import type { BrandOnboardingQueueFile } from "../types";
import type { BrandUniverseEntry, BrandUniverseFile } from "../../registry/build/types";

function blocked(slug: string, priority: number, lastAttemptAt: string): BrandOnboardingQueueFile["entries"][number] {
  return {
    ...emptyQueueEntry(slug, slug, priority, `https://${slug}.example`),
    status: "PRIORITY_BLOCKED",
    lastAttemptAt,
  };
}

describe("UNISA onboarding queue", () => {
  it("selects the delivered en-GB adapter in the scheduled rotation", () => {
    const now = new Date("2026-12-02T09:30:00.000Z");
    const attempted = "2026-09-30T00:36:36.366Z";
    const queue: BrandOnboardingQueueFile = {
      version: 1,
      updatedAt: now.toISOString(),
      policy: { maxAttemptsPerRun: 25, maxActivationsPerRun: 1, retryDays: 7 },
      entries: [
        blocked("vagabond-shoemakers", 11, attempted),
        blocked("ferragamo", 47, attempted),
        blocked("intentionally-blank", 53, attempted),
        blocked("jorge-bischoff", 57, attempted),
        blocked("kate-spade", 58, attempted),
        {
          ...emptyQueueEntry("UNISA", "unisa", 109, UNISA_ORIGIN),
          status: "CUSTOM_ADAPTER_REQUIRED",
          blocker: "official source requires a dedicated collector",
        },
        {
          ...emptyQueueEntry("JACQUEMUS", "jacquemus", 110, "https://www.jacquemus.com"),
          status: "CUSTOM_ADAPTER_REQUIRED",
          lastAttemptAt: attempted,
        },
      ],
    };
    expect(selectQueueCandidates(queue, {
      now,
      limit: SCHEDULED_ONBOARDING_MAX_ATTEMPTS,
      scheduled: true,
    }).map((entry) => entry.slug)).toEqual([
      "vagabond-shoemakers",
      "ferragamo",
      "intentionally-blank",
      "jorge-bischoff",
      "unisa",
    ]);
    queue.entries.find((entry) => entry.slug === "unisa")!.sourceUrl = "https://example.com";
    expect(selectQueueCandidates(queue, { now, limit: 25 }).map((entry) => entry.slug)).not.toContain("unisa");
  });

  it("adds the inactive universe candidate before the scheduled queue can see it", () => {
    const now = new Date("2026-12-02T09:30:00.000Z");
    const universe = {
      version: 1,
      brands: [{
        id: "unisa",
        brand: "UNISA",
        officialUrl: UNISA_ORIGIN,
        country: "Spain",
        segment: "UNCLASSIFIED",
        influenceRole: "UNCLASSIFIED",
        trackingPriority: "P2",
        isActive: false,
        collectorType: "CUSTOM_ADAPTER",
        collectionStatus: "NEEDS_CUSTOM_ADAPTER",
        womenFootwearRelevant: true,
        sourceType: "BRAND",
        notes: "",
        footwearInfluence: 0,
        directionalInfluence: 0,
        commercialInfluence: 0,
        collectionPaths: ["/en-GB/women-shoes/"],
        productLimit: 1200,
        supportsMultipleImages: true,
        discoverySources: ["official-unisa-en-gb"],
        classificationStatus: "UNREVIEWED",
        radarEligible: false,
      } as BrandUniverseEntry],
    } as BrandUniverseFile;
    const merged = mergeQueueWithUniverseCandidates({
      version: 1,
      updatedAt: now.toISOString(),
      policy: { maxAttemptsPerRun: 25, maxActivationsPerRun: 1, retryDays: 7 },
      entries: [],
    }, universe.brands, now);
    expect(merged.entries.find((entry) => entry.slug === "unisa")).toMatchObject({
      status: "CUSTOM_ADAPTER_REQUIRED",
      sourceUrl: UNISA_ORIGIN,
    });
    expect(selectQueueCandidates(merged, { now, only: ["unisa"] }).map((entry) => entry.slug)).toEqual(["unisa"]);
  });
});
