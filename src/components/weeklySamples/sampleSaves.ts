import { useEffect, useState } from "react";

import { useTeamSavedProducts } from "../../team/TeamSavedProductsProvider";
import { weeklySelections } from "./selections";

const KEY = "capone-weekly-sample-saves-v1";
const EVENT = "capone-weekly-sample-saves-change";

export function sampleSaveId(url: string): string {
  let hash = 2166136261;
  for (let index = 0; index < url.length; index++) {
    hash = Math.imul(hash ^ url.charCodeAt(index), 16777619);
  }
  return `weekly-sample:${url.length.toString(16)}:${(hash >>> 0).toString(16)}`;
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
  const team = useTeamSavedProducts();
  const [localUrls, setLocalUrls] = useState(readUrls);
  const [error, setError] = useState<string | null>(null);
  const urls = team.memberId
    ? weeklySelections.flatMap((week) => week.ideas)
      .filter((idea) => team.rows.some((row) =>
        row.user_id === team.memberId && row.model_family_id === sampleSaveId(idea.sourceUrl)))
      .map((idea) => idea.sourceUrl)
    : localUrls;

  useEffect(() => {
    const refresh = () => setLocalUrls(readUrls());
    window.addEventListener("storage", refresh);
    window.addEventListener(EVENT, refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener(EVENT, refresh);
    };
  }, []);

  async function toggle(url: string) {
    const allowed = weeklySelections.some((week) => week.ideas.some((idea) => idea.sourceUrl === url));
    if (!allowed) return;
    setError(null);
    if (team.memberId) {
      try {
        await team.setSaved(sampleSaveId(url), !urls.includes(url));
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Numune fikri kaydedilemedi.");
      }
      return;
    }
    try {
      const next = new Set(readUrls());
      if (next.has(url)) next.delete(url);
      else next.add(url);
      window.localStorage.setItem(KEY, JSON.stringify([...next]));
      window.dispatchEvent(new Event(EVENT));
    } catch {
      setError("Bu cihazda kayıt yapılamadı.");
    }
  }

  return { urls, toggle, error, teamEnabled: Boolean(team.memberId) };
}
