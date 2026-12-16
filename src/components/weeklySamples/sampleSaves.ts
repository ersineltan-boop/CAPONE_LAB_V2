import { useEffect, useState } from "react";

import { weeklySelections, type SampleIdea } from "./selections";

const KEY = "capone-weekly-sample-saves-v1";
const EVENT = "capone-weekly-sample-saves-change";

export function savedSampleIdeas(urls: readonly string[]): SampleIdea[] {
  const saved = new Set(urls);
  return weeklySelections.flatMap((week) => week.ideas).filter((idea) => saved.has(idea.sourceUrl));
}

function readUrls(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(value)) return [];
    const allowed = new Set(weeklySelections.flatMap((week) => week.ideas.map((idea) => idea.sourceUrl)));
    return [...new Set(value.filter((url): url is string => typeof url === "string" && allowed.has(url)))];
  } catch {
    return [];
  }
}

export function useSavedSampleUrls() {
  const [urls, setUrls] = useState(readUrls);

  useEffect(() => {
    const refresh = () => setUrls(readUrls());
    window.addEventListener("storage", refresh);
    window.addEventListener(EVENT, refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener(EVENT, refresh);
    };
  }, []);

  function toggle(url: string) {
    const allowed = weeklySelections.some((week) => week.ideas.some((idea) => idea.sourceUrl === url));
    if (!allowed) return;
    const next = new Set(readUrls());
    if (next.has(url)) next.delete(url);
    else next.add(url);
    window.localStorage.setItem(KEY, JSON.stringify([...next]));
    window.dispatchEvent(new Event(EVENT));
  }

  return { urls, toggle };
}
