-- Fase B: skjul et fælles trin for en bestemt sort (fx sideskud for buskomater), og din egen note til en sort
alter table crop_care_steps add column if not exists disabled boolean not null default false;

create table if not exists variety_farm_notes (
  farm_id    uuid references farms(id) on delete cascade not null,
  variety_id uuid references crop_varieties(id) on delete cascade not null,
  notes      text,
  updated_at timestamptz default now(),
  primary key (farm_id, variety_id)
);
alter table variety_farm_notes enable row level security;
drop policy if exists "Se egne sortnoter" on variety_farm_notes;
create policy "Se egne sortnoter" on variety_farm_notes for select using (farm_id in (select id from farms where user_id = auth.uid()));
drop policy if exists "Opret egne sortnoter" on variety_farm_notes;
create policy "Opret egne sortnoter" on variety_farm_notes for insert with check (farm_id in (select id from farms where user_id = auth.uid()));
drop policy if exists "Ret egne sortnoter" on variety_farm_notes;
create policy "Ret egne sortnoter" on variety_farm_notes for update using (farm_id in (select id from farms where user_id = auth.uid()));
drop policy if exists "Slet egne sortnoter" on variety_farm_notes;
create policy "Slet egne sortnoter" on variety_farm_notes for delete using (farm_id in (select id from farms where user_id = auth.uid()));
