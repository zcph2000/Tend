-- Udfyld tomme felter på sorter fra frølisten med tal fra frøselskaber/haveoplysning (kun hvor kilden angiver tallet tydeligt).
-- Overskriver aldrig eksisterende værdier. Dage er fra såning (direkte); for solsikke/morgenfrue er det dage til blomst.
with d(art, sort, dd, rs, ps, hf, ht, sol, kilde) as (values
 ('Rapini (vinterbroccoli)','Rapini',45,45,15,null::int,null::int,'fuld sol','Johnny''s, True Leaf'),
 ('Okra','Clemson Spineless',60,90,45,null,null,'fuld sol','Rupp Seeds, True Leaf'),
 ('Majs','Earlibird F1',null,45,45,null,null,'fuld sol','RHS, Tozer Seeds'),
 ('Majs','Glasmajs (blanding)',110,76,null,null,null,null,'NCSU Extension, Johnny''s'),
 ('Ræddike','Spanish Black',65,30,null,null,null,'fuld sol','Fedco, True Leaf'),
 ('Newzealandsk spinat','Standard',60,75,null,null,null,'fuld sol','USU Extension, Fedco'),
 ('Basilikum','Dark Opal',70,45,20,null,null,'fuld sol','Johnny''s, True Leaf'),
 ('Citronmelisse','Standard citronmelisse',70,60,null,null,null,'fuld sol','Johnny''s, Wisconsin Extension'),
 ('Knoldet hulsvøb','Standard knoldet hulsvøb',null,25,10,6,7,'fuld sol','Fryd, Plantura (efterårssået)'),
 ('Ramsløg','Standard ramsløg',null,20,20,null,null,null,'Plantura, RHS'),
 ('Timian','Smalbladet (Thymus serpyllum)',90,45,20,null,null,'fuld sol','Johnny''s, RHS'),
 ('Timian','Common Thyme',90,null,null,null,null,null,'Johnny''s, True Leaf'),
 ('Salvie','Almindelig salvie',85,null,null,null,null,'fuld sol','Johnny''s'),
 ('Rosmarin','Almindelig rosmarin (frø)',null,null,null,null,null,'fuld sol','Johnny''s, RHS'),
 ('Gulerod','Rainbow',null,null,null,null,null,'fuld sol','True Leaf, Johnny''s'),
 ('Gulerod','St. Valery',85,null,null,null,null,'fuld sol','True Leaf'),
 ('Radise','Malaga',35,null,null,null,null,null,'Rare Seeds'),
 ('Radise','Easter Egg',30,null,null,null,null,null,'Johnny''s, Hudson Valley Seed'),
 ('Ært','Alderman',70,null,null,null,null,'fuld sol','McKenzie Seeds, Hudson Valley Seed'),
 ('Ært','Delikett',null,null,null,null,null,'fuld sol','RHS, Fryd'),
 ('Ært','Ærteskud',10,null,null,null,null,null,'Johnny''s, True Leaf'),
 ('Pastinak','Guernsey',110,null,null,null,null,'fuld sol','Rare Seeds, Bakker'),
 ('Koriander','Cilantro',40,null,null,null,null,null,'Gardening Know How, RHS'),
 ('Rucola','Rucola (standard)',35,null,null,null,null,null,'Cornell, RHS'),
 ('Rucola','Vild rucola (Diplotaxis)',40,null,null,null,null,'fuld sol','Rare Seeds, RHS'),
 ('Morgenfrue','Radio Orange',55,null,null,null,null,null,'Super Seeds, Gardyn (dage til blomst)'),
 ('Solsikke','Henry Wilde',100,null,null,null,null,'fuld sol','Johnny''s, Rare Seeds (dage til blomst)'),
 ('Solsikke','Chocolat',70,null,null,null,null,'fuld sol','Johnny''s, Super Seeds (dage til blomst)'),
 ('Solsikke','Autumn Beauty',80,null,null,null,null,'fuld sol','Johnny''s, McKenzie (dage til blomst)'),
 ('Solsikke','Vincent''s Choice Tangy',60,null,null,null,null,'fuld sol','Johnny''s, Berlin Seeds (dage til blomst)'),
 ('Solsikke','Maya',null,null,null,null,null,'fuld sol','Burpee, Just Seed'),
 ('Solsikke','Giant Yellow Single',null,null,null,null,null,'fuld sol','Southern Harvest')
), t as (
 select v.id, d.*,
  (v.days_to_harvest_direct is null and v.days_to_harvest_transplant is null and d.dd is not null) f_dd,
  (v.row_spacing_cm is null and d.rs is not null) f_rs, (v.plant_spacing_cm is null and d.ps is not null) f_ps,
  (v.harvest_from_month is null and d.hf is not null) f_hf, (v.sun_requirements is null and d.sol is not null) f_sol
 from d join crop_species s on s.name_da = d.art join crop_varieties v on v.species_id = s.id and v.name = d.sort and v.source_url is not null)
update crop_varieties v set
 days_to_harvest_direct = case when t.f_dd then t.dd else v.days_to_harvest_direct end,
 row_spacing_cm = case when t.f_rs then t.rs else v.row_spacing_cm end,
 plant_spacing_cm = case when t.f_ps then t.ps else v.plant_spacing_cm end,
 harvest_from_month = case when t.f_hf then t.hf else v.harvest_from_month end,
 harvest_to_month = case when t.f_hf then t.ht else v.harvest_to_month end,
 sun_requirements = case when t.f_sol then t.sol else v.sun_requirements end,
 care_notes = trim(coalesce(v.care_notes,'') || ' Tal efter research: ' || array_to_string(array_remove(array[
   case when t.f_dd then 'dage' end, case when t.f_rs or t.f_ps then 'afstand' end, case when t.f_hf then 'høstmåneder' end, case when t.f_sol then 'sol' end], null), ', ') || ' (kilde: ' || t.kilde || ').')
from t where v.id = t.id and (t.f_dd or t.f_rs or t.f_ps or t.f_hf or t.f_sol);
