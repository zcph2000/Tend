-- Fase C: fælles dyrkningstrin for de mest almindelige afgrøder (farm_id = null, gælder alle gårde).
-- Ugetal er omregnet fra højde/stadie i kilderne (RHS, Bolius, universiteters havevejledninger, Floret) og er vejledende.
insert into crop_care_steps (species_id, variety_id, farm_id, title, notes, anchor, weeks_after, window_days, repeat_for_weeks, task_type, sort_order)
select s.id, null, null, v.title, v.notes, v.anchor, v.weeks, v.win, v.rep, 'pleje', v.ord
from (values
-- AGURK
('Agurk','Bind op','Sæt en høj snor, wire eller stage op til taget ved udplantning. Bind hovedstammen op tidligt og igen, når den løsner sig. Lad kroge og tråde sidde.','udplantning',0,7,8,1),
('Agurk','Fjern nedre sideskud','Fjern sideskud på de nederste ca. 50 cm af stammen for luft og ren bund. Fjern også gamle, nedre blade løbende. Gælder drivhusagurker; frilandsagurker knibes efter 7 blade.','udplantning',4,7,6,2),
('Agurk','Start gødning','Giv flydende gødning ca. hver 10.-14. dag fra 2-3 uger efter udplantning, tomatgødning ved blomstring. Agurker i jorden kræver ofte ingen gødning.','udplantning',3,7,10,3),
-- PEBERFRUGT
('Peberfrugt','Fjern de første blomster','Nip de første blomster af efter udplantning, så planten bruger kræfterne på rødder og stamme. Stop efter 2-3 uger. Kilderne er uenige om, om det er nødvendigt.','udplantning',0,14,null,1),
('Peberfrugt','Sæt pind og bind op','Bind planten løst til en pind ved ca. 20 cm højde. Bind sidegrene op med blød snor, efterhånden som de vokser. Stænglerne er sprøde.','udplantning',2,14,null,2),
('Peberfrugt','Gød ved blomstring','Giv kaliumrig flydende gødning, når blomstringen begynder: ugentligt (RHS) eller hver 2. uge (Bolius).','udplantning',5,7,10,3),
-- CHILI
('Chili','Fjern de første blomster','Fjern de første blomster tidligt, så planten sætter flere senere. Stop efter 2-3 uger. Kilderne er uenige om, om det er nødvendigt.','udplantning',0,14,null,1),
('Chili','Nip toppen','Nip planten af lige over et bladhjørne, når den er 20-30 cm høj, for en buskagtig plante med flere frugter. RHS siger, det ikke er nødvendigt.','udplantning',3,14,null,2),
-- AUBERGINE
('Aubergine','Sæt pind og bind op','Sæt en solid pind ved udplantning og bind hovedstammen op. Tilføj pinde til sidegrene, når frugterne er sat.','udplantning',0,7,null,1),
('Aubergine','Knib toppen','Knib toppen af hovedstammen ved ca. 30 cm for at få flere sidegrene og frugter. Kun RHS belægger tidspunktet.','udplantning',3.5,14,null,2),
('Aubergine','Gød fra første blomster','Giv kaliumrig flydende gødning hver 2. uge fra første blomster.','udplantning',5,7,10,3),
('Aubergine','Begræns antal frugter','Fjern ekstra blomster, når der sidder 4-6 frugter på store sorter. Små sorter kan bære flere.','udplantning',9,14,null,4),
-- TAGETES
('Tagetes','Knib toppen','Knib topskuddet lige over et bladpar, når planten har 2 sæt rigtige blade og er 10-20 cm høj. Giver flere sideskud og blomster, men forsinker blomstringen lidt.','udplantning',2,14,null,1),
('Tagetes','Fjern visne blomster','Fjern afblomstrede hoveder lige over nærmeste bladpar hver få dage, så planten bruger kræfterne på nye knopper. For snit er det det samme som at høste jævnligt.','udplantning',7,7,10,2),
-- COSMOS
('Cosmos','Knib toppen','Når planten er veletableret og 20-30 cm høj, klip de øverste 8-10 cm lige over et bladpar. Giver flere og længere stængler, men udskyder blomstringen 2-3 uger.','udplantning',2.5,14,null,1),
('Cosmos','Sæt net eller pinde op','Sæt net eller pinde op tidligt, mens planterne er små, især på blæsende steder og til høje sorter. Kilderne er uenige om, om det er nødvendigt.','udplantning',1,7,null,2),
('Cosmos','Pluk ofte','Klip lange stængler (mindst 45 cm, mellem to bladpar), når knopperne er farvede eller lige ved at åbne. Jo mere du plukker, jo mere blomstrer planten. Fjern visne blomster.','udplantning',7,7,12,3),
-- SOLSIKKE
('Solsikke','Tynd ud','Tynd til endelig afstand: 10-15 cm i rækken til enkeltstænglede snitsorter, 45-60 cm til grenede typer. Trængsel giver svage stængler.','såning',2.5,7,null,1),
-- BASILIKUM
('Basilikum','Knib toppen første gang','Knib hovedskuddet lige over et bladpar, når planten er veletableret og ca. 15 cm høj eller har 2-3 sæt blade. Giver to nye sideskud.','udplantning',2,7,null,1),
('Basilikum','Fjern blomsterknopper','Nip blomsterstænglerne af, så snart de ses, lige over et bladpar. Blomster gør bladene bitre. Lad evt. én plante blomstre til bierne.','udplantning',8,7,8,2),
-- GULEROD
('Gulerod','Dæk med insektnet','Læg tæt insektnet over hele bedet lige efter såning mod gulerodsflue. Nettet bliver liggende til høst og åbnes kun ved lugning og udtynding. Kilderne er uenige om, hvor længe det skal ligge.','såning',0,14,null,1),
('Gulerod','Tynd ud','Tynd, når planterne er ca. 5-6 cm høje, i tørvejr. Afstand 2-7 cm efter sort (se frøposen). Træk de overflødige op, og sæt nettet på igen med det samme, fordi duften lokker gulerodsfluen.','såning',5,14,null,2),
('Gulerod','Lug ukrudt','Hold bedet fri for ukrudt de første uger. Gulerødder vokser langsomt og klarer sig dårligt mod ukrudt. Hak fladt mellem rækkerne, og sæt nettet tilbage efter hver omgang.','såning',3,7,6,3),
-- RØDBEDE
('Rødbede','Tynd ud','Tynd kort efter fremspiring, når planterne er 2-2,5 cm høje, til 5-10 cm mellem planterne. Klip de overflødige over med saks, så du ikke rykker rødderne på dem, du beholder.','såning',2.5,10,null,1),
('Rødbede','Lug ukrudt','Rødbeder tåler hverken ukrudt eller trængsel. Træk ukrudt op i hånden tæt ved planterne, og undgå at hakke nær roden.','såning',2,7,4,2),
-- SALAT
('Salat','Lug ukrudt','Hold de unge planter fri for ukrudt, så de ikke konkurrerer om vand og lys. Salat har lave rødder, så hak kun helt fladt.','udplantning',1,7,4,1),
-- KARTOFFEL
('Kartoffel','Hyp','Træk jord op om stænglerne, så knoldene ikke kommer i lys og bliver grønne. Første gang ved 10-20 cm høje planter, gentag senere. Byg kammen op til ca. 25 cm, og dæk ikke planten helt.','udplantning',5,7,5,1),
('Kartoffel','Tjek for skimmel','Gå rækkerne igennem for gulnede eller brune bladkanter, især i fugtigt vejr. Typisk i juni-juli. Ved let angreb rives bladet af, ved hårdt angreb klippes al toppen, så knoldene ikke smittes.','udplantning',8,7,8,2),
-- ÆRT
('Ært','Sæt ris eller net','Sæt støtten ved såning, ca. 7,5 cm fra frøene. Høje sorter (op til 1,8 m) får net eller hønsenet på pæle, lave sorter kun kviste.','såning',0,7,null,1),
('Ært','Vand ved blomstring','Vand grundigt, når blomstringen begynder, og igen ca. 2 uger senere, så bælgene fylder. For lidt vand giver blomsterfald. Vand jorden, ikke bladene.','såning',7,7,3,2),
-- SQUASH
('Squash/Zucchini','Læg mulch','Læg mindst 5 cm kompost eller mulch rundt om planterne, men hold en frizone ved selve stilken. Det holder på fugten og dæmper ukrudt.','udplantning',1,7,null,1),
('Squash/Zucchini','Håndbestøv','Når der er få insekter (kulde, regn, polytunnel): fjern kronbladene fra en hanblomst og tryk støvknapperne mod midten af flere hunblomster (dem med lille frugtanlæg bag). Gør det tidligt om morgenen.','udplantning',4,7,4,2),
-- GRÆSKAR
('Græskar','Læg mulch','Læg mindst 5 cm mulch rundt om planterne med en frizone ved stilken. Det holder på fugten og dæmper ukrudt.','udplantning',1,7,null,1),
('Græskar','Begræns antal frugter','Behold 2-3 frugter pr. plante til store sorter og 1 til kæmpegræskar. Fjern resten og nye blomster, når frugterne er sat.','udplantning',8,14,null,2),
('Græskar','Løft frugterne fri af jorden','Læg en tegl, træplade eller tør halm under frugterne, så de ikke rådner på fugtig jord. Undgå papir og plast. Flyt ikke ranker efter frugtsætning, de knækker let.','udplantning',9,14,null,3),
-- HVIDKÅL
('Hvidkål','Læg insektnet over','Læg net eller fiberdug på lige efter udplantning mod kålsommerfugle og kålfluer. Brug buer, så nettet ikke rører bladene, og tæt kanterne. Nettet ligger til høst. Alternativ mod kålflue: kålfluekraver (8-15 cm skive) tæt om stilken.','udplantning',0,7,null,1),
('Hvidkål','Topgød','Giv kvælstofrig gødning (kompost eller organisk gødning) i række eller ring 10-15 cm fra stilken, ikke på bladene. Stop, når hovederne er dannet, ellers kan de revne.','udplantning',3,14,null,2),
-- BROCCOLI
('Broccoli','Læg insektnet over','Læg net eller fiberdug på lige efter udplantning mod kålsommerfugle, kålfluer og duer. Nettet ligger til høst. Alternativ mod kålflue: kålfluekraver (8-15 cm skive) tæt om stilken.','udplantning',0,7,null,1),
('Broccoli','Topgød','Giv kvælstofrig gødning ca. 3 uger efter udplantning, 10-15 cm fra stilken. Evt. mere, når hovederne begynder at vise sig.','udplantning',3,14,null,2),
-- GRØNKÅL
('Grønkål','Læg insektnet over','Læg net eller fiberdug på fra udplantning mod insekter, duer og snegle. Nettet ligger til høst. Alternativ mod kålflue: kålfluekraver (8-15 cm skive) tæt om stilken.','udplantning',0,7,null,1),
('Grønkål','Topgød','Giv kvælstofrig gødning ca. 3 uger efter udplantning, 10-15 cm fra stilken (generel kålregel).','udplantning',3,14,null,2),
-- PORRER
('Porrer','Hyp porrerne','Skub jord op om stænglerne 5-8 cm ad gangen, og undgå jord mellem bladene. Start, når porrerne er 25-30 cm høje, og gentag hver 2.-3. uge til 15-20 cm opbygget jord.','udplantning',5,7,8,1)
) as v(species, title, notes, anchor, weeks, win, rep, ord)
join crop_species s on s.name_da = v.species;

