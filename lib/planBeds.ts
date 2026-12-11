import type { BedOption } from "@/lib/cropPlanning";
import { dateToWeek } from "@/lib/cropTiming";
import type { PlanBed, BusyBlock } from "@/lib/timePlanner";

/**
 * Gør bedene klar til tidsplanlæggeren. Eksisterende plantninger (ikke fjernet/høstet) optager deres zone
 * i den periode de står der — har de ingen datoer, regnes de kun med hvis de hører til planlægningsåret.
 */
export function toPlanBeds(beds: BedOption[], year: number, includeExisting: boolean): { beds: PlanBed[]; existingCount: number } {
  let existingCount = 0;
  const out: PlanBed[] = beds
    .filter(b => (b.length_m ?? 0) > 0)
    .map(b => {
      const busy: BusyBlock[] = [];
      if (includeExisting) {
        for (const p of b.bed_plantings ?? []) {
          if (p.status === "fjernet" || p.status === "høstet") continue;
          const startDate = p.transplanted_at ?? p.sowed_at ?? null;
          let from: number, to: number;
          if (p.is_perennial) {
            // Flerårig: står der hele året fra den er plantet (eller altid, hvis den allerede stod der før planlægningsåret)
            from = startDate ? Math.max(-12, dateToWeek(year, startDate)) : -12; to = 60;
          } else if (startDate) {
            from = dateToWeek(year, startDate);
            to = p.expected_harvest_at ? dateToWeek(year, p.expected_harvest_at) + 4 : from + 20;
          } else if (p.season === year) {
            from = -12; to = 60;
          } else continue;
          if (to < -12 || from > 60) continue;
          const startM = p.bed_offset_m ?? 0;
          const len = p.zone_length_m ?? (b.length_m ?? 0);
          busy.push({ fromWeek: from, toWeek: to, startM, endM: startM + len });
          existingCount++;
        }
      }
      return {
        id: b.id,
        // Bedets eget navn indeholder ofte allerede sektionen ("NORDFOLD SYD — Bed 23") — så sættes den ikke foran igen
        name: b.bed_sections?.name && !b.name.toLowerCase().startsWith(b.bed_sections.name.toLowerCase())
          ? `${b.bed_sections.name} · ${b.name}` : b.name,
        lengthM: b.length_m ?? 0,
        widthM: b.width_m ?? 1.2,
        warm: b.location_type === "polytunnel",
        busy,
        section: b.bed_sections?.name ?? undefined,
      };
    });
  return { beds: out, existingCount };
}
