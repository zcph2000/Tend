// "Sådan gør du" til så- og udplantningsopgaver: antal, bed og afstande regnet ud af plantningens egne tal
// lige nu, så teksten aldrig bliver forældet, hvis plantningen rettes bagefter.
import { calcLayout } from "@/lib/bedPlantingLayout";

export type HowToPlanting = {
  crop_name: string;
  variety: string | null;
  method: string | null;
  quantity_plants: number | null;
  row_spacing_cm: number | null;
  plant_spacing_cm: number | null;
  zone_length_m: number | null;
  bed_offset_m: number | null;
  bedName: string | null;
  bedWidthM: number | null;
  bedLengthM: number | null;
  locationType?: string | null;
  /** Plantningens egen note og sortens plejenote fra kataloget — vises under så-/udplantning */
  notes?: string | null;
  varietyCare?: string | null;
  /** Gårdens egen note til sorten (variety_farm_notes) */
  farmVarietyNote?: string | null;
};

const num = (n: number) => n.toLocaleString("da-DK", { maximumFractionDigits: 2 });
const LOCATION: Record<string, string> = { polytunnel: "polytunnel", drivhus_opvarmet: "drivhus" };

/** Sortens plejenote fra kataloget og plantningens egen note */
function noteLines(p: HowToPlanting): string[] {
  const out: string[] = [];
  if (p.varietyCare) out.push(`Om sorten: ${p.varietyCare.length > 420 ? `${p.varietyCare.slice(0, 420).trimEnd()}…` : p.varietyCare}`);
  if (p.farmVarietyNote) out.push(`Din note til sorten: ${p.farmVarietyNote}`);
  if (p.notes) out.push(`Din note: ${p.notes}`);
  return out;
}

/** Linjer til udfoldningen. Tom liste, hvis opgaven ikke er en så-/udplantningsopgave. */
export function howToLines(taskType: string | null | undefined, p: HowToPlanting): string[] {
  if (taskType !== "udplantning" && taskType !== "såning" && taskType !== "høst") return [];
  const name = `${p.crop_name}${p.variety ? ` · ${p.variety}` : ""}`;
  const where = p.bedName
    ? `${p.bedName}${p.locationType && LOCATION[p.locationType] && !p.bedName.toLowerCase().includes(LOCATION[p.locationType]) ? ` (${LOCATION[p.locationType]})` : ""}`
    : null;
  const lines: string[] = [];

  if (taskType === "høst") {
    lines.push(`Høst ${name}${where ? ` i ${where}` : ""}${p.quantity_plants ? ` (${p.quantity_plants} planter)` : ""}.`);
    lines.push("Høst løbende, efterhånden som det er modent. Log den høstede mængde bagefter.");
    return lines;
  }

  const layout = p.bedWidthM && p.row_spacing_cm && p.plant_spacing_cm
    ? calcLayout(p.bedWidthM, {
        zoneLengthM: p.zone_length_m ?? p.bedLengthM ?? 0,
        rowSpacingCm: p.row_spacing_cm,
        plantSpacingCm: p.plant_spacing_cm,
      })
    : null;
  const rows = layout?.rows ?? 0;

  const direct = taskType === "såning" && p.method === "direkte_sået";
  const indoor = taskType === "såning" && !direct;

  if (indoor) {
    lines.push(`${name}${p.quantity_plants ? `: ${p.quantity_plants} planter` : ""} sås indendørs${where ? ` til ${where}` : ""}.`);
    return [...lines, ...noteLines(p)];
  }

  if (direct) {
    lines.push(`Så ${name}${where ? ` i ${where}` : ""}.`);
    if (p.row_spacing_cm) lines.push(`${rows > 0 ? `${rows} ${rows === 1 ? "række" : "rækker"} med ` : "Rækkeafstand "}${p.row_spacing_cm} cm mellem rækkerne.`);
    if (p.plant_spacing_cm) lines.push(`Tynd til ca. ${p.plant_spacing_cm} cm mellem planterne i rækken.`);
    if (p.quantity_plants) lines.push(`Der skal i alt blive ca. ${p.quantity_plants} planter.`);
  } else {
    lines.push(`${p.quantity_plants ? `${p.quantity_plants} planter` : "Planter"}: ${name}${where ? ` i ${where}` : ""}.`);
    if (p.plant_spacing_cm) lines.push(`Sæt dem med ca. ${p.plant_spacing_cm} cm mellem planterne i rækken.`);
    if (p.row_spacing_cm) {
      lines.push(rows > 0
        ? `${rows} ${rows === 1 ? "række" : "rækker"}${rows > 1 ? ` med ${p.row_spacing_cm} cm mellem rækkerne` : ""} (bedet er ${num(p.bedWidthM ?? 0)} m bredt).`
        : `${p.row_spacing_cm} cm mellem rækkerne.`);
    }
  }

  if (p.bedLengthM && p.zone_length_m && p.zone_length_m < p.bedLengthM - 0.01) {
    lines.push(`Stykket er ${num(p.zone_length_m)} m langt${p.bed_offset_m ? `, ${num(p.bed_offset_m)} m fra bedets start` : ""}.`);
  }
  if (!p.row_spacing_cm && !p.plant_spacing_cm) lines.push("Afstande er ikke angivet — tilføj dem under Rediger på plantningen.");
  return [...lines, ...noteLines(p)];
}

