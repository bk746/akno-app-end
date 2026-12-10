import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  AnimatePresence,
  animate,
  motion,
  useIsPresent,
  useReducedMotion,
} from "motion/react";
import { Check, FileText, Navigation, Plus, X } from "lucide-react";
import { useSheetGesture } from "../components/AppleSheet/useSheetGesture";
import "../components/AppleSheet/AppleSheet.css";
import { ModalSheet } from "../components/ModalSheet/ModalSheet";
import {
  NewChantier,
  stripChantierMeta,
  type NewChantierDraft,
} from "../components/NewChantier/NewChantier";
import "../components/NewChantier/NewChantier.css";
import {
  chantierPhotoDisplaySrc,
  chantierPhotoHasSource,
  getStatus,
  resolveChantierPhotoDisplayUrls,
  useChantiers,
  type Chantier,
  type ChantierDocument,
  type ChantierDocumentStatus,
  type ChantierPhotoPhase,
  type JournalEntry,
} from "../store/chantiers";
import {
  memberFullName,
  memberInitials,
  useTeam,
  type TeamMember,
} from "../store/team";
import { syncChantierMapAfterFicheSheetSettled } from "./ChantierMapMarkers";
import "../components/ui/PrimaryButton.css";
import "./ChantierFiche.css";

type PendingPhotoThumb = { id: string; objectUrl: string };

