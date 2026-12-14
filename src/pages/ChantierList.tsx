import {
  memo,
  useCallback,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import { ChevronRight, Star } from "lucide-react";
import { ModalSheet } from "../components/ModalSheet/ModalSheet";
import {
  NewChantier,
  type NewChantierDraft,
} from "../components/NewChantier/NewChantier";
import { sheetEmptyPresets } from "../components/Facturation/FacturationSheetEmpty";
import {
  resolveChantierStatus,
  STATUT_AVENIR_ID,
  useChantiers,
  type Chantier,
} from "../store/chantiers";
import { useChantierReglages } from "../store/chantierReglages";
import {
  ChantierContextMenu,
  ChantierDeleteConfirm,
  type ChantierContextMenuAnchor,
} from "./ChantierContextMenu";
import { clientCityLine } from "./ChantierFiche";
import { chantierAvancementPercent } from "../store/checklist";
import { hapticTap } from "../components/ClientFiche/haptics";
import { useWeatherMany, validWeatherPoint, weatherKey, type WeatherPayload } from "../lib/weather";
import { WeatherBadge } from "../components/ChantierWeather/ChantierWeather";
import "./ChantierList.css";

export type ChantierSegment = "encours" | "avenir" | "termines";

const SEGMENTS: { id: ChantierSegment; label: string }[] = [
  { id: "encours", label: "En cours" },
  { id: "avenir", label: "À venir" },
  { id: "termines", label: "Terminés" },
];

const EMPTY_TEXT: Record<ChantierSegment, { title: string; help: string }> = {
  encours: { title: "Aucun chantier en cours", help: "Les chantiers commencés apparaissent ici." },
  avenir: { title: "Aucun chantier à venir", help: "Les chantiers planifiés apparaissent ici." },
  termines: { title: "Aucun chantier terminé", help: "Les chantiers terminés apparaissent ici." },
};

function todayIso(): string {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

/** Un chantier à venir qui démarre dans les 10 jours : la météo est utile dès maintenant. */
function startsWithinTenDays(c: Chantier): boolean {
  const start = Date.parse((c.startDate || "").slice(0, 10) + "T00:00:00");
  if (!Number.isFinite(start)) return false;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return start - today <= 10 * 86400000;
}

export function chantierSegment(c: Chantier, today = todayIso()): ChantierSegment {
  const st = resolveChantierStatus(c);
  if (st.finished) return "termines";
  // Le segment suit le statut affiché (épinglé ou automatique), jamais les dates seules.
  void today;
  if (st.resolvedId === STATUT_AVENIR_ID) return "avenir";
  return "encours";
}

const LONG_PRESS_MS = 500;
const LONG_PRESS_MOVE_PX = 10;

function blockNativeMenu(e: SyntheticEvent) {
  e.preventDefault();
}

function sortChantiers(a: Chantier, b: Chantier) {
  const fa = a.favori ? 1 : 0;
  const fb = b.favori ? 1 : 0;
  if (fa !== fb) return fb - fa;
  const sa = resolveChantierStatus(a);
  const sb = resolveChantierStatus(b);
  const ra = sa.late ? 0 : 1;
  const rb = sb.late ? 0 : 1;
  if (ra !== rb) return ra - rb;
  // Même date de début : ordre du store (le plus récent créé en premier).
  return a.startDate.localeCompare(b.startDate);
}

function geocodeAddress(
  address: string,
): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mk = (window as any).mapkit;
    if (!mk?.Geocoder) {
      resolve(null);
      return;
    }
    const timer = window.setTimeout(() => resolve(null), 6000);
    try {
      new mk.Geocoder({ language: "fr-FR" }).lookup(
        address,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (error: unknown, data: any) => {
          window.clearTimeout(timer);
          const coord = data?.results?.[0]?.coordinate;
          resolve(
            error || !coord
              ? null
              : { lat: coord.latitude, lng: coord.longitude },
          );
        },
      );
    } catch {
      window.clearTimeout(timer);
      resolve(null);
    }
  });
}

