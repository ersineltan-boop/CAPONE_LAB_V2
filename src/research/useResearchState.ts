import { useCallback, useEffect, useState } from "react";

import {
  getResearchStateRepository,
  type ResearchStateRepository,
} from "./researchStateRepository";
import type { ModelFamilyResearchState } from "./types";
import { useTeamSavedProducts } from "../team/TeamSavedProductsProvider";

export function useSaveProduct() {
  const repo = getResearchStateRepository();
  const team = useTeamSavedProducts();
  return useCallback((id: string, saved: boolean, note?: string) => {
    if (team.memberId) {
      void team.setSaved(id, saved, note).catch(() => {});
    } else {
      repo.setSaved(id, saved, note);
    }
  }, [repo, team]);
}

export function useResearchState(modelFamilyId: string): {
  state: ModelFamilyResearchState;
  setReviewed: (reviewed: boolean) => void;
  setSaved: (saved: boolean, note?: string) => void;
  setNote: (note: string) => void;
} {
  const repo = getResearchStateRepository();
  const states = useResearchStateMap();
  const state = states.get(modelFamilyId) ?? repo.get(modelFamilyId);
  const saveProduct = useSaveProduct();

  const setReviewed = useCallback(
    (reviewed: boolean) => { repo.setReviewed(modelFamilyId, reviewed); },
    [modelFamilyId, repo],
  );
  const setSaved = useCallback(
    (saved: boolean, note?: string) => saveProduct(modelFamilyId, saved, note),
    [modelFamilyId, saveProduct],
  );
  const setNote = useCallback(
    (note: string) => { repo.setNote(modelFamilyId, note); },
    [modelFamilyId, repo],
  );

  return { state, setReviewed, setSaved, setNote };
}

export function useResearchStateMap(): Map<string, ModelFamilyResearchState> {
  const repo = getResearchStateRepository();
  const { memberId, rows } = useTeamSavedProducts();
  const [map, setMap] = useState(() => repo.getAll());

  useEffect(() => {
    setMap(repo.getAll());
    return repo.subscribe(() => setMap(repo.getAll()));
  }, [repo]);

  if (!memberId) return map;
  const merged = new Map<string, ModelFamilyResearchState>();
  for (const [id, state] of map) merged.set(id, { ...state, savedAt: null, note: null });
  for (const row of rows) {
    if (row.user_id !== memberId) continue;
    const previous = merged.get(row.model_family_id) ?? repo.get(row.model_family_id);
    merged.set(row.model_family_id, { ...previous, savedAt: row.created_at, note: row.note });
  }
  return merged;
}

export function useResearchStateRepository(): ResearchStateRepository {
  return getResearchStateRepository();
}
