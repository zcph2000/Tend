-- Retter urealistisk lave udbyttetal (kg pr. m² for hele sæsonen) for varmekrævende tunnelafgrøder.
-- De gamle tal gav under 1 kg pr. tomatplante; en tomat i polytunnel giver typisk 3–5 kg.
-- Vejledende skøn — ret pr. sort under Afgrøder, hvis du har egne erfaringer.
BEGIN;
UPDATE crop_varieties v SET yield_kg_per_sqm_min = y.mn, yield_kg_per_sqm_max = y.mx
FROM crop_species s, (VALUES
  ('Tomat',      8.0, 12.0),
  ('Agurk',      8.0, 12.0),
  ('Aubergine',  5.0,  7.0),
  ('Peberfrugt', 4.0,  6.0),
  ('Chili',      2.5,  3.5)
) AS y(species, mn, mx)
WHERE v.species_id = s.id AND s.name_da = y.species;
COMMIT;
