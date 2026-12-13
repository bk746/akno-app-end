/**
 * Formateurs Intl mis en cache (perf iOS Safari).
 *
 * `date.toLocaleDateString(locale, options)` et `new Intl.NumberFormat(...)`
 * recréent un formateur ICU à CHAQUE appel (coûteux sur WebKit), et ces appels
 * tournent dans les `.map()` des listes à chaque rendu. Ici on garde un
 * formateur par couple locale + options : rendu strictement identique, sans
 * le coût de création.
 */

const dtfCache = new Map<string, Intl.DateTimeFormat>();
const nfCache = new Map<string, Intl.NumberFormat>();

function cacheKey(locale: string, options?: object): string {
  return options ? `${locale}|${JSON.stringify(options)}` : locale;
}

/** Équivalent mis en cache de `new Intl.DateTimeFormat(locale, options)`. */
export function dateFormatter(
  locale: string,
  options?: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const key = cacheKey(locale, options);
  let f = dtfCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, options);
    dtfCache.set(key, f);
  }
  return f;
}

/** Équivalent mis en cache de `new Intl.NumberFormat(locale, options)`. */
export function numberFormatter(
  locale: string,
  options?: Intl.NumberFormatOptions,
): Intl.NumberFormat {
  const key = cacheKey(locale, options);
  let f = nfCache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale, options);
    nfCache.set(key, f);
  }
  return f;
}

const collatorCache = new Map<string, Intl.Collator>();

/** Équivalent mis en cache de `new Intl.Collator(locale, options)` (= a.localeCompare(b, locale, options)). */
export function collator(locale: string, options?: Intl.CollatorOptions): Intl.Collator {
  const key = cacheKey(locale, options);
  let c = collatorCache.get(key);
  if (!c) {
    c = new Intl.Collator(locale, options);
    collatorCache.set(key, c);
  }
  return c;
}

type Defaults = "date" | "time" | "all";

const DATE_FIELDS = ["weekday", "year", "month", "day"] as const;
const TIME_FIELDS = [
  "dayPeriod",
  "hour",
  "minute",
  "second",
  "fractionalSecondDigits",
] as const;

/** Reproduit les valeurs par défaut de toLocale{Date,Time,}String (ECMA-402 ToDateTimeOptions). */
function withDefaults(
  options: Intl.DateTimeFormatOptions,
  defaults: Defaults,
): Intl.DateTimeFormatOptions {
  const o = options as Record<string, unknown>;
  if (o.dateStyle !== undefined || o.timeStyle !== undefined) return options;
  const hasDate = DATE_FIELDS.some((k) => o[k] !== undefined);
  const hasTime = TIME_FIELDS.some((k) => o[k] !== undefined);
  const required = defaults === "all" ? hasDate || hasTime : defaults === "date" ? hasDate : hasTime;
  if (required) return options;
  return {
    ...options,
    ...(defaults !== "time" ? { year: "numeric", month: "numeric", day: "numeric" } : {}),
    ...(defaults !== "date" ? { hour: "numeric", minute: "numeric", second: "numeric" } : {}),
  };
}

function format(d: Date, locale: string, options: Intl.DateTimeFormatOptions, defaults: Defaults): string {
  // toLocale*String renvoie « Invalid Date » là où Intl.format lèverait une RangeError.
  if (Number.isNaN(d.getTime())) return "Invalid Date";
  return dateFormatter(locale, withDefaults(options, defaults)).format(d);
}

/** = `d.toLocaleDateString(locale, options)` (formateur en cache). */
export function fmtDate(d: Date, locale: string, options: Intl.DateTimeFormatOptions = {}): string {
  return format(d, locale, options, "date");
}

/** = `d.toLocaleTimeString(locale, options)` (formateur en cache). */
export function fmtTime(d: Date, locale: string, options: Intl.DateTimeFormatOptions = {}): string {
  return format(d, locale, options, "time");
}

/** = `d.toLocaleString(locale, options)` pour une Date (formateur en cache). */
export function fmtDateTime(d: Date, locale: string, options: Intl.DateTimeFormatOptions = {}): string {
  return format(d, locale, options, "all");
}

/** = `n.toLocaleString(locale, options)` pour un nombre (formateur en cache). */
export function fmtNumber(n: number, locale: string, options?: Intl.NumberFormatOptions): string {
  return numberFormatter(locale, options).format(n);
}
