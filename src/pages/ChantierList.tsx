import {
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
import { FacturationSheetEmpty, sheetEmptyPresets } from "../components/Facturation/FacturationSheetEmpty";
import { getStatus, useChantiers, type Chantier } from "../store/chantiers";
import {
  ChantierContextMenu,
  ChantierDeleteConfirm,
  type ChantierContextMenuAnchor,
} from "./ChantierContextMenu";
import "./ChantierList.css";

const LIST_STATUS_COLOR = {
  "En cours": "#007AFF",
  "En retard": "#FF9500",
  "À venir": "#8E8E93",
} as const;

type ListStatus = keyof typeof LIST_STATUS_COLOR;

const STATUS_SORT: Record<ListStatus, number> = {
  "En retard": 0,
  "En cours": 1,
  "À venir": 2,
};

const LONG_PRESS_MS = 500;
const LONG_PRESS_MOVE_PX = 10;

function blockNativeMenu(e: SyntheticEvent) {
  e.preventDefault();
}

function cityFromAdresse(adresse: string) {
  const parts = adresse.split(",").map((s) => s.trim());
  if (parts.length < 2) return adresse.trim();
  const last = parts[parts.length - 1] ?? "";
  const city = last.replace(/^\d{5}\s*/, "").trim();
  return city || last;
}

function clientCityLine(chantier: Chantier) {
  const city = cityFromAdresse(chantier.adresse || chantier.address);
  return `${chantier.client} · ${city}`;
}

function sortChantiers(a: Chantier, b: Chantier) {
  const fa = a.favori ? 1 : 0;
  const fb = b.favori ? 1 : 0;
  if (fa !== fb) return fb - fa;
  const sa = getStatus(a) as ListStatus;
  const sb = getStatus(b) as ListStatus;
  const ra = STATUS_SORT[sa] ?? 9;
  const rb = STATUS_SORT[sb] ?? 9;
  if (ra !== rb) return ra - rb;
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

export function ChantierListCardBody({ chantier }: { chantier: Chantier }) {
  const status = getStatus(chantier);
  const color =
    status in LIST_STATUS_COLOR
      ? LIST_STATUS_COLOR[status as ListStatus]
      : LIST_STATUS_COLOR["À venir"];
  const pct = Math.min(100, Math.max(0, chantier.progress));
  const showBadge = status === "En retard" || status === "À venir";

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
          <span className="chantier-list__meta">{clientCityLine(chantier)}</span>
          {showBadge ? (
            <span className="chantier-list__badge" style={{ color }}>
              {status}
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

function ChantierListRow({
  chantier,
  onSelect,
  onLongPress,
  menuOpen,
  suppressClickRef,
}: {
  chantier: Chantier;
  onSelect: (chantier: Chantier) => void;
  onLongPress: (chantier: Chantier, rect: DOMRect) => void;
  menuOpen: boolean;
  suppressClickRef: MutableRefObject<boolean>;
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
        <ChantierListCardBody chantier={chantier} />
      </button>
    </li>
  );
}

export type ChantierListProps = {
  onSelect?: (chantier: Chantier) => void;
  /** Lié à `selectedChantierId === null` sur la page Chantier. */
  listVisible?: boolean;
};

export function ChantierList({ onSelect, listVisible = true }: ChantierListProps) {
  const {
    chantiers,
    updateChantier,
    deleteChantier,
    toggleChantierFavorite,
  } = useChantiers();
  const suppressClickRef = useRef(false);
  const [menuAnchor, setMenuAnchor] = useState<ChantierContextMenuAnchor | null>(
    null,
  );
  const [deleteTarget, setDeleteTarget] = useState<Chantier | null>(null);
  const [editChantier, setEditChantier] = useState<Chantier | null>(null);

  const rows = useMemo(
    () =>
      chantiers
        .filter((c) => !c.id.startsWith("demo-"))
        .filter((c) => {
          const status = getStatus(c);
          return status !== "Terminé" && status in LIST_STATUS_COLOR;
        })
        .sort(sortChantiers),
    [chantiers],
  );

  const openLongPressMenu = useCallback(
    (chantier: Chantier, rect: DOMRect) => {
      const card: ReactNode = <ChantierListCardBody chantier={chantier} />;
      setHiddenRowId(chantier.id);
      setMenuAnchor({ chantier, rect, card });
    },
    [],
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
      updateChantier(editChantier.id, {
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
      setEditChantier(null);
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

  if (rows.length === 0) {
    return (
      <div
        className={`chantier-list-host${listVisible ? "" : " chantier-list-host--hidden"}`}
        aria-hidden={!listVisible}
        onContextMenu={blockNativeMenu}
        onSelectCapture={blockNativeMenu}
      >
        <FacturationSheetEmpty {...sheetEmptyPresets.chantier} />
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
            onSelect={onSelect ?? (() => {})}
            onLongPress={openLongPressMenu}
            menuOpen={menuChantierId === c.id}
            suppressClickRef={suppressClickRef}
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