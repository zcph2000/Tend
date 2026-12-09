-- Sæsonplan: mærkning af plantninger/opgaver fra planen (så den kan slettes uden at røre bede) og sidste høstdag til tidslinjer

alter table bed_plantings add column if not exists plan_year int;                 -- sat når plantningen kommer fra sæsonplanen
alter table bed_plantings add column if not exists expected_harvest_end_at date;  -- sidste dag i høstperioden
alter table farm_tasks    add column if not exists plan_year int;                 -- samlede sæsonopgaver uden bed (indkøb, forspiring)

create index if not exists bed_plantings_plan_idx on bed_plantings(farm_id, plan_year);
create index if not exists farm_tasks_plan_idx    on farm_tasks(farm_id, plan_year);
