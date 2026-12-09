-- =============================================================================
-- Økonomi: ét fælles billede af gårdens produktion (afgrøder, frugt, æg, kød …)
-- Eget forbrug (værdi = hvad det ville koste at købe ind) adskilt fra salg.
-- =============================================================================

alter table harvest_logs
  add column if not exists product_name  text,     -- fx "Tomat" når der ikke er en plantning
  add column if not exists use_type      text check (use_type in ('eget', 'solgt')),
  add column if not exists value_per_unit numeric; -- kr pr. enhed hvis købt ind (eget forbrug)

alter table animal_product_logs
  add column if not exists value_per_unit numeric;

alter table farm_expenses
  add column if not exists product_name text;      -- udgiften hører til dette produkt/afgrøde

create index if not exists harvest_logs_product_idx  on harvest_logs(farm_id, product_name);
create index if not exists farm_expenses_product_idx on farm_expenses(farm_id, product_name);
