import { createClient } from "@/lib/supabase/server";
import Link from "next/link";
import {
  RefreshCw, PawPrint, Leaf, Sprout, Calendar, CheckCircle,
  ChevronRight, Scissors, Shovel, ClipboardList, Euro, BarChart2,
} from "lucide-react";
import { loadUnifiedTasks, TaskRow } from "./UnifiedTasks";

const DA_DAYS   = ["Søndag","Mandag","Tirsdag","Onsdag","Torsdag","Fredag","Lørdag"];
const DA_MONTHS = ["januar","februar","marts","april","maj","juni","juli","august","september","oktober","november","december"];

function formatDate(d: Date) {
  return `${DA_DAYS[d.getDay()]} ${d.getDate()}. ${DA_MONTHS[d.getMonth()]}`;
}

export default async function DriftPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  const { data: farm } = await supabase
    .from("farms").select("id").eq("user_id", user!.id).single();

  if (!farm) {
    return (
      <div className="card text-center py-8">
        <p className="text-earth-300 text-sm">Opret din gård i Indstillinger først</p>
      </div>
    );
  }

  const { today, todayTasks, upcomingTasks, activeFlockCount, upcomingHarvests } = await loadUnifiedTasks(supabase, farm.id);
  const [{ data: fields }, { data: sections }] = await Promise.all([
    supabase.from("fields").select("id").eq("farm_id", farm.id),
    supabase.from("sections").select("id").eq("farm_id", farm.id),
  ]);

  // Jordbrug status
  const { count: bedCount } = await supabase
    .from("beds").select("id", { count: "exact", head: true })
    .eq("farm_id", farm.id);
  const activePlantingCount = (upcomingHarvests ?? []).length; // proxy — harvests within 14d

  return (
    <div className="space-y-4">

      {/* ── Dagens gøremål ── */}
      <div className="card space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-earth-50">Dagens gøremål</h2>
          <span className="text-xs text-earth-200">{formatDate(today)}</span>
        </div>

        {todayTasks.length > 0 ? (
          <div className="space-y-2">
            {todayTasks.map(task => (
              <TaskRow key={task.key} task={task} today />
            ))}
          </div>
        ) : (
          <div className="rounded-xl px-4 py-3 flex items-center gap-3" style={{ background: "rgba(99,107,60,0.15)" }}>
            <CheckCircle size={20} className="text-grass-400 flex-shrink-0" style={{ color: "#a3e635" }} />
            <p className="text-sm font-medium" style={{ color: "#a3e635" }}>Alt ser godt ud i dag</p>
          </div>
        )}

        {/* Kommende opgaver (næste 14 dage) */}
        {upcomingTasks.length > 0 && (
          <div className="pt-1 border-t border-white/5">
            <p className="text-[10px] text-earth-600 uppercase tracking-widest font-semibold mb-2">Kommende</p>
            <div className="space-y-1.5">
              {upcomingTasks.slice(0, 5).map(task => (
                <TaskRow key={task.key} task={task} today={false} />
              ))}
              {upcomingTasks.length > 5 && (
                <details className="group">
                  <summary className="list-none cursor-pointer text-xs text-earth-300 hover:text-earth-100 px-3 py-1.5 select-none">
                    <span className="group-open:hidden">Vis alle {upcomingTasks.length} kommende ›</span>
                    <span className="hidden group-open:inline">Vis færre ‹</span>
                  </summary>
                  <div className="space-y-1.5 mt-1.5">
                    {upcomingTasks.slice(5).map(task => (
                      <TaskRow key={task.key} task={task} today={false} />
                    ))}
                  </div>
                </details>
              )}
            </div>
          </div>
        )}

        <Link href="/operations/calendar"
          className="flex items-center justify-center gap-1.5 text-xs text-earth-200 hover:text-earth-100 transition-colors pt-1">
          <Calendar size={13} />
          <span>Se kalender med alle gøremål</span>
          <ChevronRight size={13} />
        </Link>
      </div>

      {/* ── Driftsområder ── */}
      <div>
        <p className="text-xs font-semibold text-earth-200 uppercase tracking-wide px-1 mb-2">
          Hvad skal der passes?
        </p>
        <div className="space-y-3">
          {[
            {
              href: "/rotation",
              Icon: PawPrint,
              label: "Dyr & flokke",
              description: "Se aktuel placering, flyt flokke og følg genopretning.",
              status: activeFlockCount > 0
                ? `${activeFlockCount} flok${activeFlockCount !== 1 ? "ke" : ""} i rotation`
                : "Ingen flokke i rotation",
              ready: true,
            },
            {
              href: "/farming/pastures",
              Icon: Leaf,
              label: "Marker",
              description: "Afgræsningsstatus, sektioner og hegnsopsætning.",
              status: fields?.length
                ? `${fields.length} mark${fields.length !== 1 ? "er" : ""} · ${sections?.length ?? 0} sektioner`
                : "Ingen marker oprettet",
              ready: true,
            },
            {
              href: "/farming/beds",
              Icon: Sprout,
              label: "Market garden",
              description: "Bede, plantninger, såplan og høstlog.",
              status: (bedCount ?? 0) > 0
                ? `${bedCount} bede${(upcomingHarvests?.length ?? 0) > 0 ? ` · ${upcomingHarvests!.length} høst inden for 14 dage` : ""}`
                : "Ingen bede oprettet",
              ready: true,
            },
            {
              href: "/operations/economy",
              Icon: BarChart2,
              label: "Økonomi & Admin",
              description: "Udgifter, tilskud, høstlog og EU-ansøgninger.",
              status: null,
              ready: true,
            },
          ].map((area) => (
            <Link key={area.label} href={area.href}
              className="card flex items-start gap-4 hover:brightness-110 transition-all group">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5"
                style={{ background: "rgba(99,107,60,0.20)" }}>
                <area.Icon size={20} className="text-grass-400" style={{ color: "#a3e635" }} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-semibold text-earth-50">{area.label}</p>
                  {area.status && (
                    <span className="text-[10px] font-medium bg-earth-800 text-earth-100 rounded-full px-2 py-0.5">
                      {area.status}
                    </span>
                  )}
                </div>
                <p className="text-sm text-earth-200 mt-0.5 leading-snug">{area.description}</p>
              </div>
              <ChevronRight size={18} className="text-earth-300 group-hover:text-earth-100 transition-colors flex-shrink-0 mt-1" />
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}

