/* AD-105 · Carte Météo de la fiche chantier (WeatherKit), calée sur la période du chantier
   (du début, ou d'aujourd'hui s'il est en cours, jusqu'à la fin prévue). Rien n'est affiché si la météo est indisponible. */
import { useMemo, useRef } from "react";
import { CloudRain, Snowflake, ThermometerSnowflake, Wind } from "lucide-react";
import {
  addDays,
  chantierDay,
  dayDiff,
  parisDayOf,
  shortDayMonth,
  useWeather,
  validWeatherPoint,
  weatherAlerts,
  weatherAttribution,
  weatherDayLabel,
  weatherHourLabel,
  weekdayDayMonth,
  type WeatherAlert,
  type WeatherDay,
  type WeatherPayload,
} from "../../lib/weather";
import { WeatherIcon, weatherLabel } from "./WeatherIcon";
import "./ChantierWeather.css";

const LEGAL_URL = "https://developer.apple.com/weatherkit/data-source-attribution/";
/** Portée des prévisions quotidiennes d'Apple (aujourd'hui compris). */
const FORECAST_DAYS = 10;
/** Sans date de fin prévue : nombre de jours affichés. */
const DEFAULT_SPAN = 7;

type Period = {
  /** Chantier commencé (aujourd'hui ≥ début, ou pas de date de début). */
  started: boolean;
  /** Fin prévue dépassée, chantier non terminé : météo d'aujourd'hui seulement. */
  overdue: boolean;
  start: string | null;
  end: string | null;
  today: string;
  /** Premier et dernier jour de la période à afficher. */
  from: string;
  to: string | null;
  /** Le début est au-delà des prévisions disponibles. */
  beyond: boolean;
};

function chantierPeriod(startDate?: string, endDate?: string): Period {
  const today = parisDayOf(new Date());
  const start = chantierDay(startDate);
  let end = chantierDay(endDate);
  if (start && end && end < start) end = null;
  const started = !start || start <= today;
  const overdue = !!end && end < today;
  const from = started ? today : (start as string);
  const to = overdue ? today : end ?? addDays(from, DEFAULT_SPAN - 1);
  const beyond = !started && !!start && dayDiff(today, start) >= FORECAST_DAYS;
  return { started, overdue, start, end, today, from, to, beyond };
}

/** Jours de prévision compris dans la période du chantier. */
function periodDays(w: WeatherPayload, p: Period): WeatherDay[] {
  return w.days
    .filter((d) => {
      const day = parisDayOf(d.at);
      return !!day && day >= p.from && (p.to === null || day <= p.to);
    })
    .slice(0, FORECAST_DAYS);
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

export function ChantierWeatherCard({
  lat,
  lng,
  startDate,
  endDate,
  finished = false,
}: {
  lat: unknown;
  lng: unknown;
  startDate?: string;
  endDate?: string;
  /** Statut affiché « Terminé » : pas de météo. */
  finished?: boolean;
}) {
  const point = useMemo(() => validWeatherPoint(lat, lng), [lat, lng]);
  const period = useMemo(() => chantierPeriod(startDate, endDate), [startDate, endDate]);
  // Pas d'appel météo pour un chantier terminé ou dont le début est hors prévisions.
  const w = useWeather(point && !finished && !period.beyond ? point : null);
  // Carte déjà en cache à l'ouverture : affichée telle quelle. Arrivée après coup : elle se déploie en douceur (pas de saut).
  const cachedAtMount = useRef(w !== null);
  const days = useMemo(() => (w ? periodDays(w, period) : []), [w, period]);
  const todayIndex = useMemo(() => days.findIndex((d) => parisDayOf(d.at) === period.today), [days, period]);
  const alerts = useMemo(() => (w ? weatherAlerts(w, days, period.started ? todayIndex : -1) : []), [w, days, todayIndex, period]);
  const range = useMemo(() => {
    if (days.length === 0) return { lo: 0, hi: 1 };
    const lo = Math.min(...days.map((d) => d.min));
    const hi = Math.max(...days.map((d) => d.max));
    return { lo, hi: hi === lo ? lo + 1 : hi };
  }, [days]);

  if (!point || finished) return null;

  if (period.beyond && period.start) {
    return (
      <section className="chantier-fiche__section ch-weather" aria-label="Météo du chantier">
        <div className="chantier-fiche__section-head">
          <h3 className="chantier-fiche__section-title">Météo</h3>
        </div>
        <div className="ch-weather__card">
          <p className="ch-weather__pending">
            Prévisions disponibles à partir du {shortDayMonth(addDays(period.start, -FORECAST_DAYS))}
          </p>
        </div>
      </section>
    );
  }

  if (!w) return null;
  const c = w.current;
  const upcoming = !period.started;
  const startDay = upcoming && period.start ? days.find((d) => parisDayOf(d.at) === period.start) ?? null : null;
  // Début à venir mais absent des prévisions reçues (prévisions plus courtes que prévu).
  if (upcoming && !startDay) {
    return (
      <section className="chantier-fiche__section ch-weather" aria-label="Météo du chantier">
        <div className="chantier-fiche__section-head">
          <h3 className="chantier-fiche__section-title">Météo</h3>
        </div>
        <div className="ch-weather__card">
          <p className="ch-weather__pending">
            Prévisions disponibles à partir du {shortDayMonth(addDays(period.start as string, -FORECAST_DAYS))}
          </p>
        </div>
      </section>
    );
  }
  const showNow = !upcoming;
  return (
    <div className={"ch-weather-reveal" + (cachedAtMount.current ? "" : " ch-weather-reveal--in")}>
    <div className="ch-weather-reveal__inner">
    <section className="chantier-fiche__section ch-weather" aria-label="Météo du chantier">
      <div className="chantier-fiche__section-head">
        <h3 className="chantier-fiche__section-title">Météo</h3>
      </div>
      <div className="ch-weather__card">
        {showNow ? (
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
        ) : startDay ? (
          <div className="ch-weather__start">
            <div className="ch-weather__start-title">Démarrage {weekdayDayMonth(period.start as string)}</div>
            <div className="ch-weather__now ch-weather__now--start">
              <WeatherIcon code={startDay.code} size={44} />
              <div className="ch-weather__now-temp">{startDay.max}°</div>
              <div className="ch-weather__now-text">
                <span className="ch-weather__now-label">{weatherLabel(startDay.code)}</span>
                <span className="ch-weather__now-sub">
                  Min. {startDay.min}°{startDay.pop >= 0.1 ? " · Pluie " + Math.round(startDay.pop * 10) * 10 + " %" : ""}
                </span>
              </div>
            </div>
          </div>
        ) : null}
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
        {showNow && w.hours.length > 0 ? (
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
          <div className={"ch-weather__days" + (showNow ? "" : " ch-weather__days--first")}>
            {days.map((d) => {
              const day = parisDayOf(d.at);
              const offset = dayDiff(period.today, day);
              const left = ((d.min - range.lo) / (range.hi - range.lo)) * 100;
              const width = Math.max(6, ((d.max - d.min) / (range.hi - range.lo)) * 100);
              const isStart = !!period.start && day === period.start && !period.overdue;
              const isEnd = !!period.end && day === period.end && !period.overdue;
              return (
                <div key={d.at} className="ch-weather__day">
                  <span className="ch-weather__day-name">
                    <span className="ch-weather__day-label">{weatherDayLabel(d.at, offset)}</span>
                    {isStart ? <span className="ch-weather__day-tag">Démarrage</span> : null}
                    {isEnd ? <span className="ch-weather__day-tag">Fin prévue</span> : null}
                  </span>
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
