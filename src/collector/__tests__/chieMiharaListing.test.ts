import { describe, expect, it, vi } from "vitest";
import { CHIE_ORIGIN, CHIE_ROOT, listChieMihara } from "../chieMiharaListing";

const anchor = (path: string) => `<a class="link" href='${path}'>shoe</a>`;
const path = "/en/see-full-collection/17740-214564-bri-dedua_off_white.html";
const tile = anchor(path);
const label = anchor(path.replace("-214564", ""));
const row = tile + label;
const next = anchor("?page=2");
const first = "Showing 1–1 of 2" + row + next;
const second = "Showing 2-2 of 2" + anchor("/en/chie-mihara-shoes/14549-195642-quesin-black-and-grape.html");

describe("Chie Mihara official footwear listing", () => {
  it("pairs only the exact title, keeps a single for detail checks, and rechecks the first page", async () => {
    const noise = `<script>${second}</script><!--${second}--><a data-href="${CHIE_ROOT}?page=3"></a>
      <a title=" href='/en/shoes/11-22-other.html' "></a>` + anchor("https://example.org" + path.replace("17740", "1"));
    const load = vi.fn(async (url: string) => url === CHIE_ROOT ? noise + first + tile : second);
    const result = await listChieMihara(load);
    expect(load.mock.calls.flat()).toEqual([CHIE_ROOT, CHIE_ROOT + "?page=2", CHIE_ROOT]);
    expect(result).toEqual({ pages: 2, total: 2, items: [
      { id: "17740", combination: "214564", url: CHIE_ORIGIN + path, paired: true },
      { id: "14549", combination: "195642", url: CHIE_ORIGIN + "/en/chie-mihara-shoes/14549-195642-quesin-black-and-grape.html", paired: false },
    ] });
  });

  it("preserves encoded category names but rejects path separators inside a segment", async () => {
    const spanish = "chie-mihara-tienda-oficial-colecci%C3%B3n-primavera-verano-26";
    const page = "Showing 1-1 of 1" + row.replaceAll("see-full-collection", spanish);
    const { items } = await listChieMihara(async () => page);
    expect(items[0].url).toContain("/en/" + spanish + "/");
    expect(items[0].paired).toBe(true);
    await expect(listChieMihara(async () => page.replaceAll("%C3%B3", "%2F"))).rejects.toThrow(/incomplete/);
  });

  it("exhausts a 20-page fixture with 40 rows per page and 12 on the last page", async () => {
    const result = await listChieMihara(async url => {
      const page = Number(new URL(url).searchParams.get("page") ?? 1);
      const start = (page - 1) * 40 + 1;
      const end = Math.min(page * 40, 772);
      let html = `Showing&nbsp;${start} - ${end} of 772 item(s)`;
      for (let i = start; i <= end; i++) {
        html += row.replaceAll("17740", String(i)).replace("214564", String(i + 1000));
      }
      return html + (end < 772 ? anchor(`${CHIE_ROOT}?page=${page + 1}`) : "");
    });
    expect(result.pages).toBe(20);
    expect(result.items).toHaveLength(772);
    expect(result.items.at(-1)?.id).toBe("772");
  });

  it.each([
    [row, /range/],
    ["Showing 0-0 of 0", /range/],
    [first + " Showing 1-1 of 3", /range/],
    ["Showing 1-1 of 1" + label, /unmatched/],
    ["Showing 1-1 of 1" + tile + label.replace("white", "blue"), /unmatched/],
    ["Showing 1-2 of 2" + row + tile.replace("214564", "214565"), /repeated/],
    ["Showing 1-2 of 2" + row + tile, /incomplete/],
    ["Showing 1-1 of 1" + row + next, /unexpected/],
    [first.replace("?page=2", "?page=3"), /missing next/],
    [first.replace("?page=2", "?page=2&amp;filter=1"), /missing next/],
    [first.replace("?page=2", "https://other.example/en/footwear-57?page=2"), /missing next/],
    [first.replace("href='?page=2'", "data-href='?page=2'"), /missing next/],
  ] as const)("rejects inconsistent listing #%#", async (markup, error) => {
    const load = vi.fn(async () => markup);
    await expect(listChieMihara(load)).rejects.toThrow(error);
    expect(load).toHaveBeenCalledOnce();
  });

  it.each([
    ["Showing 2-2 of 2" + row, /repeated/],
    [second.replace("2-2", "1-1"), /range/],
    [second.replace("of 2", "of 3"), /changed total/],
  ] as const)("rejects conflicting pages #%#", async (markup, error) => {
    await expect(listChieMihara(async url => url === CHIE_ROOT ? first : markup)).rejects.toThrow(error);
  });

  it("rejects a changed combination on the final recheck", async () => {
    const load = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second)
      .mockResolvedValueOnce(first.replace("214564", "214566"));
    await expect(listChieMihara(load)).rejects.toThrow(/first page changed/);
  });

  it("propagates a transport stop without another request", async () => {
    const load = vi.fn().mockResolvedValueOnce(first).mockRejectedValueOnce(new Error("STOP_HTTP_403"));
    await expect(listChieMihara(load)).rejects.toThrow("STOP_HTTP_403");
    expect(load).toHaveBeenCalledTimes(2);
  });
});
