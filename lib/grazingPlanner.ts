/**
 * Rotationsplanlægger — ren kode uden databasekald (som lib/timePlanner.ts for afgrøder).
 *
 * Idé: givet marker, flokke og deres kendte ændringer, simulér hver dag fra i dag til
 * årets udgang. Hver sektion har en mængde stående græs (kg tørstof pr. ha), der vokser
 * efter årstiden og spises af den flok, der går der. Flokken flyttes, når der ikke er
 * græs nok til i morgen, eller når den har været der for længe (AMP: korte ophold, lang
 * hvile). Mangler der græs, tæller det som tilskudsfoder. Året rundt, også om vinteren.
 *
 * Tal er danske standardværdier, ikke målinger fra gården — de kan justeres i indstillingerne.
 */

export type Species = "sheep" | "cattle" | "goats" | "chickens" | "pigs" | "other";

/** kg tørstof pr. ha pr. dag, januar–december, for gennemsnitligt dansk græs */
export const GROWTH_KG_DM_PER_HA_DAY = [2, 3, 12, 35, 65, 55, 40, 35, 30, 15, 5, 2];

/** Min. dage hvile mellem to afgræsninger. 0 om vinteren: der er ingen genvækst at vente på. */
export const MIN_REST_DAYS = [0, 0, 50, 45, 30, 30, 30, 30, 55, 55, 0, 0];

/** Tørstof et voksent dyr æder pr. dag (ca. 2,5–3 % af vægten) */
export const INTAKE_KG_DM: Record<Species, number> = {
  sheep: 1.9, cattle: 12, goats: 1.5, pigs: 0.8, chickens: 0, other: 1.9,
};

export const SPECIES_LABEL: Record<Species, string> = {
  sheep: "får", cattle: "kvæg", goats: "geder", pigs: "grise", chickens: "høns", other: "andre dyr",
};

/**
 * Høns på egen plan: hvor mange m² pr. høne pr. dag opholdet "bruger". Opholdet = m² pr. høne / dette tal.
 * Kilderne er langt fra hinanden (0,3 m² i et tropisk forsøg med flytbart bur, ca. 1,4 m² hos en dansk butiks guide om sommeren),
 * så 1,0 er et skøn i midten. Om vinteren flyttes høns på egen plan ikke.
 */
const HEN_M2_PER_HEN_DAY = [0, 0, 1.5, 1.2, 1.0, 1.0, 1.0, 1.0, 1.0, 1.2, 0, 0];
const HEN_MIN_STAY = 3, HEN_MAX_STAY = 21;
const HEN_REST_GUIDE = 21;      // vejledende hvile (dage) i vækstsæsonen, ikke et krav

const RESIDUAL = 1200;      // kg DM/ha der efterlades (ca. 4 cm græs)
const CAP = 4500;           // kg DM/ha — over det vokser græsset ikke mere
const UTIL = 0.9;           // andel af det over resten, der kan spises
const HAY_DM = 0.85;        // hø er 85 % tørstof
const BALE_KG = 250;        // en rundballe i kg (ca.)

export type ChangeKind = "lam" | "købt" | "slagtet" | "død" | "andet";
export type FlockChange = { date: string; delta: number; kind: ChangeKind };
export type LockedMove = { date: string; fieldId: string };

export type FieldInput = {
  id: string; name: string; areaHa: number;
  useHa: number;                                   // 0 = må ikke bruges
  sections?: { id: string; name: string; areaHa: number; lastGrazedEnd?: string | null }[];
};

export type FlockInput = {
  id: string; name: string; species: Species;
  count: number;                                   // antal i dag
  changes: FlockChange[];
  startFieldId: string | null;                     // hvor de går nu
  startSectionId?: string | null;
  startSince?: string | null;
  locks: LockedMove[];                             // allerede besluttede flytninger til en mark
  allowedFieldIds: string[];                       // marker flokken må bruge (tomt = alle brugte)
  fromDate?: string | null;                        // på græs fra (før det er flokken ikke på marken)
  chickenMode?: "følger" | "egen";
  stayDays?: number | null;                        // høns på egen plan: fast antal dage pr. sektion (ellers regnes det ud fra pladsen)
  followsFlockId?: string | null;
};

