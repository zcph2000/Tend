-- Flerårige i bede (asparges, rosmarin, flerårig kål ...): bliver stående år efter år og optager bedet i sæsonplanen,
-- til plantningen sættes til "fjernet" eller slettes.
alter table bed_plantings add column if not exists is_perennial boolean not null default false;
