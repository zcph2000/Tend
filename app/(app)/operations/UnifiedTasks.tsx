import { daysSince, getGrazingRecommendation } from "@/lib/utils";
import Link from "next/link";
import {
  RefreshCw, PawPrint, Sprout, Scissors, Shovel, ClipboardList, Euro,
} from "lucide-react";
import HowTo from "@/components/ui/HowTo";
import { toISODate } from "@/lib/calendarEvents";
import { loadPlannedMoves, moveLabel } from "@/lib/rotationPlanMoves";
import { fetchTaskInfos } from "@/lib/plantingHowTo";
import { buildTaskGroups, type TaskGroup } from "@/lib/taskGrouping";
import TaskGroupCard from "./TaskGroupCard";
import CheckTaskButton from "./CheckTaskButton";
import type { SupabaseClient } from "@supabase/supabase-js";

const DA_MONTHS = ["januar","februar","marts","april","maj","juni","juli","august","september","oktober","november","december"];

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
function addDays(d: Date, n: number): Date {
  const r = new Date(d); r.setDate(r.getDate() + n); return r;
}
function daysUntil(dateStr: string, today: Date): number {
  const d = startOfDay(new Date(dateStr));
  return Math.round((d.getTime() - today.getTime()) / 86400000);
}
function fmtShort(dateStr: string): string {
  const d = new Date(dateStr);
  return `${d.getDate()}. ${DA_MONTHS[d.getMonth()]}`;
}

const CATEGORY_ICON: Record<string, React.ReactNode> = {
  jordbrug: <Sprout size={15} className="flex-shrink-0 mt-0.5" style={{ color: "#a3e635" }} />,
  dyr:      <PawPrint size={15} className="flex-shrink-0 mt-0.5" style={{ color: "#fb923c" }} />,
  admin:    <ClipboardList size={15} className="flex-shrink-0 mt-0.5" style={{ color: "#94a3b8" }} />,
  økonomi:  <Euro size={15} className="flex-shrink-0 mt-0.5" style={{ color: "#fbbf24" }} />,
  andet:    <Shovel size={15} className="flex-shrink-0 mt-0.5" style={{ color: "#a8a29e" }} />,
  harvest:  <Scissors size={15} className="flex-shrink-0 mt-0.5" style={{ color: "#a3e635" }} />,
  rotation: <RefreshCw size={15} className="flex-shrink-0 mt-0.5" style={{ color: "#fb923c" }} />,
};

type UnifiedTask = {
  key: string;
  label: string;
  sub?: string;
  daysUntil: number;       // negative = overdue
  urgent?: boolean;
  href?: string;
  farmTaskId?: string;     // present if can be checked off
  iconKind: string;
  taskType?: string | null;
  estimatedMinutes?: number | null;
  estimatedCostDkk?: number | null;
  bedPlantingId?: string | null;
  dueDate?: string | null;
  howTo?: string;
  group?: TaskGroup;
};


/**
 * Alle typer opgaver samlet i én liste (flokflytning, høst, plantning/så/udplant, indkøb, manuelle opgaver),
 * delt i "i dag og forfaldne" og "kommende". Bruges af både Dashboard og Drift, så de altid viser det samme.
 */
