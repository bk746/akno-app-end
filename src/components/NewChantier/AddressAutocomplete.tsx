import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { bootstrapMapkitEarly } from "../ChantierMap/AppleMap";
import "./AddressAutocomplete.css";

const DEBOUNCE_MS = 250;
const FRANCE_CENTER = { lat: 46.2276, lng: 2.2137 };
const FRANCE_SPAN = { lat: 9.5, lng: 12 };
/** Rayon de biais autour de la position de l'appareil (≈ 60 km). */
const DEVICE_BIAS_SPAN_DEG = 0.6;

const COUNTRY_PART =
  /^(france|france métropolitaine|belgique|suisse|monaco|italie|espagne|allemagne|luxembourg)$/i;

type MapkitMapLike = {
  region?: {
    center?: { latitude: number; longitude: number };
    span?: { latitudeDelta: number; longitudeDelta: number };
  };
  addEventListener?: (
    type: string,
    listener: EventListenerOrEventListenerObject,
  ) => void;
};

let capturedChantierMap: MapkitMapLike | null = null;
let mapCaptureInstalled = false;

function adoptChantierMap(candidate: unknown) {
  if (!candidate || typeof candidate !== "object") return;
  const map = candidate as MapkitMapLike;
  if (typeof map.addEventListener === "function") {
    capturedChantierMap = map;
  }
}

function installMapCapture() {
  if (mapCaptureInstalled) return;
  const mk = window.mapkit;
  if (!mk?.Map) return;
  mapCaptureInstalled = true;
  if (!(mk.Map as { __aknoAddrPatch?: boolean }).__aknoAddrPatch) {
    const Orig = mk.Map as new (...args: unknown[]) => unknown;
    function PatchedMap(this: unknown, ...args: unknown[]) {
      const m = new Orig(...args);
      adoptChantierMap(m);
      return m;
    }
    PatchedMap.prototype = Orig.prototype;
    Object.setPrototypeOf(PatchedMap, Orig);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (mk as any).Map = PatchedMap;
    (mk.Map as { __aknoAddrPatch?: boolean }).__aknoAddrPatch = true;
  }
}

/** Position de l'appareil, seulement si la permission est déjà accordée (jamais de demande). */
let devicePosition: { lat: number; lng: number } | null = null;
let devicePositionRequested = false;

function loadDevicePositionIfGranted() {
  if (devicePositionRequested) return;
  devicePositionRequested = true;
  try {
    const perms = (navigator as Navigator & {
      permissions?: { query: (d: { name: string }) => Promise<{ state: string }> };
    }).permissions;
    if (!perms?.query || !navigator.geolocation) return;
    void perms
      .query({ name: "geolocation" })
      .then((status) => {
        if (status.state !== "granted") return;
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const lat = pos.coords.latitude;
            const lng = pos.coords.longitude;
            if (Number.isFinite(lat) && Number.isFinite(lng)) {
              devicePosition = { lat, lng };
            }
          },
          () => undefined,
          { enableHighAccuracy: false, maximumAge: 15 * 60_000, timeout: 5000 },
        );
      })
      .catch(() => undefined);
  } catch {
    /* ignore */
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function regionAround(mk: any, lat: number, lng: number, span: number): any {
  return new mk.CoordinateRegion(
    new mk.Coordinate(lat, lng),
    new mk.CoordinateSpan(span, span / Math.max(0.2, Math.cos((lat * Math.PI) / 180))),
  );
}

/**
 * Biais de recherche : position de l'appareil (déjà autorisée), sinon la zone
 * visible de la carte Chantier, sinon toute la France. Jamais le dépôt enregistré.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function readSearchRegion(mk: any): any {
  if (devicePosition) {
    return regionAround(mk, devicePosition.lat, devicePosition.lng, DEVICE_BIAS_SPAN_DEG);
  }
  installMapCapture();
  const liveMaps = (mk as { maps?: MapkitMapLike[] }).maps;
  const map =
    capturedChantierMap ??
    (Array.isArray(liveMaps) && liveMaps.length > 0
      ? liveMaps[liveMaps.length - 1]
      : null);
  const region = map?.region;
  if (
    region?.center &&
    region.span &&
    Number.isFinite(region.center.latitude) &&
    Number.isFinite(region.center.longitude)
  ) {
    const span = Math.min(
      Math.max(region.span.latitudeDelta ?? 0.3, 0.3),
      2,
    );
    return regionAround(mk, region.center.latitude, region.center.longitude, span);
  }
  return new mk.CoordinateRegion(
    new mk.Coordinate(FRANCE_CENTER.lat, FRANCE_CENTER.lng),
    new mk.CoordinateSpan(FRANCE_SPAN.lat, FRANCE_SPAN.lng),
  );
}

async function ensureMapkitReady(): Promise<any> {
  if (window.mapkit?.Search) return window.mapkit;
  bootstrapMapkitEarly();
  for (let i = 0; i < 60; i += 1) {
    await new Promise((r) => window.setTimeout(r, 80));
    if (window.mapkit?.Search) return window.mapkit;
  }
  return window.mapkit;
}

export type AddressFields = {
  /** Rue seule, ex. « 17 Allée Paul Gauguin ». */
  street: string;
  /** Code postal à 5 chiffres, ou "". */
  postalCode: string;
  /** Ville seule, sans pays, ex. « Annecy ». */
  city: string;
};

