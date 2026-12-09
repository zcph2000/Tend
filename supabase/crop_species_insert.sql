-- Brugere kan oprette nye arter i artskataloget (fra "Ny sort" › "+ Ny art"). Kun oprettelse: arter kan ikke rettes eller slettes af brugere.
drop policy if exists "Brugere opretter arter" on crop_species;
create policy "Brugere opretter arter" on crop_species for insert to authenticated with check (auth.uid() is not null);
