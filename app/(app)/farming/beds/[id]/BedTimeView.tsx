"use client";

import { useMemo, useState } from "react";
import BedLayoutSVG from "./BedLayoutSVG";
import SeasonStrip, { type StripRow } from "../SeasonStrip";
import { zoneColor, type PlantingZone } from "@/lib/bedPlantingLayout";
import { activeInMonth, defaultMonth, monthLabel, shortDate } from "@/lib/plantingTimeline";

export type TimedZone = { zone: PlantingZone; start: string | null; end: string | null };

/**
 * Bedvisning med tid: sæsonlinjen øverst viser hvornår hvad står i bedet, og tegningen viser kun
 * det, der står i bedet i den valgte måned — så partier efter hinanden ikke tegnes oven i hinanden.
 */
export default function BedTimeView({
  bedLengthM, bedWidthM, items,
}: {
  bedLengthM: number;
  bedWidthM: number;
  items: TimedZone[];
}) {
  const now = new Date();
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const [month, setMonth] = useState<string | null>(() => defaultMonth(items, todayKey));

  const rows: StripRow[] = useMemo(() => {
    const map = new Map<string, StripRow>();
    for (const it of items) {
      const key = `${it.zone.cropName}|${it.zone.varietyName ?? ""}`;
      const row = map.get(key) ?? {
        key, color: zoneColor(it.zone.family), bars: [],
        label: it.zone.cropName + (it.zone.varietyName ? ` · ${it.zone.varietyName}` : ""),
      };
      row.bars.push({ start: it.start, end: it.end });
      map.set(key, row);
    }
    return [...map.values()];
  }, [items]);

  const visible = month ? items.filter(it => activeInMonth(it, month)) : items;

  return (
    <div className="space-y-3">
      <SeasonStrip rows={rows} highlightMonth={month} onPickMonth={setMonth} />

      {month && (
        <p className="text-[11px] text-earth-500">
          Står i bedet i {monthLabel(month, true)}: {visible.length === 0 ? "ingenting" : `${visible.length} ${visible.length === 1 ? "plantning" : "plantninger"}`}
          {" "}· tryk på en måned for at se en anden
        </p>
      )}

      {visible.length > 0 ? (
        <BedLayoutSVG bedLengthM={bedLengthM} bedWidthM={bedWidthM} zones={visible.map(v => v.zone)} />
      ) : (
        <p className="text-xs text-earth-600">Bedet er tomt i denne måned.</p>
      )}

      {visible.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1">
          {visible.map(v => (
            <span key={v.zone.id} className="flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full"
              style={{ background: `${zoneColor(v.zone.family)}22`, color: zoneColor(v.zone.family) }}>
              ● {v.zone.cropName}{v.zone.varietyName ? ` · ${v.zone.varietyName}` : ""}
              {(v.start || v.end) && <span style={{ opacity: 0.75 }}> · {shortDate(v.start)}{v.start && v.end ? "–" : ""}{shortDate(v.end)}</span>}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