export type AddressPickResult = {
  /** Adresse complète sans pays : « rue, CP ville ». */
  address: string;
  lat: number;
  lng: number;
} & Partial<AddressFields>;

export type AddressAutocompleteProps = {
  value: string;
  onChange: (address: string) => void;
  /** Coordonnées trouvées (après le choix d'une suggestion). */
  onPick: (result: AddressPickResult) => void;
  /**
   * Choix immédiat d'une suggestion découpée en champs. Si fourni, le champ
   * n'est pas rempli avec l'adresse complète : c'est au parent de répartir.
   */
  onSuggestionPick?: (fields: AddressFields) => void;
  onFocus?: React.FocusEventHandler<HTMLElement>;
  onBlur?: React.FocusEventHandler<HTMLElement>;
  disabled?: boolean;
  /** En édition : pas de suggestions tant que l'utilisateur n'a pas tapé. */
  deferSuggestionsUntilEdit?: boolean;
  /** Code postal déjà saisi ailleurs : filtre les suggestions. */
  postalCodeHint?: string;
  fieldName?: string;
  placeholder?: string;
  inputClassName?: string;
  ariaLabel?: string;
};

type SuggestionRow = {
  key: string;
  line1: string;
  line2: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  completion: any;
};

function splitParts(text: string): string[] {
  return text
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function stripCountryParts(parts: string[]): string[] {
  const out = [...parts];
  while (out.length > 1 && COUNTRY_PART.test(out[out.length - 1] ?? "")) {
    out.pop();
  }
  return out;
}

function isFrenchSuggestion(text: string): boolean {
  const parts = splitParts(text);
  const last = parts[parts.length - 1] ?? "";
  if (/^france$/i.test(last)) return true;
  if (COUNTRY_PART.test(last)) return false;
  // Pas de pays affiché : on garde seulement si un CP français apparaît.
  return /\b\d{5}\b/.test(text);
}

/** « 17 Allée Paul Gauguin, Seynod, 74600 Annecy, France » → champs séparés. */
export function splitFrenchAddress(text: string): AddressFields {
  const parts = stripCountryParts(splitParts(text));
  let postalCode = "";
  let city = "";
  let cpIndex = -1;
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const m = (parts[i] ?? "").match(/^(\d{5})\s*(.*)$/);
    if (m) {
      postalCode = m[1] ?? "";
      city = (m[2] ?? "").trim();
      cpIndex = i;
      break;
    }
  }
  if (cpIndex < 0) {
    return { street: parts.join(", "), postalCode: "", city: "" };
  }
  if (!city && parts[cpIndex + 1]) city = parts[cpIndex + 1] ?? "";
  const before = parts.slice(0, cpIndex);
  const street = before[0] ?? "";
  return { street, postalCode, city };
}

function joinAddress(fields: AddressFields): string {
  const tail = [fields.postalCode, fields.city].filter(Boolean).join(" ");
  return [fields.street, tail].filter(Boolean).join(", ");
}

function linesFromCompletion(completion: unknown): { line1: string; line2: string } {
  const c = completion as {
    displayLines?: string[];
    title?: string;
    subtitle?: string;
    formattedAddress?: string;
  };
  if (Array.isArray(c.displayLines) && c.displayLines.length > 0) {
    return {
      line1: c.displayLines[0] ?? "",
      line2: c.displayLines.slice(1).join(", "),
    };
  }
  const line1 = (c.title ?? c.formattedAddress ?? "").trim();
  const line2 = (c.subtitle ?? "").trim();
  return { line1, line2 };
}