export type PlanSettings = {
  productivity: number;        // 0,6 lav · 0,8 middel · 1,0 høj
  startStanding: number;       // kg DM/ha på alle sektioner i dag
  sectionHa?: number | null;   // fast sektionsstørrelse (ellers vælger planen)
};

export type PlanInput = {
  fields: FieldInput[]; flocks: FlockInput[];
  startDate: string; endDate: string;             // ISO
  settings: PlanSettings;
};

export type Section = { key: string; fieldId: string; fieldName: string; label: string; ha: number; existingId?: string };

export type Stay = {
  flockId: string; sectionKey: string; from: string; to: string; days: number;
  count: number; eatenKg: number; deficitKg: number; restBefore: number; short: boolean; locked: boolean;
};

export type MonthRow = {
  month: number; year: number; demandKg: number; grassKg: number; hayKg: number;
  growthKg: number; avgRest: number | null; shortDays: number;
};

export type PlanResult = {
  sections: Section[]; stays: Stay[]; months: MonthRow[];
  totalDemandKg: number; totalGrassKg: number; totalHayKg: number; hayBales: number;
  utilization: number;        // andel af den samlede græsvækst, der blev spist
  moves: number; shortDays: number; days: number;
  usedHa: number; sectionHa: number; avgRestDays: number;
  warnings: string[];
};

// ── Datoer (alt i UTC-dage, så tidszone aldrig kan rykke en dag) ─────────────────
const DAY = 86400000;
export const dayNum = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return Math.floor(Date.UTC(y, m - 1, d) / DAY); };
export const isoOfDay = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);
const monthOf = (n: number) => new Date(n * DAY).getUTCMonth();
const yearOf = (n: number) => new Date(n * DAY).getUTCFullYear();

/** Voksent-ækvivalenter for en ændring: lam vokser fra 0,4 til 1 */
function changeUnits(kind: ChangeKind, delta: number, daysSince: number) {
  if (delta <= 0 || kind !== "lam") return delta;
  if (daysSince < 60) return delta * 0.4;
  if (daysSince < 150) return delta * 0.7;
  return delta;
}

function unitsOn(flock: FlockInput, day: number, startDay: number): number {
  let u = flock.count;
  for (const c of flock.changes) {
    const cd = dayNum(c.date);
    if (cd <= day && cd >= startDay) u += changeUnits(c.kind, c.delta, day - cd);
    else if (cd <= day) u += c.delta; // ændringer før startdato er allerede med i "antal nu"
  }
  return Math.max(0, u);
}

type Sec = { key: string; fieldId: string; ha: number; standing: number; lastEnd: number; occupiedBy: string | null; label: string; fieldName: string; existingId?: string };

function buildSections(fields: FieldInput[], sectionHa: number, startDay: number, startStanding: number): Sec[] {
  const out: Sec[] = [];
  for (const f of fields) {
    if (f.useHa <= 0) continue;
    if (f.sections && f.sections.length > 0) {
      f.sections.forEach((s, i) => out.push({
        key: s.id, fieldId: f.id, ha: s.areaHa, standing: startStanding, label: s.name, fieldName: f.name,
        lastEnd: s.lastGrazedEnd ? dayNum(s.lastGrazedEnd) : startDay - 60, occupiedBy: null, existingId: s.id,
      }));
      continue;
    }
    const n = Math.max(1, Math.round(f.useHa / sectionHa));
    for (let i = 0; i < n; i++) {
      out.push({ key: `${f.id}#${i + 1}`, fieldId: f.id, ha: f.useHa / n, standing: startStanding, label: `${f.name} ${i + 1}`, fieldName: f.name, lastEnd: startDay - 60, occupiedBy: null });
    }
  }
  return out;
}

function maxStay(month: number) { return month >= 3 && month <= 10 ? 3 : 6; }

