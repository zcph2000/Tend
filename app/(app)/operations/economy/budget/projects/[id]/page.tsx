import { createClient } from "@/lib/supabase/server";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, TrendingUp } from "lucide-react";
import { EXPENSE_CATEGORIES } from "@/lib/expenseCategories";
import ProjectLineForm from "../ProjectLineForm";
import ImpactLineForm from "../ImpactLineForm";
import DeleteRowButton from "../DeleteRowButton";
import ProjectLineRow from "../ProjectLineRow";
import ProjectStatusControl from "../ProjectStatusControl";
import DeleteProjectButton from "./DeleteProjectButton";

const CATEGORY_LABEL = Object.fromEntries(EXPENSE_CATEGORIES.map((c) => [c.v, c.l]));

function fmtShort(d: string) {
  const DA_MONTHS = ["jan","feb","mar","apr","maj","jun","jul","aug","sep","okt","nov","dec"];
  const date = new Date(d);
  return `${date.getDate()}. ${DA_MONTHS[date.getMonth()]}`;
}
function kr(n: number) {
  return `${Math.round(n).toLocaleString("da-DK")} kr`;
}

export default async function ProjectDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: farm } = await supabase.from("farms").select("id").eq("user_id", user!.id).single();
  if (!farm) return notFound();

  const { data: project } = await supabase
    .from("budget_projects")
    .select("*")
    .eq("id", id)
    .eq("farm_id", farm.id)
    .single();
  if (!project) return notFound();

  const [
    { data: department },
    { data: departments },
    { data: lines },
    { data: expenses },
    { data: impacts },
  ] = await Promise.all([
    project.department_id
      ? supabase.from("departments").select("name").eq("id", project.department_id).single()
      : Promise.resolve({ data: null }),
    supabase.from("departments").select("id, name").eq("farm_id", farm.id).order("name"),
    supabase.from("budget_lines").select("*").eq("project_id", id).order("created_at"),
    supabase.from("farm_expenses").select("id, date, category, amount_dkk, budget_line_id").eq("farm_id", farm.id).eq("project_id", id).order("date"),
    supabase.from("project_operating_impact").select("*").eq("project_id", id).order("created_at"),
  ]);

  const lineRows = (lines ?? []).map((line) => {
    const entries = (expenses ?? [])
      .filter((e) => e.budget_line_id === line.id && e.amount_dkk < 0)
      .map((e) => ({ id: e.id, date: e.date, amount: Math.abs(e.amount_dkk) }));
    return { line, estimated: Math.abs(line.estimated_amount_dkk ?? 0), actual: entries.reduce((s, e) => s + e.amount, 0), entries };
  });

  const totalEstimated = lineRows.reduce((s, r) => s + r.estimated, 0);
  const totalActualOnLines = lineRows.reduce((s, r) => s + r.actual, 0);
  // Faktisk forbrug i alt — også udgifter uden matchende kategori-linje
  const totalActualAll = (expenses ?? []).filter((e) => e.amount_dkk < 0).reduce((s, e) => s + Math.abs(e.amount_dkk), 0);

  const netAnnualImpact = (impacts ?? []).reduce(
    (s, i) => s + i.estimated_annual_revenue_delta_dkk - i.estimated_annual_cost_delta_dkk,
    0
  );
  const paybackYears = netAnnualImpact > 0 && totalEstimated > 0 ? totalEstimated / netAnnualImpact : null;

  return (
    <div className="space-y-4 pb-24">
      <div className="flex items-center gap-2">
        <Link href="/operations/economy/budget?mode=projekter" className="text-earth-300">
          <ArrowLeft size={18} />
        </Link>
        <div>
          <h1 className="text-2xl font-bold text-earth-50">{project.name}</h1>
          <p className="text-earth-300 text-sm mt-0.5">
            {department?.name ?? "Hele gården / tværgående"}
            {project.target_date && <> · mål {fmtShort(project.target_date)}</>}
          </p>
        </div>
      </div>

      <div className="card space-y-3">
        <ProjectStatusControl projectId={id} status={project.status} />
        {project.description && <p className="text-sm text-earth-200">{project.description}</p>}
        {project.expected_outcome && (
          <div className="rounded-lg p-2.5" style={{ background: "rgba(163,230,53,0.06)" }}>
            <p className="text-[10px] font-semibold text-earth-500 uppercase tracking-widest mb-1">Forventet gevinst</p>
            <p className="text-xs text-earth-200">{project.expected_outcome}</p>
          </div>
        )}
      </div>

      {/* Investering */}
      <div className="rounded-xl p-3" style={{ background: "var(--surface)", border: "1px solid rgba(255,255,255,0.07)" }}>
        <p className="text-[10px] font-semibold text-earth-500 uppercase tracking-widest mb-1">Skøn mod faktisk</p>
        <p className="text-xs text-earth-400">Skøn: {kr(totalEstimated)}</p>
        {totalEstimated > 0 && (
          <div className="h-1.5 rounded-full my-1.5 overflow-hidden" style={{ background: "rgba(255,255,255,0.08)" }}>
            <div className="h-full rounded-full" style={{ width: `${Math.min(100, (totalActualAll / totalEstimated) * 100)}%`, background: totalActualAll <= totalEstimated ? "#a3e635" : "#f87171" }} />
          </div>
        )}
        <p className="text-sm font-bold text-earth-100">
          Faktisk brugt: {kr(totalActualAll)}
          {totalActualAll - totalActualOnLines > 1 && (
            <span className="text-earth-500 font-normal text-xs"> ({kr(totalActualAll - totalActualOnLines)} er ikke knyttet til en linje)</span>
          )}
        </p>
      </div>

      {/* Tilbagebetalingstid */}
      {(impacts ?? []).length > 0 && (
        <div className="rounded-xl p-3 flex items-start gap-2.5" style={{ background: "rgba(163,230,53,0.06)", border: "1px solid rgba(163,230,53,0.15)" }}>
          <TrendingUp size={16} className="flex-shrink-0 mt-0.5" style={{ color: "#a3e635" }} />
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-widest" style={{ color: "#a3e635" }}>Forventet tilbagebetalingstid</p>
            {paybackYears !== null ? (
              <p className="text-sm text-earth-100 mt-0.5">
                {kr(totalEstimated)} ÷ {kr(netAnnualImpact)}/år ≈ <strong>{Math.round(paybackYears * 10) / 10} år</strong>
              </p>
            ) : (
              <p className="text-xs text-earth-400 mt-0.5">
                Nettoeffekten er ikke positiv endnu — tilføj flere driftspåvirkninger eller tjek beløbene
              </p>
            )}
          </div>
        </div>
      )}

      {/* Budgetlinjer */}
      <div className="rounded-2xl overflow-hidden" style={{ background: "var(--surface)", border: "1px solid rgba(255,255,255,0.07)" }}>
        <p className="px-4 py-3 text-sm font-semibold text-earth-100 border-b border-white/5">Budgetlinjer</p>
        {lineRows.length === 0 ? (
          <div className="px-4 py-6 text-center"><p className="text-xs text-earth-500">Ingen linjer endnu</p></div>
        ) : (
          <div className="divide-y divide-white/5">
            {lineRows.map((r) => (
              <ProjectLineRow key={r.line.id} farmId={farm.id} projectId={id} lineId={r.line.id}
                category={r.line.category!} categoryLabel={CATEGORY_LABEL[r.line.category!] ?? r.line.category}
                description={r.line.description} estimated={r.estimated} entries={r.entries} />
            ))}
          </div>
        )}
      </div>
      <ProjectLineForm farmId={farm.id} projectId={id} />
      <p className="text-[10px] text-earth-600 px-1">
        Tryk på tallet under "faktisk" ved en linje for at taste, hvad du har brugt. Du kan også registrere en udgift på forsiden og vælge dette opstartsbudget; den tæller så med i det samlede, men ikke på en bestemt linje.
      </p>

      {/* Driftspåvirkning */}
      <div className="rounded-2xl overflow-hidden" style={{ background: "var(--surface)", border: "1px solid rgba(255,255,255,0.07)" }}>
        <p className="px-4 py-3 text-sm font-semibold text-earth-100 border-b border-white/5">Forventet driftspåvirkning pr. år</p>
        {(impacts ?? []).length === 0 ? (
          <div className="px-4 py-6 text-center"><p className="text-xs text-earth-500">Ingen tilføjet endnu</p></div>
        ) : (
          <div className="divide-y divide-white/5">
            {(impacts ?? []).map((i) => (
              <div key={i.id} className="flex items-start gap-3 px-4 py-3">
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-earth-100">{i.description ?? "Uden beskrivelse"}</p>
                  <div className="flex gap-3 mt-0.5 text-[11px]">
                    {i.estimated_annual_revenue_delta_dkk > 0 && (
                      <span style={{ color: "#a3e635" }}>+{kr(i.estimated_annual_revenue_delta_dkk)}/år</span>
                    )}
                    {i.estimated_annual_cost_delta_dkk > 0 && (
                      <span style={{ color: "#f87171" }}>−{kr(i.estimated_annual_cost_delta_dkk)}/år</span>
                    )}
                  </div>
                </div>
                <DeleteRowButton table="project_operating_impact" id={i.id} />
              </div>
            ))}
          </div>
        )}
      </div>
      <ImpactLineForm farmId={farm.id} projectId={id} departments={departments ?? []} defaultDepartmentId={project.department_id} />

      <DeleteProjectButton projectId={id} />
    </div>
  );
}
