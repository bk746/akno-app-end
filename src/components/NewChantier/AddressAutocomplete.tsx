import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { bootstrapMapkitEarly } from "../ChantierMap/AppleMap";
import { supabase } from "../../lib/supabase";
import { chantierFromRaw } from "../setup/chantierSetupSave";
import "./AddressAutocomplete.css";

const DEBOUNCE_MS = 250;
const FRANCE_CENTER = { lat: 46.2276, lng: 2.2137 };
const FRANCE_SPAN = { lat: 8, lng: 10 };
const LOCAL_MAP_FALLBACK = { lat: 45.8992, lng: 6.1294, spanLat: 0.35, spanLng: 0.35 };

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
  mapCaptureInstalled = true;
  const mk = window.mapkit;
  if (!mk?.Map) return;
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

function readMapRegion(mk: any): any {
  installMapCapture();
  const region = capturedChantierMap?.region;
  if (
    region?.center &&
    region.span &&
    Number.isFinite(region.center.latitude) &&
    Number.isFinite(region.center.longitude)
  ) {
    return new mk.CoordinateRegion(
      new mk.Coordinate(region.center.latitude, region.center.longitude),
      new mk.CoordinateSpan(
        Math.max(region.span.latitudeDelta ?? 0.2, 0.08),
        Math.max(region.span.longitudeDelta ?? 0.2, 0.08),
      ),
    );
  }
  return new mk.CoordinateRegion(
    new mk.Coordinate(LOCAL_MAP_FALLBACK.lat, LOCAL_MAP_FALLBACK.lng),
    new mk.CoordinateSpan(
      LOCAL_MAP_FALLBACK.spanLat,
      LOCAL_MAP_FALLBACK.spanLng,
    ),
  );
}

type DepotZone = { lat: number; lng: number; rayonKm: number };

let depotZone: DepotZone | null = null;

function regionAroundDepot(mk: any, zone: DepotZone): any {
  const latDelta = Math.max((zone.rayonKm * 2) / 111.32, 0.05);
  const lngDelta =
    latDelta / Math.max(0.2, Math.cos((zone.lat * Math.PI) / 180));
  return new mk.CoordinateRegion(
    new mk.Coordinate(zone.lat, zone.lng),
    new mk.CoordinateSpan(latDelta, lngDelta),
  );
}

/** Dépôt de l'artisan en priorité, sinon la carte, sinon Annecy. */
function readSearchRegion(mk: any): any {
  if (
    depotZone &&
    Number.isFinite(depotZone.lat) &&
    Number.isFinite(depotZone.lng)
  ) {
    return regionAroundDepot(mk, depotZone);
  }
  return readMapRegion(mk);
}

async function loadDepotZone(): Promise<void> {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.user?.id) return;
    const { data } = await supabase
      .from("artisans")
      .select("reception_config")
      .eq("id", session.user.id)
      .maybeSingle();
    const zone = chantierFromRaw(
      (data as { reception_config?: unknown } | null)?.reception_config,
    );
    if (
      !zone ||
      typeof zone.depot_lat !== "number" ||
      typeof zone.depot_lng !== "number"
    ) {
      return;
    }
    depotZone = {
      lat: zone.depot_lat,
      lng: zone.depot_lng,
      rayonKm: zone.rayon_km,
    };
  } catch {
    /* zone indisponible : repli carte */
  }
}

function franceBoundingRegion(mk: any): any {
  return new mk.CoordinateRegion(
    new mk.Coordinate(FRANCE_CENTER.lat, FRANCE_CENTER.lng),
    new mk.CoordinateSpan(FRANCE_SPAN.lat, FRANCE_SPAN.lng),
  );
}

async function ensureMapkitReady(): Promise<any> {
  if (window.mapkit?.Search) return window.mapkit;
  bootstrapMapkitEarly();
  installMapCapture();
  for (let i = 0; i < 50; i += 1) {
    await new Promise((r) => window.setTimeout(r, 80));
    if (window.mapkit?.Search) return window.mapkit;
  }
  return window.mapkit;
}

export type AddressPickResult = {
  address: string;
  lat: number;
  lng: number;
};