function displayLine2(line2: string): string {
  return stripCountryParts(splitParts(line2)).join(", ");
}

function postalFromText(text: string): string | null {
  const m = text.match(/\b(\d{5})\b/);
  return m ? (m[1] ?? null) : null;
}

export function AddressAutocomplete({
  value,
  onChange,
  onPick,
  onSuggestionPick,
  onFocus,
  onBlur,
  disabled,
  deferSuggestionsUntilEdit = false,
  postalCodeHint,
  fieldName,
  placeholder = "Adresse",
  inputClassName = "new-note__field new-note__field--subject address-autocomplete__input",
  ariaLabel,
}: AddressAutocompleteProps) {
  const [loading, setLoading] = useState(false);
  const [suggestions, setSuggestions] = useState<SuggestionRow[]>([]);
  const [searcher, setSearcher] = useState<unknown>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestIdRef = useRef(0);
  /** Après un choix ou une valeur posée par le code : pas de recherche avant une frappe. */
  const quietUntilEditRef = useRef(true);
  const focusedRef = useRef(false);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const postalHintRef = useRef(postalCodeHint);
  postalHintRef.current = postalCodeHint;

  useEffect(() => {
    if (deferSuggestionsUntilEdit) quietUntilEditRef.current = true;
  }, [deferSuggestionsUntilEdit]);

  const fitField = useCallback(() => {
    const el = fieldRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadDevicePositionIfGranted();
    void ensureMapkitReady().then((mk) => {
      if (cancelled || !mk?.Search) return;
      installMapCapture();
      const instance = new mk.Search({
        language: "fr-FR",
        getsCrowdSourcedData: false,
      });
      setSearcher(instance);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const clearDebounce = useCallback(() => {
    if (debounceRef.current) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
  }, []);

  const closeList = useCallback(() => {
    requestIdRef.current += 1;
    clearDebounce();
    setSuggestions([]);
    setLoading(false);
  }, [clearDebounce]);

  const runAutocomplete = useCallback(
    (query: string) => {
      const mk = window.mapkit;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const search = searcher as any;
      const trimmed = query.trim();
      if (!mk || !search?.autocomplete || trimmed.length < 3) {
        requestIdRef.current += 1;
        setSuggestions([]);
        setLoading(false);
        return;
      }
      const hint = postalHintRef.current?.trim() ?? "";
      const typedPostal = postalFromText(trimmed);
      const postal = typedPostal ?? (/^\d{5}$/.test(hint) ? hint : null);
      const q = !typedPostal && postal ? `${trimmed} ${postal}` : trimmed;
      const reqId = ++requestIdRef.current;
      setLoading(true);
      try {
        search.autocomplete(
          q,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (error: unknown, data: any) => {
            if (reqId !== requestIdRef.current) return;
            setLoading(false);
            if (error || !data?.results) {
              setSuggestions([]);
              return;
            }
            const rows: SuggestionRow[] = [];
            const seen = new Set<string>();
            for (const item of data.results.slice(0, 15)) {
              const { line1, line2 } = linesFromCompletion(item);
              if (!line1) continue;
              const full = [line1, line2].filter(Boolean).join(", ");
              if (!isFrenchSuggestion(full)) continue;
              if (postal && postalFromText(full) !== postal) continue;
              const key = `${line1}|${line2}`;
              if (seen.has(key)) continue;
              seen.add(key);
              rows.push({ key, line1, line2, completion: item });
              if (rows.length >= 5) break;
            }
            setSuggestions(rows);
          },
          {
            language: "fr-FR",
            region: readSearchRegion(mk),
            includeAddresses: true,
            includePointsOfInterest: false,
            includeQueries: false,
            limitToCountries: "FR",
          },
        );
      } catch {
        setLoading(false);
        setSuggestions([]);
      }
    },
    [searcher],
  );

  useEffect(() => {
    clearDebounce();
    if (disabled || quietUntilEditRef.current || !focusedRef.current) {
      return;
    }
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      runAutocomplete(value);
    }, DEBOUNCE_MS);
    return clearDebounce;
  }, [value, disabled, postalCodeHint, runAutocomplete, clearDebounce]);

  useEffect(() => {
    if (disabled) closeList();
  }, [disabled, closeList]);

  useEffect(() => {
    fitField();
  }, [value, fitField]);

  const pickSuggestion = useCallback(
    (row: SuggestionRow) => {
      const rawText = [row.line1, row.line2].filter(Boolean).join(", ");
      const fields = splitFrenchAddress(rawText);
      const text = joinAddress(fields) || rawText;
      closeList();
      quietUntilEditRef.current = true;
      if (onSuggestionPick) {
        onSuggestionPick(fields);
      } else {
        onChange(text);
      }
      // Ferme le clavier une fois la liste retirée (pas de saut vers un autre champ).
      requestAnimationFrame(() => fieldRef.current?.blur());

      const mk = window.mapkit;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const search = searcher as any;
      if (!mk || !search?.search) return;
      const pickId = requestIdRef.current;
      try {
        search.search(
          row.completion,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (error: unknown, data: any) => {
            if (pickId !== requestIdRef.current) return;
            if (!quietUntilEditRef.current) return;
            const place = data?.places?.[0] ?? data?.results?.[0];
            const coord = place?.coordinate;
            const lat = Number(coord?.latitude);
            const lng = Number(coord?.longitude);
            if (error || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
            const placeStreet = String(
              place?.fullThoroughfare ??
                [place?.subThoroughfare, place?.thoroughfare]
                  .filter(Boolean)
                  .join(" "),
            ).trim();
            const placePostal = String(place?.postCode ?? "").trim();
            const placeCity = String(place?.locality ?? "").trim();
            const refined: AddressFields = {
              street: placeStreet || fields.street,
              postalCode: /^\d{5}$/.test(placePostal)
                ? placePostal
                : fields.postalCode,
              city: placeCity || fields.city,
            };
            onPick({ address: joinAddress(refined) || text, lat, lng, ...refined });
          },
          { language: "fr-FR" },
        );
      } catch {
        /* pas de coordonnées : le parent géocode à l'enregistrement */
      }
    },
    [closeList, onChange, onPick, onSuggestionPick, searcher],
  );

  const showList = !disabled && suggestions.length > 0;

  const fieldWrapStyle: CSSProperties = {
    position: "relative",
  };

  return (
    <div className="address-autocomplete">
      <div className="address-autocomplete__field-wrap" style={fieldWrapStyle}>
        <textarea
          ref={fieldRef}
          rows={1}
          className={inputClassName}
          name={fieldName}
          value={value}
          onChange={(e) => {
            quietUntilEditRef.current = false;
            onChange(e.target.value.replace(/\n/g, " "));
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              fieldRef.current?.blur();
            }
          }}
          placeholder={placeholder}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          aria-label={ariaLabel ?? placeholder}
          aria-autocomplete="list"
          aria-expanded={showList}
          onFocus={(e) => {
            focusedRef.current = true;
            onFocus?.(e);
          }}
          onBlur={(e) => {
            focusedRef.current = false;
            const blurredWhileTyping = !quietUntilEditRef.current;
            // Laisse le temps au « click » d'une suggestion d'arriver avant de fermer.
            window.setTimeout(() => {
              if (focusedRef.current) return;
              clearDebounce();
              if (blurredWhileTyping && !quietUntilEditRef.current) {
                requestIdRef.current += 1;
              }
              setSuggestions([]);
              setLoading(false);
            }, 60);
            onBlur?.(e);
          }}
          disabled={disabled}
        />
        <span
          className={`address-autocomplete__spinner${
            loading ? " address-autocomplete__spinner--on" : ""
          }`}
          aria-hidden
        />
      </div>
      {showList ? (
        <ul className="address-autocomplete__list" role="listbox">
          {suggestions.map((row) => (
            <li key={row.key}>
              <button
                type="button"
                className="address-autocomplete__option"
                role="option"
                onPointerDown={(event) => {
                  // Garde le focus : pas de flou ni de clic fantôme sur le champ dessous.
                  event.preventDefault();
                }}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pickSuggestion(row)}
              >
                <span className="address-autocomplete__line1">{row.line1}</span>
                {row.line2 ? (
                  <span className="address-autocomplete__line2">
                    {displayLine2(row.line2)}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
