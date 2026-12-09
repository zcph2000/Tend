import { monthKey, monthLabel, monthsCovered } from "@/lib/plantingTimeline";

export type StripRow = {
  key: string;
  label: string;
  color: string;
  bars: { start: string | null; end: string | null }[];
};

/** Position (0–1) af en dato på en tidslinje, hvor hver måned fylder lige meget. */
function posOf(date: string, months: string[], edge: "start" | "end"): number {
  const key = monthKey(date);
  const idx = months.indexOf(key);
  if (idx < 0) return key < months[0] ? 0 : 1;
  const [y, m, d] = date.split("-").map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const within = edge === "start" ? (d - 1) / days : d / days;
  return (idx + within) / months.length;
}

/**
 * Lille sæsonlinje: én række pr. afgrøde med farvede bjælker over månederne, så man ser hvornår hvad står i bedet.
 * Ren visning — kan bruges både i server- og klientkomponenter.
 */
export default function SeasonStrip({
  rows, highlightMonth, onPickMonth, compact = false,
}: {
  rows: StripRow[];
  highlightMonth?: string | null;
  onPickMonth?: (key: string) => void;
  compact?: boolean;
}) {
  const spans = rows.flatMap(r => r.bars);
  const months = monthsCovered(spans);
  if (months.length === 0) return null;
  const withYear = months.some(m => m.slice(0, 4) !== months[0].slice(0, 4));
  const rowH = compact ? 6 : 10;

  return (
    <div className="space-y-1">
      <div className="flex items-end gap-2">
        <div className={compact ? "w-24 flex-shrink-0" : "w-28 flex-shrink-0"} />
        <div className="flex-1 grid" style={{ gridTemplateColumns: `repeat(${months.length}, minmax(0, 1fr))` }}>
          {months.map((m, i) => {
            const active = highlightMonth === m;
            const Tag = onPickMonth ? "button" : "span";
            return (
              <Tag key={m} {...(onPickMonth ? { type: "button" as const, onClick: () => onPickMonth(m) } : {})}
                className="text-[9px] leading-none py-0.5 text-center rounded transition-colors"
                style={{
                  color: active ? "var(--text, #f3eee4)" : "var(--text-muted, #8a8372)",
                  background: active ? "rgba(255,255,255,0.12)" : "transparent",
                  borderLeft: i > 0 && (withYear ? m.endsWith("-01") : false) ? "1px solid rgba(255,255,255,0.12)" : undefined,
                }}>
                {monthLabel(m, withYear && (i === 0 || m.endsWith("-01")))}
              </Tag>
            );
          })}
        </div>
      </div>
      {rows.map(r => (
        <div key={r.key} className="flex items-center gap-2">
          <p className={`${compact ? "w-24 text-[9px]" : "w-28 text-[10px]"} flex-shrink-0 truncate text-earth-300`} title={r.label}>{r.label}</p>
          <div className="relative flex-1 rounded-sm" style={{ height: rowH, background: "rgba(255,255,255,0.04)" }}>
            {highlightMonth && months.includes(highlightMonth) && (
              <div className="absolute top-0 bottom-0 rounded-sm" style={{
                left: `${(months.indexOf(highlightMonth) / months.length) * 100}%`,
                width: `${100 / months.length}%`, background: "rgba(255,255,255,0.07)",
              }} />
            )}
            {r.bars.map((b, i) => {
              const from = b.start ? posOf(b.start, months, "start") : 0;
              const to = b.end ? posOf(b.end, months, "end") : 1;
              return (
                <div key={i} className="absolute top-0 bottom-0 rounded-sm"
                  style={{ left: `${from * 100}%`, width: `${Math.max(0.8, (to - from) * 100)}%`, background: r.color, opacity: 0.85 }} />
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
