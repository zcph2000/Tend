# Tend — Projektbriefing til Claude

## Arbejdsproces

Før du går i gang med nogen opgave:
1. Læs CLAUDE.md og gennemgå den eksisterende kode der er relevant for opgaven.
2. Præsenter altid dit forslag og din plan til brugeren og vent på godkendelse — implementer aldrig noget uden at planen er bekræftet.
3. Stil afklarende spørgsmål hvis opgaven er uklar frem for at gætte.
4. Brugeren er ikke teknisk — forklar hvad du har tænkt dig i plain dansk inden du koder.
5. Opdater CLAUDE.md efter hver session.

---

## Grundtanken — hvad Tend egentlig er

Tend er ikke en driftsapp med regenerative features. Det er en **regenerativ app** — bygget på det grundlag at landbrug skal helbrede jord, vand, biodiversitet og klima, ikke blot producere effektivt.

Udgangspunktet er de regenerative principper:
- **Hold jordens overflade dækket** hele år — planterester, dækafgrøder, mulch
- **Minimer jordforstyrrelse** — ingen unødig pløjning, minimal kemibrug
- **Hold levende rødder i jorden** mest muligt — flerårige planter, efterafgrøder
- **Integrér husdyr** — dyr er ikke bare produktion, de er en helende kraft i landskabet
- **Øg biodiversitet** — planter, svampe, insekter, mikrober, fugle, pattedyr
- **Forstå kontekst** — alle beslutninger træffes ud fra det specifikke sted, klima og mål

Tend hjælper brugeren med at *spore om de bevæger sig i den rigtige retning* — ikke bare om dyrene har det godt eller marken er inddelt rigtigt, men om gården som helhed er ved at blive mere levende, mere frugtbar og mere modstandsdygtig over tid.

---

## Hvad er bygget (faktisk nuværende tilstand)

### Auth & Gårdsopsætning
- Login med email/password via Supabase Auth
- Gårdsopsætning med navn, adresse, GPS-koordinater og AI-profiltekst
- Én gård pr. bruger (1:1 farm↔user)

### Dashboard (`/dashboard`)
- Dagens vejr (Open-Meteo, server-side, caches 1 time); tryk på det åbner `/weather` med 7 dage
- "Dagens gøremål" er samme liste som Drift (`loadUnifiedTasks`/`TaskRow` i `app/(app)/operations/UnifiedTasks.tsx`): flokflytning, høst, plante-/så-/udplantningsopgaver (grupperet), indkøb og manuelle opgaver — kun i dag og forfaldne. Drift viser desuden de 5 næste kommende og resten bag "Vis alle"
- Jordsundhed, seneste naturobservation og seneste aktivitet ligger samlet bag "Mere fra gården"
- "Om Tend" (`/about`) ligger i Indstillinger (gear-ikonet), ikke på forsiden
- Oversigtskortet (`/map`) viser bednumre (1, 2, 3 …) i hvert bed fra zoom 16; tryk på nummeret åbner bedet (matcher tallet sidst i bedets navn)

### Dyr (`/animals`)
- Multi-dyr: "Tilføj dyr" er et to-trins flow — vælg art først, så tilpasser resten af formularen sig
  - **Individdyr** (får/kvæg/geder/svin/andet): øremærke, race, køn, fødselsdato — som hidtil
  - **Flokdyr** (høns, udvidbart senere): ét kort pr. flok med antal høner/haner og formål (kød/æg), intet øremærke
- Alle art-afhængige tekster (hændelsestyper, kønsbetegnelser, ungebetegnelser) kommer fra `lib/animalTerms.ts` — ikke hardcodet fåresprog
- Dyrliste med art-opdelte oversigtstal, race, øremærke, status
- Dyrdetalje med hændelseshistorik (kalvning/lamning/farring alt efter art, sygdom, behandling, flytning, vejning, slut, andet)
- Slet dyr (med bekræftelse) fra redigeringssiden — fanger fejl hvis dyret er registreret som mor/far til et andet dyr
- Floktilknytning og gruppetilknytning
- Flokke: opret (med art — bruges til korrekt rotationsberegning), vis, administrer dyr i flok
- Grupper: opret, vis, administrer dyr i gruppe
- Dyr uden gruppe: `ungrouped`-side

### Rotation (`/rotation`)
- Oversigt over aktive grazings med AMP-anbefalinger
- Flyt flok-knap: logger flytning og opdaterer grazing_records

### Farming (`/farming`)
Oversigtside med links til undermoduler:

**Marker (`/farming/pastures`)**
- Liste over marker
- Markdetalje: sektioner med geokoordinater, hegnsplan (FenceGuide), jordtype
- Tilføj sektion med korteditor (MapSectionEditor)
- Jordmålinger: pH, organisk materiale %, orme/m², vandretention
- Rediger jordtype

**Bede (`/farming/beds`)** — dækker friland, polytunnel og opvarmet drivhus i ét system
- Bedeoversigtsliste med status og section-gruppering
- Bede-kort (SVG-overblik over alle sektioner og bede med farvekodning) (`/farming/beds/map`)
- Opret nyt bed med sektion, mål, placeringstype (friland/polytunnel/drivhus_opvarmet) — en sektion mærket "Polytunnel" er den rigtige måde at oprette en polytunnel på; bedene i den arver automatisk placeringstypen
- `/farming/polytunnel` (det gamle, separate polytunnel-modul) redirecter nu ind i dette flow — de gamle `polytunnels`/`polytunnel_plantings`-tabeller er ubrugte men ikke slettet
- Bede-sektion-detaljeside (`/farming/beds/section/[id]`) — "Slet sektion" (`DeleteSectionButton.tsx`) sletter sektionen OG alle dens bede og plantninger (med opgaver) efter en bekræftelse der viser antallet. `beds.section_id` er `on delete set null`, så bedene skal slettes eksplicit først, ellers ryger de bare ned under "Øvrige bede". Høstlog/udgifter bevares, men mister koblingen til afgrøden
- Bed-detaljeside (`/farming/beds/[id]`):
  - BedLayoutSVG: visuel SVG-tegning af bedet med plantningszoner i farver
  - Aktive plantninger (PlantingCard) med sow/transplant/harvest-datoer
  - AddPlantingForm: **"Tilføj plantning"** — den eneste måde at oprette en plantning direkte på bedet. Dækker alle stadier (planlagt/spiret/plantet ud/høstet) og opretter selv de rette opgaver via `buildPlantingTaskRows()` (se `lib/plantingTasks.ts`), status-bevidst så kun resterende trin får en opgave. Der er bevidst IKKE en guide-genvej her længere — guiden ligger udelukkende under Planlæg (se Dyrkningsguide nedenfor), så der er ét sted for "hjælp mig regne ud hvad jeg skal" og ét sted for "jeg ved det allerede, bare registrér det".
  - EditPlantingForm: rediger eksisterende plantning; ved gem holder `syncPlantingTasks` (`lib/plantingTaskSync.ts`) opgaverne i takt: manglende opgaver oprettes (fx "Sæt til at spire"), ikke-udførte opgaver flyttes når den tilhørende dato er ændret, udførte og gentagende røres ikke, ikke-udførte såning/udplantning/høst som ikke længere hører til slettes (fx udplantning efter skift til direkte såning; direkte såning gemmer ingen udplantningsdato), opgavetitler fornyes, intet frøindkøb, og sæsonplanens plantninger får ikke en ekstra forspiringsopgave. I Tilføj plantning regnes sådatoen baglæns fra udplantningsdatoen (planternes alder, ellers sortens `weeks_to_transplant`, ellers 6 uger) til brugeren selv retter den
  - KompostForm: log kompost-tilsætning
- Rediger bed (`/farming/beds/[id]/edit`)

**Afgrøder (`/farming/crops`)**
- Database over afgrødearter og sorter fra `crop_species`/`crop_varieties`
- Afgrøde-detaljeside med sorter, planteafstand, dage til høst
- Opret ny afgrøde/sort

**Kompost (`/farming/compost`)**
- Oversigt over kompostbunker og tilsætninger

**Frø (`/farming/seeds`)**
- Frølager (hvad du fysisk har af frøposer). Afgrøde/sort vælges fra afgrødedatabasen (`seeds.variety_id`), med fritekst-reserve; sådatoer foreslås ud fra sorten, men spireprocent er pr. parti
- **Indkøbsliste** øverst: `lib/seedShoppingList.ts` samler frøbehovet for alle plantninger med status `planlagt` (antal planter × 1,3), grupperet pr. sort, minus frølageret. Lager matches på `variety_id`, ellers på afgrøde+sort som tekst. Lager opgjort kun i gram kan ikke omregnes (vises som note). Plantning uden antal planter vises som "antal ukendt", ikke som dækket. Købte frø skal lægges i lageret for at forsvinde fra listen

