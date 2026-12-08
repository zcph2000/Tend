"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function DeleteSectionButton({
  sectionId,
  bedCount,
  plantingCount,
}: {
  sectionId: string;
  bedCount: number;
  plantingCount: number;
}) {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const supabase = createClient();

  async function handleDelete() {
    setDeleting(true);
    setError(null);

    // Bedene skal slettes først — deres section_id står på "sæt til tom" og ville
    // ellers bare blive løsrevet og ende under "Øvrige bede".
    const { error: bedErr } = await supabase.from("beds").delete().eq("section_id", sectionId);
    if (bedErr) {
      setDeleting(false);
      setError(bedErr.message);
      return;
    }
    const { error: sectionErr } = await supabase.from("bed_sections").delete().eq("id", sectionId);
    if (sectionErr) {
      setDeleting(false);
      setError(sectionErr.message);
      return;
    }

    router.push("/farming/beds");
    router.refresh();
  }

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="flex items-center gap-1 text-[11px] px-2 py-1.5 rounded-lg transition-colors flex-shrink-0"
        style={{ color: "#f87171", background: "rgba(239,68,68,0.1)" }}
      >
        <Trash2 size={11} />Slet sektion
      </button>
    );
  }

  const parts = [
    "sektionen",
    bedCount > 0 ? `${bedCount} ${bedCount === 1 ? "bed" : "bede"}` : null,
    plantingCount > 0 ? `${plantingCount} ${plantingCount === 1 ? "plantning" : "plantninger"} med tilhørende opgaver` : null,
  ].filter(Boolean);

  return (
    <div className="rounded-xl p-3 space-y-2 max-w-[16rem]" style={{ background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.3)" }}>
      <p className="text-xs text-earth-100">
        Sletter {parts.join(", ")} permanent. Høstlog og udgifter bevares i Økonomi, men mister koblingen til afgrøden. Kan ikke fortrydes.
      </p>
      {error && <p className="text-[11px]" style={{ color: "#f87171" }}>{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setConfirming(false)}
          disabled={deleting}
          className="flex-1 text-[11px] py-1.5 rounded-lg text-earth-200"
          style={{ background: "rgba(255,255,255,0.08)" }}
        >
          Annuller
        </button>
        <button
          type="button"
          onClick={handleDelete}
          disabled={deleting}
          className="flex-1 text-[11px] py-1.5 rounded-lg font-semibold text-white disabled:opacity-50"
          style={{ background: "#dc2626" }}
        >
          {deleting ? "Sletter…" : "Slet alt"}
        </button>
      </div>
    </div>
  );
}
