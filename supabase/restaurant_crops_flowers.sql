-- Tilføjer spidskål samt spiselige blomster og snitblomster til afgrødedatabasen.
-- Tal er vejledende skøn fra almindelig dyrkningspraksis (kystnær Sjælland) — ret dem under Afgrøder, hvis de ikke passer.
-- Udbytte for blomster er kg pr. m² (spiselige: blomster; snit: stilke à ca. 30 g).
BEGIN;

INSERT INTO crop_families (name_da, scientific_name) VALUES
  ('Rubladfamilien', 'Boraginaceae'),
  ('Vejbredfamilien', 'Plantaginaceae')
ON CONFLICT (scientific_name) DO NOTHING;

INSERT INTO crop_species (family_id, name_da, scientific_name, plant_type)
SELECT f.id, v.name_da, v.scientific_name, v.plant_type
FROM (VALUES
  ('Spidskål',   'Brassica oleracea (Capitata Group)', 'Korsblomstfamilien', 'etårig'),
  ('Hjulkrone',  'Borago officinalis',                 'Rubladfamilien',     'etårig'),
  ('Løvemund',   'Antirrhinum majus',                  'Vejbredfamilien',    'etårig'),
  ('Lavendel',   'Lavandula angustifolia',             'Læbeblomsterne',     'flerårig'),
  ('Cosmos',     'Cosmos bipinnatus',                  'Kurvblomstfamilien', 'etårig'),
  ('Solsikke',   'Helianthus annuus',                  'Kurvblomstfamilien', 'etårig'),
  ('Zinnia',     'Zinnia elegans',                     'Kurvblomstfamilien', 'etårig'),
  ('Ærteblomst', 'Lathyrus odoratus',                  'Ærtefamilien',       'etårig'),
  ('Ammi',       'Ammi majus',                         'Skærmblomstfamilien','etårig')
) AS v(name_da, scientific_name, family_name, plant_type)
JOIN crop_families f ON f.name_da = v.family_name
WHERE NOT EXISTS (SELECT 1 FROM crop_species s WHERE s.name_da = v.name_da);

INSERT INTO crop_varieties (
  species_id, name, synonyms, variety_type, row_spacing_cm, plant_spacing_cm,
  days_to_harvest_transplant, days_to_harvest_direct, weeks_to_transplant,
  direct_sow, indoor_propagation,
  sow_indoor_from_month, sow_indoor_to_month, direct_sow_from_month, direct_sow_to_month,
  transplant_from_month, transplant_to_month, harvest_from_month, harvest_to_month,
  yield_kg_per_sqm_min, yield_kg_per_sqm_max, description, care_notes, is_system_variety
)
SELECT s.id, v.name, v.latin, v.vtype, v.row_sp, v.plant_sp, v.days_t, v.days_d, v.weeks_tp,
       v.direct_sow, v.indoor, v.si_from, v.si_to, v.ds_from, v.ds_to, v.tp_from, v.tp_to, v.h_from, v.h_to,
       v.y_min, v.y_max, v.descr, v.care, true