-- Stangbønner (kun sorter med needs_support) får de trin, der kræver støtte
insert into crop_care_steps (species_id, variety_id, farm_id, title, notes, anchor, weeks_after, window_days, repeat_for_weeks, task_type, sort_order)
select null, cv.id, null, v.title, v.notes, 'såning', v.weeks, v.win, v.rep, 'pleje', v.ord
from (values
('Sæt stativ','Sæt stativet op før eller ved såning: dobbeltrække af 2,5 m stokke med 45-60 cm imellem rækkerne, eller en wigwam af 4-5 stokke. Sæt det op, før skuddene bliver lange.',0,7,null,1),
('Bind op','Bind skuddene løst til stokken, så de får fat, og bind løse skud op igen løbende, især på blæsende steder.',3,7,4,2),
('Knib toppen','Når planterne når toppen af støtten (ca. 2,5 m), knib eller klip den ekstra vækst af. Det giver sideskud lavere på planten og holder høsten inden for rækkevidde. Ugetallet er et skøn.',9,7,null,3)
) as v(title, notes, weeks, win, rep, ord)
join crop_varieties cv on cv.species_id = (select id from crop_species where name_da = 'Bønne') and cv.needs_support = true;

-- Bønner (alle sorter): udtynding
insert into crop_care_steps (species_id, variety_id, farm_id, title, notes, anchor, weeks_after, window_days, repeat_for_weeks, task_type, sort_order)
select id, null, null, 'Tynd ud', 'Behold den stærkeste plante pr. stok, eller tynd til sortens afstand (buskbønner ca. 15 cm). Tynd, når spirerne er godt fremme.', 'såning', 2, 14, null, 'pleje', 0
from crop_species where name_da = 'Bønne';
