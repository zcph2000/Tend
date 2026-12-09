import { createClient } from "@/lib/supabase/server";
import { getWeather, weatherIcon, weatherDescription } from "@/lib/weather";

const DA_DAYS = ["Søndag", "Mandag", "Tirsdag", "Onsdag", "Torsdag", "Fredag", "Lørdag"];
const DA_MONTHS = ["januar", "februar", "marts", "april", "maj", "juni", "juli", "august", "september", "oktober", "november", "december"];

function dayLabel(date: string, i: number) {
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  const name = i === 0 ? "I dag" : i === 1 ? "I morgen" : DA_DAYS[dt.getDay()];
  return { name, date: `${d}. ${DA_MONTHS[m - 1]}` };
}

/** Vejret for ugen — kommer fra forsiden, hvor kun dagens vejr vises. */
export default async function WeatherPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: farm } = await supabase.from("farms").select("lat, lng, name").eq("user_id", user!.id).single();

  let days: Awaited<ReturnType<typeof getWeather>> = [];
  try {
    days = await getWeather(farm?.lat ?? 55.75, farm?.lng ?? 11.0);
  } catch { /* vises som besked nedenfor */ }

  if (days.length === 0) {
    return <div className="card text-center py-8"><p className="text-earth-300 text-sm">Vejrdata kunne ikke hentes lige nu. Prøv igen om lidt.</p></div>;
  }

  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-2xl font-bold text-earth-50">Vejret</h1>
        <p className="text-sm text-earth-300 mt-0.5">De næste 7 dage{farm?.name ? ` ved ${farm.name}` : ""}</p>
      </div>

      <div className="space-y-2">
        {days.map((day, i) => {
          const l = dayLabel(day.date, i);
          return (
            <div key={day.date} className="card flex items-center gap-4">
              <div className="text-3xl flex-shrink-0 w-10 text-center">{weatherIcon(day.weather_code)}</div>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-earth-50 leading-tight">
                  {l.name} <span className="text-earth-300 font-normal text-xs">· {l.date}</span>
                </p>
                <p className="text-xs text-earth-300 mt-0.5">{weatherDescription(day.weather_code)}</p>
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1.5 text-xs text-earth-200">
                  <span>Regn {day.precipitation} mm</span>
                  <span>Vind {Math.round(day.wind_speed)} km/t</span>
                  {day.humidity != null && <span>Fugt {Math.round(day.humidity)}%</span>}
                  {day.uv_index != null && <span>UV {Math.round(day.uv_index)}</span>}
                </div>
              </div>
              <div className="text-right flex-shrink-0">
                <p className="text-lg font-bold text-earth-50 leading-none">{Math.round(day.temp_max)}°</p>
                <p className="text-xs text-earth-300 mt-1">{Math.round(day.temp_min)}°</p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
