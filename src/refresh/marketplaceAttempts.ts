import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MARKETPLACE_REFRESH_STATUS_PATH, type MarketplaceRefreshAttempt } from "../catalog/types";
import { AUTOMATED_MARKETPLACE_IDS, type MarketplaceGateReport } from "../marketplaces/automation";

type Attempts = Record<string, MarketplaceRefreshAttempt>;
type Gate = Pick<MarketplaceGateReport, "sourceId" | "accepted" | "retryWindow" | "collectorErrors" | "coverageStatus">;
type Report = { gates: Gate[]; finishedAt: string } | {
  source: "browns";
  collectedAt: string;
  outcome: MarketplaceRefreshAttempt["outcome"];
  published: boolean;
};

export function mergeMarketplaceAttempts(previous: Attempts, report: Report, succeeded: boolean): Attempts {
  const next = { ...previous };
  const record = (id: string, at: string, outcome: MarketplaceRefreshAttempt["outcome"]) => {
    if (!Number.isFinite(Date.parse(at))) return;
    // A cooldown check may refer to an earlier incident, including one
    // predating a later independently verified category delivery.
    if (Date.parse(previous[id]?.at ?? "") >= Date.parse(at)) return;
    next[id] = { at, outcome };
  };
  if (!("gates" in report)) {
    if (report.source !== "browns") return next;
    const outcome = report.published ? (succeeded ? "updated" : "error")
      : (report.outcome === "access" || report.outcome === "verification" ? report.outcome : "error");
    record("browns", report.collectedAt, outcome);
    return next;
  }
  for (const id of AUTOMATED_MARKETPLACE_IDS) {
    const gates = report.gates.filter(gate => gate.sourceId === id);
    if (!gates.length) continue;
    const accepted = gates.filter(gate => gate.accepted);
    const attempts = accepted.length ? accepted : gates;
    const times = attempts.map(gate => {
      const stamp = gate.retryWindow?.checkedAt;
      if (typeof stamp === "string" && Number.isFinite(Date.parse(stamp))) return stamp;
      return gate.retryWindow?.probedThisRun === false ? "" : report.finishedAt;
    }).filter(at => Number.isFinite(Date.parse(at))).sort((a, b) => Date.parse(b) - Date.parse(a));
    if (!times.length) continue;
    const blocked = gates.some(gate => gate.retryWindow?.probedThisRun === false ||
      gate.collectorErrors?.some(error => /HTTP\s*(401|403|429)\b|access blocked|requires access|human verification|anti-bot\/challenge|verify (?:that )?you are human/i.test(error)));
    const outcome = accepted.length ? (succeeded ? "updated" : "error")
      : blocked ? "access" : gates.every(gate => gate.coverageStatus === "FAILED") ? "error" : "verification";
    const checkedAt = times[0]!;
    record(id, checkedAt, outcome);
    if (outcome === "access" && next[id] !== previous[id]) {
      const end = attempts
        .filter(gate => gate.retryWindow?.checkedAt === checkedAt)
        .map(gate => gate.retryWindow?.retryAt)
        .filter((value): value is string => typeof value === "string" &&
          Date.parse(value) > Date.parse(checkedAt) && Date.parse(value) - Date.parse(checkedAt) <= 7 * 86400_000)
        .sort((a, b) => Date.parse(b) - Date.parse(a))[0];
      if (end) next[id]!.retryAt = end;
    }
  }
  return next;
}

export async function recordMarketplaceAttempts(root: string, report: Report, succeeded: boolean) {
  const path = join(root, MARKETPLACE_REFRESH_STATUS_PATH);
  const previous: Attempts = await readFile(path, "utf8").then(body => JSON.parse(body)).catch(error => {
    if (error.code === "ENOENT") return {};
    throw error;
  });
  const next = mergeMarketplaceAttempts(previous, report, succeeded);
  await writeFile(path, JSON.stringify(next, null, 2) + "\n");
}
