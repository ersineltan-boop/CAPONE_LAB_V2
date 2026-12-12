import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

import { getResearchStateRepository } from "../research/researchStateRepository";
import { useTeamAccount } from "./TeamAccountProvider";
import { teamClient, type TeamRole } from "./teamClient";

export interface TeamSave {
  user_id: string;
  model_family_id: string;
  saver_name: string;
  saver_username: string;
  saver_role: TeamRole;
  created_at: string;
}

interface SavedContext {
  memberId: string | null;
  rows: TeamSave[];
  loading: boolean;
  error: string | null;
  setSaved: (id: string, saved: boolean, note?: string) => Promise<void>;
  importLocal: () => Promise<number>;
  refresh: () => Promise<void>;
}

const Context = createContext<SavedContext | null>(null);
const PAGE_SIZE = 500;

async function accessToken(memberId: string): Promise<string> {
  const { data, error } = await teamClient!.auth.getSession();
  if (error || data.session?.user.id !== memberId) throw new Error("Ekip oturumu değişti. Yeniden giriş yap.");
  return data.session.access_token;
}

async function loadRows(memberId: string): Promise<TeamSave[]> {
  const token = await accessToken(memberId);
  const rows: TeamSave[] = [];
  for (let start = 0; ; start += PAGE_SIZE) {
    const { data, error } = await teamClient!.from("capone_team_saved_products")
      .select("user_id, model_family_id, saver_name, saver_username, saver_role, created_at")
      .order("created_at", { ascending: false })
      .order("user_id")
      .order("model_family_id")
      .range(start, start + PAGE_SIZE - 1)
      .setHeader("Authorization", `Bearer ${token}`);
    if (error) throw new Error("Ekip kayıtları yüklenemedi. Yeniden dene.");
    rows.push(...(data as TeamSave[]));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

export function TeamSavedProductsProvider({ children }: { children: ReactNode }) {
  const { member } = useTeamAccount();
  const memberId = member?.user_id ?? null;
  const [result, setResult] = useState<{ memberId: string; rows: TeamSave[] } | null>(null);
  const [failure, setFailure] = useState<{ memberId: string; message: string } | null>(null);
  const error = failure?.memberId === memberId ? failure.message : null;

  const refresh = useCallback(async () => {
    if (!memberId) return;
    try {
      const rows = await loadRows(memberId);
      setResult({ memberId, rows });
      setFailure(null);
    } catch (cause) {
      setFailure({ memberId, message: cause instanceof Error ? cause.message : "Ekip kayıtları yüklenemedi." });
    }
  }, [memberId]);

  useEffect(() => {
    if (!memberId) return;
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [memberId, refresh]);

  const setSaved = useCallback(async (id: string, saved: boolean, note?: string) => {
    if (!memberId || !teamClient) throw new Error("Ekip hesabına giriş yap.");
    try {
      const token = await accessToken(memberId);
      const query = teamClient.from("capone_team_saved_products");
      const { error: mutationError } = saved
        ? await query.insert({ model_family_id: id }).setHeader("Authorization", `Bearer ${token}`)
        : await query.delete().eq("user_id", memberId).eq("model_family_id", id)
          .setHeader("Authorization", `Bearer ${token}`);
      // Another tab may have already saved the same product.
      if (mutationError && !(saved && mutationError.code === "23505")) {
        throw new Error("Ürün kaydedilemedi. Yeniden dene.");
      }
      if (note?.trim()) getResearchStateRepository().setNote(id, note);
      await refresh();
    } catch (cause) {
      setFailure({ memberId, message: cause instanceof Error ? cause.message : "Ürün kaydedilemedi." });
      throw cause;
    }
  }, [memberId, refresh]);

  const importLocal = useCallback(async () => {
    if (!memberId || !teamClient) throw new Error("Ekip hesabına giriş yap.");
    const ownIds = new Set((result?.memberId === memberId ? result.rows : [])
      .filter((row) => row.user_id === memberId).map((row) => row.model_family_id));
    const ids = [...getResearchStateRepository().getAll().values()]
      .filter((state) => state.savedAt && !ownIds.has(state.modelFamilyId))
      .map((state) => state.modelFamilyId);
    let count = 0;
    try {
      const token = await accessToken(memberId);
      for (const id of ids) {
        const { error: insertError } = await teamClient.from("capone_team_saved_products")
          .insert({ model_family_id: id }).setHeader("Authorization", `Bearer ${token}`);
        if (insertError && insertError.code !== "23505") throw new Error(`${count} kayıt aktarıldı; kalanlar aktarılamadı. Yeniden dene.`);
        count++;
      }
      await refresh();
      return count;
    } catch (cause) {
      await refresh();
      setFailure({ memberId, message: cause instanceof Error ? cause.message : "Kayıtlar aktarılamadı." });
      throw cause;
    }
  }, [memberId, result, refresh]);

  const value = useMemo(() => ({
    memberId,
    rows: result?.memberId === memberId ? result.rows : [],
    loading: Boolean(memberId && result?.memberId !== memberId && !error),
    error,
    setSaved,
    importLocal,
    refresh,
  }), [memberId, result, error, setSaved, importLocal, refresh]);

  return <Context.Provider value={value}>
    {memberId && error && (
      <div role="alert" className="border-b border-red-300 bg-red-50 px-4 py-2 text-sm text-red-800">
        {error} <button type="button" className="underline" onClick={() => void refresh()}>Yeniden dene</button>
      </div>
    )}
    {children}
  </Context.Provider>;
}

export function useTeamSavedProducts() {
  const value = useContext(Context);
  if (!value) throw new Error("TeamSavedProductsProvider is missing");
  return value;
}
