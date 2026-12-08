// Efterafgrøder og grøngødning. Tal er vejledende standardværdier for dansk klima.
// Uger er ISO-uger i sæsonen; en afgrøde kan sås i [sowFrom, sowTo].

export type CoverCrop = {
  species: string;
  family: string;
  nFixer: boolean;
  sowFrom: number;
  sowTo: number;
  /** Uger fra såning til den har gjort nytte (blomstring/biomasse) */
  weeksToUse: number;
  /** Kan overvintre — så kan den også sås sent og stå til foråret */
  overwinters: boolean;
  /** Hvad den især gør */
  benefits: string;
  /** Hvad man skal passe på */
  caution?: string;
};

export const COVER_CROPS: CoverCrop[] = [
  { species: "Honningurt", family: "Vandbladfamilien", nFixer: false, sowFrom: 15, sowTo: 34, weeksToUse: 7, overwinters: false,
    benefits: "hurtig og blomstrende, fantastisk for bestøvere og snyltehvepse, god biomasse, løsner jorden", caution: "slå ned før frøsætning ellers sår den sig" },
  { species: "Boghvede", family: "Pileurtfamilien", nFixer: false, sowFrom: 20, sowTo: 33, weeksToUse: 5, overwinters: false,
    benefits: "meget hurtig, kvæler ukrudt, mobiliserer fosfor, blomster til insekter", caution: "frostfølsom; nedmuldes ved blomstring ellers sår den sig" },
  { species: "Vikke", family: "Ærtefamilien", nFixer: true, sowFrom: 12, sowTo: 34, weeksToUse: 10, overwinters: false,
    benefits: "binder kvælstof; god forfrugt til tunge gødere som tomat, kål og porre" },
  { species: "Inkarnatkløver", family: "Ærtefamilien", nFixer: true, sowFrom: 16, sowTo: 33, weeksToUse: 10, overwinters: false,
    benefits: "binder kvælstof, blomstrer flot, giver bedre jordstruktur" },
  { species: "Hvidkløver", family: "Ærtefamilien", nFixer: true, sowFrom: 14, sowTo: 33, weeksToUse: 12, overwinters: true,
    benefits: "binder kvælstof, kan stå som levende mulch hele sæsonen eller vinteren" },
  { species: "Olieræddike", family: "Korsblomstfamilien", nFixer: false, sowFrom: 28, sowTo: 36, weeksToUse: 7, overwinters: false,
    benefits: "dybe pælerødder løsner komprimeret jord, fanger kvælstof, undertrykker nematoder", caution: "korsblomst — undgå før kål (knoldbægersvamp)" },
  { species: "Gul sennep", family: "Korsblomstfamilien", nFixer: false, sowFrom: 26, sowTo: 36, weeksToUse: 6, overwinters: false,
    benefits: "meget hurtig dækning, undertrykker ukrudt", caution: "korsblomst — undgå før kål (knoldbægersvamp)" },
  { species: "Vinterrug", family: "Græsfamilien", nFixer: false, sowFrom: 36, sowTo: 42, weeksToUse: 20, overwinters: true,
    benefits: "overvintrer, holder jorden dækket og binder kvælstof over vinteren, masser af organisk stof i foråret", caution: "skal slås ned i april–maj, før den sætter aks; giver tung nedbrydning, så vent 3–4 uger før såning/plantning" },
];
