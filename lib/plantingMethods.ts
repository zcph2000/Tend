/** Hvordan en plantning kommer i bedet. Værdierne gemmes i `bed_plantings.method` og må ikke ændres; kun teksterne er til brugeren. */
export type PlantingMethod = "direkte_sået" | "udplantet_eget" | "udplantet_købt";

/** Knapperne i formularerne: det man PLANLÆGGER at gøre (ofte ligger det i fremtiden), derfor bydeform */
export const METHOD_OPTIONS: { v: PlantingMethod; l: string }[] = [
  { v: "direkte_sået", l: "Så direkte i bedet" },
  { v: "udplantet_eget", l: "Udplant egne planter" },
  { v: "udplantet_købt", l: "Udplant købte planter" },
];

/** Teksten på plantningskortet: fremtid for det planlagte, datid for det der er sket */
export function methodLabel(method: string | null, status: string): string | null {
  const planned = status === "planlagt";
  switch (method) {
    case "direkte_sået": return planned ? "Skal sås direkte" : "Sået direkte";
    case "udplantet_eget": return planned ? "Skal udplantes (egne planter)" : "Udplantet (egne planter)";
    case "udplantet_købt": return planned ? "Skal udplantes (købte planter)" : "Udplantet (købte planter)";
    default: return method;
  }
}
