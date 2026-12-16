import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BrandDirectoryDate } from "../CatalogFreshnessLine";
import type { CatalogSourceFreshness } from "../types";

function render(freshness?: CatalogSourceFreshness) {
  return renderToStaticMarkup(createElement(BrandDirectoryDate, { freshness }));
}

describe("brand directory dates", () => {
  const at = "2026-12-15T22:30:00.000Z";

  it("displays a verified update in Istanbul time and preserves its timestamp", () => {
    const html = render({ kind: "verified-update", at });
    expect(html).toContain("Güncelleme");
    expect(html).toContain("16 Ara 2026");
    expect(html).toContain(at);
  });

  it("identifies an official product check separately", () => {
    const html = render({ kind: "official-product-check", at });
    expect(html).toContain("Ürün kontrolü");
    expect(html).not.toContain("Güncelleme");
  });

  it("never substitutes a date for missing or invalid evidence", () => {
    expect(render()).toBe("Tarih bilgisi yok");
    expect(render({ kind: "verified-update", at: "invalid" }))
      .toBe("Tarih bilgisi yok");
  });
});
