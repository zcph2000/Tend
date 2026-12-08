-- Efterafgrøder og grøngødning i afgrødedatabasen (vejledende tal for dansk klima).
-- Bruges af rådgiveren sammen med lib/coverCrops.ts. Rødkløver, hvidkløver og hestebønne findes i forvejen.
BEGIN;

INSERT INTO crop_families (name_da, scientific_name) VALUES
  ('Vandbladfamilien', 'Hydrophyllaceae'),
  ('Græsfamilien', 'Poaceae')
ON CONFLICT (scientific_name) DO NOTHING;

INSERT INTO crop_species (family_id, name_da, scientific_name, plant_type)
SELECT f.id, v.name_da, v.scientific_name, 'etårig'
FROM (VALUES
  ('Honningurt',     'Phacelia tanacetifolia',          'Vandbladfamilien'),
  ('Boghvede',       'Fagopyrum esculentum',            'Pileurtfamilien'),
  ('Vikke',          'Vicia sativa',                    'Ærtefamilien'),
  ('Inkarnatkløver', 'Trifolium incarnatum',            'Ærtefamilien'),
  ('Olieræddike',    'Raphanus sativus var. oleiformis','Korsblomstfamilien'),
  ('Gul sennep',     'Sinapis alba',                    'Korsblomstfamilien'),
  ('Vinterrug',      'Secale cereale',                  'Græsfamilien')
) AS v(name_da, scientific_name, family_name)
JOIN crop_families f ON f.name_da = v.family_name
WHERE NOT EXISTS (SELECT 1 FROM crop_species s WHERE s.name_da = v.name_da);

INSERT INTO crop_varieties (
  species_id, name, variety_type, direct_sow, indoor_propagation,
  direct_sow_from_month, direct_sow_to_month, description, care_notes, is_system_variety
)
SELECT s.id, v.name, 'dækafgrøde', true, false, v.m_from, v.m_to, v.descr, v.care, true
FROM (VALUES
  ('Honningurt',     'Standard honningurt',     4, 8,  'Hurtig, blomstrende grøngødning; fremragende for bestøvere og nyttedyr.', 'Vejledende. Sås bredt, 7–8 uger til blomstring. Slå ned før frøsætning. Ikke kvælstofbinder.'),
  ('Boghvede',       'Standard boghvede',       5, 8,  'Meget hurtig dækafgrøde (ca. 5 uger til blomstring); kvæler ukrudt og mobiliserer fosfor.', 'Vejledende. Frostfølsom. Nedmuldes ved blomstring. Ikke kvælstofbinder.'),
  ('Vikke',          'Sædvikke',                3, 8,  'Kvælstofbindende grøngødning; god forfrugt til tunge gødere.', 'Vejledende. Ca. 10 uger til den har gjort nytte. Ærtefamilien — undgå lige efter ærter/bønner.'),
  ('Inkarnatkløver', 'Standard inkarnatkløver', 4, 8,  'Kvælstofbindende, blomstrer flot og forbedrer jordstrukturen.', 'Vejledende. Ca. 10 uger. Ærtefamilien — undgå lige efter ærter/bønner.'),
  ('Olieræddike',    'Standard olieræddike',    7, 9,  'Dybe pælerødder løsner komprimeret jord og fanger kvælstof inden vinter.', 'Vejledende. Korsblomst — undgå lige før kål (knoldbægersvamp). Ikke kvælstofbinder.'),
  ('Gul sennep',     'Standard gul sennep',     6, 9,  'Meget hurtig dækning og ukrudtsundertrykkelse.', 'Vejledende. Korsblomst — undgå lige før kål (knoldbægersvamp). Ikke kvælstofbinder.'),
  ('Vinterrug',      'Standard vinterrug',      9, 10, 'Overvintrer og holder jorden dækket; masser af organisk stof i foråret.', 'Vejledende. Slås ned i april–maj før aksdannelse; vent 3–4 uger efter nedmuldning før såning/plantning.')
) AS v(species, name, m_from, m_to, descr, care)
JOIN crop_species s ON s.name_da = v.species
WHERE NOT EXISTS (SELECT 1 FROM crop_varieties x WHERE x.species_id = s.id AND x.name = v.name);

COMMIT;
