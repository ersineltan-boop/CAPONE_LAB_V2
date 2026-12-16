import { describe, expect, it } from "vitest";

import { parseWeeklySelections, selectionKey, weeklySelections } from "../selections";

describe("weekly sample selections", () => {
  it("keeps each weekly delivery complete and traceable", () => {
    expect(weeklySelections.length).toBeGreaterThan(0);

    for (const selection of weeklySelections) {
      expect(selection.ideas).toHaveLength(10);
      expect(new Set(selection.ideas.map((idea) => idea.sourceUrl)).size).toBe(10);
      expect(selection.ideas.every((idea) => idea.imageUrls?.length === 2)).toBe(true);
      expect(selection.ideas.every((idea) => idea.imageUrls?.every((url) => url.startsWith("https://")))).toBe(true);
      expect(selection.ideas.every((idea) => idea.colors.length === 2)).toBe(true);
      expect(selection.ideas.every((idea) => idea.sourceUrl.startsWith("https://"))).toBe(true);
      expect(selection.ideas.every((idea) => idea.imageUrl.startsWith("https://"))).toBe(true);
    }
  });

  it("shows the latest week first", () => {
    const parsed = parseWeeklySelections([
      { ...weeklySelections[0], date: "2026-11-25" },
      { ...weeklySelections[0], date: "2026-12-02", title: "2 Aralık 2026" },
    ]);

    expect(parsed.map((selection) => selection.date)).toEqual(["2026-12-02", "2026-11-25"]);
  });

  it("keeps only the December 16 selection without a trial label", () => {
    expect(weeklySelections).toHaveLength(1);
    expect(weeklySelections[0]!.title).toBe("16 Aralık 2026");
    expect(selectionKey(weeklySelections[0]!)).toBe("2026-12-16");
    expect(() => parseWeeklySelections([weeklySelections[0], weeklySelections[0]])).toThrow();
  });

  it("rejects duplicate or non-HTTPS gallery images", () => {
    const selection = weeklySelections[0]!;
    const withImages = (imageUrls: string[]) => [{
      ...selection,
      ideas: [{ ...selection.ideas[0], imageUrls }, ...selection.ideas.slice(1)],
    }];
    expect(() => parseWeeklySelections(withImages([selection.ideas[0]!.imageUrl]))).toThrow();
    expect(() => parseWeeklySelections(withImages(["http://example.com/image.jpg"]))).toThrow();
  });

  it("requires a named curator and two independent sources for each new idea", () => {
    const documented = {
      ...weeklySelections[0]!,
      date: "2026-12-16",
      selectedBy: "CAPONE LAB araştırması",
      ideas: weeklySelections[0]!.ideas.map((idea) => ({
        ...idea,
        reason: "İki sinyal ve ürün yapısı birlikte değerlendirildi.",
        evidence: [
          { label: "Defile", url: "https://www.vogue.com/fashion-shows/example" },
          { label: "Arama", url: "https://trends.google.com/trends/example" },
        ],
      })),
    };
    expect(parseWeeklySelections([documented])).toHaveLength(1);
    expect(() => parseWeeklySelections([{ ...documented, selectedBy: "" }])).toThrow();
    expect(() => parseWeeklySelections([{
      ...documented,
      ideas: documented.ideas.map((idea, index) => index === 0 ? {
        ...idea,
        evidence: [
          { label: "Defile", url: "https://www.vogue.com/fashion-shows/example" },
          { label: "Başka sayfa", url: "https://vogue.com/fashion-shows/other" },
        ],
      } : idea),
    }])).toThrow();
  });

  it("rejects related links without an explicit shared detail or a distinct product", () => {
    const selection = weeklySelections[0]!;
    const idea = selection.ideas[0]!;
    const related = {
      brand: "Örnek", model: "Kare burunlu düz ayakkabı",
      sourceUrl: "https://example.com/products/square-flat",
      imageUrl: "https://example.com/images/square-flat.jpg",
      sharedDetail: "Kare burun ve düz taban",
    };
    const withRelated = (model: typeof related) => [{
      ...selection,
      ideas: [{ ...idea, relatedModels: [model] }, ...selection.ideas.slice(1)],
    }];
    expect(parseWeeklySelections(withRelated(related))).toHaveLength(1);
    expect(() => parseWeeklySelections(withRelated({ ...related, sharedDetail: "" }))).toThrow();
    expect(() => parseWeeklySelections(withRelated({ ...related, sourceUrl: idea.sourceUrl }))).toThrow();
  });

  it("fails closed when a weekly delivery is incomplete", () => {
    expect(() =>
      parseWeeklySelections([{ ...weeklySelections[0], ideas: weeklySelections[0]!.ideas.slice(0, 9) }]),
    ).toThrow("Haftalık numune seçkisi verisi geçersiz.");
  });
});
