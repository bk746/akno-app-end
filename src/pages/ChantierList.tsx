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
import { Star } from "lucide-react";
import { ModalSheet } from "../components/ModalSheet/ModalSheet";
import {
  NewChantier,
  type NewChantierDraft,
} from "../components/NewChantier/NewChantier";
import { sheetEmptyPresets } from "../components/Facturation/FacturationSheetEmpty";
import {
  resolveChantierStatus,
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
import "./ChantierList.css";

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
}: {
  chantier: Chantier;
  metaLine: (chantier: Chantier) => string;
}) {
  const { reglages } = useChantierReglages();
  void reglages;
  const shown = resolveChantierStatus(chantier);
  const color = shown.color;
  /** Même chiffre que la fiche (checklist sinon dates) : pas de 3 % → 0 % à l'ouverture. */
  const pct = chantierAvancementPercent(chantier);

  return (
    <div className="chantier-list__row-body">
      <span
        className="chantier-list__dot"
        style={{ backgroundColor: color }}
        aria-hidden
      />
      <div className="chantier-list__main">
        <div className="chantier-list__line-title">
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
          <span className="chantier-list__pct">{pct} %</span>
        </div>
        <div className="chantier-list__line-meta">
          <span className="chantier-list__meta">{metaLine(chantier)}</span>
          <span className="chantier-list__badge" style={{ color }}>
            {shown.name}
          </span>
          {shown.late ? (
            <span className="chantier-list__badge" style={{ color: "#FF3B30" }}>
              En retard
            </span>
          ) : null}
        </div>
        <div className="chantier-list__track" aria-hidden>
          <span
            className="chantier-list__fill"
            style={{ width: `${pct}%`, backgroundColor: color }}
          />
        </div>
      </div>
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
}: {
  chantier: Chantier;
  onSelect: (chantier: Chantier) => void;
  onLongPress: (chantier: Chantier, rect: DOMRect) => void;
  menuOpen: boolean;
  suppressClickRef: MutableRefObject<boolean>;
  metaLine: (chantier: Chantier) => string;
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
      try {
        navigator.vibrate?.(10);
      } catch {
        /* ignore */
      }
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
        <ChantierListCardBody chantier={chantier} metaLine={metaLine} />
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
  const rows = useMemo(
    () =>
      chantiers
        .filter((c) => !c.id.startsWith("demo-"))
        .filter((c) => !resolveChantierStatus(c).finished)
        .sort(sortChantiers),
    [chantiers, reglages],
  );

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

  if (rows.length === 0 && !chantiersLoaded) {
    return (
      <div
        className={`chantier-list-host${listVisible ? "" : " chantier-list-host--hidden"}`}
        aria-hidden={!listVisible}
      />
    );
  }

  if (rows.length === 0) {
    return (
      <div
        className={`chantier-list-host${listVisible ? "" : " chantier-list-host--hidden"}`}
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
      className={`chantier-list-host${listVisible ? "" : " chantier-list-host--hidden"}`}
      aria-hidden={!listVisible}
      onContextMenu={blockNativeMenu}
      onSelectCapture={blockNativeMenu}
    >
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
          />
        ))}
      </ul>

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