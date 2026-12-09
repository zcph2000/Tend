-- Dyrkningstrin pr. art (og evt. pr. sort): oprettes som opgaver, når en plantning laves (knib toppen, fjern sideskud, bind op ...).
-- farm_id tom = fælles trin for alle; sat = gårdens egne trin.
create table if not exists crop_care_steps (
  id               uuid primary key default gen_random_uuid(),
  species_id       uuid references crop_species(id) on delete cascade,
  variety_id       uuid references crop_varieties(id) on delete cascade,   -- afviger fra artens trin (samme titel erstatter artens)
  farm_id          uuid references farms(id) on delete cascade,
  title            text not null,
  notes            text,
  anchor           text not null default 'udplantning' check (anchor in ('udplantning', 'såning')),  -- direkte såning bruger sådatoen som udplantning
  weeks_after      numeric not null default 0,
  window_days      integer not null default 7,          -- hvor mange dage opgaven har til at blive udført
  repeat_for_weeks integer,                             -- gentages: ét vindue over så mange uger (frem for én opgave pr. gang)
  task_type        text not null default 'pleje',
  sort_order       integer not null default 0,
  created_at       timestamptz default now(),
  check (species_id is not null or variety_id is not null)
);
create index if not exists crop_care_steps_species_idx on crop_care_steps(species_id);
create index if not exists crop_care_steps_variety_idx on crop_care_steps(variety_id);

alter table crop_care_steps enable row level security;
drop policy if exists "Se fælles og egne trin" on crop_care_steps;
create policy "Se fælles og egne trin" on crop_care_steps for select using (
  farm_id is null or farm_id in (select id from farms where user_id = auth.uid())
);
drop policy if exists "Opret egne trin" on crop_care_steps;
create policy "Opret egne trin" on crop_care_steps for insert with check (
  farm_id in (select id from farms where user_id = auth.uid())
);
drop policy if exists "Ret egne trin" on crop_care_steps;
create policy "Ret egne trin" on crop_care_steps for update using (
  farm_id in (select id from farms where user_id = auth.uid())
);
drop policy if exists "Slet egne trin" on crop_care_steps;
create policy "Slet egne trin" on crop_care_steps for delete using (
  farm_id in (select id from farms where user_id = auth.uid())
);

-- Opgaver kan høre til et trin (så de kan holdes i takt, når plantningens datoer rettes), og der kommer en ny opgavetype
alter table farm_tasks add column if not exists care_step_id uuid references crop_care_steps(id) on delete set null;
create index if not exists farm_tasks_care_step_idx on farm_tasks(care_step_id);
alter table farm_tasks drop constraint if exists farm_tasks_task_type_check;
alter table farm_tasks add constraint farm_tasks_task_type_check
  check (task_type = any (array['såning','udplantning','lugning','høst','dyrepasning','flokflytning','indkøb','beskæring','pleje','andet']));
alter table budget_lines drop constraint if exists budget_lines_task_type_check;
alter table budget_lines add constraint budget_lines_task_type_check
  check (task_type in ('såning','udplantning','lugning','høst','dyrepasning','flokflytning','pleje','andet'));
alter table task_series drop constraint if exists task_series_task_type_check;
alter table task_series add constraint task_series_task_type_check
  check (task_type in ('såning','udplantning','lugning','høst','dyrepasning','flokflytning','pleje','andet'));

-- Første trin (vejledende; tidspunkter regnet i uger efter udplantning)
insert into crop_care_steps (species_id, title, notes, anchor, weeks_after, window_days, repeat_for_weeks, sort_order)
select (select id from crop_species where name_da='Tomat' limit 1), 'Bind op', 'Høje (snoede) tomater bindes op eller støttes, så snart de er plantet ud. Brug en solid pind eller en snor, og bind løst. Gælder ikke buskomater.', 'udplantning', 1, 7, null, 1
where not exists (select 1 from crop_care_steps where species_id=(select id from crop_species where name_da='Tomat' limit 1) and title='Bind op');
insert into crop_care_steps (species_id, title, notes, anchor, weeks_after, window_days, repeat_for_weeks, sort_order)
select (select id from crop_species where name_da='Tomat' limit 1), 'Fjern sideskud', 'Nip sideskuddene, der vokser i vinklen mellem stammen og bladene, af med fingrene, helst en gang om ugen. Gælder høje (snoede) sorter; buskomater klares uden. Tidsrummet er vejledende.', 'udplantning', 3, 7, 12, 2
where not exists (select 1 from crop_care_steps where species_id=(select id from crop_species where name_da='Tomat' limit 1) and title='Fjern sideskud');
insert into crop_care_steps (species_id, title, notes, anchor, weeks_after, window_days, repeat_for_weeks, sort_order)
select (select id from crop_species where name_da='Løvemund' limit 1), 'Knib toppen', 'Når løvemundene er ca. 10 cm høje, klippes de øverste 5 cm af for at få planten til at forgrene sig. Tidspunktet er et skøn, så gå efter højden.', 'udplantning', 3, 14, null, 1
where not exists (select 1 from crop_care_steps where species_id=(select id from crop_species where name_da='Løvemund' limit 1) and title='Knib toppen');
insert into crop_care_steps (species_id, title, notes, anchor, weeks_after, window_days, repeat_for_weeks, sort_order)
select (select id from crop_species where name_da='Frøkenhat' limit 1), 'Knib den første blomsterknop', 'Knib den første blomsterknop af for ekstra tætte og flotte planter (frøsælgerens råd). Tidspunktet er et skøn.', 'udplantning', 3, 14, null, 1
where not exists (select 1 from crop_care_steps where species_id=(select id from crop_species where name_da='Frøkenhat' limit 1) and title='Knib den første blomsterknop');
insert into crop_care_steps (species_id, title, notes, anchor, weeks_after, window_days, repeat_for_weeks, sort_order)
select (select id from crop_species where name_da='Frøkenhat' limit 1), 'Pluk og fjern visne blomster', 'Pluk blomsterne ofte, og fjern visne blomsterhoveder, så den bliver ved med at blomstre hele sommeren. Tidsrummet er et skøn.', 'udplantning', 6, 7, 10, 2
where not exists (select 1 from crop_care_steps where species_id=(select id from crop_species where name_da='Frøkenhat' limit 1) and title='Pluk og fjern visne blomster');
