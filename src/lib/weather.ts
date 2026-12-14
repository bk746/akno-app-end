/* AD-105 · Météo des chantiers côté app : cache 30 min (appareil), requêtes regroupées et dédoublonnées.
   Si le serveur n'a pas WeatherKit ou ne répond pas : rien n'est affiché, jamais d'erreur. */
import { useEffect, useState } from "react";
import { api } from "./accountApi";

export type WeatherHour = { at: string; t: number; code: string; pop: number; day: boolean };
export type WeatherDay = { at: string; code: string; max: number; min: number; pop: number; gust: number; snow: number };
export type WeatherPayload = {
  current: { t: number; feels: number; code: string; wind: number; gust: number; day: boolean };
  hours: WeatherHour[];
  days: WeatherDay[];
  asOf: string;
};
export type WeatherAttribution = { logoLight: string; logoDark: string; name: string; url: string };

const CACHE_KEY = "akno_weather_v1";
const CACHE_MS = 30 * 60 * 1000;
const BATCH_DELAY_MS = 40;
const MAX_BATCH = 12;

type Entry = { at: number; data: WeatherPayload | null };
type Store = { entries: Record<string, Entry>; attribution: WeatherAttribution | null; unavailableAt: number };

let store: Store | null = null;

function load(): Store {
  if (store) return store;
  store = { entries: {}, attribution: null, unavailableAt: 0 };
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Store>;
      const now = Date.now();
      for (const [k, v] of Object.entries(parsed.entries ?? {})) {
        if (v && now - v.at < CACHE_MS) store.entries[k] = v;
      }
      store.attribution = parsed.attribution ?? null;
    }
  } catch {
    /* cache illisible : ignoré */
  }
  return store;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      const s = load();
      localStorage.setItem(CACHE_KEY, JSON.stringify({ entries: s.entries, attribution: s.attribution }));
    } catch {
      /* stockage plein : ignoré */
    }
  }, 300);
}

export function weatherKey(lat: number, lng: number): string {
  return lat.toFixed(2) + "," + lng.toFixed(2);
}

export function validWeatherPoint(lat: unknown, lng: unknown): { lat: number; lng: number } | null {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln) || (la === 0 && ln === 0)) return null;
  return { lat: la, lng: ln };
}

const listeners = new Set<() => void>();
function notify() {
  for (const fn of listeners) fn();
}

const queued = new Map<string, { lat: number; lng: number }>();
const inFlight = new Set<string>();
let batchTimer: ReturnType<typeof setTimeout> | null = null;

async function flush() {
  batchTimer = null;
  const s = load();
  const batch = [...queued.entries()].slice(0, MAX_BATCH);
  for (const [k] of batch) queued.delete(k);
  if (queued.size > 0) batchTimer = setTimeout(() => void flush(), BATCH_DELAY_MS);
  if (batch.length === 0) return;
  for (const [k] of batch) inFlight.add(k);
  try {
    const res = await api("/api/account", { action: "weather", points: batch.map(([, p]) => p) }, 12000);
    const now = Date.now();
    if (!res.ok || res.available !== true) {
      s.unavailableAt = now;
      for (const [k] of batch) s.entries[k] = { at: now - CACHE_MS + 5 * 60 * 1000, data: null };
    } else {
      const weather = (res.weather ?? {}) as Record<string, WeatherPayload>;
      for (const [k] of batch) s.entries[k] = { at: now, data: weather[k] ?? null };
      if (res.attribution && typeof res.attribution === "object") s.attribution = res.attribution as WeatherAttribution;
    }
    save();
  } catch {
    /* silencieux */
  } finally {
    for (const [k] of batch) inFlight.delete(k);
    notify();
  }
}

function request(lat: number, lng: number) {
  const s = load();
  const k = weatherKey(lat, lng);
  const hit = s.entries[k];
  if (hit && Date.now() - hit.at < CACHE_MS) return;
  if (s.unavailableAt && Date.now() - s.unavailableAt < 5 * 60 * 1000) return;
  if (inFlight.has(k) || queued.has(k)) return;
  queued.set(k, { lat, lng });
  if (!batchTimer) batchTimer = setTimeout(() => void flush(), BATCH_DELAY_MS);
}

