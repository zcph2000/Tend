-- Udfyld tomme planlægningsfelter på eksisterende sorter med artens median (kun arter hvor mindst to sorter har et tal)
-- Rører ikke træer/buske og ikke sorter der allerede har værdien. Noten i care_notes nævner hvad der er udfyldt.
with stats as (
  select species_id,
    count(row_spacing_cm) n_rs, percentile_cont(0.5) within group (order by row_spacing_cm) rs,
    count(plant_spacing_cm) n_ps, percentile_cont(0.5) within group (order by plant_spacing_cm) ps,
    count(days_to_harvest_transplant) n_dt, percentile_cont(0.5) within group (order by days_to_harvest_transplant) dt,
    count(days_to_harvest_direct) n_dd, percentile_cont(0.5) within group (order by days_to_harvest_direct) dd,
    count(harvest_from_month) n_hf, percentile_cont(0.5) within group (order by harvest_from_month) hf,
    count(harvest_to_month) n_ht, percentile_cont(0.5) within group (order by harvest_to_month) ht,
    count(yield_kg_per_sqm_min) n_y1, percentile_cont(0.5) within group (order by yield_kg_per_sqm_min) y1,
    count(yield_kg_per_sqm_max) n_y2, percentile_cont(0.5) within group (order by yield_kg_per_sqm_max) y2
  from crop_varieties where source_url is null group by species_id),
t as (
  select v.id, s.*,
    (v.row_spacing_cm is null and s.n_rs>=2) f_rs, (v.plant_spacing_cm is null and s.n_ps>=2) f_ps,
    (v.days_to_harvest_transplant is null and s.n_dt>=2 and v.indoor_propagation is not false) f_dt,
    (v.days_to_harvest_direct is null and s.n_dd>=2 and v.direct_sow is not false) f_dd,
    (v.harvest_from_month is null and s.n_hf>=2) f_hf, (v.harvest_to_month is null and s.n_ht>=2) f_ht,
    (v.yield_kg_per_sqm_min is null and v.yield_kg_per_sqm_max is null and s.n_y1>=2 and s.n_y2>=2) f_y
  from crop_varieties v join stats s on s.species_id=v.species_id join crop_species sp on sp.id=v.species_id
  where v.source_url is null and sp.plant_type <> 'vedplante' and coalesce(v.variety_type,'') not in ('frugt','bær','nød'))
update crop_varieties v set
  row_spacing_cm = case when t.f_rs then round(t.rs)::int else v.row_spacing_cm end,
  plant_spacing_cm = case when t.f_ps then round(t.ps)::int else v.plant_spacing_cm end,
  days_to_harvest_transplant = case when t.f_dt then round(t.dt)::int else v.days_to_harvest_transplant end,
  days_to_harvest_direct = case when t.f_dd then round(t.dd)::int else v.days_to_harvest_direct end,
  harvest_from_month = case when t.f_hf then round(t.hf)::int else v.harvest_from_month end,
  harvest_to_month = case when t.f_ht then round(t.ht)::int else v.harvest_to_month end,
  yield_kg_per_sqm_min = case when t.f_y then round(t.y1::numeric,1) else v.yield_kg_per_sqm_min end,
  yield_kg_per_sqm_max = case when t.f_y then round(t.y2::numeric,1) else v.yield_kg_per_sqm_max end,
  care_notes = trim(coalesce(v.care_notes,'') || ' Udfyldt med artsgennemsnit (ikke sortsspecifikt): ' ||
    array_to_string(array_remove(array[
      case when t.f_rs then 'rækkeafstand' end, case when t.f_ps then 'planteafstand' end,
      case when t.f_dt or t.f_dd then 'dage til høst' end, case when t.f_hf or t.f_ht then 'høstmåneder' end,
      case when t.f_y then 'udbytte' end], null), ', ') || '.')
from t where v.id = t.id and (t.f_rs or t.f_ps or t.f_dt or t.f_dd or t.f_hf or t.f_ht or t.f_y);
