export function priorityRefreshBlocker(input: {
  previousCount: number;
  currentCount: number;
  freshCount: number;
  errors: readonly string[];
  completed: boolean;
}): string | null {
  if (!input.completed) return "Source pagination or sitemap traversal did not finish";
  if (input.errors.length > 0) return `Source reported ${input.errors.length} error(s)`;
  if (input.freshCount <= 0) return "No fresh products verified";
  if (input.freshCount < input.previousCount * 0.8) return "Fresh products fell below 80% of last-good";
  if (input.currentCount < input.previousCount) return "Last-good products were removed";
  return null;
}

// A collector can keep the last-good snapshot and write a smaller result to
// an attempt file. Successful process exit alone cannot certify the old file.
export function prioritySnapshotBlocker(snapshot: { generatedAt?: string; collectedAt?: string }, startedAt: number, now = Date.now()): string | null {
  const time = Date.parse(snapshot.generatedAt ?? snapshot.collectedAt ?? "");
  return Number.isFinite(time) && time >= startedAt && time <= now
    ? null : "No new snapshot from this source in the current run";
}