export async function loadUnifiedTasks(supabase: SupabaseClient, farmId: string) {
  const today = startOfDay(new Date());
  const month = today.getMonth() + 1;
  const lookaheadDate = toISODate(addDays(today, 14));

  const [
    { data: activeGrazing },
    { data: flockAnimals },
    { data: farmTasks },
    { data: upcomingHarvests },
  ] = await Promise.all([
    supabase
      .from("grazing_records")
      .select("id, start_date, flock_id, flock:flocks(id,name,species), section:sections(id,name,area_ha)")
      .eq("farm_id", farmId)
      .is("end_date", null)
      .order("start_date"),
    supabase
      .from("animals")
      .select("flock_id")
      .eq("farm_id", farmId)
      .eq("status", "active")
      .not("flock_id", "is", null),
    // farm_tasks: pending, due within 14 days or overdue
    supabase
      .from("farm_tasks")
      .select("id, title, notes, due_date, due_date_end, timing_type, category, source_type, task_type, estimated_minutes, estimated_cost_dkk, bed_planting_id")
      .eq("farm_id", farmId)
      .eq("status", "pending")
      .or(`due_date.lte.${lookaheadDate},due_date.is.null`)
      .order("due_date", { nullsFirst: false }),
    // Plantinger med høst inden for 14 dage
    supabase
      .from("bed_plantings")
      .select("id, crop_name, variety, expected_harvest_at, bed_id, beds(name)")
      .eq("farm_id", farmId)
      .not("status", "in", "(fjernet,høstet)")
      .not("expected_harvest_at", "is", null)
      .lte("expected_harvest_at", lookaheadDate)
      .order("expected_harvest_at"),
  ]);

  const animalCountByFlock = (flockAnimals ?? []).reduce<Record<string, number>>((acc, a) => {
    if (a.flock_id) acc[a.flock_id] = (acc[a.flock_id] ?? 0) + 1;
    return acc;
  }, {});

  // Build unified task list
  const allTasks: UnifiedTask[] = [];

  // 1. Rotation tasks — først rotationsplanen (hvis den er implementeret), ellers de beregnede flytninger
  const plan = await loadPlannedMoves(supabase, farmId, toISODate(today));
  for (const m of plan.moves) {
    const du = Math.max(daysUntil(m.date, today), m.overdue ? -1 : 0);
    if (du > 14) continue;
    allTasks.push({
      key: `rotation-plan-${m.flockId}-${m.date}`,
      label: moveLabel(m),
      sub: m.overdue ? `Skulle være sket ${fmtShort(m.date)}` : du === 0 ? "Planlagt i dag" : du === 1 ? "Planlagt i morgen" : `Planlagt ${fmtShort(m.date)}`,
      daysUntil: m.overdue ? -1 : du, urgent: m.overdue,
      href: "/rotation", iconKind: "rotation",
    });
  }
  for (const record of activeGrazing ?? []) {
    const flock = record.flock as unknown as { id: string; name: string; species: string | null } | null;
    const section = record.section as unknown as { id: string; name: string; area_ha: number } | null;
    if (!flock || !section || plan.flocksWithPlan.has(flock.id)) continue;

    const animalCount = animalCountByFlock[flock.id] ?? 0;
    const daysGrazing = daysSince(record.start_date);
    const rec = getGrazingRecommendation(section.area_ha, animalCount, daysGrazing, month, flock.species ?? "sheep");

    if (rec.shouldMove) {
      allTasks.push({
        key: `rotation-${record.id}`,
        label: `Flyt ${flock.name}`,
        sub: `${daysGrazing} dage på "${section.name}" — tid til næste sektion`,
        daysUntil: 0,
        urgent: true,
        href: "/rotation",
        iconKind: "rotation",
      });
    } else {
      const startDate = startOfDay(new Date(record.start_date));
      const moveDate = addDays(startDate, rec.grazeDays);
      const du = Math.round((moveDate.getTime() - today.getTime()) / 86400000);
      if (du <= 14 && moveDate >= today) {
        allTasks.push({
          key: `rotation-planned-${record.id}`,
          label: `Flyt ${flock.name}`,
          sub: `Planlagt flytning fra "${section.name}" ${du === 0 ? "i dag" : du === 1 ? "i morgen" : `om ${du} dage`}`,
          daysUntil: du,
          href: "/rotation",
          iconKind: "rotation",
        });
      }
    }
  }

  // 2. Upcoming harvests from bed_plantings
  for (const p of upcomingHarvests ?? []) {
    if (!p.expected_harvest_at) continue;
    const du = daysUntil(p.expected_harvest_at, today);
    const bedName = (p.beds as unknown as { name: string } | null)?.name;
    allTasks.push({
      key: `harvest-${p.id}`,
      label: `Høst: ${p.crop_name}${p.variety ? ` · ${p.variety}` : ""}`,
      sub: bedName
        ? `${bedName} · ${du < 0 ? `${Math.abs(du)} dage forsinket` : du === 0 ? "i dag" : `${fmtShort(p.expected_harvest_at)}`}`
        : du === 0 ? "i dag" : du < 0 ? `${Math.abs(du)} dage forsinket` : fmtShort(p.expected_harvest_at),
      daysUntil: du,
      urgent: du <= 0,
      href: `/operations/economy?planting=${p.id}`,
      iconKind: "harvest",
    });
  }

  // 3. Manual farm_tasks
  const infos = await fetchTaskInfos(supabase, farmTasks ?? []);
  const { groups, leftoverIds } = buildTaskGroups(
    (farmTasks ?? []).filter(t => t.due_date).map(t => ({
      id: t.id, title: t.title, notes: t.notes, task_type: t.task_type, bed_planting_id: t.bed_planting_id,
      due_date: t.due_date as string, due_date_end: (t as any).due_date_end ?? null,
      estimated_minutes: t.estimated_minutes, estimated_cost_dkk: t.estimated_cost_dkk,
    })), infos);
  for (const g of groups) {
    // En opgave med et vindue er først forfalden, når vinduet er slut; mens det er åbent, hører den til i dag
    const endDu = daysUntil(g.dueDateEnd ?? g.dueDate, today);
    const du = endDu < 0 ? endDu : Math.max(daysUntil(g.dueDate, today), 0);
    allTasks.push({
      key: `group-${g.key}`,
      label: g.title,
      daysUntil: du,
      urgent: endDu < 0,
      iconKind: "jordbrug",
      group: g,
    });
  }

  for (const t of (farmTasks ?? []).filter(t => !t.due_date || leftoverIds.has(t.id))) {
    // Med et vindue (due_date_end) er opgaven først forfalden, når vinduet er slut
    const deadline = (t as { due_date_end?: string | null }).due_date_end ?? t.due_date;
    const endDu = deadline ? daysUntil(deadline, today) : 99;
    const startDu = t.due_date ? daysUntil(t.due_date, today) : 99;
    const du = !t.due_date ? 99 : endDu < 0 ? endDu : Math.max(startDu, 0);
    const windowText = t.due_date && deadline && deadline !== t.due_date && endDu >= 0
      ? (startDu <= 0 ? `Senest ${fmtShort(deadline)}` : `${fmtShort(t.due_date)} – ${fmtShort(deadline)}`)
      : null;
    allTasks.push({
      key: `task-${t.id}`,
      label: t.title,
      sub: t.due_date && endDu < 0
        ? `Frist ${fmtShort(deadline!)} — ${Math.abs(endDu)} dage forsinket${t.notes ? ` — ${t.notes}` : ""}`
        : windowText
          ? (t.notes ? `${windowText} — ${t.notes}` : windowText)
          : t.notes
            ? t.notes
            : t.due_date
              ? (du === 0 ? "I dag" : `${fmtShort(t.due_date)}`)
              : undefined,
      daysUntil: du,
      urgent: !!t.due_date && endDu < 0,
      farmTaskId: t.id,
      iconKind: t.category ?? "andet",
      taskType: t.task_type,
      estimatedMinutes: t.estimated_minutes,
      estimatedCostDkk: t.estimated_cost_dkk,
      bedPlantingId: t.bed_planting_id,
      dueDate: t.due_date,
      howTo: infos[t.id]?.text,
    });
  }

  // Split into today/urgent vs upcoming
  allTasks.sort((a, b) => a.daysUntil - b.daysUntil);
  const todayTasks    = allTasks.filter(t => t.daysUntil <= 0);
  const upcomingTasks = allTasks.filter(t => t.daysUntil > 0);

  const activeFlockCount = (activeGrazing ?? []).length;

  return { today, todayTasks, upcomingTasks, activeFlockCount, upcomingHarvests: upcomingHarvests ?? [] };
}