export function ChantierListCardBody({
  chantier,
  metaLine,
  weather,
}: {
  chantier: Chantier;
  metaLine: (chantier: Chantier) => string;
  weather?: WeatherPayload | null;
}) {
  const { reglages } = useChantierReglages();
  void reglages;
  const shown = resolveChantierStatus(chantier);
  const color = shown.color;
  /** Même chiffre que la fiche (checklist sinon dates). */
  const pct = chantierAvancementPercent(chantier);
  const meta = metaLine(chantier);

  return (
    <div className="chantier-list__row-body">
      <div className="chantier-list__main">
        <p className="chantier-list__title">
          {chantier.favori ? (
            <Star
              className="chantier-list__fav"
              size={14}
              fill="#FFCC00"
              stroke="#FFCC00"
              strokeWidth={1.5}
              aria-hidden
            />
          ) : null}
          <span className="chantier-list__title-text">{chantier.title}</span>
        </p>
        {meta ? <p className="chantier-list__meta">{meta}</p> : null}
        <div className="chantier-list__capsules">
          <span
            className="chantier-list__capsule"
            style={{ color, backgroundColor: color + "1F" }}
          >
            {shown.finished ? shown.name : shown.name + " · " + pct + " %"}
          </span>
          {shown.late ? (
            <span className="chantier-list__capsule chantier-list__capsule--late">
              En retard
            </span>
          ) : null}
        </div>
      </div>
      <div className="chantier-list__trailing">
        {weather ? <WeatherBadge w={weather} /> : null}
        <ChevronRight className="chantier-list__chevron" size={17} strokeWidth={2.6} aria-hidden />
      </div>
    </div>
  );
}

