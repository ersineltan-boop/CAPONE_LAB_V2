import { describe, expect, it } from "vitest";

import { priorityRefreshBlocker, prioritySnapshotBlocker } from "../prioritySourceGate";

describe("partial priority brand refresh", () => {
  const good = { previousCount: 100, currentCount: 105, freshCount: 85, errors: [], completed: true };

  it("accepts fresh, completed snapshots while retaining earlier products", () => {
    expect(priorityRefreshBlocker(good)).toBeNull();
  });

  it("rejects a blocked source or a large fresh-count drop", () => {
    expect(priorityRefreshBlocker({ ...good, errors: ["HTTP 403"] })).toContain("error");
    expect(priorityRefreshBlocker({ ...good, freshCount: 79 })).toContain("80%");
    expect(priorityRefreshBlocker({ ...good, completed: false })).toContain("did not finish");
    expect(priorityRefreshBlocker({ ...good, currentCount: 99 })).toContain("removed");
  });
});

it("rejects an earlier preserved snapshot, missing times and future dates", () => {
  const at = "2026-12-16T11:00:00.000Z", t = Date.parse(at);
  expect(prioritySnapshotBlocker({ collectedAt: at }, t, t + 3)).toBeNull();
  expect(prioritySnapshotBlocker({ generatedAt: at }, t, t)).toBeNull();
  expect(prioritySnapshotBlocker({ collectedAt: at }, t + 1, t + 3)).toBeTruthy();
  expect(prioritySnapshotBlocker({ generatedAt: at }, t - 2, t - 1)).toBeTruthy();
  expect(prioritySnapshotBlocker({}, t, t)).toBeTruthy();
});
