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
  usePresence,
  useReducedMotion,
} from "motion/react";
import { MessageCircle, Navigation, Plus, X } from "lucide-react";
import {
  useChantierDocumentsUi,
  useItinerarySheet,
} from "../components/ChantierFiche/ChantierFicheExtras";
import { openSms } from "../components/ChantierFiche/chantierLinks";
import {
  digitsFr,
  formatPhonePairs,
} from "../components/ClientFiche/phone";
import { useSheetGesture } from "../components/AppleSheet/useSheetGesture";
import "../components/AppleSheet/AppleSheet.css";
import { ModalSheet } from "../components/ModalSheet/ModalSheet";
import {
  NewChantier,
  type NewChantierDraft,
} from "../components/NewChantier/NewChantier";
import "../components/NewChantier/NewChantier.css";
import {
  ChecklistSection,
  DocumentsSection,
  ficheAvancementPercent,
  GarantiesSection,
  HeuresSection,
  JournalSection,
  ListActionSheet,
  PointageSheet,
  RapportSheet,
} from "../components/ChantierFiche/ChantierFiche";
import "../components/ChantierFiche/ChantierFiche.css";
import { hapticTap } from "../components/ClientFiche/haptics";
import { supabase } from "../lib/supabase";
import { readChantierReglages } from "../store/chantierReglages";
import {
  checklistProgress,
  uncheckedChecklistCount,
} from "../store/checklist";
import {
  chantierPhotoDisplaySrc,
  chantierPhotoHasSource,
  photoUploadFailureMessage,
  resolveChantierPhotoDisplayUrls,
  resolveChantierStatus,
  useChantiers,
  type Chantier,
  type ChantierPhotoPhase,
  type ChantierPointage,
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
import { fmtDate } from "../lib/intlCache";
import { EnvoiSuccessView } from "../components/EnvoiSuccessView";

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
  return city || cityPart.replace(/^\d{5}\s*/, "").trim();
}

export function clientCityLine(chantier: Chantier) {
  const city = cityFromAdresse(chantier.adresse || chantier.address);
  const client = (chantier.client ?? "").trim();
  const hasClient = client.length > 0 && client !== "Aucun client";
  if (!hasClient) return city;
  if (!city) return client;
  return `${client} · ${city}`;
}

function stripCountryFromParts(parts: string[]): string[] {
  if (parts.length > 1 && COUNTRY_TAIL.test(parts[parts.length - 1] ?? "")) {
    return parts.slice(0, -1);
  }
  return parts;
}

function formatAddressDisplay(chantier: Chantier): {
  street: string;
  postalCity: string;
} {
  const raw = (chantier.adresse || chantier.address || "").trim();
  if (!raw) return { street: "—", postalCity: "" };
  let parts = raw.split(",").map((s) => s.trim()).filter(Boolean);
  parts = stripCountryFromParts(parts);
  if (parts.length === 0) return { street: raw, postalCity: "" };
  const tail = parts[parts.length - 1] ?? "";
  const cpCity = tail.match(/^(\d{5})\s+(.+)$/);
  if (cpCity) {
    const streetParts = parts.slice(0, -1);
    let city = cpCity[2].trim();
    if (COUNTRY_TAIL.test(city)) city = "";
    const postalCity = city ? `${cpCity[1]} ${city}` : cpCity[1];
    const street =
      streetParts.length > 0 ? streetParts.join(", ") : raw.split(",")[0]?.trim() || raw;
    return { street, postalCity };
  }
  return { street: parts.join(", "), postalCity: "" };
}

function callChantierPhone(phone: string) {
  const tel = digitsFr(phone);
  if (!tel) return;
  window.location.href = `tel:${tel}`;
}

