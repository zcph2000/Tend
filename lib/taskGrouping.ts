// Samler ensartede opgaver til én overskrift ("Udplant 27. april", "Forspir 12. april"), som foldes ud til afgrøde og
// sort/bed. Databasen har stadig én opgave pr. plantning, så hver del kan krydses af for sig. De samlede opgaver
// (forspiring pr. dato, frøindkøb) er én opgave med en liste i notes; den listes linjer foldes også ud pr. sort.
import type { TaskInfo } from "@/lib/plantingHowTo";
import { SEED_BUFFER } from "@/lib/seedShoppingList";

export type GroupItem = {
  /** Sat, når rækken har sin egen afkrydsning (en opgave pr. bed). Ikke for linjer i en samlet opgave. */
  taskId: string | null;
  taskType: string | null;
  bedPlantingId: string | null;
  dueDate: string;
  dueDateEnd: string | null;
  estimatedMinutes?: number | null;
  crop: string;
  variety: string | null;
  bedName: string | null;
  qty: number | null;
  text: string;
  method: string | null;
  link?: { label: string; href: string };
};

export type TaskGroup = {
  key: string;
  kind: string;                // Udplant | Så direkte | Sæt til at spire | Høst | Forspir | Køb frø
  title: string;
  taskType: string | null;
  dueDate: string;
  dueDateEnd: string | null;
  items: GroupItem[];
  /** For samlede opgaver: hele opgaven afkrydses ét sted. */
  wholeTask?: { taskId: string; taskType: string | null; estimatedMinutes?: number | null; estimatedCostDkk?: number | null };
};

/** De felter om en opgave, grupperingen skal bruge. */
export type RawTask = {
  id: string;
  title: string;
  notes?: string | null;
  task_type?: string | null;
  bed_planting_id?: string | null;
  due_date: string;
  due_date_end?: string | null;
  estimated_minutes?: number | null;
  estimated_cost_dkk?: number | null;
};

const MONTHS = ["januar", "februar", "marts", "april", "maj", "juni", "juli", "august", "september", "oktober", "november", "december"];
export function fmtLong(date: string): string {
  const [, m, d] = date.split("-").map(Number);
  return `${d}. ${MONTHS[m - 1]}`;
}

export function groupKind(taskType: string, method: string | null, title?: string): string {
  // Plejeopgaver ("Knib toppen — Løvemund — Bed 4") samles pr. trin: overskriften er trinnets navn
  if (taskType === "pleje" && title) return title.split(" — ")[0].trim();
  if (taskType === "udplantning") return "Udplant";
  if (taskType === "høst") return "Høst";
  return method === "direkte_sået" ? "Så direkte" : "Sæt til at spire";
}

const splitLabel = (label: string): { crop: string; variety: string | null } => {
  const i = label.indexOf(" · ");
  return i < 0 ? { crop: label.trim(), variety: null } : { crop: label.slice(0, i).trim(), variety: label.slice(i + 3).trim() };
};

/** Er det en samlet opgave fra sæsonplanen (liste i notes, ikke knyttet til et bed)? */
export function wideKind(t: { title: string; task_type?: string | null; bed_planting_id?: string | null; notes?: string | null }): "Forspir" | "Køb frø" | null {
  if (t.bed_planting_id || !t.notes) return null;
  if (t.task_type === "såning" && /^Forspir /.test(t.title)) return "Forspir";
  if (t.task_type === "indkøb" && /^Køb sæsonens frø/.test(t.title)) return "Køb frø";
  return null;
}

