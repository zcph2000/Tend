"use client";

import { useState } from "react";
import CheckTaskButton from "@/app/(app)/operations/CheckTaskButton";
import HowTo from "@/components/ui/HowTo";

export type ListTask = {
  id: string;
  title: string;
  notes: string | null;
  due_date: string | null;
  task_type: string | null;
  estimated_minutes: number | null;
  estimated_cost_dkk: number | null;
  bed_planting_id: string | null;
};

function fmt(d: string) {
  return new Date(d).toLocaleDateString("da-DK", { day: "numeric", month: "short" });
}

/** Ventende opgaver: det forfaldne og de næste få vises, resten ligger bag "Vis alle". */
export default function TaskList({ tasks, howTos = {}, initialCount = 5 }: { tasks: ListTask[]; howTos?: Record<string, string>; initialCount?: number }) {
  const [all, setAll] = useState(false);
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const overdue = tasks.filter(t => t.due_date && t.due_date < today);
  const rest = tasks.filter(t => !(t.due_date && t.due_date < today));
  const visible = all ? tasks : [...overdue, ...rest.slice(0, initialCount)];
  const hidden = tasks.length - visible.length;

  return (
    <div className="space-y-2">
      {visible.map(t => (
        <div key={t.id} className="flex items-start gap-2.5">
          <CheckTaskButton taskId={t.id} taskType={t.task_type} estimatedMinutes={t.estimated_minutes}
            estimatedCostDkk={t.estimated_cost_dkk} bedPlantingId={t.bed_planting_id} dueDate={t.due_date} />
          <div className="flex-1 min-w-0">
            <p className="text-sm text-earth-100 leading-tight">{t.title}</p>
            <p className="text-[11px] mt-0.5" style={{ color: t.due_date && t.due_date < today ? "#f87171" : "var(--text-subtle, #7a7364)" }}>
              {t.due_date ? fmt(t.due_date) : "Ingen dato"}
              {t.due_date && t.due_date < today ? " · forfalden" : ""}
              {t.estimated_minutes ? ` · ~${t.estimated_minutes} min` : ""}
            </p>
            {t.notes && <p className="text-[11px] text-earth-400 mt-0.5 italic whitespace-pre-line">{t.notes}</p>}
            <HowTo text={howTos[t.id]} />
          </div>
        </div>
      ))}
      {(hidden > 0 || (all && tasks.length > initialCount)) && (
        <button type="button" onClick={() => setAll(a => !a)}
          className="text-[11px] text-earth-400 hover:text-earth-200 underline">
          {all ? "Vis færre" : `Vis alle (${tasks.length})`}
        </button>
      )}
    </div>
  );
}
