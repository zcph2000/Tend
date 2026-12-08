// Sædskifte og gødningsbehov. Bruges af rådgiverens værktøjer til at vurdere hvad der passer EFTER hvad.

export type Feeder = "tung" | "mellem" | "let" | "kvælstofbinder";

const FEEDER_BY_FAMILY: Record<string, Feeder> = {
  Natskyggefamilien: "tung",
  Græskarfamilien: "tung",
  Korsblomstfamilien: "tung",
  Ærtefamilien: "kvælstofbinder",
  Skærmblomstfamilien: "let",
  Løgfamilien: "mellem",
  Amarantfamilien: "mellem",
  Kurvblomstfamilien: "mellem",
  Læbeblomsterne: "let",
};

const FEEDER_BY_SPECIES: Record<string, Feeder> = {
  Porrer: "tung", Knoldselleri: "tung", Bladselleri: "tung", Kartoffel: "tung", Grønkål: "tung", Rosenkål: "tung", Hvidkål: "tung",
  Spidskål: "tung", Broccoli: "tung", Blomkål: "tung", Fennikel: "mellem", Persille: "mellem",
  Gulerod: "let", Pastinak: "let", Radise: "let", Hvidløg: "let", Løg: "let", Skalotteløg: "let", Forårsløg: "let",
  Rødbede: "mellem", Spinat: "mellem", "Mangold/Bladbede": "mellem", Salat: "mellem", Rucola: "let",
  Jordskokker: "mellem", Jordbær: "mellem",
};

export function feederOf(species: string, family: string | null): Feeder | null {
  return FEEDER_BY_SPECIES[species] ?? (family ? FEEDER_BY_FAMILY[family] ?? null : null);
}

const FEEDER_TEXT: Record<Feeder, string> = {
  tung: "tung gøder (kræver meget kvælstof og kompost)",
  mellem: "middel gøder",
  let: "let gøder (klarer sig på det, andre har efterladt)",
  kvælstofbinder: "kvælstofbinder (efterlader kvælstof i jorden)",
};
export function feederText(f: Feeder | null): string {
  return f ? FEEDER_TEXT[f] : "ukendt gødningsbehov";
}

const FAMILY_RISK: Record<string, string> = {
  Korsblomstfamilien: "knoldbægersvamp (clubroot) kan overleve 20 år i jorden — hold mindst 3–4 år mellem kål/korsblomster",
  Natskyggefamilien: "bladskimmel og fusarium opbygges — hold 3–4 år mellem natskygger",
  Løgfamilien: "hvid løgråd overlever årtier — hold mindst 4 år mellem løg/porre/hvidløg",
  Skærmblomstfamilien: "gulerodflue og sygdomme bygger sig op — hold 3 år",
  Græskarfamilien: "meldug og jordbåren sygdom — hold 3 år",
  Rosenfamilien: "jordtræthed",
};

export type Stand = { species: string; family: string | null };

/**
 * Vurderer rækkefølgen forfrugt → afgrøde. Returnerer korte danske bemærkninger, markeret
 * med GOD / OBS / ADVARSEL, så rådgiveren kan henvise til dem uden at opfinde noget.
 */
export function rotationNotes(prev: Stand | null, next: Stand): string[] {
  if (!prev) return [];
  const notes: string[] = [];
  if (prev.species === next.species) notes.push(`ADVARSEL: ${next.species} lige efter ${prev.species} (samme afgrøde to gange i træk)`);
  else if (prev.family && prev.family === next.family) {
    notes.push(`ADVARSEL: samme plantefamilie (${prev.family}) som forfrugten ${prev.species}${FAMILY_RISK[prev.family] ? ` — ${FAMILY_RISK[prev.family]}` : ""}`);
  }
  const fp = feederOf(prev.species, prev.family), fn = feederOf(next.species, next.family);
  if (fp === "kvælstofbinder" && fn === "tung") notes.push(`GOD: ${prev.species} efterlader kvælstof, og ${next.species} er en tung gøder`);
  else if (fp === "tung" && fn === "tung") notes.push(`OBS: tung gøder efter tung gøder (${prev.species} → ${next.species}) — tilfør kompost, eller vælg en lettere afgrøde/kvælstofbinder`);
  else if (fp === "tung" && fn === "let") notes.push(`GOD: ${next.species} er en let gøder og kan bruge det, ${prev.species} efterlod`);
  else if (fp === "let" && fn === "tung") notes.push(`OBS: ${next.species} er en tung gøder efter en let — jorden kan trænge til kompost`);
  if (prev.family === "Ærtefamilien" && next.family === "Korsblomstfamilien") notes.push("GOD: ærtefamilien er en klassisk forfrugt til kål");
  return notes;
}
