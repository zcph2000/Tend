-- Frøkenhat (Zinnia elegans), sort Pumila mix — fakta fra frøsælgerens side (kilde-link gemmes på sorten)
insert into crop_species (family_id, name_da, scientific_name, plant_type)
select (select id from crop_families where name_da='Kurvblomstfamilien' limit 1), 'Frøkenhat', 'Zinnia elegans', 'etårig'
where not exists (select 1 from crop_species where name_da='Frøkenhat');

insert into crop_varieties (variety_type, direct_sow, indoor_propagation, sowing_depth_cm,
  sow_indoor_from_month, sow_indoor_to_month, direct_sow_from_month, direct_sow_to_month, transplant_from_month, transplant_to_month,
  harvest_from_month, harvest_to_month, plant_spacing_cm, sun_requirements, pinching_required,
  description, care_notes, species_id, name, source_url, is_system_variety)
select 'blomst', true, true, 1,
  4, 5, 6, 6, 5, 6,
  7, 9, 25, 'fuld sol', true,
  'Etårig sommerblomst, ca. 50 cm høj, med blomster i rød, orange og lyserød. Tiltrækker sommerfugle og er god som snitblomst med lang holdbarhed.',
  'Sås direkte på voksestedet i juni, ikke dybere end ca. 1 cm. Kan også forsås indendørs fra sidst i april til maj og plantes ud midt i maj til juni. Knib den første blomsterknop af for ekstra tætte planter. Pluk ofte og fjern visne blomsterhoveder, så den blomstrer hele sommeren. Blomstringsmånederne er et skøn (siden skriver kun "hele sommeren"); spiretid og rækkeafstand er ikke oplyst.',
  (select id from crop_species where name_da='Frøkenhat' order by created_at limit 1),
  'Pumila mix', 'https://froebutikken.dk/shop/3-blomsterfroe/507-froekenhat-froe-zinnia-elegans-pumila-mix-ca-200-froe/', true
where not exists (select 1 from crop_varieties where species_id=(select id from crop_species where name_da='Frøkenhat' order by created_at limit 1) and lower(name)='pumila mix');
