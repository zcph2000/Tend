-- Slå dubletter sammen: behold den mest udfyldte, flyt manglende felter over, gem det andet navn som synonym, slet dubletten (kun hvis den ikke bruges)
do $$
declare p record; k uuid; d uuid;
begin
  for p in select * from (values ('Ært','Sugar Snap','Sugarsnap'), ('Rødbede','Chioggia','Chiogga')) as t(art, behold, slet) loop
    select v.id into k from crop_varieties v join crop_species s on s.id=v.species_id where s.name_da=p.art and lower(v.name)=lower(p.behold) limit 1;
    select v.id into d from crop_varieties v join crop_species s on s.id=v.species_id where s.name_da=p.art and lower(v.name)=lower(p.slet) limit 1;
    if k is null or d is null then raise notice 'Springer % over (findes ikke)', p.art; continue; end if;
    if exists (select 1 from bed_plantings where variety_id=d) or exists (select 1 from seeds where variety_id=d) or exists (select 1 from fruit_plants where variety_id=d) then
      raise notice 'Springer % over: % bruges', p.art, p.slet; continue; end if;
    update crop_varieties a set
      synonyms = concat_ws(', ', a.synonyms, b.name),
      description = coalesce(a.description, b.description), care_notes = coalesce(a.care_notes, b.care_notes),
      heritage = coalesce(a.heritage, b.heritage), variety_type = coalesce(a.variety_type, b.variety_type),
      sow_indoor_from_month = coalesce(a.sow_indoor_from_month, b.sow_indoor_from_month), sow_indoor_to_month = coalesce(a.sow_indoor_to_month, b.sow_indoor_to_month),
      direct_sow_from_month = coalesce(a.direct_sow_from_month, b.direct_sow_from_month), direct_sow_to_month = coalesce(a.direct_sow_to_month, b.direct_sow_to_month),
      transplant_from_month = coalesce(a.transplant_from_month, b.transplant_from_month), transplant_to_month = coalesce(a.transplant_to_month, b.transplant_to_month),
      harvest_from_month = coalesce(a.harvest_from_month, b.harvest_from_month), harvest_to_month = coalesce(a.harvest_to_month, b.harvest_to_month),
      days_to_harvest_transplant = coalesce(a.days_to_harvest_transplant, b.days_to_harvest_transplant), days_to_harvest_direct = coalesce(a.days_to_harvest_direct, b.days_to_harvest_direct),
      row_spacing_cm = coalesce(a.row_spacing_cm, b.row_spacing_cm), plant_spacing_cm = coalesce(a.plant_spacing_cm, b.plant_spacing_cm),
      yield_kg_per_sqm_min = coalesce(a.yield_kg_per_sqm_min, b.yield_kg_per_sqm_min), yield_kg_per_sqm_max = coalesce(a.yield_kg_per_sqm_max, b.yield_kg_per_sqm_max),
      sun_requirements = coalesce(a.sun_requirements, b.sun_requirements), source_url = coalesce(a.source_url, b.source_url)
    from crop_varieties b where a.id = k and b.id = d;
    delete from crop_varieties where id = d;
    raise notice 'Slog % sammen med %', p.slet, p.behold;
  end loop;
end $$;
