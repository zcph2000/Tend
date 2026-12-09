-- Flerårige planter på kortet: placering som punkt (træ/busk), række (hæk, allé) eller område (frugtlund, bærmark).
alter table fruit_plants add column if not exists placement text check (placement in ('punkt', 'række', 'område'));
alter table fruit_plants add column if not exists geojson jsonb;                 -- Point / LineString / Polygon, [lng, lat]
alter table fruit_plants add column if not exists spacing_m numeric;            -- afstand mellem planter (række) eller i rækken (område)
alter table fruit_plants add column if not exists row_spacing_m numeric;        -- afstand mellem rækkerne (område)
alter table fruit_plants add column if not exists crown_m numeric;              -- kroneudbredelse/bredde (m), til visning og fradrag senere
alter table fruit_plants add column if not exists field_id uuid references fields(id) on delete set null;

-- Ny type til flerårige urter og grønt (rosmarin, asparges, flerårig kål), som ikke står i et bed
alter table fruit_plants drop constraint if exists fruit_plants_plant_type_check;
alter table fruit_plants add constraint fruit_plants_plant_type_check
  check (plant_type in ('træ', 'busk', 'bærplante', 'slyngplante', 'staude', 'andet'));

create index if not exists fruit_plants_field_idx on fruit_plants(field_id);
