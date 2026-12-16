import rawSelections from "./selections.json";

export interface SampleEvidence {
  label: string;
  url: string;
}

export interface RelatedSampleModel {
  brand: string;
  model: string;
  sourceUrl: string;
  imageUrl: string;
  sharedDetail: string;
}

export interface SampleIdea {
  season: string;
  model: string;
  detail: string;
  colors: [string, string];
  brand: string;
  sourceUrl: string;
  imageUrl: string;
  imageUrls?: string[];
  reason?: string;
  evidence?: SampleEvidence[];
  relatedModels?: RelatedSampleModel[];
}

export interface WeeklySelection {
  date: string;
  title: string;
  catalogDate: string;
  selectedBy?: string;
  edition?: string;
  ideas: SampleIdea[];
}

function httpsHostname(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.hostname : null;
  } catch {
    return null;
  }
}

function isHttpsUrl(value: unknown): value is string {
  return httpsHostname(value) !== null;
}

function hasEvidence(value: unknown): value is SampleEvidence[] {
  if (!Array.isArray(value) || value.length < 2) return false;
  const hosts = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== "object") return false;
    const evidence = item as Partial<SampleEvidence>;
    const hostname = httpsHostname(evidence.url);
    if (!hostname || typeof evidence.label !== "string" || !evidence.label.trim()) return false;
    hosts.add(hostname.replace(/^www\./, ""));
  }
  return hosts.size >= 2;
}

function hasCuratedRelated(value: unknown, primaryUrl: string): boolean {
  if (!Array.isArray(value) || value.length < 1 || value.length > 3) return false;
  const urls = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== "object") return false;
    const model = item as Partial<RelatedSampleModel>;
    if (typeof model.brand !== "string" || !model.brand.trim() ||
        typeof model.model !== "string" || !model.model.trim() ||
        typeof model.sharedDetail !== "string" || !model.sharedDetail.trim() ||
        !isHttpsUrl(model.sourceUrl) || !isHttpsUrl(model.imageUrl) ||
        model.sourceUrl === primaryUrl) return false;
    urls.add(model.sourceUrl);
  }
  return urls.size === value.length;
}

function isSampleIdea(value: unknown): value is SampleIdea {
  if (!value || typeof value !== "object") return false;
  const idea = value as Partial<SampleIdea>;
  return (
    typeof idea.season === "string" &&
    typeof idea.model === "string" &&
    typeof idea.detail === "string" &&
    Array.isArray(idea.colors) &&
    idea.colors.length === 2 &&
    idea.colors.every((color) => typeof color === "string" && color.length > 0) &&
    typeof idea.brand === "string" &&
    isHttpsUrl(idea.sourceUrl) &&
    isHttpsUrl(idea.imageUrl) &&
    (idea.imageUrls === undefined || (Array.isArray(idea.imageUrls) && idea.imageUrls.length >= 1 && idea.imageUrls.length <= 4 &&
      idea.imageUrls.every(isHttpsUrl) && new Set(idea.imageUrls).size === idea.imageUrls.length &&
      !idea.imageUrls.includes(idea.imageUrl!))) &&
    (idea.relatedModels === undefined || hasCuratedRelated(idea.relatedModels, idea.sourceUrl!))
  );
}

function hasDocumentedSelection(idea: SampleIdea): boolean {
  return typeof idea.reason === "string" && idea.reason.trim().length > 0 && hasEvidence(idea.evidence);
}

function isWeeklySelection(value: unknown): value is WeeklySelection {
  if (!value || typeof value !== "object") return false;
  const selection = value as Partial<WeeklySelection>;
  return (
    typeof selection.date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(selection.date) &&
    typeof selection.title === "string" &&
    typeof selection.catalogDate === "string" &&
    (selection.edition === undefined || (typeof selection.edition === "string" && /^[a-z0-9-]+$/.test(selection.edition))) &&
    Array.isArray(selection.ideas) &&
    selection.ideas.length === 10 &&
    selection.ideas.every(isSampleIdea) &&
    (selection.date <= "2026-12-02" ||
      (typeof selection.selectedBy === "string" && selection.selectedBy.trim().length > 0 &&
        selection.ideas.every(hasDocumentedSelection)))
  );
}

export function selectionKey(selection: WeeklySelection): string {
  return selection.edition ? `${selection.date}:${selection.edition}` : selection.date;
}

export function parseWeeklySelections(value: unknown): WeeklySelection[] {
  if (!Array.isArray(value) || !value.every(isWeeklySelection)) {
    throw new Error("Haftalık numune seçkisi verisi geçersiz.");
  }

  const keys = value.map(selectionKey);
  if (new Set(keys).size !== keys.length) {
    throw new Error("Haftalık numune seçkisi verisi geçersiz.");
  }

  return [...value].sort((left, right) => right.date.localeCompare(left.date));
}

export const weeklySelections = parseWeeklySelections(rawSelections);
