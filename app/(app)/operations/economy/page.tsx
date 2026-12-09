import { createClient } from "@/lib/supabase/server";
import Link from "next/link";
import { Wallet, Building2, ChevronRight, Clock3, FileText } from "lucide-react";
import ProductionRegister from "./ProductionRegister";
import type { PlantingPick } from "./PlantProductionForm";
import { type FlockOption, type AnimalOption } from "./AnimalProductForm";
import RecentList, { type RecentItem } from "./RecentList";
import { buildEntries, buildOverview, norm } from "@/lib/economyOverview";
import ExpenseForm from "./ExpenseForm";
import ExpenseListRow from "./ExpenseListRow";
import BulkExpenseForm from "./BulkExpenseForm";
import { TASK_TYPE_LABELS } from "@/lib/taskTimeEstimates";

const DA_MONTHS = ["januar","februar","marts","april","maj","juni","juli","august","september","oktober","november","december"];
function fmtDate(d: string) {
  const date = new Date(d);
  return `${date.getDate()}. ${DA_MONTHS[date.getMonth()]}`;
}

export default async function OkonomiPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; planting?: string }>;
}) {
  const { tab = "oversigt", planting: preOpenId } = await searchParams;

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: farm } = await supabase.from("farms").select("id, default_hourly_rate_dkk").eq("user_id", user!.id).single();

  if (!farm) {
    return (
      <div className="card text-center py-8">
        <p className="text-earth-300 text-sm">Opret din gård i Indstillinger først</p>
      </div>
    );
  }

  const currentYear = new Date().getFullYear();
  const yearStart = `${currentYear}-01-01`;

  const [
    { data: expenses },
    { data: harvestLogs },
    { data: animalLogs },
    { data: activePlantings },
    { data: flockRows },
    { data: animalRows },
    { data: departments },
    { data: allPlantingsForDept },
    { data: deptSpeciesLinks },
    { data: farmTasks },
    { data: projects },
  ] = await Promise.all([
    supabase
      .from("farm_expenses")
      .select("id, date, category, description, amount_dkk, flock_id, department_id, project_id, hours, product_name")
      .eq("farm_id", farm.id)
      .gte("date", yearStart)
      .order("date", { ascending: false }),
    supabase
      .from("harvest_logs")
      .select("id, planting_id, bed_id, harvest_date, quantity_kg, quantity_unit, price_per_kg, sold_to, customer_type, vat_included, notes, use_type, product_name, value_per_unit")
      .eq("farm_id", farm.id)
      .gte("harvest_date", yearStart)
      .order("harvest_date", { ascending: false }),
    supabase
      .from("animal_product_logs")
      .select("id, log_date, product_type, animal_species, flock_id, quantity, unit, sold_to_type, sold_to_name, price_per_unit, vat_included, notes, value_per_unit")
      .eq("farm_id", farm.id)
      .gte("log_date", yearStart)
      .order("log_date", { ascending: false }),
    supabase
      .from("bed_plantings")
      .select("id, crop_name, variety, expected_harvest_at, bed_id, beds(name)")
      .eq("farm_id", farm.id)
      .not("status", "in", "(fjernet,høstet)")
      .order("expected_harvest_at", { nullsFirst: false }),
    // Flokke med dyreantal
    supabase
      .from("flocks")
      .select("id, name, department_id")
      .eq("farm_id", farm.id)
      .order("name"),
    // Aktive dyr
    supabase
      .from("animals")
      .select("id, ear_tag, name, flock_id, species")
      .eq("farm_id", farm.id)
      .eq("status", "active")
      .order("ear_tag"),
    // Afdelinger
    supabase.from("departments").select("id, name").eq("farm_id", farm.id).order("name"),
    // Alle plantninger (også historiske) — til at kunne afdelings-mærke høstlogs og til rentabilitet pr. sort
    supabase.from("bed_plantings").select("id, crop_name, variety, crop_varieties(species_id)").eq("farm_id", farm.id),
    supabase.from("department_species_links").select("species_id, department_id").eq("farm_id", farm.id),
    // Arbejdstid: udførte opgaver med faktisk logget tid i år
    supabase
      .from("farm_tasks")
      .select("id, title, task_type, estimated_minutes, actual_minutes, done_at, flock_id, bed_planting_id")
      .eq("farm_id", farm.id)
      .eq("status", "done")
      .not("actual_minutes", "is", null)
      .gte("done_at", yearStart),
    // Aktive opstartsbudgetter — til at kunne knytte en udgift til dem
    supabase
      .from("budget_projects")
      .select("id, name")
      .eq("farm_id", farm.id)
      .in("status", ["planlagt", "i gang"])
      .order("name"),
  ]);

  // ── Opslag ────────────────────────────────────────────────────
  const flockName: Record<string, string> = {};
  for (const f of flockRows ?? []) flockName[f.id] = f.name;
  const plantingCrop: Record<string, string> = {};
  for (const p of allPlantingsForDept ?? []) plantingCrop[p.id] = p.crop_name;

  const flockDept: Record<string, string> = {};
  for (const f of flockRows ?? []) if (f.department_id) flockDept[f.id] = f.department_id;
  const speciesDept: Record<string, string> = {};
  for (const l of deptSpeciesLinks ?? []) speciesDept[l.species_id] = l.department_id;
  const plantingDept: Record<string, string> = {};
  for (const p of allPlantingsForDept ?? []) {
    const speciesId = (p.crop_varieties as unknown as { species_id: string } | null)?.species_id;
    if (speciesId && speciesDept[speciesId]) plantingDept[p.id] = speciesDept[speciesId];
  }
  const deptNameById: Record<string, string> = {};
  for (const d of departments ?? []) deptNameById[d.id] = d.name;
  function deptForExpense(e: { department_id: string | null; flock_id: string | null }) {
    return e.department_id ?? (e.flock_id ? flockDept[e.flock_id] ?? null : null);
  }

  const animalCountByFlock = (animalRows ?? []).reduce<Record<string, number>>((acc, a) => {
    if (a.flock_id) acc[a.flock_id] = (acc[a.flock_id] ?? 0) + 1;
    return acc;
  }, {});
  const flocks: FlockOption[] = (flockRows ?? []).map(f => ({ id: f.id, name: f.name, animalCount: animalCountByFlock[f.id] ?? 0 }));
  const animals: AnimalOption[] = (animalRows ?? []) as AnimalOption[];

  // ── Overblik ──────────────────────────────────────────────────
  const entries = buildEntries({
    harvest: (harvestLogs ?? []) as never,
    animal: (animalLogs ?? []) as never,
    plantingCrop, flockName,
  });
  const overview = buildOverview({
    entries, expenses: (expenses ?? []) as never, tasks: (farmTasks ?? []) as never, plantingCrop, flockName,
  });
  const hourlyRate = farm.default_hourly_rate_dkk ?? null;
  const kr = (n: number) => `${Math.round(n).toLocaleString("da-DK")} kr`;
  const hoursText = `${Math.round(overview.minutes / 60 * 10) / 10} t`;

  // Forslag og sidst brugte priser til registreringen
  const productSet = new Set<string>();
  for (const p of activePlantings ?? []) productSet.add(p.crop_name);
  for (const e of entries) if (e.source === "harvest") productSet.add(e.product);
  const lastValues: Record<string, number> = {};
  const animalLastValues: Record<string, number> = {};
  for (const l of [...(harvestLogs ?? [])].reverse()) {   // ældste først, så nyeste vinder
    if (l.use_type !== "solgt" && l.value_per_unit) {
      const name = l.product_name || (l.planting_id ? plantingCrop[l.planting_id] : "");
      if (name) lastValues[`${norm(name)}|${l.quantity_unit ?? "kg"}`] = l.value_per_unit;
    }
  }
  for (const l of [...(animalLogs ?? [])].reverse()) {
    if (l.value_per_unit) animalLastValues[`${l.product_type}|${l.unit}`] = l.value_per_unit;
  }
  const plantingPicks: PlantingPick[] = (activePlantings ?? []).map(p => {
    const bed = (p.beds as unknown as { name: string } | null)?.name;
    return { id: p.id, bedId: p.bed_id, crop: p.crop_name, label: `${p.crop_name}${p.variety ? ` · ${p.variety}` : ""}${bed ? ` — ${bed}` : ""}` };
  });
  const initialPlanting = preOpenId ? plantingPicks.find(p => p.id === preOpenId) ?? null : null;

  // Seneste registreringer (produktion og udgifter blandet) — kan rettes og slettes
  const harvestById = new Map((harvestLogs ?? []).map(h => [h.id, h]));
  const animalById = new Map((animalLogs ?? []).map(a => [a.id, a]));
  const recent: RecentItem[] = [
    ...entries.map<RecentItem>(e => {
      const h = e.source === "harvest" ? harvestById.get(e.id) : undefined;
      const a = e.source === "animal" ? animalById.get(e.id) : undefined;
      const raw = h ? (e.use === "solgt" ? h.price_per_kg : h.value_per_unit) : a ? (e.use === "solgt" ? a.price_per_unit : a.value_per_unit) : null;
      return {
        key: `p${e.id}`, date: e.date, dateLabel: fmtDate(e.date),
        title: `${e.product} · ${e.quantity % 1 === 0 ? e.quantity : e.quantity.toFixed(1)} ${e.unit}`,
        sub: e.use === "solgt" ? `Solgt${e.customer ? ` til ${e.customer}` : ""}` : e.missingPrice ? "Eget køkken · mangler indkøbspris" : "Eget køkken",
        amountText: `${e.use === "solgt" ? "+" : ""}${kr(e.amount)}`,
        color: "#a3e635",
        production: {
          table: e.source === "harvest" ? "harvest_logs" : "animal_product_logs", id: e.id, date: e.date, product: e.product,
          quantity: e.quantity, unit: e.unit, use: e.use, unitPrice: raw ?? null,
          vatIncluded: (h?.vat_included ?? a?.vat_included) !== false, customer: e.customer,
        },
      };
    }),
    ...(expenses ?? []).map<RecentItem>(x => ({
      key: `x${x.id}`, date: x.date, dateLabel: fmtDate(x.date), title: x.description || x.category,
      sub: x.product_name ? `${x.category} · ${x.product_name}` : x.category,
      amountText: `${x.amount_dkk < 0 ? "−" : "+"}${kr(Math.abs(x.amount_dkk))}`,
      color: x.amount_dkk < 0 ? "#f87171" : "#a3e635",
      expense: x as never,
    })),
  ].sort((a, b) => (a.date < b.date ? 1 : -1));

  // ── Arbejdstid fordelt på opgavetype ───────────────────────────
  const byTaskType = new Map<string, { minutes: number; count: number }>();
  for (const t of farmTasks ?? []) {
    const key = t.task_type ?? "andet";
    const cur = byTaskType.get(key) ?? { minutes: 0, count: 0 };
    cur.minutes += t.actual_minutes ?? 0; cur.count += 1;
    byTaskType.set(key, cur);
  }
  const taskTypeRows = [...byTaskType.entries()].sort((a, b) => b[1].minutes - a[1].minutes);

  // ── Pr. afdeling ───────────────────────────────────────────────
  const deptRevenue: Record<string, number> = {}, deptExpense: Record<string, number> = {}, deptMinutes: Record<string, number> = {};
  const add = (m: Record<string, number>, k: string | null, v: number) => { if (k) m[k] = (m[k] ?? 0) + v; };
  for (const e of entries) {
    const log = e.source === "harvest" ? (harvestLogs ?? []).find(h => h.id === e.id) : (animalLogs ?? []).find(a => a.id === e.id);
    const d = e.source === "harvest"
      ? ((log as { planting_id: string | null } | undefined)?.planting_id ? plantingDept[(log as { planting_id: string }).planting_id] ?? null : null)
      : ((log as { flock_id: string | null } | undefined)?.flock_id ? flockDept[(log as { flock_id: string }).flock_id] ?? null : null);
    add(deptRevenue, d, e.amount);
  }
  for (const e of expenses ?? []) {
    const d = deptForExpense(e);
    if (e.amount_dkk < 0) add(deptExpense, d, Math.abs(e.amount_dkk)); else add(deptRevenue, d, e.amount_dkk);
  }
  for (const t of farmTasks ?? []) {
    const d = (t.flock_id ? flockDept[t.flock_id] : null) ?? (t.bed_planting_id ? plantingDept[t.bed_planting_id] : null) ?? null;
    add(deptMinutes, d, t.actual_minutes ?? 0);
  }
  const deptRows = (departments ?? []).map(d => {
    const revenue = deptRevenue[d.id] ?? 0, expense = deptExpense[d.id] ?? 0, minutes = deptMinutes[d.id] ?? 0;
    const net = revenue - expense;
    return { id: d.id, name: d.name, revenue, expense, minutes, net, perHour: minutes > 0 ? net / (minutes / 60) : null };
  }).filter(d => d.revenue > 0 || d.expense > 0 || d.minutes > 0);

  const card = { background: "var(--surface)", border: "1px solid rgba(255,255,255,0.07)" } as const;
  const back = (
    <Link href="/operations/economy" className="text-sm text-earth-300 flex items-center gap-1">← Økonomi</Link>
  );

  // ── Undervisninger ──────────────────────────────────────────────
  if (tab === "udgifter") {
    return (
      <div className="space-y-3 pb-24">
        {back}
        <h1 className="text-xl font-bold text-earth-50">Udgifter og tilskud {currentYear}</h1>
        <ExpenseForm farmId={farm.id} flocks={flocks} departments={departments ?? []} projects={projects ?? []} products={[...productSet]} />
        <BulkExpenseForm farmId={farm.id} flocks={flocks} departments={departments ?? []} />
        <div className="rounded-2xl overflow-hidden" style={card}>
          {(expenses ?? []).length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-earth-500">Ingen udgifter registreret endnu</p>
          ) : (
            <div className="divide-y divide-white/5">
              {(expenses ?? []).map(e => (
                <ExpenseListRow key={e.id} expense={e} farmId={farm.id} flocks={flocks}
                  departments={departments ?? []} projects={projects ?? []}
                  departmentName={(() => { const d = deptForExpense(e); return d ? deptNameById[d] ?? null : null; })()} />
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (tab === "arbejdstid") {
    return (
      <div className="space-y-3 pb-24">
        {back}
        <h1 className="text-xl font-bold text-earth-50">Arbejdstid {currentYear}</h1>
        <div className="rounded-2xl p-4" style={card}>
          <p className="text-2xl font-bold text-earth-50">{hoursText}</p>
          {hourlyRate ? (
            <p className="text-sm mt-1" style={{ color: "#a3e635" }}>≈ {kr(overview.minutes / 60 * hourlyRate)} til {hourlyRate} kr/time</p>
          ) : (
            <p className="text-xs text-earth-500 mt-1">Sæt en timesats i <Link href="/settings" className="underline">Indstillinger</Link> for at se det i kroner.</p>
          )}
          <p className="text-[11px] text-earth-500 mt-2">Tiden kommer fra de opgaver, du afkrydser med tid.</p>
        </div>
        {taskTypeRows.length === 0 ? (
          <p className="text-xs text-earth-500 text-center py-6">Ingen tid registreret endnu i år</p>
        ) : (
          <div className="rounded-2xl overflow-hidden divide-y divide-white/5" style={card}>
            {taskTypeRows.map(([type, { minutes, count }]) => (
              <div key={type} className="flex items-center gap-3 px-4 py-3">
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-earth-100">{TASK_TYPE_LABELS[type as keyof typeof TASK_TYPE_LABELS] ?? type}</p>
                  <p className="text-[11px] text-earth-500">{count} {count === 1 ? "opgave" : "opgaver"}</p>
                </div>
                <span className="text-xs font-semibold text-earth-200">{Math.round(minutes / 60 * 10) / 10} t</span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (tab === "afdelinger") {
    return (
      <div className="space-y-3 pb-24">
        {back}
        <h1 className="text-xl font-bold text-earth-50">Pr. afdeling {currentYear}</h1>
        <div className="rounded-2xl overflow-hidden" style={card}>
          {deptRows.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-earth-500">
              Ingen data endnu. Tildel flokke og afgrøder til afdelinger under <Link href="/operations/economy/departments" className="underline">Afdelinger</Link>.
            </p>
          ) : (
            <div className="divide-y divide-white/5">
              {deptRows.map(d => (
                <div key={d.id} className="px-4 py-3">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-medium text-earth-100">{d.name}</p>
                    <span className="text-sm font-semibold" style={{ color: d.net >= 0 ? "#a3e635" : "#f87171" }}>
                      {d.net >= 0 ? "+" : "−"}{kr(Math.abs(d.net))}
                    </span>
                  </div>
                  <p className="text-[11px] text-earth-400 mt-0.5">
                    Værdi og salg {kr(d.revenue)} · udgifter {kr(d.expense)}
                    {d.minutes > 0 && <> · {Math.round(d.minutes / 60 * 10) / 10} t</>}
                    {d.perHour !== null && <> · {kr(d.perHour)}/time</>}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── Oversigt ────────────────────────────────────────────────────
  const top = overview.ranking.slice(0, 5);
  const rest = overview.ranking.slice(5);
  const rankRow = (r: typeof overview.ranking[number]) => (
    <div key={r.label} className="flex items-center gap-3 px-4 py-3">
      <div className="flex-1 min-w-0">
        <p className="text-sm text-earth-100 truncate">{r.label}</p>
        <p className="text-[11px] text-earth-400 mt-0.5">
          Værdi og salg {kr(r.ownValue + r.sales)}
          {r.costs > 0 && <> · udgifter {kr(r.costs)}</>}
          {r.minutes > 0 && <> · {Math.round(r.minutes / 60 * 10) / 10} t</>}
        </p>
      </div>
      {r.perHour !== null ? (
        <span className="text-sm font-semibold flex-shrink-0" style={{ color: r.perHour >= 0 ? "#a3e635" : "#f87171" }}>{kr(r.perHour)}/t</span>
      ) : (
        <span className="text-[11px] text-earth-500 flex-shrink-0">Ingen tid endnu</span>
      )}
    </div>
  );

  return (
    <div className="space-y-4 pb-24">
      <div>
        <h1 className="text-2xl font-bold text-earth-50">Økonomi</h1>
        <p className="text-sm text-earth-300 mt-0.5">{currentYear} · alle tal er eks. moms</p>
      </div>

      {/* Tre tal */}
      <div className="grid grid-cols-3 gap-2">
        {[
          { label: "Egen produktion", value: overview.ownValue, color: "#a3e635", bg: "rgba(163,230,53,0.08)", hint: "sparet indkøb" },
          { label: "Salg", value: overview.sales, color: "#a3e635", bg: "rgba(163,230,53,0.08)", hint: "direkte salg" },
          { label: "Udgifter", value: overview.costs, color: "#f87171", bg: "rgba(239,68,68,0.08)", hint: "direkte" },
        ].map(({ label, value, color, bg, hint }) => (
          <div key={label} className="rounded-xl p-3 text-center" style={{ background: bg }}>
            <p className="text-[10px] font-semibold uppercase tracking-wide" style={{ color }}>{label}</p>
            <p className="text-sm font-bold leading-tight mt-1" style={{ color }}>{kr(value)}</p>
            <p className="text-[10px] text-earth-500 mt-0.5">{hint}</p>
          </div>
        ))}
      </div>

      <div className="rounded-xl px-4 py-3" style={card}>
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-sm text-earth-200">Samlet gevinst</p>
          <p className="text-lg font-bold" style={{ color: overview.gain >= 0 ? "#a3e635" : "#f87171" }}>
            {overview.gain >= 0 ? "+" : "−"}{kr(Math.abs(overview.gain))}
          </p>
        </div>
        <p className="text-[11px] text-earth-400 mt-0.5">
          Tid brugt: {hoursText}{hourlyRate ? ` (≈ ${kr(overview.minutes / 60 * hourlyRate)})` : ""}
        </p>
        {overview.startupCosts > 0 && (
          <p className="text-[11px] text-earth-400 mt-1">
            Opstart: {kr(overview.startupCosts)} brugt på opstartsbudgetter (rugemaskine og lignende). Ikke med i gevinsten, se <Link href="/operations/economy/budget?mode=projekter" className="underline">Opstartsbudgetter</Link>.
          </p>
        )}
        {overview.missingPrice > 0 && (
          <p className="text-[11px] mt-1" style={{ color: "#fbbf24" }}>
            {overview.missingPrice} registrering{overview.missingPrice > 1 ? "er" : ""} fra eget køkken mangler indkøbspris og tæller 0 kr.
          </p>
        )}
        <details className="group mt-2">
          <summary className="list-none cursor-pointer text-[11px] text-earth-400 select-none">
            <span className="group-open:hidden">Hvad tæller med? ›</span><span className="hidden group-open:inline">Skjul ‹</span>
          </summary>
          <div className="text-[11px] text-earth-400 mt-1.5 space-y-1">
            <p><span className="text-earth-200">Egen produktion:</span> mængde brugt i eget køkken × hvad det ville koste at købe ind. Det er det, firmaet sparer.</p>
            <p><span className="text-earth-200">Salg:</span> det, du har fået betalt for direkte salg.</p>
            <p><span className="text-earth-200">Udgifter:</span> løbende drift, som frø, foder og dyrlæge. Udgifter til et opstartsbudget (rugemaskine, foderautomater) er holdt uden for. {overview.subsidies > 0 && `Tilskud på ${kr(overview.subsidies)} er lagt til gevinsten.`}</p>
            <p><span className="text-earth-200">Samlet gevinst:</span> egen produktion + salg + tilskud − udgifter. Arbejdstiden er ikke trukket fra, men vises ved siden af.</p>
          </div>
        </details>
      </div>

      {/* Registrér */}
      <div className="space-y-2">
        <ProductionRegister
          farmId={farm.id} products={[...productSet].sort((a, b) => a.localeCompare(b, "da"))}
          plantings={plantingPicks} lastValues={lastValues} animalLastValues={animalLastValues}
          initialPlanting={initialPlanting} flocks={flocks} animals={animals} recentAnimalLogs={[]}
        />
        <ExpenseForm farmId={farm.id} flocks={flocks} departments={departments ?? []} projects={projects ?? []} products={[...productSet]} />
      </div>

      {/* Hvad er værd at gøre mere af */}
      <div className="rounded-2xl overflow-hidden" style={card}>
        <div className="px-4 pt-3 pb-2 border-b border-white/5">
          <p className="text-sm font-semibold text-earth-100">Hvad er værd at gøre mere af?</p>
          <p className="text-[11px] text-earth-400 mt-0.5">Rangeret efter gevinst pr. arbejdstime (værdi og salg minus udgifter).</p>
        </div>
        {overview.ranking.length === 0 ? (
          <p className="px-4 py-6 text-center text-xs text-earth-500">
            Registrér produktion, udgifter og tid på opgaverne, så dukker rangeringen op her.
          </p>
        ) : (
          <>
            <div className="divide-y divide-white/5">{top.map(rankRow)}</div>
            {rest.length > 0 && (
              <details className="group border-t border-white/5">
                <summary className="list-none cursor-pointer px-4 py-2.5 text-[11px] text-earth-400 select-none">
                  <span className="group-open:hidden">Vis alle {overview.ranking.length} ›</span><span className="hidden group-open:inline">Skjul ‹</span>
                </summary>
                <div className="divide-y divide-white/5">{rest.map(rankRow)}</div>
              </details>
            )}
          </>
        )}
        {overview.sharedCosts > 0 && (
          <p className="px-4 py-2 text-[10px] text-earth-500 border-t border-white/5">
            {kr(overview.sharedCosts)} i udgifter hører ikke til et bestemt produkt og er ikke med i rangeringen.
          </p>
        )}
      </div>

      {/* Seneste */}
      <div className="rounded-2xl overflow-hidden" style={card}>
        <p className="px-4 py-3 text-sm font-semibold text-earth-100 border-b border-white/5">Seneste <span className="text-[11px] font-normal text-earth-500">· tryk for at rette eller slette</span></p>
        {recent.length === 0 ? (
          <p className="px-4 py-6 text-center text-xs text-earth-500">Intet registreret endnu i år</p>
        ) : (
          <RecentList items={recent} farmId={farm.id} flocks={flocks} departments={departments ?? []}
            projects={projects ?? []} products={[...productSet]} />
        )}
      </div>

      {/* Mere */}
      <details className="group rounded-2xl" style={card}>
        <summary className="list-none cursor-pointer px-4 py-3 flex items-center justify-between select-none">
          <span className="text-sm font-semibold text-earth-100">Mere</span>
          <span className="text-xs text-earth-400"><span className="group-open:hidden">Vis ›</span><span className="hidden group-open:inline">Skjul ‹</span></span>
        </summary>
        <div className="divide-y divide-white/5 border-t border-white/5">
          {[
            { href: "/operations/economy?tab=udgifter", icon: FileText, label: "Alle udgifter og tilskud", sub: "Se, ret og slet" },
            { href: "/operations/economy?tab=arbejdstid", icon: Clock3, label: "Arbejdstid", sub: "Fordelt på opgavetype" },
            { href: "/operations/economy?tab=afdelinger", icon: Building2, label: "Pr. afdeling", sub: "Grøntsager, høns, får …" },
            { href: "/operations/economy/budget", icon: Wallet, label: "Budget", sub: "Driftsbudget og opstartsbudgetter" },
            { href: "/operations/economy/departments", icon: Building2, label: "Opret og ret afdelinger", sub: "" },
          ].map(({ href, icon: Icon, label, sub }) => (
            <Link key={href} href={href} className="flex items-center gap-3 px-4 py-3 hover:bg-white/5">
              <Icon size={15} className="text-earth-300 flex-shrink-0" />
              <span className="flex-1 min-w-0">
                <span className="block text-sm text-earth-100">{label}</span>
                {sub && <span className="block text-[11px] text-earth-400">{sub}</span>}
              </span>
              <ChevronRight size={14} className="text-earth-500" />
            </Link>
          ))}
        </div>
      </details>
    </div>
  );
}
