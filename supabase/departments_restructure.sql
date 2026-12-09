-- Afdelinger samlet til tre: Grøntsager og urter, Æg, Kød
update departments set name = 'Æg'                 where id = '2cdc4b69-4205-49b5-8a25-995be8ad2df2';
update departments set name = 'Grøntsager og urter' where id = '0d61ff37-7315-4aec-b20a-4d5097cd6d42';

insert into departments (farm_id, name)
select farm_id, 'Kød' from departments where id = '2cdc4b69-4205-49b5-8a25-995be8ad2df2'
and not exists (select 1 from departments d where d.farm_id = departments.farm_id and d.name = 'Kød');

-- Flokke: høns til Æg, lam til Kød
update flocks set department_id = '2cdc4b69-4205-49b5-8a25-995be8ad2df2' where id = '789a490d-ee6e-440f-ae98-bc2d19fab6d1' and department_id is null;
update flocks set department_id = (select id from departments where name = 'Kød' limit 1) where id = '73b0bd24-e33b-4fff-a1e5-7233c999a02c' and department_id is null;

-- Alle afgrødearter (undtagen frugttræer og bærbuske) til Grøntsager og urter, hvis de ikke allerede er koblet
insert into department_species_links (farm_id, department_id, species_id)
select d.farm_id, d.id, s.id
from departments d, crop_species s
where d.id = '0d61ff37-7315-4aec-b20a-4d5097cd6d42'
  and s.name_da not in ('Æble','Pære','Blommetræ','Kirsebærtræ','Hassel','Morbær','Figen','Havtorn','Ildtorn','Vindrue','Solbær','Ribs','Stikkelsbær','Blåbær','Hindbær')
  and not exists (select 1 from department_species_links l where l.farm_id = d.farm_id and l.species_id = s.id);
