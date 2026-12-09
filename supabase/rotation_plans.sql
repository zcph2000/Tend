-- Rotationsplan: den implementerede plan (ét sæt flytninger pr. gård).
-- Selve flytningerne ligger som én jsonb-liste, ikke som hundredvis af opgaver.
create table if not exists rotation_plans (
  farm_id    uuid primary key references farms(id) on delete cascade,
  plan_year  int not null,
  stays      jsonb not null,          -- [{flockId, sectionId, from, to, days, count}]
  summary    jsonb,                   -- tal til visning (antal flytninger, sektioner, hø m.m.)
  created_at timestamptz not null default now()
);
alter table rotation_plans enable row level security;
create policy "Se egen rotationsplan" on rotation_plans for select
  using (farm_id in (select id from farms where user_id = auth.uid()));
create policy "Opret egen rotationsplan" on rotation_plans for insert
  with check (farm_id in (select id from farms where user_id = auth.uid()));
create policy "Opdater egen rotationsplan" on rotation_plans for update
  using (farm_id in (select id from farms where user_id = auth.uid()))
  with check (farm_id in (select id from farms where user_id = auth.uid()));
create policy "Slet egen rotationsplan" on rotation_plans for delete
  using (farm_id in (select id from farms where user_id = auth.uid()));
