/**
 * Navigation: hvor hører en side hjemme, og hvad hedder den i den øverste bjælke?
 * Bruges af TopBar til titel og til "Tilbage", når der ikke er en side at gå tilbage til.
 * De seks faner i bunden er topniveau og har ingen tilbage-knap.
 */

export type NavInfo = { title: string; parent: string | null; root?: string };

type Rule = [RegExp, string, (m: RegExpMatchArray, search: URLSearchParams) => string];

const ROOTS: Record<string, string> = {
  "/dashboard": "Oversigt",
  "/animals": "Dyr",
  "/operations": "Drift",
  "/farming": "Jordbrug",
  "/biodiversity": "Natur",
  "/tools": "Planlæg",
};

const RULES: Rule[] = [
  // Dyr
  [/^\/animals\/new$/, "Nyt dyr", () => "/animals"],
  [/^\/animals\/flocks$/, "Flokke", () => "/animals"],
  [/^\/animals\/flocks\/[^/]+$/, "Flok", () => "/animals/flocks"],
  [/^\/animals\/groups$/, "Grupper", () => "/animals"],
  [/^\/animals\/groups\/[^/]+$/, "Gruppe", () => "/animals/groups"],
  [/^\/animals\/ungrouped$/, "Ikke-grupperede dyr", () => "/animals"],
  [/^\/animals\/([^/]+)\/edit$/, "Rediger dyr", m => `/animals/${m[1]}`],
  [/^\/animals\/[^/]+$/, "Dyr", () => "/animals"],

  // Drift
  [/^\/operations\/calendar\/(\d{4}-\d{2})-\d{2}$/, "Dagen", m => `/operations/calendar?m=${m[1]}`],
  [/^\/operations\/calendar$/, "Kalender", () => "/operations"],
  [/^\/operations\/economy\/budget\/projects\/[^/]+$/, "Opstartsbudget", () => "/operations/economy/budget?mode=projekter"],
  [/^\/operations\/economy\/budget\/[^/]+$/, "Driftsbudget", () => "/operations/economy/budget"],
  [/^\/operations\/economy\/budget$/, "Budget", () => "/operations/economy"],
  [/^\/operations\/economy\/departments\/[^/]+$/, "Afdeling", () => "/operations/economy/departments"],
  [/^\/operations\/economy\/departments$/, "Afdelinger", () => "/operations/economy"],
  [/^\/operations\/economy$/, "Økonomi", () => "/operations"],
  [/^\/rotation$/, "Rotation", () => "/operations"],

  // Jordbrug
  [/^\/farming\/pastures\/[^/]+$/, "Mark", () => "/farming/pastures"],
  [/^\/farming\/pastures$/, "Marker", () => "/farming"],
  [/^\/farming\/crops\/new$/, "Ny sort", () => "/farming/crops"],
  [/^\/farming\/crops\/[^/]+$/, "Sort", () => "/farming/crops"],
  [/^\/farming\/crops$/, "Afgrødedatabase", () => "/farming"],
  [/^\/farming\/beds\/map$/, "Bedkort", () => "/farming/beds"],
  [/^\/farming\/beds\/new$/, "Nyt bed", () => "/farming/beds"],
  [/^\/farming\/beds\/section\/[^/]+$/, "Sektion", () => "/farming/beds"],
  [/^\/farming\/beds\/([^/]+)\/edit$/, "Rediger bed", m => `/farming/beds/${m[1]}`],
  [/^\/farming\/beds\/[^/]+$/, "Bed", () => "/farming/beds"],
  [/^\/farming\/beds$/, "Bede", () => "/farming"],
  [/^\/farming\/orchard\/[^/]+$/, "Frugttræ", () => "/farming/orchard"],
  [/^\/farming\/orchard$/, "Frugtplantage", () => "/farming"],
  [/^\/farming\/compost$/, "Kompost", () => "/farming"],
  [/^\/farming\/seeds$/, "Frø og forspiring", () => "/farming"],
  [/^\/farming\/polytunnel(\/new)?$/, "Polytunnel", () => "/farming/beds"],

  // Planlæg
  [/^\/tools\/advisor$/, "AI Rådgiver", () => "/tools"],
  [/^\/tools\/export$/, "Eksportér gårdsdata", () => "/tools"],
  [/^\/tools\/propagation$/, "Dyrkningsguide", () => "/tools"],
  [/^\/tools\/season-plan$/, "Sæsonplan", () => "/tools"],
  [/^\/tools\/rotation-planner\/info$/, "Principper og algoritme", () => "/tools/rotation-planner"],
  [/^\/tools\/rotation-planner$/, "Rotationsplanlægger", () => "/tools"],

  // Øvrigt
  [/^\/weather$/, "Vejret", () => "/dashboard"],
  [/^\/map$/, "Oversigtskort", () => "/dashboard"],
  [/^\/settings$/, "Indstillinger", () => "/dashboard"],
  [/^\/about$/, "Om Tend", () => "/settings"],
];

/** Undervisninger i Økonomi vælges med ?tab= og hører under Økonomi */
const ECONOMY_TABS: Record<string, string> = {
  udgifter: "Udgifter og tilskud",
  arbejdstid: "Arbejdstid",
  afdelinger: "Pr. afdeling",
};

export function resolveNav(pathname: string, search: URLSearchParams): NavInfo {
  if (ROOTS[pathname]) return { title: ROOTS[pathname], parent: null, root: ROOTS[pathname] };

  if (pathname === "/operations/economy") {
    const tab = search.get("tab");
    if (tab && ECONOMY_TABS[tab]) return { title: ECONOMY_TABS[tab], parent: "/operations/economy" };
  }
  if (pathname === "/operations/economy/budget" && search.get("mode") === "projekter") {
    return { title: "Opstartsbudgetter", parent: "/operations/economy" };
  }

  for (const [re, title, parent] of RULES) {
    const m = pathname.match(re);
    if (m) return { title, parent: parent(m, search) };
  }
  // Ukendt side: gå til den første del af adressen (fanen), ellers forsiden
  const first = "/" + (pathname.split("/")[1] ?? "");
  return { title: ROOTS[first] ?? "Tend", parent: ROOTS[first] ? first : "/dashboard" };
}