**Frugtplantage / flerårige planter (`/farming/orchard`)** — `supabase/orchard_placement.sql` skal være kørt
- Liste (`fruit_plants`) over træer, buske, bærplanter, slyngplanter, flerårige urter/grønt (`staude`) og andet, koblet til afgrødedatabasen (beskæringsvindue, år til første høst, opgaver)
- Placering på kortet, tre former: **enkeltplante** (punkt, evt. kronebredde `crown_m`), **række/hæk** (linje + `spacing_m`, antal = længde/afstand + 1) og **område** (flade + `spacing_m` × `row_spacing_m`, antal = areal/(afstand × rækkeafstand)). Ren kode i `lib/orchardGeometry.ts` (`countFor`, `geometryFromPoints`, `fieldIdFor`, `addPlantLayers`); `fruit_plants.geojson` (Point/LineString/Polygon, [lng,lat]), `placement`, `field_id` (marken findes ud fra et repræsentativt punkt). Antallet regnes ud fra placeringen og kan rettes
- UI: `PlacementEditor.tsx` (kort med egne klik, som sektionskortet: tryk punkter, Fortryd/Ryd; standardafstande pr. type i `DEFAULT_SPACING`), `AddFruitPlantForm` (placering ved oprettelse), `PlantPlacementCard` på planten (placér/ret eksisterende planter, "Placér på kortet"), `OrchardOverviewMap` (alle placerede planter, tryk åbner planten), samme lag på `/map` (`FarmOverviewMap`). Siden viser antal pr. type og pr. mark (sum af antal) og markerer planter uden placering
- **Fase 2: flerårige i bede** (`supabase/perennial_beds.sql` — `bed_plantings.is_perennial`, skal være kørt). Afkrydsning "Flerårig" i Tilføj/Rediger plantning (slås automatisk til for arter med `plant_type='flerårig'`), badge "Flerårig" på plantningskortet. En flerårig plantning optager sin zone i sæsonplanen og rådgiverens ledige huller hele året, fra den er plantet (har den ingen dato, eller er den plantet før planlægningsåret, hele året), til den sættes til Fjernet/Høstet eller slettes (`lib/planBeds.ts`). På bedets tidslinje har den ingen slutdato (`plantingSpan`). Vises også på Frugtplantage-siden under "Flerårige i bede" med link til bedet. Ingen automatiske høstopgaver for dem endnu. **Fase 3: rotationsplanen kender træer og buske** (`lib/plantObstacles.ts`, ingen migrering). Placerede planter (`fruit_plants.geojson`) på en mark med omrids trækkes fra markens brugbare areal ligesom bede: et punkt bliver en cirkel med kronebredden (`crown_m`, mindst 1 m), en række et bånd (halv bredde = halv plantafstand, 0,75–2 m), et område sin egen flade (`obstacleRing`, `plantsByField`); `rotation-planner/page.tsx` lægger ringene i `blocked`, så de får samme 2 m luft, slås sammen når de ligger tæt, og vises grå på sektionskortet. Unge planter (`isYoung`: plantet for højst tre år siden, uden årstal: planlagt/etableret) flages med en gul advarsel under marken i "Hvilke marker" og på sektionskortet: dyr æder bark og skud, så de skal hegnes ind. Findes sektionerne allerede i databasen, trækkes intet fra; teksten beder brugeren tjekke dem. Sæsonplanen og rådgiveren kender permanent optagne bede via fase 2

### Operations (`/operations`)
Oversigt med links til undermoduler:

**Kalender (`/operations/calendar`)**
- Månedsvisning som standardside (Google Calendar-stil) — 7-kolonners gitter, navigér måned-til-måned via `?m=YYYY-MM`, klik en dag → dagsvisning på `/operations/calendar/[date]`
- Periode-opgaver (`due_date_end` på farm_tasks) vises som farvede bjælker der strækker sig hen over de relevante dage/uger — beregnes og lægges i "lanes" pr. uge-række i `calendar/page.tsx` (`layoutBarsForWeek`)
- Punkt-opgaver (kun `due_date`) vises som små ikon+label-rækker i dagcellen
- Dagsvisning viser alle opgaver for én dag inkl. "Dag X af Y" for periode-opgaver der er i gang, samme kort-stil som det gamle "I DAG"-kort
- Opgaver med kategori (jordbrug/dyr/admin/økonomi/andet), status (pending/done/skipped)
- Opret manuel opgave (AddTaskForm) — inkl. valgfrit "Til og med"-datofelt der sætter `due_date_end` for periode-opgaver
- Marker opgave som udført/sprunget over (CheckTaskButton)
- Print-venlig CSS (`@media print` i `globals.css`) skjuler TopBar/BottomNav og lysner temaet, så månedsvisningen kan printes og hænges op
- Delt event-beregning (rotation, høst, farm_tasks) i `lib/calendarEvents.ts` — `getCalendarEvents(supabase, farmId, rangeStart, rangeEnd)` — bruges af både måneds- og dagsvisning
- Opgaver oprettes automatisk fra plantningsplanlæggeren

**Økonomi (`/operations/economy`)** — bygget om til "hvad er værd at gøre mere af" (gården sælger mest ikke selv, restauranten er samme firma)
- Forsiden: tre tal (Egen produktion = mængde brugt i eget køkken × indkøbsværdi, Salg = direkte salg, Udgifter), "Samlet gevinst" (egen produktion + salg + tilskud − udgifter; arbejdstid vises ved siden af, trækkes ikke fra), "Hvad tæller med?" bag tryk, knapperne "Registrér produktion" og "Registrér udgift", "Hvad er værd at gøre mere af?" (rangeret efter gevinst pr. arbejdstime, top 5 + resten bag tryk), "Seneste" (10, produktion og udgifter blandet) og "Mere" (alle udgifter `?tab=udgifter`, arbejdstid `?tab=arbejdstid`, pr. afdeling `?tab=afdelinger`, budget, afdelinger)
- Al beregning ligger i `lib/economyOverview.ts` (`buildEntries`, `buildOverview`) — ren kode. Høst og dyreprodukter er ét begreb (produktion): `use` = eget | solgt. Ældre høstlogs uden `use_type` med pris regnes som salg, uden pris som eget; dyreprodukter med `sold_to_type='ikke_solgt'` (eller ingen) er eget. Eget forbrug uden indkøbspris tæller 0 kr og tælles som "mangler indkøbspris" i en gul note
- Rangering grupperer pr. afgrødenavn (høst) eller flok (dyr, ellers produkttype). Udgifter høre til via `farm_expenses.product_name` (nyt, valgfrit felt i udgiftsformularen) eller `flock_id`; udgifter uden begge er "fælles" og ikke med i rangeringen. Tid kommer fra afkrydsede opgaver (`actual_minutes`) via `bed_planting_id`/`flock_id`. Værdi pr. m² bed er IKKE bygget endnu
- Registrering: `ProductionRegister` (vælg "Fra jord og træer" → `PlantProductionForm`, eller "Fra dyr" → `AnimalProductForm`). Eget forbrug spørger om indkøbspris pr. enhed og husker den sidst brugte pr. produkt/enhed (`lastValues`); solgt spørger pris, moms, kundetype og navn. Høstopgavens "Log den høstede mængde" åbner `?planting=ID` med formularen udfyldt
- Migrering `supabase/economy_production_migration.sql`: `harvest_logs.product_name/use_type/value_per_unit`, `animal_product_logs.value_per_unit`, `farm_expenses.product_name`
- **Moms:** alle økonomital er eks. moms (`VAT_FACTOR` 1,25 og `exVat()` i `lib/economyOverview.ts`). Produktionsformularerne har "Eks./Inkl. moms" ved både indkøbspris og salgspris (gemmes i `vat_included`, regnes om ved visning, standard eks.). Udgiftsformularen gemmer ALTID `amount_dkk` eks. moms (inkl.-beløb deles med 1,25 ved gem), så budget og regnskab ligner hinanden. Ældre udgifter er uændrede. Driftsbudgettets "faktisk salg" bruger samme `exVat`
- **Ret/slet:** "Seneste" (`RecentList.tsx`) kan rettes og slettes pr. række, både produktion (`ProductionEdit`) og udgifter (`ExpenseForm` med `existing`). Vis ældre = op til 60
- **Opstartsbudgetter (hed før "projekter"; tabeller og ruter `budget_projects`/`budget/projects` er uændrede):** engangsindkøb ved opstart (rugemaskine, foderautomater, hegn). En udgift knyttes til dem med feltet "Opstartsbudget" i udgiftsformularen (`farm_expenses.project_id`). Sådanne udgifter tælles IKKE med i forsidens Udgifter/gevinst, rangeringen eller driftsbudgettets faktiske tal, men vises som en egen linje "Opstart" på forsiden og som skøn mod faktisk (med bjælke) på opstartsbudgettets side. Løbende foder, dyrlæge osv. er drift
- **Taste faktisk brugt direkte på en opstartslinje:** `ProjectLineRow` (`budget/projects/`) — tryk på tallet "faktisk" ved en linje, skriv beløb (eks./inkl. moms) og dato; det gemmes som en almindelig udgift i `farm_expenses` med `project_id` og `budget_line_id` (`supabase/expense_budget_line_migration.sql`), så det også står i Seneste og kan rettes dér. Linjens faktiske tal er summen af udgifter med dens `budget_line_id` (ikke længere match på kategori, som gav samme tal på to linjer med samme kategori); udgifter på projektet uden linje står som "ikke knyttet til en linje". Den gamle vej (udgiftsformularen + feltet Opstartsbudget) virker stadig
- **Afdelinger** er samlet til tre (`supabase/departments_restructure.sql`, kørt): Grøntsager og urter (alle afgrødearter undtagen frugttræer/bærbuske er koblet via `department_species_links`), Æg (flokken Høns) og Kød (flokken Lam 2026). Nye arter/flokke skal kobles under Afdelinger, ellers tæller de ikke med pr. afdeling
- Den gamle lange liste over alle plantninger (`PlantingHarvestRow`) og de fem faner er fjernet

### Biodiversitet (`/biodiversity`)
- Log biodiversitetsobservationer: insekter, fugle, planter, svampe, pattedyr
- Oversigt over observationer med dato og kategori

### Planlæg / Tools (`/tools`)
- Oversigtsside med links til planlægningsværktøjer