FROM (VALUES
  -- name,                species,       latin,                         type,        row, plant, d_tp, d_ds, wks, direct, indoor, si_f, si_t, ds_f, ds_t, tp_f, tp_t, h_f, h_t, ymin, ymax, descr, care
  ('Caraflex F1',   'Spidskål', 'Brassica oleracea (Capitata Group)', 'grøntsag', 40, 40, 65, NULL, 5, false, true, 3, 5, NULL, NULL, 4, 6, 6, 9, 3.0, 4.0,
     'Fast, sød spidskål med små hoveder på ca. 500–800 g. God til rå og tilberedt brug.', 'Vejledende skøn — verificér mod frøposen. Forspir 4–5 uger, udplant efter sidste hårde frost.'),
  ('Hispi F1',      'Spidskål', 'Brassica oleracea (Capitata Group)', 'grøntsag', 40, 40, 60, NULL, 5, false, true, 3, 5, NULL, NULL, 4, 7, 6, 9, 3.0, 4.0,
     'Tidlig, spids forårs- og sommerspidskål med mørkegrønne blade og mild smag.', 'Vejledende skøn — verificér mod frøposen. Kan sås flere gange for succession.'),

  ('Citronfløjl (Lemon Gem)', 'Tagetes', 'Tagetes tenuifolia', 'blomst', 30, 20, 60, NULL, 6, false, true, 3, 4, NULL, NULL, 5, 6, 7, 10, 0.4, 0.8,
     'Små enkle gule blomster med citrusduft. Spiselig; god som pynt på tallerkener.', 'Vejledende skøn. Kun Tagetes tenuifolia/signata er til at spise — ikke stor tagetes.'),
  ('Orange Gem', 'Tagetes', 'Tagetes tenuifolia', 'blomst', 30, 20, 60, NULL, 6, false, true, 3, 4, NULL, NULL, 5, 6, 7, 10, 0.4, 0.8,
     'Små orange enkeltblomster, spiselige med let krydret smag.', 'Vejledende skøn.'),

  ('Hjulkrone, blå', 'Hjulkrone', 'Borago officinalis', 'blomst', 40, 30, NULL, 55, NULL, true, false, NULL, NULL, 4, 6, NULL, NULL, 6, 9, 0.3, 0.6,
     'Blå stjerneblomster med agurkesmag; sår sig selv. Spiselige blomster og unge blade.', 'Vejledende skøn. Sås direkte; trives i sol.'),
  ('Blandet løvemund', 'Løvemund', 'Antirrhinum majus', 'blomst', 30, 20, 70, NULL, 8, false, true, 2, 3, NULL, NULL, 5, 6, 7, 10, 0.4, 0.8,
     'Farverige blomsterspir; blomsterne er spiselige (mild smag) og holder godt som snit.', 'Vejledende skøn. Forspir tidligt; langsom at komme i gang.'),
  ('Hidcote', 'Lavendel', 'Lavandula angustifolia', 'blomst', 50, 40, NULL, NULL, 0, false, true, 2, 3, NULL, NULL, 5, 6, 7, 8, 0.2, 0.5,
     'Mørkeblå, kompakt lavendel; blomster til te, bagværk og tørring.', 'Vejledende skøn. Flerårig; giver først fuld høst fra andet år.'),

  ('Sonata Mix', 'Cosmos', 'Cosmos bipinnatus', 'blomst', 30, 30, 60, NULL, 5, false, true, 3, 4, 5, 5, 5, 6, 7, 10, 0.6, 1.2,
     'Lav, tidligt blomstrende cosmos i hvid, lyserød og rosa; spiselige kronblade og godt snit.', 'Vejledende skøn. Pluk løbende for at holde den i blomst.'),
  ('Sunrich Orange', 'Solsikke', 'Helianthus annuus', 'blomst', 30, 15, NULL, 60, NULL, true, false, NULL, NULL, 5, 7, NULL, NULL, 7, 10, 0.8, 1.5,
     'Pollenfri snitsolsikke med ensartede orange blomster; kan sås i hold hver 10.–14. dag.', 'Vejledende skøn. Sås direkte flere gange for succession.'),
  ('State Fair Mix', 'Zinnia', 'Zinnia elegans', 'blomst', 30, 25, 65, NULL, 4, false, true, 4, 5, NULL, NULL, 5, 6, 7, 10, 0.8, 1.5,
     'Store, kraftige snitblomster i mange farver; kræver varme og sol.', 'Vejledende skøn. Udplant først efter sidste frost; pluk ofte.'),
  ('Spencer Mix', 'Ærteblomst', 'Lathyrus odoratus', 'blomst', 30, 15, 90, NULL, 6, false, true, 2, 3, NULL, NULL, 4, 5, 6, 9, 0.5, 1.0,
     'Duftende snitblomster i blandede farver; kræver opbinding og hyppig plukning.', 'Vejledende skøn. Forspir tidligt; trives i køligt vejr.'),
  ('Graceland', 'Ammi', 'Ammi majus', 'blomst', 30, 25, 80, NULL, 6, false, true, 3, 4, NULL, NULL, 5, 6, 7, 9, 0.5, 1.0,
     'Luftig, hvid skærm — vildt populær i buketter; kan også sås om efteråret.', 'Vejledende skøn.')
) AS v(name, species, latin, vtype, row_sp, plant_sp, days_t, days_d, weeks_tp, direct_sow, indoor,
       si_from, si_to, ds_from, ds_to, tp_from, tp_to, h_from, h_to, y_min, y_max, descr, care)
JOIN crop_species s ON s.name_da = v.species
WHERE NOT EXISTS (SELECT 1 FROM crop_varieties x WHERE x.species_id = s.id AND x.name = v.name);

COMMIT;