function formatChantierDay(iso: string | undefined): string {
  if (!iso?.trim()) return "—";
  const t = new Date(`${iso}T12:00:00`).getTime();
  if (Number.isNaN(t)) return "—";
  return fmtDate(new Date(`${iso}T12:00:00`), "fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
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
  const height =
    root instanceof HTMLElement && root.offsetHeight > 0
      ? root.offsetHeight
      : (root?.getBoundingClientRect().height ?? 0);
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
  const height =
    root instanceof HTMLElement && root.offsetHeight > 0
      ? root.offsetHeight
      : (root?.getBoundingClientRect().height ?? 0);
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

function scrollNewChantierTeamSection() {
  requestAnimationFrame(() => {
    const headings = document.querySelectorAll(
      ".chantier-form__section-heading",
    );
    for (const heading of headings) {
      if (heading.textContent?.toUpperCase().includes("ÉQUIPE")) {
        heading.scrollIntoView({ behavior: "smooth", block: "start" });
        break;
      }
    }
  });
}

export type ChantierFicheOpenSnap = "top" | "mid" | "bottom";

export type ChantierFicheProps = {
  chantier: Chantier;
  /** Clé d'affichage stable (id provisoire conservé après enregistrement). */
  swapKey?: string;
  openSnap: ChantierFicheOpenSnap;
  openTranslateY: number;
  onClose: () => void;
};

export function ChantierFiche({
  chantier,
  swapKey,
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
        swapKey={swapKey}
        openSnap={openSnap}
        openTranslateY={openTranslateY}
        onClose={onClose}
      />
    </motion.div>
  );
}

type ChantierFicheSurfaceProps = {
  chantier: Chantier;
  swapKey?: string;
  openSnap: ChantierFicheOpenSnap;
  openTranslateY: number;
  onClose: () => void;
};

function ChantierFicheSurface({
  chantier,
  swapKey,
  openSnap,
  openTranslateY,
  onClose,
}: ChantierFicheSurfaceProps) {
  const [isPresent, safeToRemove] = usePresence();
  /** safeToRemove change d'identité à chaque rendu : on le lit via une ref. */
  const safeToRemoveRef = useRef(safeToRemove);
  safeToRemoveRef.current = safeToRemove;
  const reduceMotion = useReducedMotion();
  /** Entrée de la fiche : décalage visuel (propriété CSS `translate`) qui revient à 0. */
  const entryAnimRef = useRef<ReturnType<typeof animate> | null>(null);
  const entryOffsetRef = useRef(0);
  const sheetRef = useRef<HTMLDivElement>(null);
  const userDismissedRef = useRef(false);
  const userTouchedRef = useRef(false);
  const springAnimRef = useRef<ReturnType<typeof animate> | null>(null);
  const prevChantierIdRef = useRef<string | null>(null);
  const displayKey = swapKey ?? chantier.id;
  const contentCrossfade =
    prevChantierIdRef.current != null &&
    prevChantierIdRef.current !== displayKey;
  const veilRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const sheetHeaderRef = useRef<HTMLElement>(null);
  const topBarFallbackRef = useRef<HTMLElement>(null);
  const { members } = useTeam();
  const {
    chantiers,
    updateChantier,
    addPhotosWithReport,
    markChantierDone,
    addJournalEntry,
    deleteJournalEntry,
    savePointage,
    deletePointage,
    seedChantierDefaultChecklist,
    toggleChecklistItem,
    addChecklistItem,
    deleteChecklistItem,
    noteRapportEnvoye,
  } = useChantiers();
  const liveChantier =
    chantiers.find((c) => c.id === chantier.id) ?? chantier;
  const displayedStatus = resolveChantierStatus({
    ...liveChantier,
    statutId: liveChantier.statutId ?? null,
  });
  const chantierReglages = readChantierReglages();
  const pointageHeuresEnabled = chantierReglages.suivi.pointageHeures;
  const [editOpen, setEditOpen] = useState(false);
  const [editFocusTeam, setEditFocusTeam] = useState(false);
  const [pointageSheetOpen, setPointageSheetOpen] = useState(false);
  const [editingPointage, setEditingPointage] =
    useState<ChantierPointage | null>(null);
  const [pointageDeleteId, setPointageDeleteId] = useState<string | null>(null);
  const [checklistDeleteId, setChecklistDeleteId] = useState<string | null>(
    null,
  );
  const [checklistDoneOpen, setChecklistDoneOpen] = useState(false);
  const [checklistSaveFailed, setChecklistSaveFailed] = useState(false);
  const [missingPhotosOpen, setMissingPhotosOpen] = useState(false);
  const [rapportOpen, setRapportOpen] = useState(false);
  const [rapportNotice, setRapportNotice] = useState<string | null>(null);
  const [termineAt, setTermineAt] = useState<string | null>(null);
  const checklistFailTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [phaseSheetOpen, setPhaseSheetOpen] = useState(false);
  const [pendingUploadFiles, setPendingUploadFiles] = useState<File[] | null>(
    null,
  );
  const [photoUploadFailed, setPhotoUploadFailed] = useState(false);
  const [photoUploadFailedMessage, setPhotoUploadFailedMessage] = useState("");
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

  useEffect(
    () => () => {
      if (checklistFailTimerRef.current) {
        clearTimeout(checklistFailTimerRef.current);
      }
    },
    [],
  );

  useEffect(() => {
    if (!displayedStatus.finished) {
      setTermineAt(null);
      return;
    }
    let active = true;
    void supabase
      .from("chantiers")
      .select("termine_at")
      .eq("id", liveChantier.id)
      .maybeSingle()
      .then(({ data }) => {
        if (!active) return;
        const at = (data as { termine_at?: string | null } | null)?.termine_at;
        setTermineAt(at ? String(at) : null);
      });
    return () => {
      active = false;
    };
  }, [displayedStatus.finished, liveChantier.id]);

  useEffect(() => {
    if (!editOpen || !editFocusTeam) return;
    scrollNewChantierTeamSection();
    setEditFocusTeam(false);
  }, [editFocusTeam, editOpen]);

  const showChecklistSaveFailed = useCallback(() => {
    setChecklistSaveFailed(true);
    if (checklistFailTimerRef.current) {
      clearTimeout(checklistFailTimerRef.current);
    }
    checklistFailTimerRef.current = setTimeout(
      () => setChecklistSaveFailed(false),
      3200,
    );
  }, []);

  const offerRapport = useCallback(() => {
    if (!readChantierReglages().finChantier.rapportClient) return;
    setRapportNotice(null);
    setRapportOpen(true);
  }, []);

  /* AD-100 · validation « Chantier terminé » : pastille verte sur toute la fiche ~1,2 s,
     puis la fiche réapparaît avec le statut Terminé (et la proposition de rapport éventuelle). */
  const [doneHud, setDoneHud] = useState<{ height: number } | null>(null);
  const showDoneHud = useCallback(() => {
    const rect = sheetRef.current?.getBoundingClientRect();
    const visibleBottom = Math.min(
      window.innerHeight,
      rect ? rect.bottom : window.innerHeight,
    );
    const height = rect ? visibleBottom - rect.top : window.innerHeight * 0.6;
    setDoneHud({ height: Math.max(260, height) });
  }, []);
  useEffect(() => {
    if (!doneHud) return undefined;
    const t = window.setTimeout(() => {
      setDoneHud(null);
      offerRapport();
    }, 1200);
    return () => window.clearTimeout(t);
  }, [doneHud, offerRapport]);

  const handleMarkDone = useCallback(() => {
    const result = markChantierDone(liveChantier.id);
    if (result === "missing_avant_apres") {
      setMissingPhotosOpen(true);
      return;
    }
    if (result === "missing_checklist") {
      setChecklistDoneOpen(true);
      return;
    }
    showDoneHud();
  }, [liveChantier.id, markChantierDone, showDoneHud]);

  const uncheckedChecklist = uncheckedChecklistCount(liveChantier.checklist);

  const handleChecklistToggle = useCallback(
    async (itemId: string) => {
      const result = await toggleChecklistItem(liveChantier.id, itemId);
      if (result === "failed") {
        showChecklistSaveFailed();
        return;
      }
      void hapticTap("light");
    },
    [liveChantier.id, showChecklistSaveFailed, toggleChecklistItem],
  );

  const handleChecklistAdd = useCallback(
    async (label: string) => {
      const result = await addChecklistItem(liveChantier.id, label);
      if (result === "failed") showChecklistSaveFailed();
    },
    [addChecklistItem, liveChantier.id, showChecklistSaveFailed],
  );

  const handleSeedChecklist = useCallback(async () => {
    const result = await seedChantierDefaultChecklist(liveChantier.id);
    if (result === "failed") showChecklistSaveFailed();
  }, [liveChantier.id, seedChantierDefaultChecklist, showChecklistSaveFailed]);

  const openNewPointage = useCallback(() => {
    setEditingPointage(null);
    setPointageSheetOpen(true);
  }, []);

  const openEditPointage = useCallback((p: ChantierPointage) => {
    setEditingPointage(p);
    setPointageSheetOpen(true);
  }, []);

  const pointageName = useCallback(
    (employeId: string | null) => {
      if (employeId === null) return "Moi";
      const onTeam = members.find((m) => m.id === employeId);
      return onTeam ? memberFullName(onTeam) : "Ancien membre";
    },
    [members],
  );

  const openTeamEdit = useCallback(() => {
    setEditFocusTeam(true);
    setEditOpen(true);
  }, []);

  const openPhotoPicker = useCallback(() => {
    photoInputRef.current?.click();
  }, []);

  const showPhotoUploadFailed = useCallback((message?: string) => {
    setPhotoUploadFailedMessage(message ?? "");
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
      const report = await addPhotosWithReport(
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
      if (report.failed > 0) {
        showPhotoUploadFailed(
          photoUploadFailureMessage(report.failed, report.total),
        );
      }
    },
    [addPhotosWithReport, liveChantier.id, pendingUploadFiles, showPhotoUploadFailed],
  );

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
  const checklistCounts = checklistProgress(liveChantier.checklist ?? []);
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

    let settleRaf = 0;
    const syncWhenSettled = () => {
      // Attendre que la fiche ait fini de se caler sur son cran avant de
      // recadrer : une seule correction, et aucune si le cran n'a pas changé.
      cancelAnimationFrame(settleRaf);
      let lastTop = Number.NaN;
      let stable = 0;
      const t0 = performance.now();
      const tick = () => {
        const top = sheet.getBoundingClientRect().top;
        stable = Math.abs(top - lastTop) < 0.5 ? stable + 1 : 0;
        lastTop = top;
        if (stable < 4 && performance.now() - t0 < 1200) {
          settleRaf = requestAnimationFrame(tick);
          return;
        }
        const mapRoot = document.querySelector<HTMLDivElement>(".chantier-map-root");
        if (!mapRoot || !sheet.isConnected) return;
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
      settleRaf = requestAnimationFrame(tick);
    };
    const onSheetGestureEnd = () => syncWhenSettled();

    sheet.addEventListener("pointerup", onSheetGestureEnd);
    sheet.addEventListener("pointercancel", onSheetGestureEnd);
    return () => {
      cancelAnimationFrame(settleRaf);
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
    prevChantierIdRef.current = displayKey;
  }, [displayKey]);

  /**
   * Fige l'entrée en cours à sa position visuelle actuelle (le décalage
   * `translate` est reporté dans `transform`), sans aucun saut.
   */
  const freezeEntry = useCallback(() => {
    entryAnimRef.current?.stop();
    entryAnimRef.current = null;
    const sheet = sheetRef.current;
    if (sheet && sheet.style.translate) {
      const base =
        readTranslateYFromTransform(getComputedStyle(sheet).transform) ?? 0;
      setSheetTranslate(sheet, base + entryOffsetRef.current);
      sheet.style.translate = "";
    }
    entryOffsetRef.current = 0;
  }, []);

  /** Un doigt posé pendant l'entrée reprend la main depuis la position visible. */
  useEffect(() => {
    if (!isPresent) return undefined;
    const layer = sheetRef.current?.parentElement;
    if (!layer) return undefined;
    layer.addEventListener("pointerdown", freezeEntry, true);
    return () => layer.removeEventListener("pointerdown", freezeEntry, true);
  }, [isPresent, freezeEntry]);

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
      // La feuille est posée tout de suite sur son cran final (transform) : le
      // geste de feuille, qui repeint ce cran juste après le montage, ne peut
      // plus la faire clignoter. L'entrée est un décalage `translate` animé
      // du bas de l'écran vers 0 (un seul mouvement continu, sans flash).
      setSheetTranslate(sheet, targetY);
      const offset = closedY - targetY;
      const done = () => {
        entryAnimRef.current = null;
        entryOffsetRef.current = 0;
        sheet.style.translate = "";
        finishSheetMotion();
        parkOpenIfStuckClosed();
      };
      if (reduceMotion || offset <= 0) {
        done();
      } else {
        entryOffsetRef.current = offset;
        sheet.style.translate = `0 ${offset}px`;
        entryAnimRef.current = animate(offset, 0, {
          ...FICHE_SHEET_SPRING,
          onUpdate: (v) => {
            entryOffsetRef.current = v;
            sheet.style.translate = `0 ${v}px`;
          },
          onComplete: done,
        });
      }
    } else {
      freezeEntry();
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
      freezeEntry();
      if (isPresent && !userDismissedRef.current) parkOpenIfStuckClosed();
    };
  }, [
    isPresent,
    openTranslateY,
    finishSheetMotion,
    freezeEntry,
    readSheetTranslateY,
    reduceMotion,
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
    if (!sheet) {
      safeToRemoveRef.current?.();
      return undefined;
    }

    // Sortie : la feuille redescend en spring, et n'est retirée qu'une fois
    // arrivée en bas (AnimatePresence l'attend via safeToRemove). La liste est
    // déjà révélée dessous, donc on la voit apparaître pendant la descente.
    freezeEntry();
    const { closedY } = readSheetMotionOffsets(sheet);
    const currentY = readSheetTranslateY(sheet);
    const fallback = window.setTimeout(() => safeToRemoveRef.current?.(), 900);
    runSheetSpring(currentY, closedY, () => {
      window.clearTimeout(fallback);
      safeToRemoveRef.current?.();
    });

    return () => {
      window.clearTimeout(fallback);
      springAnimRef.current?.stop();
      springAnimRef.current = null;
    };
  }, [freezeEntry, isPresent, readSheetTranslateY, runSheetSpring]);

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
      // AD-100 : le formulaire affiche « Chantier modifié » puis se ferme lui-même ; en cas d'échec il reste ouvert.
      const saved = await updateChantier(liveChantier.id, {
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
      if (!saved) throw new Error("update_failed");
    },
    [liveChantier, updateChantier],
  );

  const color = displayedStatus.color;
  const pct = ficheAvancementPercent(liveChantier);
  const addressLines = formatAddressDisplay(liveChantier);
  const addressForMaps = (
    liveChantier.adresse || liveChantier.address
  ).trim();
  const phoneRaw = digitsFr(liveChantier.phone);
  const phoneDisplay = phoneRaw
    ? formatPhonePairs(phoneRaw) || liveChantier.phone.trim()
    : "";
  const { requestItinerary, itineraryAvailable, itinerarySheet } =
    useItinerarySheet({
      address: addressForMaps,
      lat: liveChantier.lat,
      lng: liveChantier.lng,
    });
  const { requestLink, openDocument, documentOverlays } =
    useChantierDocumentsUi(liveChantier);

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
                key={`head-${displayKey}`}
                className="chantier-fiche__head-text chantier-fiche__swap-layer"
                initial={contentCrossfade ? { opacity: 0 } : false}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={contentCrossfadeTransition}
              >
                <h2 className="chantier-fiche__title">{liveChantier.title}</h2>
                <p className="chantier-fiche__meta">{clientCityLine(liveChantier)}</p>
                <span
                  className="chantier-fiche__status-pill"
                  style={{
                    background: `${displayedStatus.color}1F`,
                    color: displayedStatus.color,
                  }}
                >
                  {displayedStatus.name}
                </span>
                {displayedStatus.late ? (
                  <span
                    className="chantier-fiche__status-pill"
                    style={{
                      marginLeft: 6,
                      background: "rgba(255, 59, 48, 0.12)",
                      color: "#FF3B30",
                    }}
                  >
                    En retard
                  </span>
                ) : null}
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
              key={`body-${displayKey}`}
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
                  <span className="chantier-fiche__address">
                    {addressLines.street}
                    {addressLines.postalCity ? (
                      <>
                        <br />
                        {addressLines.postalCity}
                      </>
                    ) : null}
                  </span>
                </div>
                {phoneDisplay ? (
                  <button
                    type="button"
                    className="chantier-fiche__row chantier-fiche__row--value chantier-fiche__row--tappable"
                    onClick={() => callChantierPhone(liveChantier.phone)}
                  >
                    <span className="chantier-fiche__label">Téléphone</span>
                    <span className="chantier-fiche__value chantier-fiche__value--tint">
                      {phoneDisplay}
                    </span>
                  </button>
                ) : null}
                {phoneDisplay ? (
                  <button
                    type="button"
                    className="chantier-fiche__row chantier-fiche__row--action"
                    onClick={() => openSms(liveChantier.phone)}
                  >
                    <span className="chantier-fiche__action-label">
                      <MessageCircle size={17} strokeWidth={2.2} aria-hidden />
                      Envoyer un SMS
                    </span>
                  </button>
                ) : null}
                <button
                  type="button"
                  className="chantier-fiche__row chantier-fiche__row--action"
                  disabled={!itineraryAvailable}
                  onClick={requestItinerary}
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
              <div
                className="chantier-fiche__group"
                role="button"
                tabIndex={0}
                onClick={openTeamEdit}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    openTeamEdit();
                  }
                }}
              >
                {teamMembers.length === 0 ? (
                  <div className="chantier-fiche__row chantier-fiche__row--static">
                    <span className="chantier-fiche__muted">Aucun membre</span>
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
                checklistCounts.total > 0 ? (
                  <span className="chantier-fiche__section-counter">
                    {checklistCounts.done}/{checklistCounts.total}
                  </span>
                ) : null
              }
            >
              <div className="chantier-fiche__group">
                <ChecklistSection
                  items={liveChantier.checklist}
                  embedInFicheGroup
                  saveFailed={checklistSaveFailed}
                  onSeedDefault={() => void handleSeedChecklist()}
                  onToggle={(id) => void handleChecklistToggle(id)}
                  onAdd={(label) => void handleChecklistAdd(label)}
                  onRequestDelete={setChecklistDeleteId}
                />
              </div>
            </FicheSection>

            {pointageHeuresEnabled ? (
              <FicheSection title="Heures">
                <div className="chantier-fiche__group">
                  <HeuresSection
                    pointages={liveChantier.pointages}
                    embedInFicheGroup
                    pointageName={pointageName}
                    membresRates={chantierReglages.equipe.membres}
                    onAdd={openNewPointage}
                    onEdit={openEditPointage}
                    onRequestDelete={setPointageDeleteId}
                  />
                </div>
              </FicheSection>
            ) : null}

            <FicheSection title="Photos et notes">
              <div className="chantier-fiche__group">
                {photoUploadFailed ? (
                  <div className="chantier-fiche__row chantier-fiche__row--static">
                    <span className="chantier-fiche__muted">
                      {photoUploadFailedMessage || "Envoi impossible, réessaie."}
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
                              decoding="async"
                              loading="lazy"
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
                            decoding="async"
                            loading="lazy"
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
                <JournalSection
                  hideTitle
                  embedInFicheGroup
                  entries={liveChantier.journal}
                  onAdd={(entry) => addJournalEntry(liveChantier.id, entry)}
                  onDelete={(id) => {
                    void deleteJournalEntry(liveChantier.id, id);
                  }}
                />
              </div>
            </FicheSection>

            <FicheSection title="Devis et factures">
              <div className="chantier-fiche__group">
                <DocumentsSection
                  hideTitle
                  embedInFicheGroup
                  documents={liveChantier.documents}
                  onRequestLink={requestLink}
                  onOpenDocument={openDocument}
                />
              </div>
            </FicheSection>

            {rapportNotice ? (
              <p
                role="status"
                className="chantier-fiche__row chantier-fiche__row--static"
                style={{
                  color: rapportNotice.startsWith("Envoi")
                    ? "#FF3B30"
                    : "#34C759",
                }}
              >
                {rapportNotice}
              </p>
            ) : null}

            <section className="chantier-fiche__section chantier-fiche__section--actions">
              {!displayedStatus.finished ? (
                <button
                  type="button"
                  className="ui-primary-button chantier-fiche__done-btn"
                  onClick={handleMarkDone}
                >
                  Marquer terminé
                </button>
              ) : (
              <div className="chantier-fiche__group">
                  <button
                    type="button"
                    className="chantier-fiche__row chantier-fiche__row--action chantier-fiche__row--centered"
                    onClick={() => setRapportOpen(true)}
                  >
                    <span className="chantier-fiche__action-label">
                      {liveChantier.rapportEnvoyeAt
                        ? `Renvoyer le rapport · envoyé le ${fmtDate(new Date(
                            liveChantier.rapportEnvoyeAt,
                          ), "fr-FR", {
                            day: "numeric",
                            month: "short",
                          })}`
                        : "Envoyer le rapport"}
                    </span>
                  </button>
              </div>
              )}
            </section>

            {displayedStatus.finished && termineAt ? (
              <FicheSection title="Garanties">
                <div className="chantier-fiche__group">
                  <GarantiesSection
                    termineAt={termineAt}
                    mapsLayout
                    hideTitle
                  />
                </div>
              </FicheSection>
            ) : null}
            </motion.div>
          </AnimatePresence>
        </div>
        {doneHud ? (
          <div
            className="chantier-fiche__hud"
            style={{ height: doneHud.height }}
          >
            <EnvoiSuccessView
              kind="devis"
              title="Chantier terminé"
              subtitle={liveChantier.title}
            />
          </div>
        ) : null}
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
    <ModalSheet
      open={pointageSheetOpen}
      onClose={() => setPointageSheetOpen(false)}
      title=""
      headerBackground="#F2F2F7"
    >
      {pointageSheetOpen ? (
        <PointageSheet
          key={editingPointage?.id ?? "new"}
          team={teamMembers}
          initial={editingPointage}
          onClose={() => setPointageSheetOpen(false)}
          onSave={async (input) => {
            const result = await savePointage(
              liveChantier.id,
              input,
              editingPointage?.id,
            );
            if (result === "failed") return "failed";
            setPointageSheetOpen(false);
            setEditingPointage(null);
            return "ok";
          }}
        />
      ) : null}
    </ModalSheet>
    <ModalSheet
      open={rapportOpen}
      onClose={() => setRapportOpen(false)}
      title=""
      headerBackground="#F2F2F7"
    >
      {rapportOpen ? (
        <RapportSheet
          chantier={liveChantier}
          members={members}
          statusName={displayedStatus.name}
          onClose={() => setRapportOpen(false)}
          onResult={(message, at) => {
            setRapportNotice(message);
            if (at) noteRapportEnvoye(liveChantier.id, at);
            if (!message.startsWith("Envoi")) setRapportOpen(false);
          }}
        />
      ) : null}
    </ModalSheet>
    {checklistDeleteId ? (
      <ListActionSheet
        ariaLabel="Supprimer l'élément"
        heading="Supprimer cet élément ?"
        actions={[
          {
            label: "Supprimer",
            destructive: true,
            onSelect: () => {
              const id = checklistDeleteId;
              setChecklistDeleteId(null);
              void deleteChecklistItem(liveChantier.id, id);
            },
          },
        ]}
        onCancel={() => setChecklistDeleteId(null)}
      />
    ) : null}
    {checklistDoneOpen ? (
      <ListActionSheet
        ariaLabel="Checklist incomplète"
        message={
          uncheckedChecklist === 1
            ? "1 élément de la checklist n'est pas coché."
            : `${uncheckedChecklist} éléments de la checklist ne sont pas cochés.`
        }
        actions={[
          {
            label: "Terminer quand même",
            emphasized: true,
            onSelect: () => {
              setChecklistDoneOpen(false);
              const result = markChantierDone(liveChantier.id, {
                ignoreChecklist: true,
              });
              if (result === "missing_avant_apres") {
                setMissingPhotosOpen(true);
                return;
              }
              showDoneHud();
            },
          },
        ]}
        onCancel={() => setChecklistDoneOpen(false)}
      />
    ) : null}
    {pointageDeleteId ? (
      <ListActionSheet
        ariaLabel="Supprimer le pointage"
        heading="Supprimer ce pointage ?"
        actions={[
          {
            label: "Supprimer",
            destructive: true,
            onSelect: () => {
              const id = pointageDeleteId;
              setPointageDeleteId(null);
              void deletePointage(liveChantier.id, id);
            },
          },
        ]}
        onCancel={() => setPointageDeleteId(null)}
      />
    ) : null}
    {missingPhotosOpen ? (
      <ListActionSheet
        ariaLabel="Photos manquantes"
        heading="Photos manquantes"
        message="Ajoute au moins une photo avant et une photo après travaux."
        actions={[
          {
            label: "Ajouter une photo",
            emphasized: true,
            onSelect: () => {
              setMissingPhotosOpen(false);
              openPhotoPicker();
            },
          },
        ]}
        onCancel={() => setMissingPhotosOpen(false)}
      />
    ) : null}
    {itinerarySheet}
    {documentOverlays}
    </>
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
      <div className="chantier-fiche__group">
        <div className="chantier-fiche__progress-card">
          <div className="chantier-fiche__progress-row">
            <span className="chantier-fiche__progress-label">Avancement</span>
            <span className="chantier-fiche__progress-pct">{pct} %</span>
          </div>
          <div
            className="chantier-fiche__track"
            role="progressbar"
            aria-label="Avancement"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
          >
            <span
              className="chantier-fiche__fill"
              style={{ width: `${pct}%`, backgroundColor: color }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}