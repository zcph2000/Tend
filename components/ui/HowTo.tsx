/** Foldes ud under en opgave: "Sådan gør du" med antal, bed og afstande. Virker i både server- og klientkomponenter. */
export default function HowTo({ text }: { text?: string | null }) {
  if (!text) return null;
  return (
    <details className="group mt-1">
      <summary className="list-none cursor-pointer text-[11px] text-earth-400 hover:text-earth-200 select-none">
        <span className="group-open:hidden">Sådan gør du ›</span>
        <span className="hidden group-open:inline">Skjul ‹</span>
      </summary>
      <p className="mt-1 text-xs text-earth-200 leading-snug whitespace-pre-line rounded-lg px-2.5 py-2"
        style={{ background: "rgba(255,255,255,0.05)" }}>{text}</p>
    </details>
  );
}
