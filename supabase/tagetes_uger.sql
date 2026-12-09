-- Tagetes-sorter uden "uger til udplantning" får 5 uger (som standardsorten), så sådatoen kan regnes baglæns
update crop_varieties v set weeks_to_transplant = 5
from crop_species s
where s.id = v.species_id and s.name_da = 'Tagetes' and v.weeks_to_transplant is null;