function newPendingPhotoId(): string {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? `pending-${crypto.randomUUID()}`
    : `pending-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function PhotoFullscreenViewer({
  src,
  onClose,
}: {
  src: string;
  onClose: () => void;
}) {
  return createPortal(
    <div
      role="dialog"
      aria-modal
      aria-label="Photo"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 10001,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0, 0, 0, 0.92)",
      }}
      onClick={onClose}
    >
      <button
        type="button"
        aria-label="Fermer"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        style={{
          position: "absolute",
          top: "max(12px, env(safe-area-inset-top, 0px))",
          right: 12,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: 36,
          height: 36,
          margin: 0,
          padding: 0,
          border: "none",
          borderRadius: "50%",
          background: "rgba(255, 255, 255, 0.2)",
          color: "#fff",
          cursor: "pointer",
        }}
      >
        <X size={20} strokeWidth={2.4} aria-hidden />
      </button>
      <img
        src={src}
        alt=""
        style={{
          maxWidth: "100%",
          maxHeight: "100%",
          objectFit: "contain",
        }}
        onClick={(e) => e.stopPropagation()}
      />
    </div>,
    document.body,
  );
}

const FICHE_STATUS_COLOR = {
  "En cours": "#007AFF",
  "En retard": "#FF9500",
  "À venir": "#8E8E93",
} as const;

type FicheStatus = keyof typeof FICHE_STATUS_COLOR;

const COUNTRY_TAIL = /^(france|belgique|suisse|monaco|italie|espagne)$/i;

function cityFromAdresse(adresse: string) {
  const parts = adresse
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) return adresse.trim();
  let tail = parts;
  const last = parts[parts.length - 1] ?? "";
  if (parts.length > 1 && COUNTRY_TAIL.test(last)) {
    tail = parts.slice(0, -1);
  }
  const cityPart = tail[tail.length - 1] ?? tail[0] ?? "";
  const city = cityPart.replace(/^\d{5}\s*/, "").trim();
  return city || cityPart;
}

function clientCityLine(chantier: Chantier) {
  const city = cityFromAdresse(chantier.adresse || chantier.address);
  return `${chantier.client} · ${city}`;
}

function formatChantierDay(iso: string | undefined): string {
  if (!iso?.trim()) return "—";
  const t = new Date(`${iso}T12:00:00`).getTime();
  if (Number.isNaN(t)) return "—";
  return new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function chantierAddress(chantier: Chantier): string {
  const raw = (chantier.adresse || chantier.address || "").trim();
  return raw || "—";
}

const PHOTO_PHASE_GROUPS: { phase: ChantierPhotoPhase; label: string }[] = [
  { phase: "avant", label: "Avant travaux" },
  { phase: "pendant", label: "Pendant les travaux" },
  { phase: "apres", label: "Après travaux" },
];

function PhotoPhaseActionSheet({
  onSelect,
  onCancel,
}: {
  onSelect: (phase: ChantierPhotoPhase) => void;
  onCancel: () => void;
}) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(id);
  }, []);
  const groupBase: CSSProperties = {
    borderRadius: 14,
    background: "rgba(255, 255, 255, 0.96)",
    overflow: "hidden",
  };
  const actionBtn: CSSProperties = {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    width: "100%",
    height: 57,
    margin: 0,
    padding: 0,
    border: "none",
    background: "transparent",
    fontFamily: "inherit",
    fontSize: 20,
    cursor: "pointer",
    WebkitTapHighlightColor: "transparent",
  };
  return createPortal(
    <div
      role="presentation"
      onClick={onCancel}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 10000,
        display: "flex",
        flexDirection: "column",
        justifyContent: "flex-end",
        padding: "0 8px calc(8px + env(safe-area-inset-bottom, 0px))",
        background: shown ? "rgba(0, 0, 0, 0.3)" : "rgba(0, 0, 0, 0)",
        transition: "background 0.25s ease",
      }}
    >
      <div
        role="alertdialog"
        aria-label="Phase de la photo"
        onClick={(e) => e.stopPropagation()}
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 8,
          transform: shown ? "translateY(0)" : "translateY(110%)",
          transition: "transform 0.32s cubic-bezier(0.32, 0.72, 0, 1)",
        }}
      >
        <div style={groupBase}>
          {PHOTO_PHASE_GROUPS.map(({ label, phase }, index) => (
            <button
              key={phase}
              type="button"
              onClick={() => onSelect(phase)}
              style={{
                ...actionBtn,
                color: "#007AFF",
                fontWeight: 400,
                borderTop:
                  index > 0 ? "0.5px solid rgba(60, 60, 67, 0.2)" : undefined,
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div style={groupBase}>
          <button
            type="button"
            onClick={onCancel}
            style={{ ...actionBtn, color: "#007AFF", fontWeight: 600 }}
          >
            Annuler
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function geocodeAddressForEdit(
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

function formatJournalDate(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "—";
  return new Date(iso).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatAmountTtc(amount: number): string {
  return amount.toLocaleString("fr-FR", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

const DOC_STATUS_LABEL: Record<ChantierDocumentStatus, string> = {
  Signé: "Signé",
  Payée: "Payé",
  "En attente": "En attente",
};

const DOC_STATUS_COLOR: Record<string, string> = {
  Signé: "#34C759",
  Payée: "#34C759",
  Payé: "#34C759",
  Envoyé: "#007AFF",
  "En attente": "#007AFF",
  Brouillon: "#8E8E93",
};

const FICHE_SHEET_SPRING = {
  type: "spring" as const,
  stiffness: 500,
  damping: 45,
};

const FICHE_CONTENT_CROSSFADE_S = 0.12;

/** Durée max de sortie AnimatePresence (spring feuille en parallèle). */
const FICHE_PRESENCE_EXIT_MS = 480;

const CSS_LOW_TOP = 0.65;
const HIGH_SNAP_TOLERANCE = 2;

function readSafeAreaInsetTopPx(): number {
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;top:0;left:0;padding-top:env(safe-area-inset-top);visibility:hidden;pointer-events:none;";
  document.body.appendChild(probe);
  const top = parseFloat(getComputedStyle(probe).paddingTop) || 0;
  probe.remove();
  return top;
}

function readFicheSnapLimits(sheet: HTMLDivElement) {
  const root = sheet.parentElement;
  const height = root?.getBoundingClientRect().height ?? 0;
  const cssTop = height * CSS_LOW_TOP;
  const midTop = height * 0.2;
  const highTop = readSafeAreaInsetTopPx() + 12;
  const lowTop = height * CSS_LOW_TOP;
  return {
    minY: highTop - cssTop,
    midY: midTop - cssTop,
    maxY: lowTop - cssTop,
  };
}

function isFicheAtHighSnap(sheet: HTMLDivElement, y: number) {
  const { minY } = readFicheSnapLimits(sheet);
  return Math.abs(y - minY) <= HIGH_SNAP_TOLERANCE;
}

/** Re-synchronise l’état gestuel après une animation (lecture seule du transform). */
function nudgeSheetGestureSync(sheet: HTMLDivElement) {
  const rect = sheet.getBoundingClientRect();
  const clientX = rect.left + rect.width * 0.5;
  const clientY = rect.top + 88;
  const common = {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
    pointerType: "touch" as const,
  };
  sheet.dispatchEvent(
    new PointerEvent("pointerdown", {
      ...common,
      pointerId: 9001,
      buttons: 1,
    }),
  );
  sheet.dispatchEvent(
    new PointerEvent("pointerup", {
      ...common,
      pointerId: 9001,
      buttons: 0,
    }),
  );
}

function readTranslateYFromTransform(transform: string): number | null {
  if (!transform || transform === "none") return 0;
  const match3d = transform.match(/^matrix3d\((.+)\)$/);
  if (match3d) {
    const parts = match3d[1].split(",").map((v) => parseFloat(v.trim()));
    return Number.isFinite(parts[13]) ? parts[13] : null;
  }
  const match2d = transform.match(/^matrix\((.+)\)$/);
  if (match2d) {
    const parts = match2d[1].split(",").map((v) => parseFloat(v.trim()));
    return Number.isFinite(parts[5]) ? parts[5] : null;
  }
  return null;
}

function readSheetMotionOffsets(sheet: HTMLDivElement) {
  const root = sheet.parentElement;
  const height = root?.getBoundingClientRect().height ?? 0;
  const cssTop = height * CSS_LOW_TOP;
  const midTop = height * 0.2;
  return {
    closedY: height * (1 - CSS_LOW_TOP),
    midY: midTop - cssTop,
  };
}

function setSheetTranslate(sheet: HTMLDivElement, y: number) {
  sheet.style.transition = "none";
  sheet.style.transform = `translate3d(0, ${y}px, 0)`;
}

type FicheTask = {
  id: string;
  title: string;
  doneDefault: boolean;
};

/** Pas de champ `tasks` sur Chantier : liste vide tant que le store n’expose pas de tâches. */
function chantierTasks(_chantier: Chantier): FicheTask[] {
  return [];
}

export type ChantierFicheOpenSnap = "top" | "mid" | "bottom";

export type ChantierFicheProps = {
  chantier: Chantier;
  openSnap: ChantierFicheOpenSnap;
  openTranslateY: number;
  onClose: () => void;
};

export function ChantierFiche({
  chantier,
  openSnap,
  openTranslateY,
  onClose,
}: ChantierFicheProps) {
  return (
    <motion.div
      className="chantier-fiche-presence"
      initial={false}
      animate={{ opacity: 1 }}
      exit={{ opacity: 1 }}
      transition={{ duration: FICHE_PRESENCE_EXIT_MS / 1000 }}
    >
      <ChantierFicheSurface
        chantier={chantier}
        openSnap={openSnap}
        openTranslateY={openTranslateY}
        onClose={onClose}
      />
    </motion.div>
  );
}

type ChantierFicheSurfaceProps = {
  chantier: Chantier;
  openSnap: ChantierFicheOpenSnap;
  openTranslateY: number;
  onClose: () => void;
};

function ChantierFicheSurface({
  chantier,
  openSnap,
  openTranslateY,
  onClose,
}: ChantierFicheSurfaceProps) {
  const isPresent = useIsPresent();
  const reduceMotion = useReducedMotion();
  const sheetRef = useRef<HTMLDivElement>(null);
  const userDismissedRef = useRef(false);
  const userTouchedRef = useRef(false);
  const springAnimRef = useRef<ReturnType<typeof animate> | null>(null);
  const prevChantierIdRef = useRef<string | null>(null);
  const contentCrossfade =
    prevChantierIdRef.current != null &&
    prevChantierIdRef.current !== chantier.id;
  const veilRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const sheetHeaderRef = useRef<HTMLElement>(null);
  const topBarFallbackRef = useRef<HTMLElement>(null);
  const { members } = useTeam();
  const { chantiers, updateChantier, addPhotos } = useChantiers();
  const liveChantier =
    chantiers.find((c) => c.id === chantier.id) ?? chantier;
  const tasks = useMemo(() => chantierTasks(liveChantier), [liveChantier]);
  const [taskDone, setTaskDone] = useState<Record<string, boolean>>({});
  const [editOpen, setEditOpen] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [phaseSheetOpen, setPhaseSheetOpen] = useState(false);
  const [pendingUploadFiles, setPendingUploadFiles] = useState<File[] | null>(
    null,
  );
  const [photoUploadFailed, setPhotoUploadFailed] = useState(false);
  const [pendingUploads, setPendingUploads] = useState<PendingPhotoThumb[]>(
    [],
  );
  const [fullscreenPhotoSrc, setFullscreenPhotoSrc] = useState<string | null>(
    null,
  );
  const photoUploadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  useEffect(
    () => () => {
      for (const p of pendingUploads) {
        URL.revokeObjectURL(p.objectUrl);
      }
    },
    [pendingUploads],
  );

  const openPhotoPicker = useCallback(() => {
    photoInputRef.current?.click();
  }, []);

  const showPhotoUploadFailed = useCallback(() => {
    setPhotoUploadFailed(true);
    if (photoUploadTimerRef.current) {
      clearTimeout(photoUploadTimerRef.current);
    }
    photoUploadTimerRef.current = setTimeout(
      () => setPhotoUploadFailed(false),
      3200,
    );
  }, []);

  useEffect(
    () => () => {
      if (photoUploadTimerRef.current) {
        clearTimeout(photoUploadTimerRef.current);
      }
    },
    [],
  );

  const handlePhotoFiles = useCallback((files: FileList | null) => {
    const list = Array.from(files ?? []).filter((f) =>
      f.type.startsWith("image/"),
    );
    if (photoInputRef.current) photoInputRef.current.value = "";
    if (list.length === 0) return;
    setPendingUploadFiles(list);
    setPhaseSheetOpen(true);
  }, []);

  const closePhaseSheet = useCallback(() => {
    setPhaseSheetOpen(false);
    setPendingUploadFiles(null);
  }, []);

  const applyPhotoPhase = useCallback(
    async (phase: ChantierPhotoPhase) => {
      setPhaseSheetOpen(false);
      if (!pendingUploadFiles) return;
      const list = pendingUploadFiles;
      setPendingUploadFiles(null);
      const locals = list.map((file) => ({
        id: newPendingPhotoId(),
        objectUrl: URL.createObjectURL(file),
        file,
      }));
      setPendingUploads((prev) => [
        ...prev,
        ...locals.map(({ id, objectUrl }) => ({ id, objectUrl })),
      ]);
      const result = await addPhotos(
        liveChantier.id,
        list,
        phase,
      );
      setPendingUploads((prev) =>
        prev.filter((p) => !locals.some((local) => local.id === p.id)),
      );
      for (const local of locals) {
        URL.revokeObjectURL(local.objectUrl);
      }
      if (result === "upload_failed") {
        showPhotoUploadFailed();
      }
    },
    [addPhotos, liveChantier.id, pendingUploadFiles, showPhotoUploadFailed],
  );

  useEffect(() => {
    const initial: Record<string, boolean> = {};
    for (const t of tasks) initial[t.id] = t.doneDefault;
    setTaskDone(initial);
  }, [liveChantier.id, tasks]);

  const photos = liveChantier.photos ?? [];
  const [photoSrcById, setPhotoSrcById] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const resolved = await resolveChantierPhotoDisplayUrls(photos);
      if (cancelled) return;
      setPhotoSrcById(resolved);
      const needsStorePatch = photos.some(
        (p) => !p.dataUrl?.trim() && resolved[p.id],
      );
      if (needsStorePatch) {
        updateChantier(liveChantier.id, {
          photos: photos.map((p) => {
            const url = resolved[p.id];
            return url && !p.dataUrl?.trim() ? { ...p, dataUrl: url } : p;
          }),
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [liveChantier.id, photos, updateChantier]);

  const visiblePhotos = useMemo(
    () => photos.filter((p) => chantierPhotoHasSource(p)),
    [photos],
  );

  const showPhotoStrip =
    visiblePhotos.length > 0 || pendingUploads.length > 0;
  const journal = useMemo(
    () =>
      [...(liveChantier.journal ?? [])].sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
      ),
    [liveChantier.journal],
  );
  const legacyNote = stripChantierMeta(liveChantier.notes ?? "");
  const noteItems: { id: string; date: string; text: string }[] = useMemo(() => {
    if (journal.length > 0) {
      return journal.map((e: JournalEntry) => ({
        id: e.id,
        date: e.date,
        text: e.text,
      }));
    }
    if (legacyNote) {
      return [{ id: "legacy-notes", date: "", text: legacyNote }];
    }
    return [];
  }, [journal, legacyNote]);
  const documents = liveChantier.documents ?? [];

  const tasksDoneCount = tasks.filter((t) => taskDone[t.id]).length;

  const syncContentScrollLock = useCallback(() => {
    const sheet = sheetRef.current;
    const content = contentRef.current;
    if (!sheet || !content) return;
    const y =
      readTranslateYFromTransform(getComputedStyle(sheet).transform) ??
      openTranslateY;
    const atHigh = isFicheAtHighSnap(sheet, y);
    content.classList.toggle("sheet-content--locked", !atHigh);
  }, [openTranslateY]);

  useEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet) return undefined;

    const run = () => {
      syncContentScrollLock();
    };

    sheet.addEventListener("pointerup", run);
    sheet.addEventListener("pointercancel", run);
    sheet.addEventListener("transitionend", run);
    window.addEventListener("resize", run);
    run();

    return () => {
      sheet.removeEventListener("pointerup", run);
      sheet.removeEventListener("pointercancel", run);
      sheet.removeEventListener("transitionend", run);
      window.removeEventListener("resize", run);
    };
  }, [liveChantier.id, syncContentScrollLock]);

  useLayoutEffect(() => {
    const sheet = sheetRef.current;
    const header = sheetHeaderRef.current;
    if (!sheet || !header) return;

    const syncHeaderHeight = () => {
      sheet.style.setProperty(
        "--sheet-header-height",
        `${header.offsetHeight}px`,
      );
    };

    syncHeaderHeight();
    const observer = new ResizeObserver(syncHeaderHeight);
    observer.observe(header);
    return () => observer.disconnect();
  }, [chantier.id]);

  useSheetGesture({
    sheetRef,
    veilRef,
    contentRef,
    topBarRef: topBarFallbackRef,
    initialSnap: openSnap,
    openTop: CSS_LOW_TOP,
    onDismiss: () => {
      userDismissedRef.current = true;
      onClose();
    },
  });

  useEffect(() => {
    if (!isPresent) return undefined;
    const sheet = sheetRef.current;
    if (!sheet) return undefined;

    const onSheetGestureEnd = () => {
      const mapRoot = document.querySelector<HTMLDivElement>(".chantier-map-root");
      if (!mapRoot) return;
      const lat = Number(liveChantier.lat);
      const lng = Number(liveChantier.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      syncChantierMapAfterFicheSheetSettled(
        lat,
        lng,
        mapRoot.getBoundingClientRect(),
        sheet.getBoundingClientRect(),
      );
    };

    sheet.addEventListener("pointerup", onSheetGestureEnd);
    sheet.addEventListener("pointercancel", onSheetGestureEnd);
    return () => {
      sheet.removeEventListener("pointerup", onSheetGestureEnd);
      sheet.removeEventListener("pointercancel", onSheetGestureEnd);
    };
  }, [isPresent, liveChantier.id, liveChantier.lat, liveChantier.lng]);

  const finishSheetMotion = useCallback(() => {
    const sheet = sheetRef.current;
    syncContentScrollLock();
    if (sheet) {
      requestAnimationFrame(() => nudgeSheetGestureSync(sheet));
    }
  }, [syncContentScrollLock]);

  const readSheetTranslateY = useCallback((sheet: HTMLDivElement): number => {
    return (
      readTranslateYFromTransform(getComputedStyle(sheet).transform) ??
      openTranslateY
    );
  }, [openTranslateY]);

  const runSheetSpring = useCallback(
    (
      fromY: number,
      toY: number,
      onComplete?: () => void,
    ) => {
      const sheet = sheetRef.current;
      if (!sheet) {
        onComplete?.();
        return;
      }

      if (reduceMotion) {
        setSheetTranslate(sheet, toY);
        onComplete?.();
        return;
      }

      springAnimRef.current?.stop();
      springAnimRef.current = animate(fromY, toY, {
        ...FICHE_SHEET_SPRING,
        onUpdate: (y) => setSheetTranslate(sheet, y),
        onComplete: () => {
          springAnimRef.current = null;
          onComplete?.();
        },
      });
    },
    [reduceMotion],
  );

  useLayoutEffect(() => {
    prevChantierIdRef.current = chantier.id;
  }, [chantier.id]);

  const openedRef = useRef(false);

  useLayoutEffect(() => {
    if (!isPresent) return undefined;

    const sheet = sheetRef.current;
    if (!sheet) return undefined;

    const { closedY } = readSheetMotionOffsets(sheet);
    const targetY = openTranslateY;

    const parkOpenIfStuckClosed = () => {
      if (userDismissedRef.current || !sheet.isConnected) return;
      const y =
        readTranslateYFromTransform(getComputedStyle(sheet).transform) ?? targetY;
      if (y > closedY - 24) setSheetTranslate(sheet, targetY);
    };

    if (!openedRef.current) {
      openedRef.current = true;
      setSheetTranslate(sheet, closedY);
      runSheetSpring(closedY, targetY, () => {
        finishSheetMotion();
        parkOpenIfStuckClosed();
      });
    } else {
      const currentY = readSheetTranslateY(sheet);
      if (Math.abs(currentY - targetY) > 2) {
        springAnimRef.current?.stop();
        runSheetSpring(currentY, targetY, () => {
          finishSheetMotion();
          parkOpenIfStuckClosed();
        });
      }
    }

    return () => {
      springAnimRef.current?.stop();
      springAnimRef.current = null;
      if (isPresent && !userDismissedRef.current) parkOpenIfStuckClosed();
    };
  }, [
    isPresent,
    openTranslateY,
    finishSheetMotion,
    readSheetTranslateY,
    runSheetSpring,
  ]);

  useEffect(() => {
    if (!isPresent) return undefined;
    const sheet = sheetRef.current;
    if (!sheet) return undefined;
    const onDown = (event: PointerEvent) => {
      if (event.isTrusted) userTouchedRef.current = true;
    };
    sheet.addEventListener("pointerdown", onDown);
    const timer = window.setTimeout(() => {
      if (userTouchedRef.current || userDismissedRef.current) return;
      const { closedY } = readSheetMotionOffsets(sheet);
      const y =
        readTranslateYFromTransform(getComputedStyle(sheet).transform) ??
        openTranslateY;
      if (y > closedY - 24) setSheetTranslate(sheet, openTranslateY);
    }, 700);
    return () => {
      window.clearTimeout(timer);
      sheet.removeEventListener("pointerdown", onDown);
    };
  }, [isPresent, openTranslateY]);

  useLayoutEffect(() => {
    if (isPresent) return undefined;

    const sheet = sheetRef.current;
    if (!sheet) return undefined;

    const { closedY } = readSheetMotionOffsets(sheet);
    const currentY = readSheetTranslateY(sheet);
    runSheetSpring(currentY, closedY);

    return () => {
      springAnimRef.current?.stop();
      springAnimRef.current = null;
    };
  }, [isPresent, readSheetTranslateY, runSheetSpring]);

  const requestDismiss = () => {
    userDismissedRef.current = true;
    onClose();
  };

  const handleEditSave = useCallback(
    async (draft: NewChantierDraft) => {
      let lat = draft.lat ?? liveChantier.lat;
      let lng = draft.lng ?? liveChantier.lng;
      const prevAddr = (liveChantier.adresse || liveChantier.address).trim();
      if (draft.adresse.trim() !== prevAddr) {
        const found = await geocodeAddressForEdit(draft.adresse.trim());
        if (found) {
          lat = found.lat;
          lng = found.lng;
        }
      }
      updateChantier(liveChantier.id, {
        title: draft.title.trim(),
        client: draft.client.trim(),
        adresse: draft.adresse.trim(),
        phone: draft.phone.trim(),
        startDate: draft.startDate,
        endDate: draft.endDate,
        status: draft.status,
        statutId: draft.statutId ?? null,
        equipe: draft.equipe,
        notes: draft.notes,
        lat,
        lng,
      });
      setEditOpen(false);
    },
    [liveChantier, updateChantier],
  );

  const status = getStatus(liveChantier);
  const color =
    status in FICHE_STATUS_COLOR
      ? FICHE_STATUS_COLOR[status as FicheStatus]
      : FICHE_STATUS_COLOR["À venir"];
  const pct = Math.min(100, Math.max(0, liveChantier.progress));
  const address = chantierAddress(liveChantier);
  const addressForMaps = (
    liveChantier.adresse || liveChantier.address
  ).trim();

  const teamMembers = useMemo(() => {
    const ids =
      liveChantier.equipe?.length > 0
        ? liveChantier.equipe
        : (liveChantier.employeeIds ?? []);
    const resolved: TeamMember[] = [];
    for (const id of ids) {
      const m = members.find((member) => member.id === id);
      if (m) resolved.push(m);
    }
    return resolved;
  }, [liveChantier.employeeIds, liveChantier.equipe, members]);

  const openItineraire = () => {
    if (!addressForMaps) return;
    window.open(
      `https://maps.apple.com/?daddr=${encodeURIComponent(addressForMaps)}`,
      "_blank",
      "noopener,noreferrer",
    );
  };

  const contentCrossfadeTransition = {
    duration: FICHE_CONTENT_CROSSFADE_S,
    ease: "easeInOut" as const,
  };

  return (
    <>
    <div className="chantier-fiche-layer" style={{ pointerEvents: "none" }}>
      <div ref={veilRef} className="sheet-veil chantier-fiche-layer__veil" />
      <div ref={sheetRef} className="sheet chantier-fiche-sheet">
        <header ref={sheetHeaderRef} className="sheet-header chantier-fiche-sheet__header">
          <div className="sheet-grabber">
            <div className="sheet-handle" />
          </div>
          <div className="chantier-fiche__head">
            <AnimatePresence mode="sync" initial={false}>
              <motion.div
                key={`head-${liveChantier.id}`}
                className="chantier-fiche__head-text chantier-fiche__swap-layer"
                initial={contentCrossfade ? { opacity: 0 } : false}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={contentCrossfadeTransition}
              >
                <h2 className="chantier-fiche__title">{liveChantier.title}</h2>
                <p className="chantier-fiche__meta">{clientCityLine(liveChantier)}</p>
                <span className="chantier-fiche__badge" style={{ color }}>
                  {status}
                </span>
              </motion.div>
            </AnimatePresence>
            <button
              type="button"
              className="chantier-form__nav-btn chantier-form__nav-btn--save"
              onPointerUp={(e) => {
                e.stopPropagation();
                setEditOpen(true);
              }}
            >
              Modifier
            </button>
            <button
              type="button"
              className="chantier-fiche__close"
              aria-label="Fermer la fiche"
              onPointerUp={(e) => {
                e.stopPropagation();
                requestDismiss();
              }}
            >
              <span className="chantier-fiche__close-disc" aria-hidden>
                <X size={16} strokeWidth={2.5} />
              </span>
            </button>
          </div>
        </header>
        <input
          ref={photoInputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => void handlePhotoFiles(e.target.files)}
        />
        <div
          ref={contentRef}
          className="sheet-content chantier-fiche-sheet__content"
        >
          <AnimatePresence mode="sync" initial={false}>
            <motion.div
              key={`body-${liveChantier.id}`}
              className="chantier-fiche__body chantier-fiche__swap-layer"
              initial={contentCrossfade ? { opacity: 0 } : false}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={contentCrossfadeTransition}
            >
            <FicheProgressSection pct={pct} color={color} />

            <FicheSection title="Adresse">
              <div className="chantier-fiche__group">
                <div className="chantier-fiche__row chantier-fiche__row--static">
                  <span className="chantier-fiche__address">{address}</span>
                </div>
                <button
                  type="button"
                  className="chantier-fiche__row chantier-fiche__row--action"
                  disabled={!addressForMaps}
                  onClick={openItineraire}
                >
                  <span className="chantier-fiche__action-label">
                    <Navigation
                      size={17}
                      strokeWidth={2.2}
                      aria-hidden
                    />
                    Itinéraire
                  </span>
                </button>
              </div>
            </FicheSection>

            <FicheSection title="Dates">
              <div className="chantier-fiche__group">
                <div className="chantier-fiche__row chantier-fiche__row--value">
                  <span className="chantier-fiche__label">Début</span>
                  <span className="chantier-fiche__value">
                    {formatChantierDay(liveChantier.startDate)}
                  </span>
                </div>
                <div className="chantier-fiche__row chantier-fiche__row--value">
                  <span className="chantier-fiche__label">Fin prévue</span>
                  <span className="chantier-fiche__value">
                    {formatChantierDay(liveChantier.endDate)}
                  </span>
                </div>
              </div>
            </FicheSection>

            <FicheSection title="Équipe">
              <div className="chantier-fiche__group">
                {teamMembers.length === 0 ? (
                  <div className="chantier-fiche__row chantier-fiche__row--static">
                    <span className="chantier-fiche__muted">—</span>
                  </div>
                ) : (
                  teamMembers.map((m) => (
                    <div
                      key={m.id}
                      className="chantier-fiche__row chantier-fiche__row--team"
                    >
                      <span
                        className="chantier-fiche__avatar"
                        style={{ backgroundColor: m.color }}
                        aria-hidden
                      >
                        {memberInitials(m)}
                      </span>
                      <span className="chantier-fiche__team-text">
                        <span className="chantier-fiche__team-name">
                          {memberFullName(m)}
                        </span>
                        <span className="chantier-fiche__team-role">
                          {m.role?.trim() || "—"}
                        </span>
                      </span>
                    </div>
                  ))
                )}
              </div>
            </FicheSection>

            <FicheSection
              title="Tâches"
              trailing={
                <span className="chantier-fiche__section-counter">
                  {tasksDoneCount}/{tasks.length}
                </span>
              }
            >
              <div className="chantier-fiche__group">
                {tasks.length === 0 ? (
                  <div className="chantier-fiche__row chantier-fiche__row--static">
                    <span className="chantier-fiche__muted">Aucune tâche</span>
                  </div>
                ) : (
                  tasks.map((task) => {
                    const done = Boolean(taskDone[task.id]);
                    return (
                      <div
                        key={task.id}
                        className="chantier-fiche__row chantier-fiche__row--task"
                      >
                        <button
                          type="button"
                          className={`chantier-fiche__task-check${
                            done ? " chantier-fiche__task-check--done" : ""
                          }`}
                          aria-label={done ? "Marquer à faire" : "Marquer fait"}
                          onClick={() =>
                            setTaskDone((prev) => ({
                              ...prev,
                              [task.id]: !done,
                            }))
                          }
                        >
                          {done ? (
                            <Check size={13} strokeWidth={3} aria-hidden />
                          ) : null}
                        </button>
                        <span
                          className={`chantier-fiche__task-text${
                            done ? " chantier-fiche__task-text--done" : ""
                          }`}
                        >
                          {task.title}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </FicheSection>

            <FicheSection title="Photos et notes">
              <div className="chantier-fiche__group">
                {photoUploadFailed ? (
                  <div className="chantier-fiche__row chantier-fiche__row--static">
                    <span className="chantier-fiche__muted">
                      Envoi impossible, réessaie.
                    </span>
                  </div>
                ) : null}
                {!showPhotoStrip ? (
                  <div className="chantier-fiche__row chantier-fiche__row--static">
                    <span className="chantier-fiche__muted">Aucune photo</span>
                  </div>
                ) : (
                  <div className="chantier-fiche__photo-strip-wrap">
                    <div className="chantier-fiche__photo-strip">
                      {visiblePhotos.map((photo) => {
                        const src =
                          photoSrcById[photo.id] ||
                          chantierPhotoDisplaySrc(photo);
                        if (!src) return null;
                        return (
                          <button
                            key={photo.id}
                            type="button"
                            className="chantier-fiche__photo-thumb"
                            style={{
                              padding: 0,
                              border: "none",
                              cursor: "pointer",
                              position: "relative",
                              overflow: "hidden",
                            }}
                            onClick={() => setFullscreenPhotoSrc(src)}
                          >
                            <img
                              className="chantier-fiche__photo-thumb"
                              src={src}
                              alt=""
                              style={{ display: "block" }}
                            />
                          </button>
                        );
                      })}
                      {pendingUploads.map((pending) => (
                        <button
                          key={pending.id}
                          type="button"
                          className="chantier-fiche__photo-thumb"
                          style={{
                            padding: 0,
                            border: "none",
                            cursor: "default",
                            position: "relative",
                            overflow: "hidden",
                          }}
                          onClick={() =>
                            setFullscreenPhotoSrc(pending.objectUrl)
                          }
                        >
                          <img
                            className="chantier-fiche__photo-thumb"
                            src={pending.objectUrl}
                            alt=""
                            style={{ display: "block" }}
                          />
                          <span
                            className="ui-primary-button__spinner"
                            role="status"
                            aria-label="Envoi en cours"
                            style={{
                              position: "absolute",
                              left: "50%",
                              top: "50%",
                              transform: "translate(-50%, -50%)",
                            }}
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  className="chantier-fiche__row chantier-fiche__row--action"
                  onClick={openPhotoPicker}
                >
                  <span className="chantier-fiche__action-label">
                    <Plus size={17} strokeWidth={2.2} aria-hidden />
                    Ajouter des photos
                  </span>
                </button>
                {noteItems.length > 0
                  ? noteItems.map((note) => (
                      <div
                        key={note.id}
                        className="chantier-fiche__row chantier-fiche__row--note"
                      >
                        <p className="chantier-fiche__note-text">{note.text}</p>
                        {note.date ? (
                          <time
                            className="chantier-fiche__note-date"
                            dateTime={note.date}
                          >
                            {formatJournalDate(note.date)}
                          </time>
                        ) : null}
                      </div>
                    ))
                  : null}
              </div>
            </FicheSection>

            <FicheSection title="Devis et factures">
              <div className="chantier-fiche__group">
                {documents.length === 0 ? (
                  <div className="chantier-fiche__row chantier-fiche__row--static">
                    <span className="chantier-fiche__muted">Aucun document</span>
                  </div>
                ) : (
                  documents.map((doc) => (
                    <DocumentRow key={doc.id} doc={doc} />
                  ))
                )}
              </div>
            </FicheSection>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
    {phaseSheetOpen ? (
      <PhotoPhaseActionSheet
        onSelect={(phase) => {
          void applyPhotoPhase(phase);
        }}
        onCancel={closePhaseSheet}
      />
    ) : null}
    {fullscreenPhotoSrc ? (
      <PhotoFullscreenViewer
        src={fullscreenPhotoSrc}
        onClose={() => setFullscreenPhotoSrc(null)}
      />
    ) : null}
    <ModalSheet
      open={editOpen}
      onClose={() => setEditOpen(false)}
      title=""
      headerBackground="#F2F2F7"
    >
      {editOpen ? (
        <NewChantier
          key={liveChantier.id}
          initial={liveChantier}
          heading="Modifier le chantier"
          submitLabel="Enregistrer"
          savingLabel="Enregistrement…"
          onClose={() => setEditOpen(false)}
          onSave={handleEditSave}
        />
      ) : null}
    </ModalSheet>
    </>
  );
}

function DocumentRow({ doc }: { doc: ChantierDocument }) {
  const statusLabel = DOC_STATUS_LABEL[doc.status] ?? doc.status;
  const statusColor = DOC_STATUS_COLOR[doc.status] ?? "#8E8E93";

  return (
    <div className="chantier-fiche__row chantier-fiche__row--doc">
      <span className="chantier-fiche__doc-icon" aria-hidden>
        <FileText size={20} strokeWidth={2} />
      </span>
      <div className="chantier-fiche__doc-main">
        <span className="chantier-fiche__doc-title">{doc.title}</span>
        <span
          className="chantier-fiche__doc-badge"
          style={{ color: statusColor }}
        >
          {statusLabel}
        </span>
      </div>
      <span className="chantier-fiche__doc-amount">
        {formatAmountTtc(doc.amount)}
      </span>
    </div>
  );
}

function FicheSection({
  title,
  children,
  trailing,
}: {
  title: string;
  children: ReactNode;
  trailing?: ReactNode;
}) {
  return (
    <section className="chantier-fiche__section">
      <div className="chantier-fiche__section-head">
        <h3 className="chantier-fiche__section-title">{title}</h3>
        {trailing}
      </div>
      {children}
    </section>
  );
}

function FicheProgressSection({ pct, color }: { pct: number; color: string }) {
  return (
    <section className="chantier-fiche__progress">
      <div className="chantier-fiche__progress-row">
        <span className="chantier-fiche__progress-label">Avancement</span>
        <span className="chantier-fiche__progress-pct">{pct} %</span>
      </div>
      <div className="chantier-fiche__track" aria-hidden>
        <span
          className="chantier-fiche__fill"
          style={{ width: `${pct}%`, backgroundColor: color }}
        />
      </div>
    </section>
  );
}