type Sb = { from: (t: string) => any };

export type TaskInfo = {
  text: string;
  crop: string;
  variety: string | null;
  bedName: string | null;
  qty: number | null;
  method: string | null;
};

/** Henter plantningerne og returnerer oplysninger pr. opgave-id (kun så-/udplantningsopgaver med en plantning). */
export async function fetchTaskInfos(
  supabase: Sb,
  tasks: { id: string; task_type?: string | null; bed_planting_id?: string | null }[],
): Promise<Record<string, TaskInfo>> {
  const wanted = tasks.filter(t => t.bed_planting_id && (t.task_type === "udplantning" || t.task_type === "såning" || t.task_type === "høst" || t.task_type === "pleje"));
  if (wanted.length === 0) return {};
  const ids = [...new Set(wanted.map(t => t.bed_planting_id as string))];
  const byId = new Map<string, HowToPlanting>();
  const varietyOf = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await supabase.from("bed_plantings")
      .select("id, variety_id, crop_name, variety, method, quantity_plants, row_spacing_cm, plant_spacing_cm, zone_length_m, bed_offset_m, notes, beds(name, width_m, length_m, location_type), crop_varieties(care_notes)")
      .in("id", ids.slice(i, i + 100));
    for (const r of (data ?? []) as any[]) {
      if (r.variety_id) varietyOf.set(r.id, r.variety_id);
      const bed = Array.isArray(r.beds) ? r.beds[0] : r.beds;
      byId.set(r.id, {
        crop_name: r.crop_name, variety: r.variety, method: r.method, quantity_plants: r.quantity_plants,
        row_spacing_cm: r.row_spacing_cm, plant_spacing_cm: r.plant_spacing_cm,
        zone_length_m: r.zone_length_m, bed_offset_m: r.bed_offset_m,
        bedName: bed?.name ?? null, bedWidthM: bed?.width_m ?? null, bedLengthM: bed?.length_m ?? null,
        locationType: bed?.location_type ?? null,
        notes: r.notes ?? null,
        varietyCare: (Array.isArray(r.crop_varieties) ? r.crop_varieties[0] : r.crop_varieties)?.care_notes ?? null,
      });
    }
  }
  // Gårdens egne noter til sorterne (tabellen findes først efter migreringen — fejl behandles som ingen)
  const varietyIds = [...new Set(varietyOf.values())];
  if (varietyIds.length > 0) {
    const { data: notes } = await supabase.from("variety_farm_notes").select("variety_id, notes").in("variety_id", varietyIds);
    const noteBy = new Map(((notes ?? []) as { variety_id: string; notes: string | null }[]).map(n => [n.variety_id, n.notes]));
    for (const [pid, vid] of varietyOf) { const p = byId.get(pid); if (p) p.farmVarietyNote = noteBy.get(vid) ?? null; }
  }
  const out: Record<string, TaskInfo> = {};
  for (const t of wanted) {
    const p = byId.get(t.bed_planting_id as string);
    if (!p) continue;
    const lines = howToLines(t.task_type, p);
    // Plejeopgaver har deres tekst i opgavens egen note; her skal der kun være en oplysning til grupperingen
    if (lines.length || t.task_type === "pleje") out[t.id] = { text: lines.join("\n"), crop: p.crop_name, variety: p.variety, bedName: p.bedName, qty: p.quantity_plants, method: p.method };
  }
  return out;
}

/** Kun teksten pr. opgave-id. */
export async function fetchHowTos(
  supabase: Sb,
  tasks: { id: string; task_type?: string | null; bed_planting_id?: string | null }[],
): Promise<Record<string, string>> {
  const infos = await fetchTaskInfos(supabase, tasks);
  return Object.fromEntries(Object.entries(infos).map(([id, i]) => [id, i.text]));
}
