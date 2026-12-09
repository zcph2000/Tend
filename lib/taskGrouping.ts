// Samler dagens så-/udplantningsopgaver på tværs af bede til én gruppe, så der står "Udplant 27. april"
// i stedet for en opgave pr. bed. Opgaverne er stadig én pr. bed i databasen, så hver del kan krydses af for sig.
import type { TaskInfo } from "@/lib/plantingHowTo";

export type GroupableTask = {
  taskId: string;
  taskType: string;            // udplantning | såning
  bedPlantingId: string;
  dueDate: string;             // YYYY-MM-DD
  dueDateEnd?: string | null;
  estimatedMinutes?: number | null;
  info: TaskInfo;
};

export type TaskGroup = {
  key: string;
  kind: string;                // "Udplant" | "Så direkte" | "Sæt til at spire"
  taskType: string;
  dueDate: string;
  dueDateEnd: string | null;
  items: GroupableTask[];
};

export function groupKind(taskType: string, method: string | null): string {
  if (taskType === "udplantning") return "Udplant";
  return method === "direkte_sået" ? "Så direkte" : "Sæt til at spire";
}

/** Grupperer efter slags + dato + vindue. Rækkefølgen følger første forekomst. */
export function buildGroups(tasks: GroupableTask[]): TaskGroup[] {
  const map = new Map<string, TaskGroup>();
  for (const t of tasks) {
    const kind = groupKind(t.taskType, t.info.method);
    const key = `${kind}|${t.dueDate}|${t.dueDateEnd ?? ""}`;
    const g = map.get(key) ?? { key, kind, taskType: t.taskType, dueDate: t.dueDate, dueDateEnd: t.dueDateEnd ?? null, items: [] };
    g.items.push(t);
    map.set(key, g);
  }
  for (const g of map.values()) {
    g.items.sort((a, b) =>
      (a.info.crop + (a.info.variety ?? "")).localeCompare(b.info.crop + (b.info.variety ?? ""), "da")
      || (a.info.bedName ?? "").localeCompare(b.info.bedName ?? "", "da", { numeric: true }));
  }
  return [...map.values()];
}

/** Deler opgaver i grupper (mindst 2 ens) og resten (vises som almindelige rækker). */
export function splitGroupable(tasks: GroupableTask[]): { groups: TaskGroup[]; singleIds: Set<string> } {
  const all = buildGroups(tasks);
  const groups = all.filter(g => g.items.length >= 2);
  const singleIds = new Set(all.filter(g => g.items.length < 2).flatMap(g => g.items.map(i => i.taskId)));
  return { groups, singleIds };
}
