"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { DemandRow } from "@/lib/demandVarieties";

/** Det der gemmes: behovslisten med sorter, procenter og niveauer. Selve planen genberegnes. */
export type DraftData = {
  year: number;
  includeExisting: boolean;
  demand: DemandRow[];
  /** Egne rettelser af antal planter i planen: `demandId:plantWeek` -> antal */
  plantEdits?: Record<string, number>;
  savedAt: string;
};

export type SaveStatus = "idle" | "saving" | "saved" | "error";

const localKey = (farmId: string) => `tend:season-draft:${farmId}`;

export function readLocalDraft(farmId: string): DraftData | null {
  try {
    const raw = localStorage.getItem(localKey(farmId));
    return raw ? (JSON.parse(raw) as DraftData) : null;
  } catch { return null; }
}

function writeLocalDraft(farmId: string, data: DraftData | null) {
  try {
    if (data) localStorage.setItem(localKey(farmId), JSON.stringify(data));
    else localStorage.removeItem(localKey(farmId));
  } catch { /* fuld eller utilgængelig lagring — databasen er stadig der */ }
}

/**
 * Gemmer udkastet automatisk: straks i browseren, og i databasen kort efter hver ændring
 * (og straks når siden forlades), så intet går tabt ved "tilbage" eller lukket fane.
 */
export function useSeasonDraft(farmId: string, enabled: boolean, snapshot: { year: number; includeExisting: boolean; demand: DemandRow[]; plantEdits?: Record<string, number> }) {
  const [status, setStatus] = useState<SaveStatus>("idle");
  const lastSaved = useRef<string>("");
  const pending = useRef<DraftData | "delete" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const data = pending.current;
    if (!data) return;
    pending.current = null;
    setStatus("saving");
    const supabase = createClient();
    if (data === "delete") {
      const { error } = await supabase.from("season_plan_drafts").delete().eq("farm_id", farmId);
      setStatus(error ? "error" : "idle");
      return;
    }
    const { error } = await supabase.from("season_plan_drafts")
      .upsert({ farm_id: farmId, data, updated_at: data.savedAt }, { onConflict: "farm_id" });
    setStatus(error ? "error" : "saved");
  }, [farmId]);

  useEffect(() => {
    if (!enabled) return;
    const body = JSON.stringify(snapshot);
    if (body === lastSaved.current) return;
    lastSaved.current = body;
    if (snapshot.demand.length === 0) {
      // En tom liste er ikke et udkast: fjern det gemte, så gamle rækker ikke dukker op igen
      writeLocalDraft(farmId, null);
      pending.current = "delete";
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, 600);
      return;
    }
    const data: DraftData = { ...snapshot, savedAt: new Date().toISOString() };
    writeLocalDraft(farmId, data);
    pending.current = data;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 600);
  }, [enabled, snapshot, farmId, flush]);

  // Gem med det samme, når fanen skjules eller komponenten forlades (fx tilbageknappen)
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden") void flush(); };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flush as () => void);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flush as () => void);
      void flush();
    };
  }, [flush]);

  /** Sletter udkastet (Start forfra / efter at planen er implementeret). */
  const clear = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    pending.current = null;
    lastSaved.current = "";
    writeLocalDraft(farmId, null);
    const supabase = createClient();
    await supabase.from("season_plan_drafts").delete().eq("farm_id", farmId);
    setStatus("idle");
  }, [farmId]);

  return { status, clear };
}