**AI Rådgiver (`/tools/advisor`)**
- Chatgrænseflade til Claude API med fuld gårdskontekst (dyr, marker, bede, plantninger, vejr)
- Beskeder gemmes i `chat_messages`-tabellen
- ChatInterface client component
- Rådgiveren har læsende værktøjer (`lib/advisorTools.ts`, kaldt fra `app/api/chat/route.ts` i en værktøjsløkke, højst 6 runder): `bed_timeline` (hvad står hvor, hvornår), `free_windows` (ledig plads over tid, bede med ens huller samles) og `crops_that_fit` (afgrøder fra databasen der kan nå at blive plantet og høstet i et hul — samme dyrkningstal og plantevinduer som sæsonplanen, med sædskifte-advarsel hvis `bed_id` gives). Rådgiveren kan IKKE skrive til appen; den foreslår, brugeren registrerer. Det opvarmede drivhus er forspiring og planlægges ikke
- Sædskifte og gødning: `lib/cropRotation.ts` (`feederOf`: tung/mellem/let/kvælstofbinder pr. art/familie; `rotationNotes`: GOD/OBS/ADVARSEL for forfrugt → afgrøde, fx kvælstofbinder før tung gøder, samme familie, korsblomst før kål). `crops_that_fit` finder forfrugt/efterfrugt ud fra plantningernes datoer i det angivne bed (`bedNeighbours`)
- Efterafgrøder: `lib/coverCrops.ts` (sådatoer, uger til nytte, kvælstofbinder, overvintrer) + de samme arter som sorter med `variety_type='dækafgrøde'` i databasen (`supabase/cover_crops.sql`). Værktøjet `cover_crops_that_fit` foreslår dem til et hul. Tal er vejledende
- Gårdskonteksten (`lib/farmContext.ts`) indeholder nu også bedmål og sektion, plant-/sådato og zone pr. plantning, de næste 40 åbne opgaver (forfaldne mærket) og høstet kg i år pr. afgrøde
- Ikke testet mod den rigtige model (API-nøglen ligger kun i Vercel) — værktøjerne er testet mod de rigtige bede med en stub. Model er stadig `claude-sonnet-4-5`
- Mangler: efterafgrøder/grøngødning i databasen, så rådgiveren kan foreslå dem med tal

**Rotationsplanlægger (`/tools/rotation-planner`)**
- Beregner sektionsstørrelse, tæthed, hvileperiode ud fra flokstørrelse og markens areal
- Info-side med forklaringer (`/tools/rotation-planner/info`)

**Dyrkningsguide (`/tools/propagation` — hed tidligere "Forspiringsoverblik")**
- Den ENESTE guide til at planlægge én afgrøde fra bunden — spørg den "20 kg kartofler, hvor meget plads?" eller "5 m bed, hvor mange agurker?", den regner den anden vej
- Fase 1 (Plan): Vælg afgrøde/sort, vælg dato-mode (fra udplantning / fra høst), beregn spiredato og frøkøb
- Fase 2 (Vælg bed): Sorter bede efter ledigt plads og varmeafgrøde-match (polytunnel/drivhus foreslås til natskyggefamilien og græskarfamilien), vælg zone-placering
- Gemmer `bed_planting` med status='planlagt' og opretter opgaver via `buildPlantingTaskRows()` (`lib/plantingTasks.ts`)
- Baseret på `crop_varieties` og `beds` fra Supabase
- `PlantingPlannerForm.tsx` (den tidligere bed-side-genvej til det samme) er slettet — guiden findes nu kun ét sted, under Planlæg. Bed-siden har kun "Tilføj plantning" (se ovenfor)

**Sæsonplan (`/tools/season-plan`)** — tidsbaseret
- Behov er ugeforløb (kg pr. uge), ikke ét samlet kg-tal. Bedene er tidslinjer: når et parti er høstet, genbruges pladsen til næste (succession — både forskellige afgrøder efter hinanden og samme afgrøde i flere partier)
- Motoren er ren kode og kan testes uden UI: `lib/timePlanner.ts` (`planSeason`), med dyrkningsprofiler i `lib/cropTiming.ts` (uger til høst, høstperiode, kg/m², plantevinduer, varmekrav). Sortens egne tal i databasen (`days_to_harvest_transplant`, `yield_kg_per_sqm_*`, `weeks_to_transplant`) går FØR standardprofilen; profiler med `lockTiming` (fx ærteskud, babyspinat) tilsidesættes ikke. Plantevinduer er standardværdier i koden, ikke i databasen
- Regler: varmekrævende afgrøder (natskygge/agurk/basilikum m.fl.) kun i polytunnel og planlægges først; øvrige først i fri jord, derefter polytunnel (som er 4 uger tidligere/senere). Sidste høstuge: uge 44 fri jord, uge 49 tunnel. Det opvarmede drivhus er helt ude. Intet i fortiden planlægges (`nowWeek`) — passerede vinduer rapporteres som "passeret"
- Behovet jævnes ud over ugerne i hver kalendermåned, og dækning måles pr. måned (restauranten bestiller ujævnt; høsten kan ligge til bestillingen). 85 % sikkerhedsfaktor på udbyttet (`SAFETY`)
- Gennemsynet viser forventet kg pr. plante — hold øje med det: planlæggeren regner kg pr. plante = kg/m² × (rækkeafstand × planteafstand) × 0,85, så et for lavt kg/m²-tal i databasen giver for mange planter. Tjek altid at kg pr. plante er realistisk (tomat i tunnel ca. 3–5 kg)
- Huller har ALTID en årsag (`ShortfallReason`): plads, tidlig (kan ikke høstes så tidligt), sent, passeret, ingen-tunnel, ingen-data. `explainSpaceTradeoffs` nævner hvilke afgrøder der optager pladsen hvor noget mangler
- Ugenumre er relative til planlægningsåret; uge ≤ 0 = året før (hvidløg skal sættes uge 40–44 året før). `weekStartDate`/`dateToWeek`/`weekMonth` i `lib/cropTiming.ts`
- Eksisterende plantninger i bedene optager plads i deres periode (`lib/planBeds.ts`) — kan slås fra i UI'et
- "Implementér planen" (`lib/seasonPlanCommit.ts`): én `bed_planting` (planlagt) pr. parti pr. bed + opgaver via `buildPlantingTaskRows` (høstopgave får vindue over hele høstperioden; direkte såning hedder "Så … direkte"). Frøindkøbslisten og kalenderen fylder sig derefter selv
- **Ugeskema-import** (`WeeklyDemandImport.tsx`, `lib/weeklyDemand.ts`): indsæt en tabel fra Excel med uger i overskriftsrækken (2026-W04, W4, uge 4) og én række pr. afgrøde, evt. med enhedskolonne (kg/g/stk/bundt/bakke/pose). Virker for sidste års indkøb og for et ønskeskema til næste sæson — ingen virksomhedsdata ligger i koden. Enheder uden kg omregnes med en redigerbar vægt pr. enhed (`TYPICAL` i `weeklyDemand.ts` er kun skøn). Tillægstekst efter komma i navnet fjernes ("Agurk, ej skoleagurk"). Frugttræer/bærbuske (`ORCHARD_SPECIES`) holdes ude af bedplanen
- "Indsæt hele listen" (`BulkDemandImport.tsx` + `lib/bulkDemand.ts`): ét samlet kg pr. afgrøde spredes jævnt over afgrødens høstperiode. Navne-aliaser (`CROP_ALIASES`: babyspinat→Spinat, grøn peber→Peberfrugt, skoleagurk→Agurk, rødløg→Løg, spiselige blomster→Kapucinerkarse). `\b` duer ikke til æ/ø/å — brug Unicode-lookaround
- Kendte begrænsninger: ingen sædskifte-hensyn, ingen jordforbedring/efterafgrøder, enårige/flerårige partier tæller kun planlægningsåret (jordbær/rabarber giver lavt/ingen udbytte første år), udbyttet antages jævnt over høstperioden. Rådgiveren kan endnu ikke køre planen
- Opvarmet drivhus (`location_type='drivhus_opvarmet'`) holdes UDE af planen — det bruges til forspiring. Polytunneller er almindelige dyrkningsbede og tæller med

