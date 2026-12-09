-- Gør det muligt at taste faktisk brugt direkte på en linje i et opstartsbudget:
-- udgiften gemmes som en almindelig udgift, men husker hvilken linje den hører til.
alter table farm_expenses
  add column if not exists budget_line_id uuid references budget_lines(id) on delete set null;
create index if not exists farm_expenses_budget_line_idx on farm_expenses(budget_line_id);