/** Én simulering med en given sektionsstørrelse */
function simulate(input: PlanInput, sectionHa: number): PlanResult {
  const startDay = dayNum(input.startDate), endDay = dayNum(input.endDate);
  const prod = input.settings.productivity;
  const secs = buildSections(input.fields, sectionHa, startDay, input.settings.startStanding);
  const byKey = new Map(secs.map(s => [s.key, s]));
  const warnings: string[] = [];

  type State = { flock: FlockInput; active: boolean; secKey: string | null; stayStart: number; stayLocked: boolean; lockIdx: number; rec: Stay | null };
  const states: State[] = input.flocks.filter(f => f.count > 0 || f.changes.length > 0).map(f => ({ flock: f, active: false, secKey: null, stayStart: startDay, stayLocked: false, lockIdx: 0, rec: null }));
  const stays: Stay[] = [];
  const monthMap = new Map<string, MonthRow & { restSum: number; restN: number }>();
  const row = (d: number) => {
    const k = `${yearOf(d)}-${monthOf(d)}`;
    let r = monthMap.get(k);
    if (!r) { r = { month: monthOf(d), year: yearOf(d), demandKg: 0, grassKg: 0, hayKg: 0, growthKg: 0, avgRest: null, shortDays: 0, restSum: 0, restN: 0 }; monthMap.set(k, r); }
    return r;
  };

  const allowedFor = (st: State, day: number): string[] => {
    const f = st.flock;
    const locks = [...f.locks].sort((a, b) => a.date.localeCompare(b.date));
    const used = input.fields.filter(x => x.useHa > 0).map(x => x.id);
    const base = (f.allowedFieldIds.length ? f.allowedFieldIds : used).filter(id => used.includes(id));
    if (locks.length === 0) return f.startFieldId && day === startDay && !f.startSectionId ? [f.startFieldId] : base;
    const past = locks.filter(l => dayNum(l.date) <= day);
    if (past.length > 0) {
      const last = past[past.length - 1];
      const nextLock = locks.find(l => dayNum(l.date) > day);
      return nextLock ? [last.fieldId] : base;
    }
    return f.startFieldId ? [f.startFieldId] : base;
  };

  const usable = (s: Sec) => Math.max(0, s.standing - RESIDUAL) * s.ha * UTIL;
  const restOf = (s: Sec, day: number) => day - s.lastEnd;

  const restNeed = (f: FlockInput, m: number) => (f.species === "chickens" ? (m >= 2 && m <= 9 ? HEN_REST_GUIDE : 0) : MIN_REST_DAYS[m]);
  /** Dage en høne-flok bliver på sektionen (egen plan): fast tal, ellers ud fra m² pr. høne. Uendeligt om vinteren. */
  const henStay = (f: FlockInput, sec: Sec, units: number, m: number) => {
    if (HEN_M2_PER_HEN_DAY[m] === 0) return Infinity;
    if (f.stayDays && f.stayDays > 0) return f.stayDays;
    const m2PerHen = (sec.ha * 10000) / Math.max(1, units);
    return Math.min(HEN_MAX_STAY, Math.max(HEN_MIN_STAY, Math.round(m2PerHen / HEN_M2_PER_HEN_DAY[m])));
  };

  function chooseSection(st: State, day: number, demand: number, avoidKey: string | null, followerOnly?: boolean): { sec: Sec; short: boolean } | null {
    const m = monthOf(day);
    const allowed = new Set(allowedFor(st, day));
    const cands = secs.filter(s => allowed.has(s.fieldId) && s.key !== avoidKey && (s.occupiedBy === null || s.occupiedBy === st.flock.id));
    if (cands.length === 0) return null;
    const curField = avoidKey ? byKey.get(avoidKey)?.fieldId : null;
    const need = restNeed(st.flock, m);
    const ready = cands.filter(s => restOf(s, day) >= need);
    const pool = ready.length > 0 ? ready : cands;
    const best = pool.reduce((a, b) => {
      const sa = usable(a) * (a.fieldId === curField ? 1.1 : 1) + restOf(a, day) * 0.01;
      const sb = usable(b) * (b.fieldId === curField ? 1.1 : 1) + restOf(b, day) * 0.01;
      return sb > sa ? b : a;
    });
    return { sec: best, short: ready.length === 0 && need > 0 };
  }

  const closeStay = (st: State, endDay: number) => {
    if (st.rec) { st.rec.to = isoOfDay(endDay); st.rec.days = endDay - dayNum(st.rec.from) + 1; stays.push(st.rec); st.rec = null; }
  };

  // Placér en flok på en sektion (ved start, eller den dag den kommer på græs)
  const place = (st: State, day: number) => {
    const f = st.flock;
    let sec: Sec | undefined;
    if (day === startDay && f.startSectionId) sec = byKey.get(f.startSectionId);
    if (!sec && f.startFieldId) sec = secs.find(s => s.fieldId === f.startFieldId && s.occupiedBy === null);
    if (!sec) { const c = chooseSection(st, day, 0, null); sec = c?.sec; }
    if (!sec) { warnings.push(`${f.name} har ingen mark at gå på. Vælg mindst én mark til dyr.`); st.active = true; return; }
    st.active = true; st.secKey = sec.key; sec.occupiedBy = f.id;
    st.rec = { flockId: f.id, sectionKey: sec.key, from: isoOfDay(day), to: isoOfDay(day), days: 1, count: f.count, eatenKg: 0, deficitKg: 0, restBefore: restOf(sec, day), short: false, locked: false };
  };
  for (const st of states) {
    if (!st.flock.fromDate || dayNum(st.flock.fromDate) <= startDay) place(st, startDay);
  }
  const hasLeader = states.some(x => x.flock.species !== "chickens");

  const vacated: { key: string; day: number; flockId: string; taken: Set<string> }[] = [];

  for (let day = startDay; day <= endDay; day++) {
    const m = monthOf(day);
    const r = row(day);

    // 1. Vækst (alle sektioner), vinter: lidt svind
    for (const s of secs) {
      const growth = GROWTH_KG_DM_PER_HA_DAY[m] * prod;
      s.standing = Math.min(CAP, s.standing + growth);
      if (m === 11 || m <= 1) s.standing = RESIDUAL + (s.standing - RESIDUAL) * 0.998;
      r.growthKg += growth * s.ha;
    }

    // 2. Flokke: først drøvtyggere/egne, så følgere
    for (const st of states) {
      const f = st.flock;
      if (!st.active && f.fromDate && dayNum(f.fromDate) <= day) place(st, day);
      if (!st.secKey) continue;
      const isFollower = f.species === "chickens" && f.chickenMode !== "egen" && hasLeader;
      const isChickenOwn = f.species === "chickens" && !isFollower;
      const cur = byKey.get(st.secKey)!;
      const units = unitsOn(f, day, startDay);
      const need = restNeed(f, m);
      const demand = f.species === "chickens" ? 0 : units * INTAKE_KG_DM[f.species];
      const stay = day - dayNum(st.rec!.from);

      // Skal vi flytte?
      let move = false, forced: string | null = null;
      const lock = f.locks.find(l => dayNum(l.date) === day);
      if (lock && cur.fieldId !== lock.fieldId) { move = true; forced = lock.fieldId; }
      else if (isFollower) {
        move = stay >= 1;                         // høns følger efter og flytter, så snart en sektion er forladt for 3-8 dage siden
      } else if (isChickenOwn) {
        move = stay >= henStay(f, cur, units, m);
      } else {
        const left = usable(cur);
        move = stay >= maxStay(m) || (stay > 0 && left < demand);
      }

      let moved = false;
      if (move && day > startDay) {
        let next: { sec: Sec; short: boolean } | null = null;
        if (isFollower) {
          const lead = states.find(x => x.flock.id === f.followsFlockId) ?? states.find(x => x.flock.species !== "chickens");
          const cand = vacated.filter(v => v.flockId === lead?.flock.id && !v.taken.has(f.id) && day - v.day >= 3 && day - v.day <= 8 && byKey.get(v.key)!.occupiedBy === null)
            .sort((a, b) => a.day - b.day)[0];
          if (cand) { cand.taken.add(f.id); next = { sec: byKey.get(cand.key)!, short: false }; }
        } else {
          next = chooseSection(st, day, demand, cur.key);
          if (forced) {
            const inField = secs.filter(s => s.fieldId === forced && s.occupiedBy === null);
            const pick = inField.sort((a, b) => usable(b) - usable(a))[0];
            if (pick) next = { sec: pick, short: false };
          }
          // Når alt er tomt, er det ikke bedre at flytte end at blive (undtagen ved max-ophold)
          if (next && !forced && stay < maxStay(m) && usable(next.sec) <= usable(cur) && usable(cur) < demand * 0.5) next = null;
        }
        if (next && next.sec.key !== cur.key) {
          closeStay(st, day - 1);
          cur.occupiedBy = null; cur.lastEnd = day - 1;
          if (!isFollower && f.species !== "chickens") vacated.push({ key: cur.key, day, flockId: f.id, taken: new Set() });
          next.sec.occupiedBy = f.id; st.secKey = next.sec.key;
          st.rec = { flockId: f.id, sectionKey: next.sec.key, from: isoOfDay(day), to: isoOfDay(day), days: 1, count: Math.round(units), eatenKg: 0, deficitKg: 0, restBefore: restOf(next.sec, day), short: next.short, locked: !!forced };
          moved = true;
        }
      }
      // Skulle flyttes, men der er ingen anden sektion at gå til: opholdet bliver for langt
      const limit = isFollower ? Infinity : isChickenOwn ? henStay(f, cur, units, m) : maxStay(m);
      if (move && !moved && stay >= limit && st.rec) st.rec.short = true;

      // Dagens afgræsning
      const sec = byKey.get(st.secKey)!;
      const have = usable(sec);
      const eat = Math.min(demand, have);
      sec.standing -= eat / (sec.ha * UTIL || 1);
      r.demandKg += demand; r.grassKg += eat; r.hayKg += demand - eat;
      if (st.rec) { st.rec.eatenKg += eat; st.rec.deficitKg += demand - eat; st.rec.count = Math.max(st.rec.count, Math.round(units)); }
      if (st.rec?.short) r.shortDays++;
      // Hvile-statistik pr. måned (kun måneder med krav)
      if (need > 0) { r.restSum += Math.min(restOf(sec, day), 120); r.restN++; }
    }
  }
  for (const st of states) closeStay(st, endDay);

  const months = [...monthMap.values()].map(({ restSum, restN, ...r }) => ({ ...r, avgRest: restN > 0 ? Math.round(restSum / restN) : null }));
  const totalDemandKg = months.reduce((s, x) => s + x.demandKg, 0);
  const totalGrassKg = months.reduce((s, x) => s + x.grassKg, 0);
  const totalHayKg = months.reduce((s, x) => s + x.hayKg, 0);
  const totalGrowth = months.reduce((s, x) => s + x.growthKg, 0);
  const grazing = stays.filter(x => input.flocks.find(f => f.id === x.flockId)?.species !== "chickens");
  return {
    sections: secs.map(s => ({ key: s.key, fieldId: s.fieldId, fieldName: s.fieldName, label: s.label, ha: s.ha, existingId: s.existingId })),
    stays, months, totalDemandKg, totalGrassKg, totalHayKg,
    hayBales: Math.ceil(totalHayKg / HAY_DM / BALE_KG),
    utilization: totalGrowth > 0 ? totalGrassKg / totalGrowth : 0,
    moves: Math.max(0, stays.length - states.length), shortDays: months.reduce((s, x) => s + x.shortDays, 0),
    days: endDay - startDay + 1,
    usedHa: input.fields.reduce((s, f) => s + Math.max(0, f.useHa), 0), sectionHa,
    avgRestDays: stays.length ? Math.round(stays.reduce((a, x) => a + Math.min(x.restBefore, 120), 0) / stays.length) : 0,
    warnings: [...warnings, ...input.flocks.filter(f => f.species === "chickens" && f.count > 0 && secs.length > 0 && Math.min(...secs.map(x => x.ha)) * 10000 < f.count * 3).map(f => `Sektionerne er små i forhold til ${f.count} høns (under 3 m² pr. høne). Brug større sektioner, eller færre høns.`)],
  };
}