**Rotationsplan (`/tools/rotation-planner`)** — del 1 (planlægning) og del 2 (Implementér, se nedenfor)
- Motoren er ren kode: `lib/grazingPlanner.ts` (`planGrazing`, `suggest`). Den simulerer hver dag fra i dag til 31. dec i planåret: hver sektion har stående græs (kg tørstof/ha) der vokser efter måned (`GROWTH_KG_DM_PER_HA_DAY`, dansk gennemsnit × fertilitet 0,6/0,8/1,0), og flokken æder `antal × INTAKE_KG_DM`. Flokken flyttes, når der ikke er græs til i morgen, eller efter højst 3 dage (6 om vinteren); mangler der græs, er det tilskudsfoder (hø). Dyrene går ude hele året, ingen stald. Hvile: `MIN_REST_DAYS` (30 sommer, 45–55 forår/efterår, ingen vinter-krav). Dage hvor en flok går på en sektion der ikke har hvilet nok tælles som "for kort hvile"
- Flokke kan have ændringer i antal over året (`FlockChange`: lam/købt/slagtet/død/andet; lam tæller 0,4 → 0,7 → 1 voksen efter 60/150 dage), et startsted (aktiv `grazing_records` giver mark og sektion) og aftalte flytninger (`LockedMove`: fra dato X til mark Y — flokken bliver på startmarken indtil da). Marker kan fravælges eller tages delvist med. Høns: "følger efter" (som Salatin/Perkins: de tager de sektioner drøvtyggerne forlod for 3–8 dage siden og flytter, hver gang en ny er forladt, ofte hver dag eller hver 2.–3. dag) eller "egen plan" (egen markvalg; opholdet regnes ud fra m² pr. høne, se nedenfor)
- Sektionsstørrelsen vælges af planen: den prøver 0,05–1,2 ha og tager den med mindst `hø + 60 × dage med kort hvile + 10 × flytninger`, højst ca. 60 sektioner. Findes der sektioner på marken, bruges de. `suggest` kører planen igen med ændringer og returnerer forslag: hvor mange dyr pladsen bærer (binær søgning), marker der kan tages med, måneder med kort hvile, tilskudsfoder (baller à 250 kg, 85 % tørstof) og ubrugt græs
- UI: `RotationPlannerTool.tsx` (to trin: "Hvad har jeg" → "Planen" med fire nøgletal, forslag, måned-for-måned-søjler, flytteplan pr. flok og sektioner; "Ret og regn igen"). Udkastet gemmes i browseren (`tend-rotation-draft-<farm>`). De gamle `RotationPlanner.tsx`-parametre er fjernet
- Kun høns / høns på egen plan: opholdet regnes ud fra pladsen (`henStay`, `HEN_M2_PER_HEN_DAY` i `lib/grazingPlanner.ts`): m² pr. høne divideret med ca. 1 m² pr. høne pr. dag om sommeren (1,2 i april og oktober, 1,5 i marts), mellem 3 og 21 dage; om vinteren (nov–feb) flyttes de ikke. Flokken kan have et fast antal dage (`stayDays`). Kilderne er langt fra hinanden (Hawaii-forsøg med flytbart bur ca. 0,3 m² pr. høne pr. dag, en dansk butiks guide ca. 1,4 om sommeren; Perennia: ingen formel, tæthed og flytterytme hænger sammen; Salatin/Perkins flytter dagligt, fordi hønsene følger kvæget), så tallet er et skøn, og UI'et siger det. Hvile er en vejledende grænse på 21 dage i vækstsæsonen (`HEN_REST_GUIDE`), ikke et krav; forslagene (`suggest`) viser sektioner, m² pr. høne, ophold og hvile. Sektionsstørrelsen vælges ned til 0,01 ha. Flokke har "På græs fra" (`fromDate`), så høns kan starte 1. marts. Overblikket viser kun tal, der giver mening for dyrene (ingen hø/græs-tal uden græsædere); flytteplanen har en sætning pr. flok (antal flytninger, sektioner, gennemsnitlig hvile)
- **Sektioner på kortet:** `lib/sectionLayout.ts` (ren geometri, testet med tsx) deler markens omrids (`fields.geojson`) i kompakte, lige store sektioner (ca. 2:1, `layoutSections`): først lige store bånd langs en retning, så hvert bånd i lige store stykker på tværs, i slangerækkefølge så to sektioner efter hinanden støder op til hinanden. Er marken smal, bliver det til striber. Retningen vælges af `autoAngle` (færrest hjørner/stykker), brugeren kan skære den anden vej. Antallet kommer fra en grundplan uden kort; kortets sektioner sendes derefter altid til motoren, så planen passer til det, man ser. Før skæringen trækkes bede fra som blokke (2 m luft rundt om, bede tættere end 6 m slået sammen til deres konvekse omrids, `blocksFromBeds`; vises grå via `bedBlockRings`) (`bed_sections` med center/orientering/antal/længde/bredde via `generateSectionOutline`, og enkeltbede), ældre sektioner og områder brugeren markerer som uegnede (vand), så der aldrig lægges sektioner oven på dem (rigtig polygon-subtraktion med `polygon-clipping`; hver sektion bliver én ren figur, evt. med hul, uden synlige hjælpelinjer; sektioner er `LSection.pieces: Ring[][]` = polygoner med ydre ring + huller). Marken regnes med sit brugbare areal, ikke hele `area_ha`. `SectionLayoutMap.tsx` (mapbox-gl + mapbox-gl-draw, kun klient) viser marken, bede (grå), uegnede områder (røde) og sektionerne (nummereret); uegnede områder ligger i samme tegneværktøj som sektionerne (`user_zone`) og kan rettes og slettes på samme måde; nye sektioner/områder tegnes med egne klik (Færdig/Fortryd/Annullér), så kortet kan flyttes og zoomes imellem punkterne. Knapper: Tegn ny sektion, Ret hjørner, Slet valgt, Markér uegnet område, Tegn sektionerne forfra, Skær den anden vej. Så snart brugeren retter noget (`used: true`), sender planen disse sektioner til motoren i stedet for en lige deling; ellers følger kortforslaget planens egen sektionsstørrelse. Felt "mobilt hegn (m)" bruger en helt anden metode (`layoutNetCells`): brugeren vælger indhegningens form (`netDims`: a + b = halv omkreds; 50 m giver 5 × 20, 7,5 × 17,5 eller 10 × 15 m), og planen lægger så mange hele indhegninger som muligt ind på det brugbare areal (mindst 92 % af hver skal ligge på brugbar jord), prøver markens kantretninger, begge vendinger og forskudte net, og vælger den placering med flest. Bagefter fyldes resten op: først med indhegninger vendt vinkelret på rækken, så på samme led, hvor som helst der er plads (trin på 1,5 m, ingen overlap). "Prøv en anden placering" tager den næstbedste (`variant`). Numrene på sektionerne er en sammenhængende rute (`chainOrder` i `lib/sectionLayout.ts`: korteste vej gennem midtpunkterne, grådigt + 2-opt), så nr. 1, 2, 3 er næste skridt i praksis også når bede bryder rækken. Retningen følger markens kanter (`edgeAngle`/`bestAngle`). Findes der allerede sektioner med kort i databasen, starter kortet med dem. Marker uden omrids vises kun som tekst. Sektionerne og uegnede områder gemmes kun i browserudkastet (ikke i databasen) indtil del 2
- **Implementér (del 2, `supabase/rotation_plans.sql` — skal være kørt):** knappen nederst i planen (`commitRotationPlan` i `lib/rotationPlanCommit.ts`) opretter de sektioner planen bruger, som ikke allerede findes (`sections` med geojson fra kortet, areal, `purpose='Rotation'`; eksisterende sektioner genbruges, og rettede omrids opdateres), rydder sektioner på omtegnede marker, som ikke bruges mere (aldrig dem med `grazing_records` eller som en flok står på, da `grazing_records.section_id` er cascade), og gemmer flytningerne som ÉN række i `rotation_plans` (`farm_id` primær nøgle, `stays` jsonb = ophold `{flockId, sectionId, from, to, days, count}`, `summary`). Ingen hundredvis af opgaver. Kortudkastet i browseren for markerne slettes bagefter (sektionerne findes nu i databasen og indlæses derfra). `lib/rotationPlanMoves.ts` (`pendingMoves` ren regel, `loadPlannedMoves`): et ophold er gjort, hvis flokken har et græsningsforløb på sektionen fra 10 dage før opholdets start; kun det seneste forsinkede ophold vises, plus alle kommende; "sæt" i stedet for "flyt", når flokken ikke står på en sektion endnu (fx høns, der skal ud 1. marts). Flytningerne vises i kalenderen (`getCalendarEvents`), Drift/Dashboard (`loadUnifiedTasks`, 14 dage frem + forsinkede) og øverst på `/rotation` (`PlannedMoves.tsx`, knappen "Flyt nu" bruger `lib/moveFlock.ts`, som er samme logik som "Flyt en flok"). Flokke med en aktiv plan springer de gamle beregnede "Flyt"-opgaver over. "Fjern planen" sletter kun `rotation_plans`. Regn fra i dag: åbn planlæggeren igen; den starter altid fra dyrenes faktiske placering (aktive `grazing_records`) og erstatter planen ved ny Implementér
- Mangler: planens egne aftalte flytninger (`locks`) udfyldes ikke automatisk fra den gemte plan, kvæg/geder-profiler er kun grove, græsvækst er standardtal og ikke målt på gården

**Sædeskifteplan** — *Kommer snart*
**Vandingsplan** — *Kommer snart*

### Indstillinger (`/settings`)
- Rediger gårdsoplysninger: navn, adresse, GPS, AI-profiltekst
- Log ud

### Om (`/about`)
- Regenerativt manifest og principper bag Tend

---

## Tech stack
- **Frontend:** Next.js 15 (App Router), TypeScript, Tailwind CSS
- **Backend:** Supabase (PostgreSQL + Auth + RLS)
- **Vejr:** Open-Meteo API (gratis, ingen nøgle)
- **AI:** Claude API (Anthropic), model `claude-opus-4-5`
- **Hosting:** Vercel
- **Sprog i UI:** Dansk
- **GitHub:** github.com/zcph2000/tend (gh CLI autentificeret)

---

## Supabase projekt
- URL: https://gzybigaqfllzxwjuyyua.supabase.co
- Projekt-ID: gzybigaqfllzxwjuyyua
- Direkte adgang fra Claude: `npx supabase db query --linked "<sql>"` eller `-f fil.sql`
  virker når `SUPABASE_ACCESS_TOKEN` er sat (personligt access-token fra
  supabase.com/dashboard/account/tokens — bed brugeren om et nyt hvis du
  ikke har et). Kør nye `supabase/*.sql`-filer direkte i stedet for at
  bede brugeren copy-paste dem i SQL Editor.

### Database-tabeller
| Tabel | Formål |
|-------|--------|
| `farms` | Én gård pr. bruger — navn, lokation, GPS, AI-profiltekst |
| `fields` | Marker/pastures med geokoordinater og jordtype |
| `sections` | Sektioner inden for marker (GeoJSON polygoner) |
| `grazing_records` | Aktive afgræsningsregistreringer pr. sektion/flok |
| `animals` | Individuelle dyr ELLER flokdyr — se `is_batch`/`head_count_female`/`head_count_male` nedenfor |
| `animal_events` | Hændelseshistorik pr. dyr (kalvning, sygdom, vejning osv.) |
| `flocks` | Rotationsflokke — navn, farm_id, `species` (bruges af `getGrazingRecommendation`/`getOptimalSectionSize` til korrekt LSU-beregning) |
| `flock_memberships` | Many-to-many: dyr ↔ flok |
| `animal_groups` | Grupper (bruges til adskilt håndtering) |
| `group_memberships` | Many-to-many: dyr ↔ gruppe |
| `observations` | Biodiversitetsobservationer |
| `soil_observations` | Jordmålinger på marker (pH, OM%, orme, vandretention) |
| `bed_sections` | Bede-sektioner med navn og orientering |
| `beds` | Individuelle bede med mål og placeringstype |
| `bed_plantings` | Plantninger i bede med datoer, afstande, status, sæson |
| `crop_species` | Afgrødearter med dansk navn og familie |
| `crop_families` | Afgrødefamilier (Natskyggefamilien, Græskarfamilien osv.) |
| `crop_varieties` | Sorter med dage til høst, uger til udplantning, planteafstande, `yield_kg_per_sqm_min/max` (bruges nu af `estimateYieldKgPerPlant()` i `lib/cropPlanning.ts`, foretrukket frem for familie-fallback) |
| `farm_tasks` | Kalenderopgaver — kategori, timing, status, source_type, `bed_planting_id` (on delete cascade, så opgaver ryddes automatisk op når en plantning slettes) |
| `harvest_logs` | Høstregistreringer knyttet til bed_plantings |
| `animal_product_logs` | Dyreprodukter: mælk, æg, uld osv. |
| `farm_expenses` | Udgifter med kategori og beløb |
| `chat_messages` | AI-rådgiver-chathistorik pr. farm |

