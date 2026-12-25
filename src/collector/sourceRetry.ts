import type { MarketplaceRefreshAttempt } from "../catalog/types";
import {mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
interface Pause {reason: string; checkedAt: string; retryAt: string;}
const allowed = new Set(['farfetch', 'free-people', 'level-shoes', '24s', 'the-webster', 'net-a-porter', 'moda-operandi']);

export function supportsSourceRetry(sourceId: string): boolean {
  return allowed.has(sourceId);
}
const pathFor = (directory: string, sourceId: string) => {
  if (!supportsSourceRetry(sourceId)) throw new Error('Unsupported retry source'); return join(directory, `${sourceId}-retry.json`);
};
export async function sourceRetryPause(directory: string, sourceId: string, now = Date.now(), lastPublishedAt?: string): Promise<Pause | null> {
  try {
    const state = JSON.parse(await readFile(pathFor(directory, sourceId), 'utf8')) as Pause;
    const retry = Date.parse(state.retryAt), checked = Date.parse(state.checkedAt);
    const published = Date.parse(lastPublishedAt ?? '');
    // A verified delivery after the denial proves this cached pause is stale.
    // A later denial still wins over an earlier successful publication.
    if (Number.isFinite(published) && Number.isFinite(checked) && published > checked && published <= now) return null;
    return typeof state.reason === 'string' && Number.isFinite(retry) && Number.isFinite(checked) &&
      checked <= now && retry - checked <= 7 * 86400_000 && retry > now ? state : null;
  } catch (error) {if ((error as NodeJS.ErrnoException).code === 'ENOENT' || error instanceof SyntaxError) return null; throw error;}
}
/** The runner cache may be missing or older than a separate verified check.
 * Use the explicit interval only. An access status alone cannot distinguish
 * temporary throttling, a denial and pending feed authorization. */
export async function marketplaceRetryPause(
  directory: string, sourceId: string, previous?: MarketplaceRefreshAttempt, now = Date.now(),
): Promise<Pause | null> {
  const cached = await sourceRetryPause(directory, sourceId, now,
    previous?.outcome === "updated" ? previous.at : undefined);
  if (previous?.outcome !== "access" || !previous.retryAt) return cached;
  const checked = Date.parse(previous.at), retry = Date.parse(previous.retryAt);
  if (!(checked <= now && retry > now && retry - checked <= 7 * 86400_000)) return cached;
  if (cached && Date.parse(cached.retryAt) >= retry) return cached;
  return { checkedAt: previous.at, retryAt: previous.retryAt, reason: "Recorded access restriction" };
}

export async function recordSourceRetry(directory: string, sourceId: string, errors: readonly string[], now = Date.now()) {
  const reason = errors.find(error => /HTTP\s*(?:401|403)\b|access blocked|requires access|human verification|anti-bot\/challenge page|verify (?:that )?you are human/i.test(error)) ?? errors.find(error => /HTTP\s*429\b/.test(error)) ?? null;
  // Denied access and human-verification pages require access work; 429 is temporary throttling. Do not classify
  // schema/pagination failures or ordinary timeouts as permanent access blocks.
  const delay = reason ? (/HTTP\s*429\b/.test(reason) ? 3600_000 : 7 * 86400_000) : 0;
  const state: Pause = {reason: reason ?? '', checkedAt:new Date(now).toISOString(), retryAt:new Date(now + delay).toISOString()};
  await mkdir(directory,{recursive:true}); const path=pathFor(directory,sourceId);
  await writeFile(path+'.tmp',JSON.stringify(state)); await rename(path+'.tmp',path);
  return state;
}