export type AddressAutocompleteProps = {
  value: string;
  onChange: (address: string) => void;
  onPick: (result: AddressPickResult) => void;
  onFocus?: React.FocusEventHandler<HTMLElement>;
  disabled?: boolean;
  /** En édition : pas de suggestions tant que l'utilisateur n'a pas tapé. */
  deferSuggestionsUntilEdit?: boolean;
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

function coordinateFromCompletion(
  completion: unknown,
): { lat: number; lng: number } | null {
  const c = completion as {
    coordinate?: { latitude?: number; longitude?: number };
    location?: { coordinate?: { latitude?: number; longitude?: number } };
  };
  const coord = c.coordinate ?? c.location?.coordinate;
  const lat = Number(coord?.latitude);
  const lng = Number(coord?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}

function distanceSqToDepot(lat: number, lng: number): number {
  if (!depotZone) return 0;
  const dLat = lat - depotZone.lat;
  const dLng = lng - depotZone.lng;
  return dLat * dLat + dLng * dLng;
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

export function AddressAutocomplete({
  value,
  onChange,
  onPick,
  onFocus,
  disabled,
  deferSuggestionsUntilEdit = false,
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
  const suppressQueryRef = useRef<string | null>(null);
  const userEditedRef = useRef(!deferSuggestionsUntilEdit);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (deferSuggestionsUntilEdit) {
      userEditedRef.current = false;
    } else {
      userEditedRef.current = true;
    }
  }, [deferSuggestionsUntilEdit]);

  const fitField = useCallback(() => {
    const el = fieldRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, []);

  useEffect(() => {
    let cancelled = false;
    void loadDepotZone();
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

  const runAutocomplete = useCallback(
    (query: string) => {
      const mk = window.mapkit;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const search = searcher as any;
      if (!mk || !search?.autocomplete) {
        setSuggestions([]);
        setLoading(false);
        return;
      }
      const trimmed = query.trim();
      if (trimmed.length < 2) {
        setSuggestions([]);
        setLoading(false);
        return;
      }
      const reqId = ++requestIdRef.current;
      setLoading(true);
      void loadDepotZone();
      const region = readSearchRegion(mk);
      const france = franceBoundingRegion(mk);
      search.autocomplete(
        trimmed,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (error: unknown, data: any) => {
          if (reqId !== requestIdRef.current) return;
          setLoading(false);
          if (error || !data?.results) {
            setSuggestions([]);
            return;
          }
          const rows: SuggestionRow[] = [];
          for (const item of data.results.slice(0, 8)) {
            const { line1, line2 } = linesFromCompletion(item);
            if (!line1) continue;
            const key = [line1, line2, item.title].join("|");
            rows.push({ key, line1, line2, completion: item });
          }
          if (depotZone) {
            rows.sort((a, b) => {
              const ca = coordinateFromCompletion(a.completion);
              const cb = coordinateFromCompletion(b.completion);
              if (!ca && !cb) return 0;
              if (!ca) return 1;
              if (!cb) return -1;
              return (
                distanceSqToDepot(ca.lat, ca.lng) -
                distanceSqToDepot(cb.lat, cb.lng)
              );
            });
          }
          setSuggestions(rows.slice(0, 5));
        },
        {
          limit: 5,
          region,
          includeAddresses: true,
          includePointsOfInterest: false,
          boundingRegion: france,
        },
      );
    },
    [searcher],
  );

  useEffect(() => {
    clearDebounce();
    if (
      disabled ||
      suppressQueryRef.current === value ||
      (deferSuggestionsUntilEdit && !userEditedRef.current)
    ) {
      setSuggestions([]);
      setLoading(false);
      return;
    }
    debounceRef.current = window.setTimeout(() => {
      runAutocomplete(value);
    }, DEBOUNCE_MS);
    return clearDebounce;
  }, [
    value,
    disabled,
    deferSuggestionsUntilEdit,
    runAutocomplete,
    clearDebounce,
  ]);

  useEffect(() => {
    fitField();
  }, [value, fitField]);

  const pickSuggestion = useCallback(
    (row: SuggestionRow) => {
      const text = [row.line1, row.line2].filter(Boolean).join(", ");
      requestIdRef.current += 1;
      clearDebounce();
      suppressQueryRef.current = text;
      setSuggestions([]);
      setLoading(false);
      onChange(text);

      const mk = window.mapkit;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const search = searcher as any;
      if (!mk || !search?.search) return;
      const pickId = requestIdRef.current;
      search.search(
        row.completion,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (error: unknown, data: any) => {
          if (pickId !== requestIdRef.current) return;
          if (suppressQueryRef.current !== text) return;
          setLoading(false);
          const place = data?.places?.[0] ?? data?.results?.[0];
          const coord = place?.coordinate;
          const lat = Number(coord?.latitude);
          const lng = Number(coord?.longitude);
          if (error || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
          onPick({ address: text, lat, lng });
        },
      );
    },
    [clearDebounce, onChange, onPick, searcher],
  );

  const showList =
    !disabled &&
    (!deferSuggestionsUntilEdit || userEditedRef.current) &&
    (loading || suggestions.length > 0);

  const fieldWrapStyle: CSSProperties = {
    position: "relative",
  };

  return (
    <div className="address-autocomplete" ref={wrapRef}>
      <div className="address-autocomplete__field-wrap" style={fieldWrapStyle}>
        <textarea
          ref={fieldRef}
          rows={1}
          className={inputClassName}
          name={fieldName}
          value={value}
          onChange={(e) => {
            suppressQueryRef.current = null;
            userEditedRef.current = true;
            onChange(e.target.value);
          }}
          placeholder={placeholder}
          autoComplete="off"
          aria-label={ariaLabel}
          onFocus={onFocus}
          disabled={disabled}
        />
        {loading ? (
          <span className="address-autocomplete__spinner" aria-hidden />
        ) : null}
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
                  event.preventDefault();
                  pickSuggestion(row);
                }}
              >
                <span className="address-autocomplete__line1">{row.line1}</span>
                {row.line2 ? (
                  <span className="address-autocomplete__line2">{row.line2}</span>
                ) : null}
              </button>
            </li>
          ))}
          {loading && suggestions.length === 0 ? (
            <li className="address-autocomplete__loading" aria-live="polite">
              Recherche…
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}