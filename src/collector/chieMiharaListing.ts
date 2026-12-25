/** English footwear listing. Each row still requires its own product-page verification. */
export const CHIE_ORIGIN = "https://www.chiemihara.com";
export const CHIE_ROOT = CHIE_ORIGIN + "/en/footwear-57";
export type ChieListing = { id: string; combination: string; url: string; paired: boolean };

const PAGE_LIMIT = 30;
const UNPAIRED_LIMIT = 12;

function parsePage(html: string) {
  const markup = html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ");
  const text = markup.replace(/<[^>]*>|&nbsp;|&#160;/gi, " ");
  const ranges = [...text.matchAll(/\bShowing\s+([\d,]+)\s*[-–]\s*([\d,]+)\s+of\s+([\d,]+)\b/gi)]
    .map(m => m.slice(1).map(n => /^(?:[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)$/.test(n) ? Number(n.replaceAll(",", "")) : NaN));
  const [start, end, total] = ranges[0] ?? [];
  if (!Number.isSafeInteger(total) || !(start <= end && end <= total) ||
      ranges.some(([s, e, t]) => s !== start || e !== end || t !== total)) {
    throw new Error("Chie Mihara: missing, invalid or conflicting listing range");
  }

  const pages = new Set<number>();
  const titles = new Set<string>();
  const tiles = new Map<string, { id: string; combination: string; title: string }>();
  for (const [tag] of markup.matchAll(/<a\s(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)) {
    // Match an actual href, ignoring data-href and quoted strings inside other attributes.
    const href = [...tag.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)]
      .find(attr => attr[1].toLowerCase() === "href");
    if (!href) continue;
    let link: URL;
    try { link = new URL((href[2] ?? href[3]).replaceAll("&amp;", "&"), CHIE_ROOT); }
    catch { continue; }
    if (link.origin !== CHIE_ORIGIN || link.username || link.password) continue;
    const url = link.origin + link.pathname;
    if (url === CHIE_ROOT && /^\?page=[1-9]\d*$/.test(link.search)) {
      pages.add(Number(link.searchParams.get("page")));
    }
    // Some official category segments contain percent-encoded accented letters.
    if (!link.pathname.startsWith("/en/") || !link.pathname.endsWith(".html")) continue;
    const product = decodeURIComponent(link.pathname).match(/^\/en\/[\p{L}\d_-]+\/([1-9]\d*)-(?:([1-9]\d*)-)?[\p{L}\d_-]+\.html$/u);
    if (!product || link.search) continue;
    const [, id, combination] = product;
    if (!combination) titles.add(url);
    else tiles.set(url, { id, combination, title: url.replace(`/${id}-${combination}-`, `/${id}-`) });
  }

  // A second anchor can omit the default combination. Pair only identical directory, ID and slug.
  const items = [...tiles].map(([url, { id, combination, title }]) =>
    ({ url, id, combination, paired: titles.delete(title) }));
  if (titles.size || items.length !== end - start + 1) {
    throw new Error("Chie Mihara: unmatched title or incomplete listing page");
  }
  return { start, end, total, items, pages };
}

export async function listChieMihara(load: (url: string) => Promise<string>): Promise<{
  items: ChieListing[]; pages: number; total: number;
}> {
  const first = parsePage(await load(CHIE_ROOT));
  const { total } = first;
  const items = new Map<string, ChieListing>();
  let unpaired = 0;
  let page = first;
  let pages = 1;
  while (true) {
    if (page.total !== total || page.start !== items.size + 1) {
      throw new Error("Chie Mihara: non-contiguous range or changed total");
    }
    for (const item of page.items) {
      if (items.has(item.id)) throw new Error(`Chie Mihara: repeated listing ID ${item.id}`);
      if (!item.paired && ++unpaired > UNPAIRED_LIMIT) throw new Error("Chie Mihara: too many unpaired URLs");
      items.set(item.id, item);
    }
    if (page.end === total) {
      if ([...page.pages].some(n => n > pages)) throw new Error("Chie Mihara: unexpected next page");
      break;
    }
    if (pages >= PAGE_LIMIT || !page.pages.has(pages + 1)) throw new Error("Chie Mihara: missing next page or page limit");
    pages++;
    page = parsePage(await load(`${CHIE_ROOT}?page=${pages}`));
  }
  const final = parsePage(await load(CHIE_ROOT));
  if (final.total !== total || final.start !== 1 || JSON.stringify(final.items) !== JSON.stringify(first.items)) {
    throw new Error("Chie Mihara: first page changed during collection");
  }
  return { items: [...items.values()], pages, total };
}