export { TaskRow };
export type { UnifiedTask };

// ── Inline task row — server-renderable shell, check button is client ──
function TaskRow({ task, today: isToday }: { task: UnifiedTask; today: boolean }) {
  if (task.group) return <TaskGroupCard group={task.group} urgent={task.urgent} />;
  const icon = CATEGORY_ICON[task.iconKind] ?? CATEGORY_ICON.andet;

  const inner = (
    <div
      className="flex items-start gap-3 rounded-xl p-3 transition-colors"
      style={{
        background: task.urgent
          ? "rgba(196,98,42,0.10)"
          : isToday
          ? "rgba(255,255,255,0.04)"
          : "transparent",
      }}
    >
      {/* Check circle (client) or icon */}
      {task.farmTaskId ? (
        <CheckTaskButton
          taskId={task.farmTaskId}
          taskType={task.taskType}
          estimatedMinutes={task.estimatedMinutes}
          estimatedCostDkk={task.estimatedCostDkk}
          bedPlantingId={task.bedPlantingId}
          dueDate={task.dueDate}
        />
      ) : (
        <span className="flex-shrink-0 mt-0.5">{icon}</span>
      )}

      <div className="flex-1 min-w-0">
        <p className={`text-sm font-semibold leading-snug ${isToday ? "text-earth-50" : "text-earth-200"}`}>
          {task.label}
        </p>
        {task.sub && (
          <p className="text-xs text-earth-300 mt-0.5 leading-snug whitespace-pre-line">{task.sub}</p>
        )}
        <HowTo text={task.howTo} />
      </div>

      {task.urgent && isToday && (
        <span className="text-[10px] font-semibold bg-clay-500 text-white rounded-full px-2 py-0.5 flex-shrink-0 mt-0.5"
          style={{ background: "var(--clay, #c4622a)" }}>
          Nu
        </span>
      )}
      {!task.urgent && task.daysUntil > 0 && (
        <span className="text-[10px] text-earth-500 flex-shrink-0 mt-1">
          {task.daysUntil === 1 ? "i morgen" : `om ${task.daysUntil}d`}
        </span>
      )}
    </div>
  );

  return task.href ? (
    <Link href={task.href} className="block hover:brightness-110 transition-all">
      {inner}
    </Link>
  ) : (
    inner
  );
}