const SIZE_CANDIDATES = [0.01, 0.02, 0.03, 0.05, 0.08, 0.12, 0.2, 0.3, 0.5, 0.8, 1.2];

function score(r: PlanResult) {
  // kg tilskudsfoder + straf for kort hvile + en lille straf for mange flytninger
  return r.totalHayKg + r.shortDays * 60 + r.moves * 10;
}

/** Kør planen: vælger selv sektionsstørrelse, hvis den ikke er sat */
export function planGrazing(input: PlanInput): PlanResult {
  if (input.settings.sectionHa) return simulate(input, input.settings.sectionHa);
  const usedHa = input.fields.reduce((s, f) => s + Math.max(0, f.useHa), 0);
  let best: PlanResult | null = null;
  for (const c of [...SIZE_CANDIDATES].reverse()) {   // store først: mindre sektioner skal være tydeligt bedre
    if (usedHa > 0 && c > usedHa) continue;
    // Højst ca. 60 sektioner i alt, ellers kan det ikke styres i praksis
    const count = input.fields.reduce((n, f) => n + (f.useHa > 0 ? Math.max(1, Math.round(f.useHa / c)) : 0), 0);
    if (count > 60 && c < SIZE_CANDIDATES[SIZE_CANDIDATES.length - 1]) continue;
    const r = simulate(input, c);
    if (!best || score(r) < score(best) * 0.98) best = r;   // foretræk færre sektioner, hvis det er næsten lige godt
  }
  return best ?? simulate(input, 0.3);
}