### farm_tasks schema (vigtigt — bruges mange steder)
```sql
farm_id uuid, title text, due_date date, due_date_end date,
category text,      -- jordbrug | dyr | admin | økonomi | andet
timing_type text,   -- exact | week | month (kun "exact" bruges reelt i UI — se nedenfor)
status text,        -- pending | done | skipped
source_type text,   -- manual | planting | rotation | animal_event
bed_planting_id uuid -- valgfri FK til bed_plantings, on delete cascade
```
`due_date_end` (valgfri) gør en opgave til en **periode-opgave** — aktiv fra `due_date` til og med
`due_date_end`, vist som en bjælke i kalenderens månedsvisning i stedet for en enkelt prik. Sættes
via "Strækker sig over flere dage"/"Strækker sig over dage" i hhv. `AddTaskForm.tsx` (kalender) og
`AreaTaskForm.tsx` (bede/sektioner) — se `lib/calendarEvents.ts`. Adskilt fra `task_series`
(gentagende opgaver, se nedenfor) — en periode-opgave er ÉN opgave der er aktiv hen over et vindue,
ikke flere selvstændige forekomster.
Alle steder en plantning kan oprette opgaver (Dyrkningsguide, Sæsonplan, "Tilføj
plantning" på bedet) går igennem `buildPlantingTaskRows()` i `lib/plantingTasks.ts`
— den ENESTE funktion der bygger køb/sæt-til-at-spire/udplant/høst-opgaverne, så
logikken (vinduer via `due_date_end`, status-bevidst skip af allerede passerede
trin, estimater) kun findes ét sted. Den sætter altid `bed_planting_id` — ellers
bliver opgaverne "spøgelsesopgaver" der ikke ryddes op når plantningen slettes igen.

`task_type = "indkøb"` (fx "Køb frø") får et **beløbsestimat** i stedet for et
tidsestimat — `getEstimatedSeedCost()` i `lib/taskTimeEstimates.ts`, nøglet på den
specifikke sort (variety_id), ikke opgavetypen generelt, da frøpriser varierer for
meget til et fælles gennemsnit. `farm_tasks.estimated_cost_dkk`/`actual_cost_dkk`
er de kr-parallelle felter til `estimated_minutes`/`actual_minutes`. Logges kun på
opgaven selv — flyder IKKE automatisk ind i `farm_expenses`/regnskabet (bevidst
valg, for at undgå dobbeltbogføring af ofte upræcise småbeløb).

Når en `såning`- eller `udplantning`-opgave med en `bed_planting_id` krydses af i
`CheckTaskButton`, spørger den (ligesom med tid) om den FAKTISKE dato det skete —
forudfyldt med den planlagte dato, men redigerbar — og skriver den til
`bed_plantings.sowed_at`/`transplanted_at`. Det er "skøn vs. faktisk" for datoer,
samme idé som budget/regnskab, bare på plantningens tidslinje i stedet for kroner.

### animals — individ vs. flokdyr
```sql
ear_tag text,             -- nullable — kun individdyr
sex text,                 -- nullable — kun individdyr
is_batch boolean,         -- true for flokdyr (fx høns)
head_count_female integer,-- kun flokdyr
head_count_male integer,  -- kun flokdyr
purpose text               -- individdyr: moderdyr/avlsvædder/opfedning/naturpleje/salgsdyr
                            -- flokdyr: æg/kød
```
Brug `lib/animalTerms.ts` (`SPECIES_LABELS`, `SEX_LABELS`, `YOUNG_LABEL`,
`eventTypeLabel()`, `isBatchSpecies()`) til alt art-afhængigt UI-tekst —
ikke hardcodede fåre-ord. `IS_BATCH_SPECIES` afgør individ- vs. flok-flow.

### bed_plantings status-værdier
- `planlagt` — fremtidig plantning (oprettet af Dyrkningsguide/Sæsonplan/"Tilføj plantning")
- `spiret` — sået og spiret
- `plantet` — udplantet
- `høstklar` — klar til høst
- `høstet` — afsluttet

---

## Projektstruktur
```
tend/
├── app/
│   ├── (app)/
│   │   ├── layout.tsx               ← TopBar + BottomNav wrapper
│   │   ├── dashboard/page.tsx
│   │   ├── animals/
│   │   │   ├── page.tsx
│   │   │   ├── new/page.tsx
│   │   │   ├── ungrouped/page.tsx
│   │   │   ├── [id]/
│   │   │   │   ├── page.tsx
│   │   │   │   ├── edit/page.tsx
│   │   │   │   ├── AddEventButton.tsx
│   │   │   │   ├── AssignFlockButton.tsx
│   │   │   │   └── AssignGroupButton.tsx
│   │   │   ├── flocks/
│   │   │   │   ├── page.tsx
│   │   │   │   ├── CreateFlockForm.tsx
│   │   │   │   └── [id]/
│   │   │   │       ├── page.tsx
│   │   │   │       └── ManageFlockAnimals.tsx
│   │   │   └── groups/
│   │   │       ├── page.tsx
│   │   │       ├── CreateGroupForm.tsx
│   │   │       └── [id]/
│   │   │           ├── page.tsx
│   │   │           └── ManageGroupAnimals.tsx
│   │   ├── rotation/
│   │   │   ├── page.tsx
│   │   │   └── MoveFlockButton.tsx
│   │   ├── farming/
│   │   │   ├── page.tsx
│   │   │   ├── pastures/
│   │   │   │   ├── page.tsx
│   │   │   │   ├── AddFieldForm.tsx
│   │   │   │   └── [id]/
│   │   │   │       ├── page.tsx
│   │   │   │       ├── AddSectionForm.tsx
│   │   │   │       ├── AddSoilObservationForm.tsx
│   │   │   │       ├── EditSoilTypeForm.tsx
│   │   │   │       └── FenceGuide.tsx
│   │   │   ├── beds/
│   │   │   │   ├── page.tsx
│   │   │   │   ├── new/page.tsx
│   │   │   │   ├── map/
│   │   │   │   │   ├── page.tsx
│   │   │   │   │   └── BedSectionMap.tsx
│   │   │   │   ├── section/[id]/page.tsx
│   │   │   │   └── [id]/
│   │   │   │       ├── page.tsx
│   │   │   │       ├── edit/page.tsx
│   │   │   │       ├── AddPlantingForm.tsx
│   │   │   │       ├── BedLayoutSVG.tsx
│   │   │   │       ├── EditPlantingForm.tsx
│   │   │   │       ├── KompostForm.tsx
│   │   │   │       └── PlantingCard.tsx
│   │   │   ├── crops/
│   │   │   │   ├── page.tsx
│   │   │   │   ├── AfgrodeList.tsx
│   │   │   │   ├── new/page.tsx
│   │   │   │   └── [id]/page.tsx
│   │   │   ├── polytunnel/              ← page.tsx + new/page.tsx redirecter nu ind i beds-flowet
│   │   │   │   ├── page.tsx
│   │   │   │   └── new/page.tsx
│   │   │   ├── compost/page.tsx
│   │   │   ├── seeds/page.tsx
│   │   │   └── orchard/page.tsx
│   │   ├── operations/
│   │   │   ├── page.tsx
│   │   │   ├── CheckTaskButton.tsx
│   │   │   ├── calendar/
│   │   │   │   ├── page.tsx              ← Månedsvisning (default)
│   │   │   │   ├── AddTaskForm.tsx
│   │   │   │   ├── PrintButton.tsx
│   │   │   │   └── [date]/page.tsx       ← Dagsvisning
│   │   │   └── economy/
│   │   │       ├── page.tsx
│   │   │       ├── AnimalProductForm.tsx
│   │   │       ├── ExpenseForm.tsx
│   │   │       └── PlantingHarvestRow.tsx
│   │   ├── biodiversity/
│   │   │   ├── page.tsx
│   │   │   └── AddObservationForm.tsx
│   │   ├── tools/
│   │   │   ├── page.tsx
│   │   │   ├── advisor/
│   │   │   │   ├── page.tsx
│   │   │   │   └── ChatInterface.tsx
│   │   │   ├── propagation/               ← Dyrkningsguide (rute-navn uændret)
│   │   │   │   ├── page.tsx             ← server component: henter varieties + beds
│   │   │   │   └── ForspiringsTool.tsx  ← 2-fase klient-tool (komponentnavn uændret)
│   │   │   ├── season-plan/
│   │   │   │   ├── page.tsx             ← server component: henter varieties + beds
│   │   │   │   └── SeasonPlanTool.tsx   ← behovsliste → grådig prioritetsallokering → bekræft
│   │   │   └── rotation-planner/
│   │   │       ├── page.tsx
│   │   │       ├── RotationPlanner.tsx
│   │   │       └── info/page.tsx
│   │   ├── settings/
│   │   │   ├── page.tsx
│   │   │   ├── FarmSettingsForm.tsx
│   │   │   └── LogoutButton.tsx
│   │   └── about/page.tsx
│   ├── api/chat/route.ts               ← Claude API proxy med farmContext
│   ├── auth/
│   │   ├── login/page.tsx
│   │   └── callback/route.ts
│   ├── layout.tsx                      ← root layout
│   └── page.tsx                        ← redirect til /dashboard
│
├── components/
│   ├── MapFieldEditor.tsx              ← Leaflet-kort til marker
│   ├── MapSectionEditor.tsx            ← Leaflet-kort til sektioner
│   └── ui/
│       ├── BottomNav.tsx               ← 6 faner: Oversigt, Dyr, Drift, Jordbrug, Natur, Planlæg
│       ├── EventIcon.tsx               ← Ikon pr. dyrhændelsestype
│       └── TopBar.tsx                  ← Øverste bar med gårdsnavn
│
├── lib/
│   ├── supabase/
│   │   ├── client.ts                   ← createClient() til client components
│   │   └── server.ts                   ← createClient() til server components
│   ├── calendarEvents.ts               ← getCalendarEvents() — delt kalenderlogik (rotation/høst/opgaver) til måneds- og dagsvisning
│   ├── plantingTasks.ts                ← buildPlantingTaskRows() — eneste sted der bygger køb/spir/udplant/høst-opgaver til en plantning (status-bevidst, vinduer)
│   ├── bedGeometry.ts                  ← Geometriberegninger til bedkort
│   ├── bedPlantingLayout.ts            ← calcLayout(), zoneColor(), FAMILY_COLORS, PlantingZone type
│   ├── companionPlants.ts              ← YIELD_KG_PER_PLANT, HARVEST_DAYS_FROM_TRANSPLANT, companion-regler
│   ├── cropPlanning.ts                 ← Delt planlægningslogik: estimateYieldKgPerPlant(), requiredZoneLengthM(), computeDatesFromWindow(), sortBedsForFamily(), isWarmBed()
│   ├── seasonPlanAllocator.ts          ← allocateSeasonPlan() — grådig prioritetsallokering til Sæsonplan
│   ├── animalTerms.ts                  ← Art-afhængige tekster: SPECIES_LABELS, SEX_LABELS, YOUNG_LABEL, eventTypeLabel(), isBatchSpecies()
│   ├── farmContext.ts                  ← Bygger gårdskontekst til AI-rådgiver
│   ├── geodata.ts                      ← GeoJSON-hjælpere
│   ├── groups.ts                       ← Gruppe-hjælpefunktioner, SPECIES_LSU (dyrevægte til rotationsberegning)
│   ├── utils.ts                        ← getGrazingRecommendation(), getOptimalSectionSize(), daysSince() — tag altid species-param med, default er "sheep"
│   └── weather.ts                      ← Open-Meteo API-kald
│
├── supabase/
│   ├── jordbrug.sql                    ← beds, bed_sections, bed_plantings, crop-tabeller
│   ├── bede_migration.sql              ← Tilføjelser til bede-tabeller
│   ├── bede_map_migration.sql          ← Bedekorttabeller, location_type på beds/bed_sections
│   ├── crop_database_schema.sql        ← crop_species, crop_families, crop_varieties
│   ├── crop_database_seed.sql          ← Frødata til crop_varieties (grundlaget, ~54 sorter)
│   ├── crop_database_seed_2.sql        ← Familienavne-rettelse + broccoli/blomkål/hvidkål/pastinak/fennikel m.fl.
│   ├── crop_database_seed_3.sql        ← Afgrøder fra brugerens egen liste (jordskok, chili, rosenkål, forårsløg m.fl.)
│   ├── crop_database_seed_4.sql        ← Glaskål, spiseblomster, dansk landsort-ært ("Ingrid")
│   ├── spacing_migration.sql           ← row_spacing_cm, plant_spacing_cm til bed_plantings
│   ├── tasks_economy_migration.sql     ← farm_tasks, farm_expenses, harvest_logs
│   ├── farm_tasks_bed_planting_link.sql← bed_planting_id på farm_tasks (on delete cascade)
│   ├── harvest_animal_migration.sql    ← animal_product_logs
│   ├── flock_economics_migration.sql   ← Økonomi knyttet til flokke
│   ├── multi_species_animals.sql       ← is_batch/head_count_* på animals, species på flocks
│   ├── biodiversity_observations.sql   ← observations-tabel
│   ├── soil_observations.sql           ← soil_observations-tabel
│   ├── chat_messages.sql               ← chat_messages-tabel
│   └── demo_seed.sql                   ← Demo-data til demo@tend.dk (Mosegård Demo)
│
└── types/index.ts                      ← Alle TypeScript-typer (Farm, Animal, Bed osv.)
```

---

## Bottom Navigation (6 faner)
| Fane | Route | Ikon |
|------|-------|------|
| Oversigt | `/dashboard` | Home |
| Dyr | `/animals` | PawPrint |
| Drift | `/operations` | ClipboardList |
| Jordbrug | `/farming` | Shovel |
| Natur | `/biodiversity` | Leaf |
| Planlæg | `/tools` | Lightbulb |

---

## Design-principper
- Mobil-first, store touch-targets
- Mørkt organisk tema: `--bg: #1a1e14` (dyb skovgrøn), `--surface-raised: #3a3022` (varm brun)
- Farvelogik: orange (clay) = primær action, grøn (grass) = positive states, earth = alt andet
- Hover: `hover:brightness-110 transition-all` på kort, `hover:bg-white/5` på transparente rækker
- CSS-klasser: `.card`, `.btn-primary`, `.btn-secondary`, `.input`, `.label`, `.badge`
- Ét orange knap pr. side, altid nederst
- Dansk sprog i hele UI

---

## Vigtige konventioner
- Server components som default — `"use client"` kun når der er interaktivitet
- Supabase RLS aktiveret på alle tabeller
- Alle nye tabeller skal have RLS-politik der begrænser adgang til brugerens egne data
- `router.refresh()` efter Supabase-writes i client components (ikke redirect medmindre nødvendigt)
- `calcLayout()` fra `lib/bedPlantingLayout.ts`: `rowSpacingCm` = på tværs af bedet (bredde), `plantSpacingCm` = langs bedet (længde)
- `PREFERS_WARMTH`/`isWarmBed()`/`WARM_LOCATION_TYPES` bor i `lib/cropPlanning.ts` — brug dem, byg dem ikke lokalt igen (der har allerede været en bug hvor et sted tjekkede `"drivhus"` i stedet for den rigtige DB-værdi `"drivhus_opvarmet"`)
- Alt art-afhængigt dyretekst (hændelsestyper, kønsbetegnelser) kommer fra `lib/animalTerms.ts` — ikke lokale label-maps (der har været 5 duplikerede kopier af samme labels før oprydning)
- `getGrazingRecommendation()`/`getOptimalSectionSize()` skal altid have `flock.species` med (default er `"sheep"` hvis udeladt — det er nemt at glemme og give forkert rotationsanbefaling for ikke-får)
- Vejr hentes server-side og caches 1 time via `next: { revalidate: 3600 }`
- Kalenderopgaver har altid `farm_id`, `title`, `due_date`, `category`, `timing_type`, `status`, `source_type`, og bør have `bed_planting_id` når de stammer fra en plantning (ellers bliver de spøgelsesopgaver ved sletning)
- bed_plantings med `status='planlagt'` er fremtidsplanlagte (ikke udført endnu)
- Kør nye `supabase/*.sql`-migreringer direkte via `npx supabase db query --linked -f fil.sql` (se Supabase-sektionen) — ikke kun som en fil brugeren selv skal køre
- **Datoer, aldrig `.toISOString().slice(0,10)`**: brug `toISODate()` fra `lib/calendarEvents.ts` (bygger "YYYY-MM-DD" af Date-objektets LOKALE år/måned/dag) til at formatere en Date som kalenderdato-streng. `.toISOString()` konverterer til UTC først og rykker datoen en dag tilbage for brugere i tidszoner foran UTC (fx Danmark) — gav konkret en "i dag er faktisk i går"-bug i kalenderens quick-add, indtil den blev rettet.

---

## Demo-login
- Email: `demo@tend.dk`
- Password: `tend2026`
- Kræver: opret bruger i Supabase Auth → kør `supabase/demo_seed.sql` i SQL Editor
- Demo-gård: Mosegård Demo (Odsherred) med 8 lam, 12 høns, 6 bede, 10 plantninger, 8 opgaver

---

## AI-rådgiverens rolle
Rådgiveren taler som en erfaren regenerativ landmand og rådgiver — ikke som en database-forespørgsel. Den kender via `farmContext.ts`:
- Gårdens dyr, flokke, hændelseshistorik
- Marker, sektioner, jordmålinger
- Bede, aktive og planlagte plantninger
- Vejrdata for gårdens GPS-position
- Gårdens AI-profiltekst fra settings

Den skal give råd som:
- "Er vi på rette kurs overordnet?"
- "Marken har haft for kort hvile — overvej at lade den ligge til næste forår"
- "Tagetes imellem tomaterne tiltrækker bier og holder bladlus væk"
- "Din OM% er steget 0.4 point — det svarer til ~4 tons CO2/ha bundet det sidste år"

**Partistørrelse (timePlanner):** et parti høster jævnt over hele sin høstperiode, så der dimensioneres efter den ugentlige høst r, som mindst `MIN_USE_SHARE` (0,4) af høstugerne stadig mangler, og samlet forventet høst pr. afgrøde loftes til `MAX_SURPLUS_FACTOR` (1,4) x behovet. Uden det jagtede planen sæsontoppe med gentagne partier (106 tomatplanter til 82 kg, 100+ kg overskud). Spidsbehov kan ikke dækkes helt af jævn høst; resten meldes som "fordeling".

**Behov = sæsonmål (seasonDemand i timePlanner):** ugeskemaet (grossistindkøb) bruges kun til samlet kg pr. afgrøde. Kg fordeles jævnt over afgrødens naturlige høstperiode (første mulige høst efter plantevinduer og nowWeek, til sæsonslut, begrænset af sortens høstmåneder). Restauranten køber resten ind eller bruger/fryser det i sæson. Ændr ikke tilbage til ugentlig matchning — den gav 100+ kg overskud. MAX_SURPLUS_FACTOR er 1,2.

**Profiler:** salat sås direkte (9 uger til høst, 4 ugers høst pr. såning). Databasens `days_to_harvest_transplant` bruges kun til forspirede afgrøder — det er dage fra udplantning og passer ikke til direkte såning.
Persille og ærteblomst sås direkte. Rucola, mizuna og feldsalat har egne profiler (direkte såning). Høstperioder forlænget for koriander, dild, ærteskud, kartoffel, fennikel, glaskål, hvidkål, spidskål, skalotteløg og hvidløg for at undgå for mange såninger.

**Flere sorter pr. afgrøde:** en række i sæsonplanens behovsliste (`DemandRow`, lib/demandVarieties.ts) har en liste af sorter med andel i procent. `expandDemand` udvider den til én `PlanDemand` pr. sort (kg-forløbet skaleres med andelen) lige før `planSeason`, så planlæggeren og `commitSeasonPlan` ikke ved noget om sortsdelingen. Overrides (udbytte, uger til høst) ligger pr. sort. Tradeoff-tekster slår sorter med samme label sammen.

**Sorter fra frøforhandler (`supabase/froebutikken_sorter.sql`):** `crop_varieties.source_url` er link til forhandlerens side (vises som "Køb frø" på afgrødesiden) — bevidst uden antal frø og pris, da leverandøren kan skifte. Sorter indlæst derfra har kun fakta fra siden; rækkeafstand, dage til høst, høstmåneder og udbytte er artsmedian hvor siden intet siger, og det står i sortens `care_notes` ("artsgennemsnit, ikke sortsspecifikke"). Tjek kg pr. plante i sæsonplanen for disse sorter. 20 nye arter og 3 nye familier (katost-, isblomst- og blyrodfamilien) blev oprettet; frøsælgerens `Timian`, `Rosmarin` og `Salvie` er artsfrø, lagt som "Almindelig ...".

**Artsmedian på eksisterende sorter (`supabase/artsmedian_udfyld.sql`):** 51 sorter fik tomme rækkeafstand, planteafstand, dage til høst, høstmåneder og udbytte udfyldt med medianen for arten (kun hvor mindst to sorter af arten har et tal; ikke træer/buske). Det står i sortens `care_notes` ("Udfyldt med artsgennemsnit"). Resten mangler stadig og kræver research pr. sort.

**Research på frølistens sorter (`supabase/frosorter_research_udfyld.sql`):** 32 sorter fik tomme dage (fra såning; for solsikke/morgenfrue dage til blomst), afstand, solbehov og enkelte høstmåneder udfyldt fra frøfirmaers og RHS' sider. Kilden står i sortens `care_notes` ("Tal efter research"). Tallene er mest fra amerikanske firmaer, så dage kan være 10-20 % længere i Danmark. Udeladt hvor kilder var uklare eller uenige (jungleagurk, Purple-podded Desiree, Delikett, Earlibird, Hannibal, Carentan 2, løvstikke, Volhart, Maya, Giant Yellow Single).

**Sæsonplanlæggerens udkast, Årets sorter og prioritet (`supabase/season_plan_ux.sql`):**
- Udkast: `season_plan_drafts` (ét pr. gård, jsonb med år, includeExisting og behovsrækker). `useSeasonDraft` gemmer til browseren straks og til databasen 600 ms efter hver ændring (og når fanen skjules/forlades); et nyere udkast i browseren går forud for databasens. Planen selv gemmes ikke, den genberegnes. Udkastet slettes af "Start forfra" og efter "Implementér planen". En tom liste sletter udkastet.
- Årets sorter: `season_varieties(farm_id, year, variety_id)`. `YearVarietiesImport` + `lib/yearVarieties.ts` (`parseVarietyInput`) genkender sortnavne, links (match på `source_url` eller produkt-id i stien) og hele indsatte kurv-sider. Ukendte sorter kan oprettes som gårdsegne sorter (`ownVarietyRow`, tal kopieret fra artens bedst beskrevne sort og markeret som artsgennemsnit). Nye rækker i behovslisten får automatisk alle årets sorter af arten med lige fordeling (`yearPicks`/`applyYearVarieties` i `lib/demandVarieties.ts`). Ingen serverkald til eksterne sider.
- Prioritet: `DemandRow.level` (høj/mellem/lav, mangler = mellem). `expandDemand` sorterer stabilt efter niveau; planSeason er uændret. Pilene er fjernet.
- Ligelig deling (`planSeasonFair` i `lib/timePlanner.ts`): afgrøder på samme prioritetsniveau (og samme slags, varmekrævende eller ej) dækker samme procent af behovet, hvis pladsen ikke rækker (cap pr. række via `opts.caps`, fundet ved halvering). Højere niveau går stadig forud for lavere. Uden det tog den først planlagte afgrøde al pladsen (70 kg tomater fyldte tunnellen, 19 kg peber fik 0 %). Årsag `"delt"` på huller, og en note i tradeoffs. Er pladsen nok, er resultatet identisk med `planSeason`.

**Dyrkningstrin (`supabase/crop_care_steps.sql` — skal være kørt):** `crop_care_steps` (pr. art, evt. pr. sort; `farm_id` tom = fælles, ellers gårdens egne) er opgaver ud over så/udplant/høst: titel, forklaring, `anchor` (udplantning, ved direkte såning sådatoen, eller såning), `weeks_after`, `window_days` og `repeat_for_weeks` (gentagelse = ÉN opgave med et vindue over perioden, ikke en opgave pr. gang). Et sorttrin med samme titel som artens erstatter det. `lib/plantingCare.ts` (`loadCareSteps`, `careTaskRows`, `buildCareTaskRows`) bygger opgaverne (`task_type='pleje'`, `farm_tasks.care_step_id`, noten = trinnets forklaring; trin der allerede er overstået springes over) og kaldes fra Tilføj plantning, Dyrkningsguiden og Sæsonplanen (`commitSeasonPlan`). `syncPlantingTasks` følger trinene: manglende oprettes, ikke-udførte flyttes når udplantnings-/sådatoen rettes, udførte røres ikke. Sortens plejenote (`care_notes`) og plantningens egen note vises under "Sådan gør du" på så- og udplantningsopgaven (`noteLines` i `plantingHowTo.ts`). Første trin: tomat (bind op, fjern sideskud), løvemund (knib toppen), frøkenhat (knib knop, pluk og fjern visne). **Fase B (`supabase/crop_care_steps_b.sql` — skal være kørt):** sortens side (`/farming/crops/[id]`) har afsnittet "Dyrkningsopgaver" (`CareStepsEditor.tsx`): fælles trin kan tilpasses eller skjules for netop denne sort (en række med `variety_id` og samme titel, `disabled=true` skjuler; `loadCareSteps` filtrerer dem fra), egne trin kan tilføjes for arten eller kun sorten og rettes/slettes (fælles trin, `farm_id` tom, er skrivebeskyttede). `variety_farm_notes` (pr. gård og sort) er "Din note til sorten" og vises under "Sådan gør du". Ændringer gælder nye plantninger; eksisterende får dem, når plantningen åbnes og gemmes. Plejeopgaver samles i kalenderen/Drift pr. trin og dag ("Knib toppen 22. maj"; `groupKind(taskType, method, title)` bruger titlen før " — "), og trinnets forklaring (opgavens `notes`) står i gruppens linjer. **Fase C (kørt, `supabase/care_steps_fase_c.sql`):** fælles trin (farm_id tom) for 20 afgrøder: agurk, peberfrugt, chili, aubergine, tagetes, cosmos, solsikke, basilikum, gulerod, rødbede, salat, kartoffel, ært, bønne, squash, græskar, hvidkål, broccoli, grønkål og porrer. Ugetal er omregnet fra højde/stadie i kilderne (RHS, Bolius, universiteters havevejledninger, Floret) og er vejledende. Stangbønnetrin (stativ, opbinding, knib toppen) ligger kun på sorter med `needs_support`. Solsikkens "knib toppen" er bevidst udeladt, fordi den skader enkeltstænglede sorter; tilføj den pr. sort for grenede typer.

**Status følger opgaverne (`lib/plantingStatus.ts`):** når en opgave med `bed_planting_id` krydses af (`CheckTaskButton` og "Afkryds alle" i `TaskGroupCard`), flyttes plantningens status fremad med `advancePlantingStatus`: Sæt til at spire -> spiret, Så direkte og Udplant -> plantet. Aldrig tilbage, og fjernet røres ikke. Høst sætter kun status til høstet via knappen "Gem · høsten er slut" i tidsspørgsmålet (én høstopgave dækker ofte flere ugers høst, og høstet frigør pladsen i bedet). Status kan stadig rettes i Rediger plantning.

**Metoder ved plantning (`lib/plantingMethods.ts`):** værdierne i `bed_plantings.method` (`direkte_sået`, `udplantet_eget`, `udplantet_købt`) er uændrede, men teksterne er i bydeform, fordi man oftest planlægger fremad: knapperne hedder "Så direkte i bedet", "Udplant egne planter" og "Udplant købte planter" (`METHOD_OPTIONS`), og plantningskortet viser fremtid for planlagte ("Skal udplantes (købte planter)") og datid for resten (`methodLabel(method, status)`). Købte planter har ingen sådato og ingen "Sæt til at spire"-opgave; indkøbsopgaven hedder "Køb N planter" (præcis antallet; frø er antal × 1,3) og har frist to dage før udplantningen (`buyPlants` i `buildPlantingTaskRows`). Indkøbsopgaven har et vindue fra oprettelsen til en uge før første trin (så/udplant). **Forfalden = vinduets sidste dag er passeret** (`due_date_end ?? due_date`), ikke startdatoen: Drift/Oversigt (`UnifiedTasks.tsx`) og bedlisterne (`TaskList.tsx`) viser en opgave med et åbent vindue som "i dag" med "Senest <dato>", og først efter fristen som forsinket. `syncPlantingTasks` omdøber en ikke-udført indkøbsopgave mellem "Køb N frø" og "Køb N planter", når metoden skifter.

**Ret direkte i sæsonplanen (planvisningen):** planen regnes live om (`useMemo` + `planSeasonFair`, ca. 100 ms for 28 afgrøder og 45 bede), hver gang behov, bede eller rettelser ændres, så der er ingen "Lav plan igen". Under "Vis detaljer" på hver afgrøde (`PlanReview.tsx`, `ReviewEditing`) kan man: ændre hele afgrødens kg-behov (alle sorter skaleres med, fordelingen bevares), ændre prioritet (høj/mellem/lav), fjerne hele afgrøden, og pr. sort ændre andelen i procent (`setShare`, 1–99 %, de andre sorter skaleres proportionalt) eller fjerne sorten (andelen fordeles på de andre). Antal planter pr. såning kan IKKE længere rettes i planvisningen (fjernet, fordi andelen styrer det); `planSeason`/`planSeasonFair` kan stadig tage `opts.plantOverrides`, men intet i UI'et bruger det, og udkastet gemmer ikke længere `plantEdits`. Rettelser ændrer behovslisten og gemmes i udkastet. Planvisningen viser dækning før/efter seneste rettelse og har "Fortryd seneste rettelse" (op til 20 trin, kun rettelser i planvisningen). **Én afgrøde = ét kort:** sorterne af samme afgrøde samles i ét kort i planvisningen (`CropCard` i `PlanReview.tsx`; `PlanDemand.groupId`/`CropPlan.groupId` = behovsrækkens id, sat i `expandDemand`). Kortet viser samlet behov, dækning, mangel og "Fylder højst X m² (Y bede) på én gang" (`peakFootprint` i `lib/timePlanner.ts`, bruger `Batch.areaM2` og samme belægningsregel som planens spidsbelægning), én månedsgraf for hele afgrøden, og rettelser for hele afgrøden (`onCropKg`, prioritet, fjern). Sorterne ligger som lille liste under (kg og andel, ret andelen i %, fjern sort, såninger, huller og dyrkningstal).

**Såninger og hele bede (trin 1 af forenklingen af planlæggeren):** hver afgrøde har en `sowMode` og en `allowSplit` (`DemandRow`, `PlanDemand`, valgt pr. afgrøde i planvisningen; mangler = standard fra `defaultSowMode`/`defaultAllowSplit` i `lib/cropTiming.ts`, som bruger profilnøglen `ResolvedProfile.key`). **Én såning** (standard for de fleste, bl.a. gulerod, rødbede, pastinak, kartoffel, løg, porrer, hvidkål, tomat og andre varmekrævende): behovsugerne er ÉN periode, der får ét parti dimensioneret til periodens samlede kg og høster over hele perioden (højst 30 uger) — ikke til de travleste uger. **Få såninger** (ært, bønne, solsikke, broccoli, blomkål, fennikel, spidskål, glaskål): 2–3 sammenhængende perioder, ét parti pr. periode (`roundsPlan` i `planSeason`). **Løbende** (salat, spinat, radise, rucola, mizuna, feldsalat, ærteskud, koriander, dild, forårsløg): den gamle metode, nyt parti hver 3.–4. uge; den er uændret (testet identisk med den gamle planlægger, når alt er sat til løbende + må deles). Hele bede: en afgrøde med `allowSplit=false` bruger kun bede uden andre afgrøder i perioden og holder resten af bedet af til sig selv (`reserved`-blok med `owner` = afgrødens række), så andre afgrøder ikke får "3,2 til 5,8 m"; sorterne af samme afgrøde må dele det bed (resten bruges først), og bedene vælges så afgrøden holdes samlet i få sektioner (`wholeBedOrder`, `PlanBed.section`). Standard `allowSplit=true` for varmekrævende afgrøder (tunnel), urter og løbende afgrøder. `Batch.wholeBed`/`bedAreaM2` gør, at "Fylder højst X m² (Y bede)" (`peakFootprint`) tæller hele bedet. Mangel på hele bede vises som plads-hul; kortet foreslår "Må dele bed". Hele bede og én lang høstperiode rammer dækningen, når bedene er overbelagt (syntetisk test: ca. 70 % mod 83 % ved halvt behov, men 92 % mod 47 % ved realistisk behov); tallene afhænger af bedenes længde. Faste plantetal pr. såning (`plantOverrides`) virker kun for løbende afgrøder. Næste trin: følgeplanter (basilikum imellem tomat), se aftalen.

**Sæsonplanens opgaver og sletning (`supabase/season_plan_cleanup.sql`):** `commitSeasonPlan` (`lib/seasonPlanCommit.ts`) mærker plantninger med `bed_plantings.plan_year` og `expected_harvest_end_at`. Opgaver: udplantning, direkte såning og høst er én pr. plantning knyttet til den plantning (og dermed dens bed); frøindkøb er ÉN samlet opgave for hele sæsonen og forspiring ÉN opgave pr. sådato (`buildSeasonWideTasks`, uden bed, `farm_tasks.plan_year` sat, listen står i `notes`). `buildPlantingTaskRows` har `skipBuy`/`skipIndoorSow`/`estimates` til det. `DeletePlanButton` i Sæsonplan sletter planlagte plantninger for året (+ valgfrit dem uden mærke) og de samlede opgaver — aldrig sektioner/bede. Bednavn sættes ikke dobbelt (`planBeds.ts`), og kalenderen viser ikke høst to gange, når plantningen har en høstopgave.

**Bedvisning med tid:** `lib/plantingTimeline.ts` (`plantingSpan`, `activeInMonth`, `defaultMonth`, `groupByCrop`) regner hvornår en plantning står i bedet (udplantning/såning til `expected_harvest_end_at`, ellers høststart + 21 dage; ukendt = altid til stede). Bedsiden bruger `BedTimeView` (sæsonlinje `SeasonStrip` som månedsvælger + tegning af kun det, der står i bedet i den valgte måned — successioner tegnes ellers oven i hinanden). Selve bedtegningen (`BedLayoutSVG`) er fjernet fra bedsiden og findes kun i Tilføj/Rediger plantning; bedsiden viser sæsonlinje, måned og en liste. Plantningerne grupperes pr. afgrøde·sort i `<details>`. Sektionssiden viser "Nu/Næste" og en kompakt sæsonlinje pr. bed i stedet for chips. `TaskList` viser forfaldne + de næste 5 opgaver med "Vis alle". `PlantingCard` har afstande, metode, familie, noter og udbytteblok bag "Detaljer".

**"Sådan gør du" på så-/udplantningsopgaver:** `lib/plantingHowTo.ts` (`howToLines`, `fetchHowTos`) regner antal planter, bed, afstand i rækken, antal rækker (`calcLayout`) og zonelængde ud af plantningens egne tal, hver gang siden vises (derfor aldrig forældet). `components/ui/HowTo.tsx` folder det ud under opgaven på bedsiden, i Drift og i kalenderens dagsvisning. Kun opgaver med `bed_planting_id` og type udplantning/såning får det. `CheckTaskButton` foreslår i dag som faktisk dato (eller opgavens startdato, hvis den ligger i fremtiden) og skriver den valgte dato til `sowed_at`/`transplanted_at`.

**Samlede opgaver pr. dag (Drift, kalenderens dagsvisning og månedsvisning):** `lib/taskGrouping.ts` (`buildTaskGroups`) samler opgaver af samme slags (Udplant / Så direkte / Sæt til at spire / Høst), samme dag, hvis der er mindst to — vinduer ignoreres, rækken viser sit eget vindue. De samlede sæsonopgaver (`Forspir <dato>`, `Køb sæsonens frø`, genkendes på titel + notes uden bed) bliver altid til en gruppe, hvor linjerne i notes (`Afgrøde · Sort: N planter|frø`) foldes ud pr. sort med egen "Sådan gør du" (forspiring: frøantal ×1,3; indkøb: tjek lageret). Databasen har stadig én opgave pr. plantning; `TaskGroupCard` (`app/(app)/operations/`) viser overskriften ("Udplant 27. april" + afgrøderne i én sætning), folder ud til afgrøde og bed/sort, og hver bed-række krydses af for sig med `CheckTaskButton` (faktisk dato + tid) eller alle på én gang; en samlet opgave krydses af som helhed. Månedsvisningen viser én linje pr. slags pr. dag ("Udplant: tomat, agurk") og samler periode-bjælker med samme slags og samme vindue (`daySummaries`/`mergeRanges` i `calendar/page.tsx`). Bed- og sektionssiderne viser kun det enkelte beds egne opgaver.

**Navigation (tilbage-knap):** `components/ui/TopBar.tsx` + `lib/navigation.ts`. De seks faner i bunden er topniveau (ingen tilbage-knap, bjælken viser "Tend" + fanens navn). ALLE andre sider får "‹ Tilbage" + sidens titel. `resolveNav(pathname, search)` giver titel og logisk oversiden fra en regelliste (RULES, rækkefølgen betyder noget: mere specifikke først; Økonomi-underviser via `?tab=`/`?mode=`). Tilbage går ét skridt tilbage i det, man har besøgt (en stak i `TopBar`, som telefonens tilbage), men springer en formular (`/new`, `/edit`) over og går da til oversiden; uden historik (direkte link, genindlæsning) går den til oversiden. Sider må IKKE have egne "← …"-links til oversiden; en ny side skal tilføjes i `RULES`, ellers falder den tilbage til fanens forside med titlen "Tend". Skift mellem søskende-visninger (fanerne på budgetsiden, måneder i kalenderen, dag til dag) slås sammen til ét skridt i stakken (`n` = antal browser-poster) og Tilbage hopper dem over med `history.go(-n)`; de regnes som søskende, når siden er den samme (eller begge er kalenderdage) og oversiden er den samme. Interne trin-tilbage ("Skift art", "Tilbage til behovsliste") er uændrede.

**Færre oplysninger ad gangen (generelt mønster):** overblik først, detaljer bag et tryk med native `<details>` (ingen state). Brugt i: kalender/Drift/dashboard (`TaskGroupCard`, "Mere fra gården", "Vis alle"), bedsider (`TaskList`, `PlantingCard` "Detaljer"), Frø og forspiring (indkøbsliste åben kun når der er noget at købe, "Kan sås nu" og Frølager lukkede med antal i overskriften, linjer foldes ud) og sæsonplanens gennemsyn (`PlanReview`: én linje pr. afgrøde med dækning og mangel, tal/måneder/huller/årsager ved tryk). Næste kandidater: Rotation (4 åbne blokke), Økonomi (605 linjer) og Dyrkningsguiden — se dem på skærmen før de ændres. Et lyst tema ligger urørt på grenen `lys-tema` (brugeren valgte den mørke); en lys/mørk-funktion er et muligt senere arbejde (farverne står hårdkodet i tailwind.config.ts, globals.css og ~250 inline-steder).

