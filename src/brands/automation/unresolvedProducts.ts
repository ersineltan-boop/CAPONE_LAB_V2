import type { ModelFamily } from "../../modelFamily/types";
import type { WaveCatalog } from "../wave50/types";

/** Record only current official product links. Family variants can also carry
 * old or marketplace URLs, which are not evidence for a blocked classification. */
export function unresolvedOfficialProducts(
  catalog: Pick<WaveCatalog, "officialUrl" | "productUrls">,
  families: readonly Pick<ModelFamily, "variants">[],
): string[] {
  const listed = new Set(catalog.productUrls);
  const result = new Set<string>();
  for (const family of families) {
    for (const { url } of family.variants) {
      if (!listed.has(url)) continue;
      try {
        const parsed = new URL(url);
        if (parsed.protocol === "https:" && parsed.origin === new URL(catalog.officialUrl).origin &&
            !parsed.username && !parsed.password && !parsed.search && !parsed.hash &&
            /\/products\/[^/]+\/?$/.test(parsed.pathname)) result.add(url);
      } catch { /* Invalid URLs must not interrupt last-good retention. */ }
    }
  }
  return [...result].sort();
}