function ChantierListSkeleton() {
  return (
    <ul className="chantier-list chantier-list--skeleton" aria-busy="true" aria-label="Chargement des chantiers">
      {[0, 1, 2].map((i) => (
        <li key={i} className="chantier-list__row">
          <div className="chantier-list__row-body">
            <div className="chantier-list__main">
              <span className="chantier-skel chantier-skel--title" />
              <span className="chantier-skel chantier-skel--meta" />
              <span className="chantier-skel chantier-skel--pill" />
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

function SegmentedControl({
  value,
  counts,
  onChange,
}: {
  value: ChantierSegment;
  counts: Record<ChantierSegment, number>;
  onChange: (v: ChantierSegment) => void;
}) {
  const index = SEGMENTS.findIndex((s) => s.id === value);
  return (
    <div className="chantier-seg" role="tablist" aria-label="Filtrer les chantiers">
      <span
        className="chantier-seg__thumb"
        aria-hidden
        style={{ transform: "translateX(" + index * 100 + "%)" }}
      />
      {SEGMENTS.map((s) => (
        <button
          key={s.id}
          type="button"
          role="tab"
          aria-selected={s.id === value}
          className={"chantier-seg__btn" + (s.id === value ? " chantier-seg__btn--on" : "")}
          onClick={() => {
            if (s.id === value) return;
            void hapticTap("select");
            onChange(s.id);
          }}
        >
          {s.label}
          {counts[s.id] > 0 ? <span className="chantier-seg__count">{counts[s.id]}</span> : null}
        </button>
      ))}
    </div>
  );
}

/**
 * Ligne mémoïsée : ouvrir/fermer une fiche (listVisible) ne re-rend plus toutes
 * les lignes pendant l'animation. Les réglages de statut restent à jour via le
 * hook useChantierReglages du corps de ligne.
 */
const ChantierListRow = memo(function ChantierListRow({
  chantier,
  onSelect,
  onLongPress,
  menuOpen,
  suppressClickRef,
  metaLine,
  weather,
}: {
  chantier: Chantier;
  onSelect: (chantier: Chantier) => void;
  onLongPress: (chantier: Chantier, rect: DOMRect) => void;
  menuOpen: boolean;
  suppressClickRef: MutableRefObject<boolean>;
  metaLine: (chantier: Chantier) => string;
  weather?: WeatherPayload | null;
}) {
  const rowRef = useRef<HTMLLIElement>(null);
  const [pressed, setPressed] = useState(false);
  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (menuOpen) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    let startX = e.clientX;
    let startY = e.clientY;
    let moved = false;

    const clear = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("scroll", onScroll, true);
    };

    const onScroll = () => {
      moved = true;
      clear();
    };

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (Math.hypot(dx, dy) > LONG_PRESS_MOVE_PX) {
        moved = true;
        clear();
      }
    };

    const onUp = () => {
      clear();
      setPressed(false);
    };

    moved = false;
    setPressed(true);
    timer = window.setTimeout(() => {
      timer = null;
      if (moved || !rowRef.current) return;
      void hapticTap("light");
      suppressClickRef.current = true;
      onLongPress(chantier, rowRef.current.getBoundingClientRect());
    }, LONG_PRESS_MS);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("scroll", onScroll, true);
  };

  return (
    <li
      ref={rowRef}
      className={`chantier-list__row${menuOpen ? " chantier-list__row--hidden" : ""}`}
    >
      <button
        type="button"
        className="chantier-list__row-hit"
        style={{
          background: pressed ? "rgba(120, 120, 128, 0.12)" : "transparent",
        }}
        onPointerDown={onPointerDown}
        onPointerLeave={() => setPressed(false)}
        onPointerCancel={() => setPressed(false)}
        onContextMenu={blockNativeMenu}
        onSelect={blockNativeMenu}
        onClick={() => {
          if (suppressClickRef.current) {
            suppressClickRef.current = false;
            return;
          }
          onSelect(chantier);
        }}
      >
        <ChantierListCardBody chantier={chantier} metaLine={metaLine} weather={weather} />
      </button>
    </li>
  );
});

export type ChantierListProps = {
  onSelect?: (chantier: Chantier) => void;
  /** Lié à `selectedChantierId === null` sur la page Chantier. */
  listVisible?: boolean;
  rowMetaLine?: (chantier: Chantier) => string;
};

export function ChantierList({
  onSelect,
  listVisible = true,
  rowMetaLine = clientCityLine,
}: ChantierListProps) {
  const {
    chantiers,
    chantiersLoaded,
    updateChantier,
    deleteChantier,
    toggleChantierFavorite,
  } = useChantiers();
  const suppressClickRef = useRef(false);
  /** Callback stable pour les lignes mémoïsées (le parent peut passer une nouvelle fonction à chaque rendu). */
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const selectRow = useCallback((c: Chantier) => {
    onSelectRef.current?.(c);
  }, []);
  const [menuAnchor, setMenuAnchor] = useState<ChantierContextMenuAnchor | null>(
    null,
  );
  const [deleteTarget, setDeleteTarget] = useState<Chantier | null>(null);
  const [editChantier, setEditChantier] = useState<Chantier | null>(null);

  const { reglages } = useChantierReglages();
  const grouped = useMemo(() => {
    const today = todayIso();
    const out: Record<ChantierSegment, Chantier[]> = { encours: [], avenir: [], termines: [] };
    for (const c of chantiers) {
      if (c.id.startsWith("demo-")) continue;
      out[chantierSegment(c, today)].push(c);
    }
    out.encours.sort(sortChantiers);
    out.avenir.sort((a, b) => (a.favori ? 0 : 1) - (b.favori ? 0 : 1) || a.startDate.localeCompare(b.startDate));
    out.termines.sort((a, b) => (b.endDate || "").localeCompare(a.endDate || ""));
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chantiers, reglages]);
  const [segmentChoice, setSegmentChoice] = useState<ChantierSegment | null>(null);
  const segment: ChantierSegment =
    segmentChoice ?? (grouped.encours.length === 0 && grouped.avenir.length > 0 ? "avenir" : "encours");
  const rows = grouped[segment];
  const counts = useMemo(
    () => ({ encours: grouped.encours.length, avenir: grouped.avenir.length, termines: grouped.termines.length }),
    [grouped],
  );
  const weatherPoints = useMemo(() => {
    const pts: { lat: number; lng: number }[] = [];
    for (const c of [...grouped.encours.slice(0, 12), ...grouped.avenir.filter(startsWithinTenDays).slice(0, 12)]) {
      const p = validWeatherPoint(c.lat, c.lng);
      if (p) pts.push(p);
    }
    return pts;
  }, [grouped.encours, grouped.avenir]);
  const weatherByKey = useWeatherMany(weatherPoints);
  const weatherFor = (c: Chantier): WeatherPayload | null => {
    if (segment === "termines") return null;
    if (segment === "avenir" && !startsWithinTenDays(c)) return null;
    const p = validWeatherPoint(c.lat, c.lng);
    return p ? (weatherByKey[weatherKey(p.lat, p.lng)] ?? null) : null;
  };

  const openLongPressMenu = useCallback(
    (chantier: Chantier, rect: DOMRect) => {
      const card: ReactNode = (
        <ChantierListCardBody chantier={chantier} metaLine={rowMetaLine} />
      );
      setHiddenRowId(chantier.id);
      setMenuAnchor({ chantier, rect, card });
    },
    [rowMetaLine],
  );

  const handleUpdate = useCallback(
    async (draft: NewChantierDraft) => {
      if (!editChantier) return;
      let lat = draft.lat ?? editChantier.lat;
      let lng = draft.lng ?? editChantier.lng;
      if (draft.adresse.trim() !== editChantier.adresse.trim()) {
        const found = await geocodeAddress(draft.adresse.trim());
        if (found) {
          lat = found.lat;
          lng = found.lng;
        }
      }
      // AD-100 : le formulaire affiche « Chantier modifié » puis se ferme lui-même ; en cas d'échec il reste ouvert.
      const saved = await updateChantier(editChantier.id, {
        title: draft.title.trim(),
        client: draft.client.trim(),
        adresse: draft.adresse.trim(),
        phone: draft.phone.trim(),
        startDate: draft.startDate,
        endDate: draft.endDate,
        status: draft.status,
        equipe: draft.equipe,
        notes: draft.notes,
        lat,
        lng,
      });
      if (!saved) throw new Error("update_failed");
    },
    [editChantier, updateChantier],
  );

  const [hiddenRowId, setHiddenRowId] = useState<string | null>(null);

  const closeMenu = useCallback(() => {
    setMenuAnchor(null);
  }, []);

  const handleMenuExitComplete = useCallback(() => {
    setHiddenRowId(null);
    suppressClickRef.current = false;
  }, []);

  const menuChantierId = hiddenRowId;

  const hostClass = "chantier-list-host" + (listVisible ? "" : " chantier-list-host--hidden");
  const nothingYet = chantiers.length === 0 && !chantiersLoaded;
  const noChantierAtAll = chantiersLoaded && counts.encours + counts.avenir + counts.termines === 0;

  if (noChantierAtAll) {
    return (
      <div
        className={hostClass}
        aria-hidden={!listVisible}
        onContextMenu={blockNativeMenu}
        onSelectCapture={blockNativeMenu}
      >
        <div className="chantier-list__empty" role="status">
          <p className="facturation-sheet-empty__title">
            {sheetEmptyPresets.chantier.title}
          </p>
          <p className="facturation-sheet-empty__help">
            {sheetEmptyPresets.chantier.help}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={hostClass}
      aria-hidden={!listVisible}
      onContextMenu={blockNativeMenu}
      onSelectCapture={blockNativeMenu}
    >
      <SegmentedControl value={segment} counts={counts} onChange={setSegmentChoice} />
      {nothingYet ? (
        <ChantierListSkeleton />
      ) : rows.length === 0 ? (
        <div className="chantier-list__empty chantier-list__empty--segment" role="status">
          <p className="facturation-sheet-empty__title">{EMPTY_TEXT[segment].title}</p>
          <p className="facturation-sheet-empty__help">{EMPTY_TEXT[segment].help}</p>
        </div>
      ) : (
        <ul className="chantier-list">
          {rows.map((c) => (
            <ChantierListRow
              key={c.id}
              chantier={c}
              onSelect={selectRow}
              onLongPress={openLongPressMenu}
              menuOpen={menuChantierId === c.id}
              suppressClickRef={suppressClickRef}
              metaLine={rowMetaLine}
              weather={weatherFor(c)}
            />
          ))}
        </ul>
      )}

      <ChantierContextMenu
        anchor={menuAnchor}
        onClose={closeMenu}
        onExitComplete={handleMenuExitComplete}
        onOpenChantier={(c) => {
          suppressClickRef.current = true;
          (onSelect ?? (() => {}))(c);
        }}
        onEdit={(c) => setEditChantier(c)}
        onToggleFavorite={(c) => toggleChantierFavorite(c.id)}
        onDelete={(c) => setDeleteTarget(c)}
      />

      <ChantierDeleteConfirm
        open={deleteTarget != null}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteChantier(deleteTarget.id);
          setDeleteTarget(null);
        }}
      />

      <ModalSheet
        open={editChantier != null}
        onClose={() => setEditChantier(null)}
        title=""
        headerBackground="#F2F2F7"
      >
        {editChantier ? (
          <NewChantier
            key={editChantier.id}
            initial={editChantier}
            heading="Modifier le chantier"
            submitLabel="Enregistrer"
            savingLabel="Enregistrement…"
            onClose={() => setEditChantier(null)}
            onSave={handleUpdate}
          />
        ) : null}
      </ModalSheet>
    </div>
  );
}