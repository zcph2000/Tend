-- Sæsonplanlægger: gemt udkast og "Årets sorter"

-- Ét aktivt udkast pr. gård (behovsliste, sorter, procenter, niveauer). Slettes når planen implementeres eller nulstilles.
create table if not exists season_plan_drafts (
  farm_id    uuid primary key references farms(id) on delete cascade,
  data       jsonb not null,
  updated_at timestamptz not null default now()
);
alter table season_plan_drafts enable row level security;
create policy "Se eget udkast" on season_plan_drafts for select
  using (farm_id in (select id from farms where user_id = auth.uid()));
create policy "Opret eget udkast" on season_plan_drafts for insert
  with check (farm_id in (select id from farms where user_id = auth.uid()));
create policy "Opdater eget udkast" on season_plan_drafts for update
  using (farm_id in (select id from farms where user_id = auth.uid()))
  with check (farm_id in (select id from farms where user_id = auth.uid()));
create policy "Slet eget udkast" on season_plan_drafts for delete
  using (farm_id in (select id from farms where user_id = auth.uid()));

-- Årets sorter: de sorter gården har valgt at dyrke i en given sæson
create table if not exists season_varieties (
  id         uuid primary key default gen_random_uuid(),
  farm_id    uuid not null references farms(id) on delete cascade,
  year       int not null,
  variety_id uuid not null references crop_varieties(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (farm_id, year, variety_id)
);
create index if not exists season_varieties_farm_year_idx on season_varieties(farm_id, year);
alter table season_varieties enable row level security;
create policy "Se egne sæsonsorter" on season_varieties for select
  using (farm_id in (select id from farms where user_id = auth.uid()));
create policy "Opret egne sæsonsorter" on season_varieties for insert
  with check (farm_id in (select id from farms where user_id = auth.uid()));
create policy "Slet egne sæsonsorter" on season_varieties for delete
  using (farm_id in (select id from farms where user_id = auth.uid()));
