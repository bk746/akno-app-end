/* AD-105 · Carte Météo de la fiche chantier (WeatherKit). Rien n'est affiché si la météo est indisponible. */
import { useMemo, useRef } from "react";
import { CloudRain, Snowflake, ThermometerSnowflake, Wind } from "lucide-react";
import {
  useWeather,
  validWeatherPoint,
  weatherAlerts,
  weatherAttribution,
  weatherDayLabel,
  weatherHourLabel,
  type WeatherAlert,
  type WeatherPayload,
} from "../../lib/weather";
import { WeatherIcon, weatherLabel } from "./WeatherIcon";
import "./ChantierWeather.css";

const LEGAL_URL = "https://developer.apple.com/weatherkit/data-source-attribution/";

function daysUntilEnd(w: WeatherPayload, endDate?: string) {
  const all = w.days;
  if (!endDate) return all.slice(0, 7);
  const end = Date.parse(endDate.length <= 10 ? endDate + "T23:59:59" : endDate);
  if (!Number.isFinite(end)) return all.slice(0, 7);
  const upto = all.filter((d) => Date.parse(d.at) <= end);
  return (upto.length > 0 ? upto : all.slice(0, 1)).slice(0, 10);
}

function AlertIcon({ kind }: { kind: WeatherAlert["kind"] }) {
  const p = { size: 15, strokeWidth: 2.3, "aria-hidden": true } as const;
  if (kind === "pluie") return <CloudRain {...p} />;
  if (kind === "gel") return <ThermometerSnowflake {...p} />;
  if (kind === "neige") return <Snowflake {...p} />;
  return <Wind {...p} />;
}

export function WeatherAttributionLine() {
  const attr = weatherAttribution();
  return (
    <div className="ch-weather__attrib">
      {attr?.logoLight ? (
        <img className="ch-weather__attrib-logo" src={attr.logoLight} alt={attr.name || "Apple Météo"} decoding="async" />
      ) : (
        <span className="ch-weather__attrib-name">{"\uF8FF"} Météo</span>
      )}
      <a className="ch-weather__attrib-link" href={attr?.url || LEGAL_URL} target="_blank" rel="noopener noreferrer">
        Sources des données
      </a>
    </div>
  );
}

export function ChantierWeatherCard({ lat, lng, endDate }: { lat: unknown; lng: unknown; endDate?: string }) {
  const point = useMemo(() => validWeatherPoint(lat, lng), [lat, lng]);
  const w = useWeather(point);
  // Carte déjà en cache à l'ouverture : affichée telle quelle. Arrivée après coup : elle se déploie en douceur (pas de saut).
  const cachedAtMount = useRef(w !== null);
  const days = useMemo(() => (w ? daysUntilEnd(w, endDate) : []), [w, endDate]);
  const alerts = useMemo(() => (w ? weatherAlerts(w, days) : []), [w, days]);
  const range = useMemo(() => {
    if (days.length === 0) return { lo: 0, hi: 1 };
    const lo = Math.min(...days.map((d) => d.min));
    const hi = Math.max(...days.map((d) => d.max));
    return { lo, hi: hi === lo ? lo + 1 : hi };
  }, [days]);
  if (!w) return null;
  const c = w.current;
  return (
    <div className={"ch-weather-reveal" + (cachedAtMount.current ? "" : " ch-weather-reveal--in")}>
    <div className="ch-weather-reveal__inner">
    <section className="chantier-fiche__section ch-weather" aria-label="Météo du chantier">
      <div className="chantier-fiche__section-head">
        <h3 className="chantier-fiche__section-title">Météo</h3>
      </div>
      <div className="ch-weather__card">
        <div className="ch-weather__now">
          <WeatherIcon code={c.code} day={c.day} size={44} />
          <div className="ch-weather__now-temp">{c.t}°</div>
          <div className="ch-weather__now-text">
            <span className="ch-weather__now-label">{weatherLabel(c.code)}</span>
            <span className="ch-weather__now-sub">
              Ressenti {c.feels}° · Vent {c.wind} km/h
            </span>
          </div>
        </div>
        {alerts.length > 0 ? (
          <ul className="ch-weather__alerts">
            {alerts.map((a) => (
              <li key={a.kind} className={"ch-weather__alert ch-weather__alert--" + a.kind}>
                <AlertIcon kind={a.kind} />
                <span>{a.text}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {w.hours.length > 0 ? (
          <div className="ch-weather__hours" role="list" aria-label="Prochaines heures">
            {w.hours.map((h, i) => (
              <div key={h.at} className="ch-weather__hour" role="listitem">
                <span className="ch-weather__hour-time">{weatherHourLabel(h.at, i)}</span>
                <WeatherIcon code={h.code} day={h.day} size={26} />
                <span className="ch-weather__hour-pop">{h.pop >= 0.3 ? Math.round(h.pop * 10) * 10 + " %" : "\u00A0"}</span>
                <span className="ch-weather__hour-temp">{h.t}°</span>
              </div>
            ))}
          </div>
        ) : null}
        {days.length > 0 ? (
          <div className="ch-weather__days">
            {days.map((d, i) => {
              const left = ((d.min - range.lo) / (range.hi - range.lo)) * 100;
              const width = Math.max(6, ((d.max - d.min) / (range.hi - range.lo)) * 100);
              return (
                <div key={d.at} className="ch-weather__day">
                  <span className="ch-weather__day-name">{weatherDayLabel(d.at, i)}</span>
                  <span className="ch-weather__day-icon">
                    <WeatherIcon code={d.code} size={24} />
                    {d.pop >= 0.2 ? <span className="ch-weather__day-pop">{Math.round(d.pop * 10) * 10} %</span> : null}
                  </span>
                  <span className="ch-weather__day-min">{d.min}°</span>
                  <span className="ch-weather__bar" aria-hidden>
                    <span className="ch-weather__bar-fill" style={{ left: left + "%", width: Math.min(width, 100 - left) + "%" }} />
                  </span>
                  <span className="ch-weather__day-max">{d.max}°</span>
                </div>
              );
            })}
          </div>
        ) : null}
        <WeatherAttributionLine />
      </div>
    </section>
    </div>
    </div>
  );
}

/** Petit badge météo pour la liste (chantiers en cours). */
export function WeatherBadge({ w }: { w: WeatherPayload }) {
  const rainSoon = w.hours.slice(0, 6).some((h) => h.pop >= 0.5);
  return (
    <span className="ch-weather-badge" aria-label={weatherLabel(w.current.code) + ", " + w.current.t + " degrés"}>
      <WeatherIcon code={rainSoon ? "Rain" : w.current.code} day={w.current.day} size={18} />
      <span>{w.current.t}°</span>
    </span>
  );
}