export function peekWeather(lat: number, lng: number): WeatherPayload | null {
  const hit = load().entries[weatherKey(lat, lng)];
  return hit && Date.now() - hit.at < CACHE_MS ? hit.data : null;
}

export function weatherAttribution(): WeatherAttribution | null {
  return load().attribution;
}

function useWeatherVersion(): number {
  const [v, setV] = useState(0);
  useEffect(() => {
    const fn = () => setV((n) => n + 1);
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);
  return v;
}

/** Météo d'un point (null tant qu'elle n'est pas disponible). */
export function useWeather(point: { lat: number; lng: number } | null): WeatherPayload | null {
  const version = useWeatherVersion();
  const lat = point?.lat;
  const lng = point?.lng;
  useEffect(() => {
    if (lat == null || lng == null) return;
    request(lat, lng);
  }, [lat, lng]);
  void version;
  return lat == null || lng == null ? null : peekWeather(lat, lng);
}

/** Météo de plusieurs points (badges de la liste). */
export function useWeatherMany(points: { lat: number; lng: number }[]): Record<string, WeatherPayload> {
  const version = useWeatherVersion();
  const sig = points.map((p) => weatherKey(p.lat, p.lng)).join("|");
  useEffect(() => {
    for (const p of points) request(p.lat, p.lng);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);
  void version;
  const out: Record<string, WeatherPayload> = {};
  for (const p of points) {
    const w = peekWeather(p.lat, p.lng);
    if (w) out[weatherKey(p.lat, p.lng)] = w;
  }
  return out;
}

export type WeatherAlert = { kind: "pluie" | "gel" | "vent" | "neige"; text: string };

const FR_DAY = new Intl.DateTimeFormat("fr-FR", { weekday: "long", timeZone: "Europe/Paris" });
const FR_HOUR = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", timeZone: "Europe/Paris" });

export function weatherDayLabel(iso: string, index: number): string {
  if (index === 0) return "Aujourd'hui";
  if (index === 1) return "Demain";
  const d = FR_DAY.format(new Date(iso));
  return d.charAt(0).toUpperCase() + d.slice(1);
}

export function weatherHourLabel(iso: string, index: number): string {
  if (index === 0) return "Maint.";
  const hour = FR_HOUR.formatToParts(new Date(iso)).find((p) => p.type === "hour")?.value ?? "";
  return String(Number(hour)) + " h";
}

/** Alertes utiles sur un chantier : pluie dans les 12 h ou dans les jours, gel, vent fort, neige. */
export function weatherAlerts(w: WeatherPayload, days: WeatherDay[]): WeatherAlert[] {
  const out: WeatherAlert[] = [];
  const rainHour = w.hours.findIndex((h) => h.pop >= 0.5);
  if (rainHour >= 0) {
    const h = w.hours[rainHour];
    out.push({ kind: "pluie", text: rainHour === 0 ? "Pluie en ce moment" : "Pluie probable vers " + weatherHourLabel(h.at, 1) });
  } else {
    const rainDay = days.findIndex((d, i) => i > 0 && d.pop >= 0.6);
    if (rainDay > 0) out.push({ kind: "pluie", text: "Pluie probable " + weatherDayLabel(days[rainDay].at, rainDay).toLowerCase() });
  }
  const snowDay = days.findIndex((d) => d.snow >= 1);
  if (snowDay >= 0) out.push({ kind: "neige", text: "Neige prévue " + weatherDayLabel(days[snowDay].at, snowDay).toLowerCase() });
  const frostDay = days.findIndex((d) => d.min <= 0);
  if (frostDay >= 0) out.push({ kind: "gel", text: "Gel " + weatherDayLabel(days[frostDay].at, frostDay).toLowerCase() + " (" + days[frostDay].min + "°)" });
  const windDay = days.findIndex((d) => d.gust >= 60);
  if (w.current.gust >= 60) out.push({ kind: "vent", text: "Rafales à " + w.current.gust + " km/h" });
  else if (windDay >= 0) out.push({ kind: "vent", text: "Vent fort " + weatherDayLabel(days[windDay].at, windDay).toLowerCase() + " (" + days[windDay].gust + " km/h)" });
  return out;
}
