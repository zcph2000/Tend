import { createClient } from "@/lib/supabase/server";
import Link from "next/link";
import { Sprout } from "lucide-react";
import AddSeedForm from "./AddSeedForm";
import CopyListButton from "./CopyListButton";
import { buildSeedShoppingList } from "@/lib/seedShoppingList";

const MONTHS = ["", "Jan", "Feb", "Mar", "Apr", "Maj", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dec"];

export default async function FroPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: farm } = await supabase.from("farms").select("id").eq("user_id", user!.id).single();

  const [{ data: seeds }, { data: varieties }, { data: plannedPlantings }] = await Promise.all([
    farm
      ? supabase.from("seeds").select("*").eq("farm_id", farm.id).order("crop_name")
      : Promise.resolve({ data: [] as any[] }),
    supabase
      .from("crop_varieties")
      .select(`id, name, direct_sow, sow_indoor_from_month, sow_indoor_to_month,
                direct_sow_from_month, direct_sow_to_month,
                crop_species(name_da, crop_families(name_da))`)
      .order("name"),
    farm
      ? supabase
          .from("bed_plantings")
          .select("id, variety_id, crop_name, variety, quantity_plants, sowed_at")
          .eq("farm_id", farm.id)
          .eq("status", "planlagt")
      : Promise.resolve({ data: [] as any[] }),
  ]);

  const shoppingList = buildSeedShoppingList(plannedPlantings ?? [], seeds ?? []);
  // "Dækket" gælder kun når behovet kendes; en plantning uden antal planter er ukendt, ikke dækket.
  const toBuyLines = shoppingList.filter(l => l.toBuy > 0 || l.seedsNeeded === 0);
  const coveredLines = shoppingList.filter(l => l.toBuy === 0 && l.seedsNeeded > 0);
  const fmtBuyBy = (d: string | null) =>
    d ? new Date(d).toLocaleDateString("da-DK", { day: "numeric", month: "short" }) : null;
  const copyText = toBuyLines
    .filter(l => l.toBuy > 0)
    .map(l => `${l.label}: ${l.toBuy} frø${l.buyBy ? ` (køb senest ${fmtBuyBy(l.buyBy)})` : ""}`)
    .join("\n");

  const currentMonth = new Date().getMonth() + 1;
  const sowableNow = (seeds ?? []).filter(
    (s) => s.sowing_from_month && s.sowing_to_month &&
      currentMonth >= s.sowing_from_month && currentMonth <= s.sowing_to_month
  );

  return (
    <div className="space-y-4">
      <Link href="/farming" className="text-sm text-earth-300 flex items-center gap-1">← Jordbrug</Link>

      <div>
        <h1 className="text-xl font-bold text-earth-50">Frø og forspiring</h1>
        <p className="text-sm text-earth-300 mt-0.5">
          {(seeds ?? []).length === 0 ? "Ingen frø registreret" : `${(seeds ?? []).length} frøtyper i lageret`}
          {sowableNow.length > 0 ? ` · ${sowableNow.length} kan sås nu` : ""}
        </p>
      </div>

      {/* Indkøbsliste — åben, når der er noget at købe */}
      {shoppingList.length > 0 && (
        <details className="card group" open={toBuyLines.length > 0}>
          <summary className="list-none cursor-pointer flex items-center justify-between gap-3 select-none">
            <span>
              <span className="block text-sm font-semibold text-earth-100">
                Indkøbsliste{toBuyLines.length > 0 ? ` (${toBuyLines.length})` : ""}
              </span>
              <span className="block text-[11px] text-earth-400 mt-0.5">
                {toBuyLines.length === 0 ? "Alt er dækket af lageret" : "Frø til planlagte plantninger, minus lageret"}
              </span>
            </span>
            <span className="text-earth-400 text-xs flex-shrink-0">
              <span className="group-open:hidden">Vis ›</span>
              <span className="hidden group-open:inline">Skjul ‹</span>
            </span>
          </summary>

          <div className="mt-3 space-y-2">
            {copyText && <div className="flex justify-end"><CopyListButton text={copyText} /></div>}

            <div className="divide-y divide-white/5">
              {toBuyLines.map((l) => (
                <details key={l.key} className="group/line py-2 first:pt-0 last:pb-0">
                  <summary className="list-none cursor-pointer select-none">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="text-sm text-earth-100">{l.label}</p>
                      {l.seedsNeeded > 0 ? (
                        <p className="text-sm font-semibold flex-shrink-0" style={{ color: "#a3e635" }}>{l.toBuy} frø</p>
                      ) : (
                        <p className="text-sm flex-shrink-0" style={{ color: "#fbbf24" }}>antal ukendt</p>
                      )}
                    </div>
                    {(l.buyBy || l.missingQuantity > 0) && (
                      <p className="text-[11px] text-earth-400 mt-0.5">
                        {l.buyBy ? `køb senest ${fmtBuyBy(l.buyBy)}` : ""}
                        {l.buyBy && l.missingQuantity > 0 ? " · " : ""}
                        {l.missingQuantity > 0 ? <span style={{ color: "#fbbf24" }}>mangler antal på {l.missingQuantity} plantning{l.missingQuantity > 1 ? "er" : ""}</span> : null}
                      </p>
                    )}
                  </summary>
                  <p className="text-[11px] text-earth-400 mt-1">
                    {l.plants} planter × 1,3 = {l.seedsNeeded} frø
                    {l.stockSeeds > 0 && ` · har ${l.stockSeeds} på lager`}
                    {l.stockOnlyInGrams && ` · har ${l.stockGrams} g på lager (kan ikke omregnes til antal — tjek om det rækker)`}
                  </p>
                </details>
              ))}
            </div>

            {coveredLines.length > 0 && (
              <p className="text-[11px] text-earth-500">Dækket af lageret: {coveredLines.map(l => l.label).join(", ")}</p>
            )}
            <p className="text-[10px] text-earth-600">Har du købt frø, så læg dem i lageret nedenfor — så forsvinder de fra listen.</p>
          </div>
        </details>
      )}

      {/* Kan sås nu — lukket som standard */}
      {sowableNow.length > 0 && (
        <details className="card group">
          <summary className="list-none cursor-pointer flex items-center justify-between gap-3 select-none">
            <span className="text-sm font-semibold text-earth-100">
              Kan sås nu ({MONTHS[currentMonth]}) <span className="text-earth-400 font-normal">· {sowableNow.length}</span>
            </span>
            <span className="text-earth-400 text-xs flex-shrink-0">
              <span className="group-open:hidden">Vis ›</span>
              <span className="hidden group-open:inline">Skjul ‹</span>
            </span>
          </summary>
          <div className="space-y-1 mt-3">
            {sowableNow.map((s) => (
              <div key={s.id} className="flex items-center justify-between">
                <p className="text-sm text-earth-100">
                  {s.crop_name}{s.variety ? <span className="text-earth-400"> · {s.variety}</span> : null}
                </p>
                <span className="text-xs text-earth-400">
                  {MONTHS[s.sowing_from_month]}–{MONTHS[s.sowing_to_month]}
                </span>
              </div>
            ))}
          </div>
        </details>
      )}

      {/* Lager — lukket som standard; hver række viser det vigtigste, resten ved tryk */}
      {(seeds ?? []).length > 0 && (
        <details className="card group">
          <summary className="list-none cursor-pointer flex items-center justify-between gap-3 select-none">
            <span className="text-sm font-semibold text-earth-100">
              Frølager <span className="text-earth-400 font-normal">· {(seeds ?? []).length}</span>
            </span>
            <span className="text-earth-400 text-xs flex-shrink-0">
              <span className="group-open:hidden">Vis ›</span>
              <span className="hidden group-open:inline">Skjul ‹</span>
            </span>
          </summary>
          <div className="mt-3 divide-y divide-white/5">
            {(seeds ?? []).map((s) => (
              <details key={s.id} className="py-2 first:pt-0 last:pb-0">
                <summary className="list-none cursor-pointer select-none flex items-baseline justify-between gap-3">
                  <p className="text-sm font-medium text-earth-100">
                    {s.crop_name}
                    {s.variety ? <span className="text-earth-400 font-normal"> · {s.variety}</span> : null}
                  </p>
                  <span className="text-xs text-earth-400 flex-shrink-0">
                    {s.quantity_seeds ? `${s.quantity_seeds} frø` : s.quantity_g ? `${s.quantity_g} g` : ""}
                  </span>
                </summary>
                <div className="flex flex-wrap gap-3 mt-1 text-xs text-earth-400">
                  {s.quantity_g && s.quantity_seeds && <span>{s.quantity_g} g</span>}
                  {s.supplier && <span>{s.supplier}</span>}
                  {s.best_before_year && <span>Bedst før {s.best_before_year}</span>}
                  {s.germination_rate_pct && <span>{s.germination_rate_pct}% spiring</span>}
                  {s.sowing_from_month && s.sowing_to_month && (
                    <span>Såes {MONTHS[s.sowing_from_month]}–{MONTHS[s.sowing_to_month]}</span>
                  )}
                </div>
                {s.notes && <p className="text-xs text-earth-500 mt-1">{s.notes}</p>}
              </details>
            ))}
          </div>
        </details>
      )}

      <AddSeedForm farmId={farm?.id ?? ""} varieties={(varieties as any) ?? []} />

      {(seeds ?? []).length === 0 && sowableNow.length === 0 && (
        <div className="card flex flex-col items-center py-10 gap-3 text-center">
          <Sprout size={32} className="text-earth-500" />
          <div>
            <p className="text-earth-300 font-medium">Ingen frø registreret</p>
            <p className="text-xs text-earth-500 mt-0.5">Opret dit frølager så rådgiveren ved hvad du har til rådighed</p>
          </div>
        </div>
      )}
    </div>
  );
}
