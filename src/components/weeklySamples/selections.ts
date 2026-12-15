import rawSelections from "./selections.json";

export interface SampleIdea {
  season: string;
  model: string;
  detail: string;
  colors: [string, string];
  brand: string;
  sourceUrl: string;
  imageUrl: string;
  priority?: 1 | 2 | 3;
}

export interface WeeklySelection {
  date: string;
  title: string;
  catalogDate: string;
  ideas: SampleIdea[];
}

function isHttpsUrl(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("https://");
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
    (idea.priority === undefined || [1, 2, 3].includes(idea.priority))
  );
}

function isWeeklySelection(value: unknown): value is WeeklySelection {
  if (!value || typeof value !== "object") return false;
  const selection = value as Partial<WeeklySelection>;
  return (
    typeof selection.date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(selection.date) &&
    typeof selection.title === "string" &&
    typeof selection.catalogDate === "string" &&
    Array.isArray(selection.ideas) &&
    selection.ideas.length === 10 &&
    selection.ideas.every(isSampleIdea)
  );
}

export function parseWeeklySelections(value: unknown): WeeklySelection[] {
  if (!Array.isArray(value) || !value.every(isWeeklySelection)) {
    throw new Error("Haftalık numune seçkisi verisi geçersiz.");
  }

  return [...value].sort((left, right) => right.date.localeCompare(left.date));
}

export const weeklySelections = parseWeeklySelections(rawSelections);