function wideGroup(t: RawTask, kind: "Forspir" | "Køb frø"): TaskGroup | null {
  const items: GroupItem[] = [];
  for (const line of (t.notes ?? "").split("\n")) {
    const m = /^(.+): (\d+) (planter|frø)$/.exec(line.trim());
    if (!m) continue;
    const { crop, variety } = splitLabel(m[1]);
    const qty = Number(m[2]);
    items.push({
      taskId: null, taskType: t.task_type ?? null, bedPlantingId: null, dueDate: t.due_date, dueDateEnd: t.due_date_end ?? null,
      crop, variety, bedName: null, qty, method: null,
      text: kind === "Forspir"
        ? `${qty} planter af ${m[1]}.\nSå ca. ${Math.ceil(qty * SEED_BUFFER)} frø (30 % ekstra til udfald) og sæt dem til at spire.`
        : `Køb ${qty} frø af ${m[1]}.\nTjek frølageret først, så du ikke køber det, du allerede har.`,
    });
  }
  if (items.length === 0) return null;
  return {
    key: `wide-${t.id}`, kind, title: t.title, taskType: t.task_type ?? null, dueDate: t.due_date, dueDateEnd: null, items,
    wholeTask: { taskId: t.id, taskType: t.task_type ?? null, estimatedMinutes: t.estimated_minutes, estimatedCostDkk: t.estimated_cost_dkk },
  };
}

/**
 * Bygger grupper af en dags (eller en periodes) opgaver.
 * - Så-/udplantnings- og høstopgaver samles pr. slags, hvis der er mindst to (`dayKey` sætter samlet dato, ellers opgavens egen).
 * - Samlede opgaver (forspiring pr. dato, frøindkøb) bliver altid til en gruppe pr. opgave.
 * Opgaver, der ikke er i en gruppe, returneres i `leftoverIds` og vises som almindelige rækker.
 */
export function buildTaskGroups(
  tasks: RawTask[],
  infos: Record<string, TaskInfo>,
  opts: { dayKey?: string } = {},
): { groups: TaskGroup[]; leftoverIds: Set<string> } {
  const groups: TaskGroup[] = [];
  const buckets = new Map<string, TaskGroup>();
  const grouped = new Set<string>();

  for (const t of tasks) {
    const wk = wideKind(t);
    if (wk) {
      const g = wideGroup(t, wk);
      if (g) { groups.push(g); grouped.add(t.id); }
      continue;
    }
    const info = infos[t.id];
    if (!info || !t.bed_planting_id || !t.task_type) continue;
    const kind = groupKind(t.task_type, info.method, t.title);
    const date = opts.dayKey ?? t.due_date;
    const key = `${kind}|${date}`;
    const g = buckets.get(key) ?? { key, kind, title: `${kind} ${fmtLong(date)}`, taskType: t.task_type, dueDate: date, dueDateEnd: null, items: [] };
    g.items.push({
      taskId: t.id, taskType: t.task_type, bedPlantingId: t.bed_planting_id, dueDate: t.due_date, dueDateEnd: t.due_date_end ?? null,
      estimatedMinutes: t.estimated_minutes, crop: info.crop, variety: info.variety, bedName: info.bedName, qty: info.qty,
      text: info.text || (t.task_type === "pleje" ? t.notes ?? "" : ""), method: info.method,
      link: t.task_type === "høst" ? { label: "Log den høstede mængde", href: `/operations/economy?planting=${t.bed_planting_id}` } : undefined,
    });
    buckets.set(key, g);
  }

  for (const g of buckets.values()) {
    if (g.items.length < 2) continue;
    g.items.sort((a, b) =>
      (a.crop + (a.variety ?? "")).localeCompare(b.crop + (b.variety ?? ""), "da")
      || (a.bedName ?? "").localeCompare(b.bedName ?? "", "da", { numeric: true }));
    const ends = g.items.map(i => i.dueDateEnd).filter((x): x is string => !!x).sort();
    g.dueDateEnd = ends.length && ends[ends.length - 1] !== g.dueDate ? ends[ends.length - 1] : null;
    groups.push(g);
    for (const i of g.items) if (i.taskId) grouped.add(i.taskId);
  }

  const leftoverIds = new Set(tasks.filter(t => !grouped.has(t.id)).map(t => t.id));
  return { groups, leftoverIds };
}

/** Kort tekst til månedsvisningen: "Udplant: tomat, agurk". Null hvis opgaven ikke hører til en gruppe-slags. */
export function summarizeKind(g: TaskGroup): string {
  const crops = [...new Set(g.items.map(i => i.crop.toLowerCase()))];
  const shown = crops.slice(0, 3).join(", ");
  return `${g.kind}: ${shown}${crops.length > 3 ? ` +${crops.length - 3}` : ""}`;
}