export type Suggestion = { title: string; detail: string; kind: "kapacitet" | "mark" | "hvile" | "overskud" | "foder" };

const kg = (n: number) => Math.round(n).toLocaleString("da-DK");

/** Forslag til hvad der kan optimeres, regnet ved at køre planen igen med ændringer */
export function suggest(input: PlanInput, base: PlanResult): Suggestion[] {
  const out: Suggestion[] = [];
  const grazers = input.flocks.filter(f => f.species !== "chickens");
  const totalNow = grazers.reduce((s, f) => s + f.count, 0);
  const sec = base.sectionHa;
  const scale = (k: number): PlanInput => ({
    ...input,
    flocks: input.flocks.map(f => f.species === "chickens" ? f : ({ ...f, count: Math.round(f.count * k), changes: f.changes.map(c => ({ ...c, delta: Math.round(c.delta * k) })) })),
    settings: { ...input.settings, sectionHa: sec },
  });

  if (totalNow > 0) {
    // Hvor mange dyr kan pladsen bære uden tilskudsfoder? (binær søgning)
    const limit = base.totalDemandKg * 0.05;
    let lo = 0.2, hi = 12;
    for (let i = 0; i < 9; i++) {
      const mid = (lo + hi) / 2;
      const r = simulate(scale(mid), sec);
      if (r.totalHayKg <= Math.max(limit, 1) * mid) lo = mid; else hi = mid;
    }
    const cap = Math.max(1, Math.round(totalNow * lo));
    if (base.totalHayKg > base.totalDemandKg * 0.1 && cap < totalNow) {
      out.push({ kind: "kapacitet", title: `Pladsen bærer ca. ${cap} dyr uden meget tilskudsfoder`,
        detail: `Du regner med ${totalNow}. Med ${cap} falder tilskudsfoderet fra ca. ${kg(base.totalHayKg / HAY_DM)} kg hø til næsten ingenting. Færre dyr, mere jord eller mere foder i de dårlige måneder.` });
    } else if (cap > totalNow * 1.3) {
      out.push({ kind: "overskud", title: `Der er plads til ca. ${cap} dyr`,
        detail: `Du regner med ${totalNow}. Pladsen og græsset rækker til flere uden at du skal give tilskudsfoder, hvis du ønsker en større flok, eller du kan bruge noget af jorden til andet.` });
    }
  }

  // Høns på egen plan: passer pladsen, og hviler sektionerne nok? Tallene er vejledende (se HEN_M2_PER_HEN_DAY)
  const ownHens = input.flocks.filter(f => f.species === "chickens" && f.count > 0 && (f.chickenMode === "egen" || grazers.length === 0));
  if (ownHens.length > 0 && base.sections.length > 0) {
    const ids = new Set(ownHens.map(f => f.id));
    const total = ownHens.reduce((s, f) => s + f.count, 0);
    const summer = base.stays.filter(x => ids.has(x.flockId) && Number(x.from.slice(5, 7)) >= 4 && Number(x.from.slice(5, 7)) <= 9);
    const S = base.sections.length;
    const stayDays = summer.length > 0 ? Math.round(summer.reduce((a, x) => a + x.days, 0) / summer.length) : 0;
    const totalM2 = base.sections.reduce((s, x) => s + x.ha * 10000, 0);
    const avgM2 = Math.round(totalM2 / S), perHen = avgM2 / total;
    const rest = stayDays > 0 ? (S - 1) * stayDays : 0;
    const fixed = ownHens.some(f => f.stayDays);
    if (perHen < 3) {
      out.push({ kind: "kapacitet", title: `Sektionerne er små til ${total} høns`,
        detail: `Ca. ${Math.round(perHen * 10) / 10} m² pr. høne pr. sektion. Under ca. 3 m² slider hønsene jorden hurtigt ned, også ved få dages ophold. Brug større sektioner (fx et længere stykke net), eller færre høns.` });
    } else if (stayDays > 0 && rest < HEN_REST_GUIDE) {
      out.push({ kind: "hvile", title: `Sektionerne hviler kun ca. ${rest} dage`,
        detail: `Med ${S} sektioner à ca. ${avgM2} m² og ca. ${stayDays} dage på hver, er hver sektion tilbage efter ca. ${rest} dage. Vejledende er mindst 3–4 ugers hvile i vækstsæsonen. ${fixed ? "Længere ophold giver mere hvile, eller " : "Flere og mindre sektioner, eller "}mere jord, ville hjælpe. Færre høns ændrer ikke hvilen, men giver kortere stykker net.` });
    } else if (stayDays > 0) {
      out.push({ kind: "kapacitet", title: `Pladsen passer til dine ${total} høns`,
        detail: `${S} sektioner à ca. ${avgM2} m², ca. ${Math.round(perHen)} m² pr. høne. Hønsene bliver ca. ${stayDays} dage ${fixed ? "på hver (det tal, du har sat)" : "på hver (regnet ud fra pladsen)"}, og hver sektion hviler ca. ${rest} dage, før de er tilbage. Om vinteren bliver de, hvor de er. Tallene er skøn, ikke et facit.` });
    }
  }

  // Marker der ikke er med
  for (const f of input.fields.filter(x => x.useHa < x.areaHa * 0.5 && x.areaHa > 0)) {
    const withField: PlanInput = { ...input, fields: input.fields.map(x => x.id === f.id ? { ...x, useHa: x.areaHa } : x), settings: { ...input.settings, sectionHa: sec } };
    const r = simulate(withField, sec);
    const saved = base.totalHayKg - r.totalHayKg;
    const parts = [saved / HAY_DM >= 25 && saved > base.totalDemandKg * 0.03 ? `sparer ca. ${kg(saved / HAY_DM)} kg hø` : "", base.shortDays - r.shortDays >= 5 ? `fjerner ${base.shortDays - r.shortDays} dage med for kort hvile` : ""].filter(Boolean);
    if (parts.length > 0) {
      out.push({ kind: "mark", title: `Tag ${f.name} med (${f.areaHa.toLocaleString("da-DK")} ha)`, detail: `Det ${parts.join(" og ")}.` });
    }
  }

  // Kort hvile
  const shortMonths = base.months.filter(m => m.shortDays > 0);
  if (shortMonths.length > 0 && grazers.length > 0) {
    const names = ["januar", "februar", "marts", "april", "maj", "juni", "juli", "august", "september", "oktober", "november", "december"];
    out.push({ kind: "hvile", title: `For kort hvile i ${shortMonths.map(m => names[m.month]).join(", ")}`,
      detail: `Græsset når ikke at komme sig, før dyrene er tilbage: ${base.shortDays} dage går dyrene på en sektion, der ikke har hvilet længe nok. Flere sektioner, færre dyr eller mere jord i de måneder.` });
  }

  // Tilskudsfoder pr. måned
  const hayMonths = base.months.filter(m => m.hayKg > 50);
  if (hayMonths.length > 0 && base.totalHayKg > 0) {
    const names = ["jan", "feb", "mar", "apr", "maj", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
    out.push({ kind: "foder", title: `Regn med ca. ${base.hayBales} baller tilskudsfoder`,
      detail: `Omkring ${kg(base.totalHayKg / HAY_DM)} kg hø i alt, mest i ${hayMonths.sort((a, b) => b.hayKg - a.hayKg).slice(0, 3).map(m => names[m.month]).join(", ")}. Det er det, græsset ikke dækker.` });
  }

  // Ubrugt græs
  if (base.utilization < 0.4 && base.totalDemandKg > 0) {
    out.push({ kind: "overskud", title: `Kun ${Math.round(base.utilization * 100)} % af græsset bliver brugt`,
      detail: "Der er meget mere græs, end dyrene æder. Flere dyr, slå noget til hø, eller brug jorden til afgrøder." });
  }
  return out.slice(0, 6);
}

/** Hvad regnes som "kort" i teksten */
export function describeStay(s: Stay) {
  return `${s.days} ${s.days === 1 ? "dag" : "dage"}`;
}
