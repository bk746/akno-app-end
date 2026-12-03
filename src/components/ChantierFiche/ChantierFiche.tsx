import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { ModalSheet } from "../ModalSheet/ModalSheet";
import {
  NewChantier,
  type NewChantierDraft,
} from "../NewChantier/NewChantier";
import {
  Camera,
  ChevronRight,
  FileText,
  MapPin,
  Navigation,
  Phone,
  Plus,
  Receipt,
  Share,
  X,
} from "lucide-react";
import {
  CHANTIER_STATUS_COLOR,
  getStatus,
  useChantiers,
  type ChantierEvent,
  type JournalEntry,
  type Chantier,
  type ChantierDocument,
  type ChantierDocumentStatus,
  type ChantierPhoto,
} from "../../store/chantiers";
import {
  memberFullName,
  memberInitials,
  useTeam,
  type TeamMember,
} from "../../store/team";

function progressBarColor(status: ReturnType<typeof getStatus>): string {
  if (status === "En retard") return "#FF3B30";
  if (status === "Terminé") return "#34C759";
  return "#007AFF";
}

function formatRange(start: string, end: string) {
  const fmt = (iso: string) =>
    new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  return `${fmt(start)} → ${fmt(end)}`;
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

function DeleteActionSheet({
  title,
  onConfirm,
  onCancel,
}: {
  title: string;
  onConfirm: () => void;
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
    display: "block",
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
        aria-label="Supprimer le chantier"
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
          <p
            style={{
              margin: 0,
              padding: "14px 16px",
              textAlign: "center",
              fontSize: 13,
              lineHeight: 1.3,
              color: "#8E8E93",
              borderBottom: "0.5px solid rgba(60, 60, 67, 0.2)",
            }}
          >
            Supprimer « {title} » ? Cette action est irréversible.
          </p>
          <button
            type="button"
            onClick={onConfirm}
            style={{ ...actionBtn, color: "#FF3B30" }}
          >
            Supprimer
          </button>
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

function openMaps(address: string) {
  const q = encodeURIComponent(address.trim());
  if (!q) return;
  window.open(`https://maps.apple.com/?q=${q}`, "_blank", "noopener,noreferrer");
}

function callPhone(phone: string) {
  const tel = phone.replace(/\s/g, "");
  if (!tel) return;
  window.location.href = `tel:${tel}`;
}

function shareChantier(c: Chantier) {
  const text = [c.title, c.client, c.address].filter(Boolean).join("\n");
  if (navigator.share) {
    navigator.share({ title: c.title, text }).catch(() => {});
    return;
  }
  navigator.clipboard?.writeText(text).catch(() => {});
}

const STATUS_BG = {
  "En cours": "rgba(255, 149, 0, 0.12)",
  "À venir": "rgba(0, 122, 255, 0.12)",
  Terminé: "rgba(52, 199, 89, 0.12)",
  "En retard": "rgba(255, 59, 48, 0.12)",
} as Record<Chantier["status"], string>;

const roundBtn: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  width: 32,
  height: 32,
  padding: 0,
  border: "none",
  borderRadius: "50%",
  background: "#FFFFFF",
  color: "#007AFF",
  cursor: "pointer",
  WebkitTapHighlightColor: "transparent",
};

const pillBtn: CSSProperties = {
  height: 34,
  margin: 0,
  padding: "0 14px",
  border: "none",
  borderRadius: 17,
  background: "#FFFFFF",
  color: "#007AFF",
  fontFamily: "inherit",
  fontSize: 15,
  fontWeight: 600,
  cursor: "pointer",
  WebkitTapHighlightColor: "transparent",
};

const groupStyle: CSSProperties = {
  margin: "0 16px 20px",
  borderRadius: 12,
  background: "#FFFFFF",
  overflow: "hidden",
};

const groupLabel: CSSProperties = {
  margin: "0 32px 6px",
  fontSize: 13,
  color: "#6E6E73",
  textTransform: "uppercase",
  letterSpacing: 0.2,
};

const CHANTIER_FICHE_SHEET_SCROLL_CSS = `
.sheet-content.chantier-fiche-sheet-scroll-host:not(.sheet-content--locked) {
  overflow-y: auto;
  overscroll-behavior: contain;
  overscroll-behavior-y: contain;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-y;
}

.sheet-content.chantier-fiche-sheet-scroll-host.sheet-content--locked {
  overflow: hidden;
  touch-action: none;
}

.sheet-content.chantier-fiche-sheet-scroll-host.sheet-content--locked .chantier-fiche-sheet-body {
  overflow: hidden;
  touch-action: none;
}

.chantier-fiche-sheet-body--embedded {
  min-height: calc(100% + 1px);
  margin-top: calc(-1 * var(--sheet-header-height, 94px));
  padding-top: var(--sheet-header-height, 94px);
  background: #f2f2f7;
  box-sizing: border-box;
}

.chantier-fiche-sheet-body--embedded .chantier-fiche-embedded-header {
  position: sticky;
  top: 0;
  z-index: 2;
  background: #f2f2f7;
  padding: 0 16px 12px;
  box-sizing: border-box;
  box-shadow: none;
  border: none;
}

.chantier-fiche-sheet-body--embedded .chantier-fiche-embedded-scroll {
  padding: 8px 0 calc(96px + env(safe-area-inset-bottom, 0px));
}
`;

export type ChantierFicheProps = {
  chantier: Chantier;
  onOpenEmployee: (memberId: string) => void;
  onClose: () => void;
  /** Contenu dans la feuille liste (pas de classe scroll sur .sheet-content). */
  embeddedInSheet?: boolean;
};

export function ChantierFiche({
  chantier: chantierProp,
  onOpenEmployee,
  onClose,
  embeddedInSheet = false,
}: ChantierFicheProps) {
  const { members } = useTeam();
  const {
    chantiers,
    addPhotos,
    extendChantier,
    markChantierDone,
    updateChantier,
    deleteChantier,
    addJournalEntry,
    deleteJournalEntry,
  } = useChantiers();
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const c = chantiers.find((x) => x.id === chantierProp.id) ?? chantierProp;
  const photos = c.photos;
  const [pickerOpen, setPickerOpen] = useState(false);
  const [customEnd, setCustomEnd] = useState("");

  const photoInputRef = useRef<HTMLInputElement>(null);
  const ficheRootRef = useRef<HTMLDivElement>(null);
  const photosSectionRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const root = ficheRootRef.current;
    if (!root) return undefined;
    const scrollHost = root.closest<HTMLElement>(".sheet-content");
    if (!scrollHost) return undefined;
    const hostClass = embeddedInSheet
      ? "chantier-sheet-scroll-host"
      : "chantier-fiche-sheet-scroll-host";
    scrollHost.classList.add(hostClass);
    return () => scrollHost.classList.remove(hostClass);
  }, [embeddedInSheet]);
  const [storageFull, setStorageFull] = useState(false);
  const storageTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const openPhotoPicker = useCallback(() => {
    photoInputRef.current?.click();
  }, []);

  const showStorageFull = useCallback(() => {
    setStorageFull(true);
    if (storageTimerRef.current) clearTimeout(storageTimerRef.current);
    storageTimerRef.current = setTimeout(() => setStorageFull(false), 3200);
  }, []);

  useEffect(
    () => () => {
      if (storageTimerRef.current) clearTimeout(storageTimerRef.current);
    },
    [],
  );

  const handlePhotoFiles = useCallback(
    async (files: FileList | null) => {
      const list = Array.from(files ?? []).filter((f) =>
        f.type.startsWith("image/"),
      );
      if (photoInputRef.current) photoInputRef.current.value = "";
      if (list.length === 0) return;
      const urls = await Promise.all(list.map(photoToDataUrl));
      const result = addPhotos(c.id, urls);
      if (result === "storage_full") {
        showStorageFull();
        return;
      }
      requestAnimationFrame(() => {
        photosSectionRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      });
    },
    [addPhotos, c.id, showStorageFull],
  );

  const handleEditSave = useCallback(
    async (draft: NewChantierDraft) => {
      let coords = { lat: c.lat, lng: c.lng };
      if (draft.adresse !== (c.adresse || c.address)) {
        const found = await geocodeAddress(draft.adresse);
        if (found) coords = found;
      }
      updateChantier(c.id, { ...draft, ...coords });
      setEditOpen(false);
    },
    [c.adresse, c.address, c.id, c.lat, c.lng, updateChantier],
  );

  const handleDelete = useCallback(() => {
    setDeleteOpen(false);
    onClose();
    deleteChantier(c.id);
  }, [c.id, deleteChantier, onClose]);

  const color = CHANTIER_STATUS_COLOR[c.status];
  const barColor = progressBarColor(getStatus(c));
  const addr = c.address.trim();
  const notes = c.notes.trim();
  const rawPhone = c.phone.replace(/\s/g, "");
  const pct = Math.min(100, Math.max(0, c.progress));
  const team = c.employeeIds
    .map((id) => members.find((m) => m.id === id))
    .filter((m): m is TeamMember => !!m);

  const [barPct, setBarPct] = useState(0);
  useEffect(() => {
    const id = requestAnimationFrame(() => setBarPct(pct));
    return () => cancelAnimationFrame(id);
  }, [pct]);

  const noop = () => {};

  const actions: {
    I: typeof Navigation;
    l: string;
    on?: () => void;
    primary?: boolean;
  }[] = [
    {
      I: Navigation,
      l: "Itinéraire",
      on: addr ? () => openMaps(addr) : undefined,
      primary: true,
    },
    {
      I: Phone,
      l: "Appeler",
      on: rawPhone ? () => callPhone(c.phone) : undefined,
    },
    { I: Receipt, l: "Devis", on: noop },
    { I: Camera, l: "Photos", on: openPhotoPicker },
  ];

  return (
  <>
    <style>{CHANTIER_FICHE_SHEET_SCROLL_CSS}</style>
    <div
      ref={ficheRootRef}
      className={
        embeddedInSheet
          ? "chantier-fiche-sheet-body chantier-fiche-sheet-body--embedded"
          : "chantier-fiche-sheet-body"
      }
      style={{
        background: "#F2F2F7",
        minHeight: embeddedInSheet ? undefined : "100%",
      }}
    >
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => void handlePhotoFiles(e.target.files)}
      />
      <div
        className={
          embeddedInSheet ? "chantier-fiche-embedded-header" : undefined
        }
        style={embeddedInSheet ? undefined : { padding: "0 16px 16px" }}
      >
        <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
          <h2
            style={{
              flex: 1,
              minWidth: 0,
              margin: 0,
              fontSize: 22,
              fontWeight: 700,
              lineHeight: 1.2,
              color: "#000",
            }}
          >
            {c.title}
          </h2>
          <button
            type="button"
            style={{
              ...roundBtn,
              width: "auto",
              padding: "0 12px",
              borderRadius: 16,
              fontFamily: "inherit",
              fontSize: 15,
              fontWeight: 600,
            }}
            onClick={() => setEditOpen(true)}
          >
            Modifier
          </button>
          <button
            type="button"
            style={roundBtn}
            aria-label="Partager"
            onClick={() => shareChantier(c)}
          >
            <Share size={16} strokeWidth={2.2} aria-hidden />
          </button>
          <button
            type="button"
            style={roundBtn}
            aria-label="Fermer"
            onClick={onClose}
          >
            <X size={17} strokeWidth={2.5} aria-hidden />
          </button>
        </div>

        {addr ? (
          <p
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              margin: "6px 0 0",
              fontSize: 15,
              lineHeight: 1.3,
              color: "#6E6E73",
            }}
          >
            <MapPin size={14} strokeWidth={2.2} aria-hidden style={{ flex: "none" }} />
            {addr}
          </p>
        ) : null}

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            marginTop: 14,
          }}
        >
          <span
            style={{
              flex: "none",
              padding: "4px 8px",
              borderRadius: 6,
              fontSize: 12,
              fontWeight: 600,
              color,
              background: STATUS_BG[c.status],
            }}
          >
            {c.status}
          </span>
          <div
            aria-hidden
            style={{
              flex: 1,
              height: 6,
              borderRadius: 3,
              background: "rgba(120, 120, 128, 0.16)",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                height: "100%",
                width: `${barPct}%`,
                borderRadius: 3,
                background: barColor,
                transition: "width 0.55s cubic-bezier(0.22, 1, 0.36, 1)",
              }}
            />
          </div>
          <span
            style={{
              flex: "none",
              fontSize: 15,
              fontWeight: 600,
              fontVariantNumeric: "tabular-nums",
              color: "#000",
            }}
          >
            {c.progress} %
          </span>
        </div>

        {c.status !== "Terminé" ? (
          <div style={{ marginTop: 12 }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                style={pillBtn}
                aria-expanded={pickerOpen}
                onClick={() => setPickerOpen((v) => !v)}
              >
                Ajouter des jours
              </button>
              <button
                type="button"
                style={pillBtn}
                onClick={() => {
                  markChantierDone(c.id);
                  setPickerOpen(false);
                }}
              >
                Marquer terminé
              </button>
            </div>
            {pickerOpen ? (
              <div
                style={{
                  marginTop: 10,
                  padding: 12,
                  borderRadius: 12,
                  background: "#FFFFFF",
                }}
              >
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {[1, 2, 5, 10].map((n) => (
                    <button
                      key={n}
                      type="button"
                      style={{ ...pillBtn, background: "#F2F2F7" }}
                      onClick={() => {
                        extendChantier(c.id, { days: n });
                        setPickerOpen(false);
                      }}
                    >
                      +{n} j
                    </button>
                  ))}
                </div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    marginTop: 10,
                  }}
                >
                  <input
                    type="date"
                    value={customEnd}
                    min={c.startDate}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      height: 34,
                      border: "none",
                      borderRadius: 8,
                      background: "#F2F2F7",
                      padding: "0 8px",
                      fontFamily: "inherit",
                      fontSize: 16,
                      color: "#007AFF",
                    }}
                  />
                  <button
                    type="button"
                    disabled={!customEnd}
                    style={{ ...pillBtn, opacity: customEnd ? 1 : 0.4 }}
                    onClick={() => {
                      extendChantier(c.id, { endDate: customEnd });
                      setCustomEnd("");
                      setPickerOpen(false);
                    }}
                  >
                    Valider
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(4, 1fr)",
            gap: 8,
            width: "calc(100% + 32px)",
            marginTop: 16,
            marginInline: -16,
            paddingInline: 16,
            boxSizing: "border-box",
          }}
        >
          {actions.map(({ I, l, on, primary }) => (
            <ActionButton
              key={l}
              icon={<I size={20} strokeWidth={2.2} aria-hidden />}
              label={l}
              primary={primary}
              onClick={on}
            />
          ))}
        </div>
      </div>

      <div
        className={
          embeddedInSheet ? "chantier-fiche-embedded-scroll" : undefined
        }
        style={embeddedInSheet ? undefined : { padding: "20px 0 4px" }}
      >
        <p style={groupLabel}>Détails</p>
        <div style={groupStyle}>
          <Row label="Client" value={c.client} />
          {addr ? (
            <Row label="Adresse" value={addr} onClick={() => openMaps(addr)} />
          ) : null}
          <Row label="Dates" value={formatRange(c.startDate, c.endDate)} />
          {rawPhone ? (
            <Row
              label="Téléphone"
              value={c.phone}
              onClick={() => callPhone(c.phone)}
            />
          ) : null}
        </div>

        <p style={groupLabel}>Équipe</p>
        <div style={groupStyle}>
          {team.length === 0 ? (
            <Row value="Aucun salarié attribué." muted />
          ) : (
            team.map((m) => (
              <Row
                key={m.id}
                value={memberFullName(m)}
                label={m.role}
                onClick={() => onOpenEmployee(m.id)}
                leading={
                  <span
                    aria-hidden
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      width: 28,
                      height: 28,
                      borderRadius: "50%",
                      background: m.color,
                      color: "#FFFFFF",
                      fontSize: 11,
                      fontWeight: 600,
                      flex: "none",
                    }}
                  >
                    {memberInitials(m)}
                  </span>
                }
              />
            ))
          )}
        </div>

        <p style={groupLabel}>Notes</p>
        <div style={groupStyle}>
          <Row value={notes || "Aucune note."} muted={!notes} multiline />
        </div>

        <p style={groupLabel}>Historique</p>
        <div style={groupStyle}>
          {c.history.length === 0 ? (
            <Row value="Aucun historique pour l'instant." muted />
          ) : (
            [...c.history]
              .reverse()
              .map((e: ChantierEvent) => (
                <Row
                  key={e.id}
                  value={e.text}
                  label={new Date(e.date).toLocaleDateString("fr-FR", {
                    day: "numeric",
                    month: "short",
                  })}
                />
              ))
          )}
        </div>

      <div
        style={
          embeddedInSheet
            ? { padding: "24px 16px 0" }
            : {
                padding: "24px 16px calc(140px + env(safe-area-inset-bottom, 0px))",
              }
        }
      >
        <JournalSection
          entries={c.journal}
          onAdd={(entry) => addJournalEntry(c.id, entry)}
          onDelete={(id) => deleteJournalEntry(c.id, id)}
        />
        <PhotosSection
          sectionRef={photosSectionRef}
          photos={photos}
          onAddClick={openPhotoPicker}
          storageFull={storageFull}
        />
        <DocumentsSection documents={c.documents} />
        <p
          style={{
            margin: "12px 0 0",
            fontSize: 15,
            lineHeight: 1.35,
            color: "#8E8E93",
          }}
        >
          Les photos du chantier se joignent au devis et aux factures.
        </p>
        <button
          type="button"
          onClick={() => setDeleteOpen(true)}
          style={{
            display: "block",
            margin: "32px auto 0",
            padding: "8px 12px",
            border: "none",
            background: "transparent",
            color: "#FF3B30",
            fontFamily: "inherit",
            fontSize: 17,
            cursor: "pointer",
            WebkitTapHighlightColor: "transparent",
          }}
        >
          Supprimer le chantier
        </button>
      </div>
      </div>
      <ModalSheet
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title=""
        headerBackground="#F2F2F7"
      >
        {editOpen ? (
          <NewChantier
            onClose={() => setEditOpen(false)}
            onSave={handleEditSave}
            initial={c}
            heading="Modifier le chantier"
            submitLabel="Enregistrer"
            savingLabel="Enregistrement…"
          />
        ) : null}
      </ModalSheet>
      {deleteOpen ? (
        <DeleteActionSheet
          title={c.title}
          onConfirm={handleDelete}
          onCancel={() => setDeleteOpen(false)}
        />
      ) : null}
    </div>
  </>
  );
}

const sectionTitle: CSSProperties = {
  margin: 0,
  fontSize: 22,
  fontWeight: 700,
  lineHeight: 1.2,
  color: "#000",
};

const PHOTO_MAX_EDGE_PX = 1600;
const PHOTO_JPEG_QUALITY = 0.8;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/** Réduit la photo pour tenir dans le localStorage du store chantiers. */
async function photoToDataUrl(file: File): Promise<string> {
  const original = await readFileAsDataUrl(file);
  try {
    const img = new Image();
    img.src = original;
    await img.decode();
    const scale = Math.min(
      1,
      PHOTO_MAX_EDGE_PX / Math.max(img.naturalWidth, img.naturalHeight),
    );
    const w = Math.round(img.naturalWidth * scale);
    const h = Math.round(img.naturalHeight * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return original;
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL("image/jpeg", PHOTO_JPEG_QUALITY);
  } catch {
    return original;
  }
}

function formatJournalDate(iso: string) {
  const d = new Date(iso);
  const day = d.toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
  const time = d.toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${day}, ${time}`;
}

const SWIPE_DELETE_PX = 90;

function JournalRow({
  entry,
  last,
  onDelete,
}: {
  entry: JournalEntry;
  last: boolean;
  onDelete: () => void;
}) {
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [gone, setGone] = useState(false);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const lockedRef = useRef(false);

  const end = () => {
    startRef.current = null;
    lockedRef.current = false;
    setDragging(false);
    if (dx <= -SWIPE_DELETE_PX) {
      setGone(true);
      setDx(-400);
      window.setTimeout(onDelete, 180);
    } else {
      setDx(0);
    }
  };

  return (
    <div
      style={{
        position: "relative",
        overflow: "hidden",
        background: "#FF3B30",
        maxHeight: gone ? 0 : 600,
        opacity: gone ? 0 : 1,
        transition: gone ? "max-height 0.2s ease 0.1s, opacity 0.2s" : undefined,
      }}
    >
      <span
        aria-hidden
        style={{
          position: "absolute",
          top: 0,
          right: 20,
          bottom: 0,
          display: "flex",
          alignItems: "center",
          color: "#FFFFFF",
          fontSize: 17,
          fontWeight: 600,
        }}
      >
        Supprimer
      </span>
      <div
        onPointerDown={(e) => {
          startRef.current = { x: e.clientX, y: e.clientY };
          lockedRef.current = false;
        }}
        onPointerMove={(e) => {
          const st = startRef.current;
          if (!st) return;
          const mx = e.clientX - st.x;
          const my = e.clientY - st.y;
          if (!lockedRef.current) {
            if (Math.abs(mx) > 8 && Math.abs(mx) > Math.abs(my)) {
              lockedRef.current = true;
              setDragging(true);
              e.currentTarget.setPointerCapture(e.pointerId);
            } else if (Math.abs(my) > 8) {
              startRef.current = null;
              return;
            } else {
              return;
            }
          }
          setDx(Math.min(0, mx));
        }}
        onPointerUp={end}
        onPointerCancel={end}
        style={{
          display: "flex",
          alignItems: "flex-start",
          gap: 12,
          padding: "12px 16px",
          background: "#FFFFFF",
          borderBottom: last ? "none" : "0.5px solid rgba(60, 60, 67, 0.2)",
          transform: `translateX(${dx}px)`,
          transition: dragging
            ? "none"
            : "transform 0.25s cubic-bezier(0.22, 1, 0.36, 1)",
          touchAction: "pan-y",
          userSelect: "none",
          WebkitUserSelect: "none",
        }}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ margin: 0, fontSize: 13, lineHeight: 1.3, color: "#8E8E93" }}>
            {formatJournalDate(entry.date)}
          </p>
          {entry.text ? (
            <p
              style={{
                margin: "2px 0 0",
                fontSize: 17,
                lineHeight: 1.3,
                color: "#000",
                whiteSpace: "pre-wrap",
                overflowWrap: "anywhere",
              }}
            >
              {entry.text}
            </p>
          ) : null}
        </div>
        {entry.photo ? (
          <img
            src={entry.photo}
            alt=""
            draggable={false}
            style={{
              flex: "none",
              width: 56,
              height: 56,
              borderRadius: 8,
              objectFit: "cover",
            }}
          />
        ) : null}
      </div>
    </div>
  );
}

function JournalSection({
  entries,
  onAdd,
  onDelete,
}: {
  entries: JournalEntry[];
  onAdd: (entry: { text: string; photo?: string }) => "ok" | "storage_full";
  onDelete: (id: string) => void;
}) {
  const [composing, setComposing] = useState(false);
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);

  const sorted = useMemo(
    () => [...entries].sort((a, b) => b.date.localeCompare(a.date)),
    [entries],
  );

  const close = () => {
    setComposing(false);
    setText("");
    setPhoto(null);
    setFull(false);
  };

  const canSave = text.trim().length > 0 || photo !== null;

  const save = () => {
    if (!canSave) return;
    const result = onAdd({
      text: text.trim(),
      ...(photo ? { photo } : {}),
    });
    if (result === "storage_full") {
      setFull(true);
      return;
    }
    close();
  };

  const smallPill: CSSProperties = {
    display: "flex",
    alignItems: "center",
    gap: 4,
    height: 34,
    margin: 0,
    padding: "0 14px",
    border: "none",
    borderRadius: 17,
    background: "#FFFFFF",
    color: "#007AFF",
    fontFamily: "inherit",
    fontSize: 17,
    cursor: "pointer",
    WebkitTapHighlightColor: "transparent",
  };

  return (
    <section style={{ marginBottom: 28 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          marginBottom: 12,
        }}
      >
        <h3 style={sectionTitle}>Journal</h3>
        {!composing ? (
          <button
            type="button"
            style={smallPill}
            onClick={() => {
              setComposing(true);
              requestAnimationFrame(() => areaRef.current?.focus());
            }}
          >
            <Plus size={18} strokeWidth={2.4} aria-hidden />
            Note
          </button>
        ) : null}
      </div>

      {composing ? (
        <div
          style={{
            marginBottom: 12,
            padding: 12,
            borderRadius: 12,
            background: "#FFFFFF",
          }}
        >
          <textarea
            ref={areaRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Écrire une note…"
            rows={3}
            style={{
              display: "block",
              width: "100%",
              boxSizing: "border-box",
              border: "none",
              outline: "none",
              resize: "none",
              background: "transparent",
              fontFamily: "inherit",
              fontSize: 17,
              lineHeight: 1.3,
              color: "#000",
            }}
          />
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f && f.type.startsWith("image/")) {
                setPhoto(await photoToDataUrl(f));
              }
            }}
          />
          {photo ? (
            <div style={{ position: "relative", width: 72, marginTop: 8 }}>
              <img
                src={photo}
                alt=""
                style={{
                  display: "block",
                  width: 72,
                  height: 72,
                  borderRadius: 8,
                  objectFit: "cover",
                }}
              />
              <button
                type="button"
                aria-label="Retirer la photo"
                onClick={() => setPhoto(null)}
                style={{
                  position: "absolute",
                  top: -6,
                  right: -6,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: 22,
                  height: 22,
                  padding: 0,
                  border: "none",
                  borderRadius: "50%",
                  background: "rgba(60, 60, 67, 0.8)",
                  color: "#FFFFFF",
                }}
              >
                <X size={13} strokeWidth={2.6} aria-hidden />
              </button>
            </div>
          ) : null}
          {full ? (
            <p role="alert" style={{ margin: "8px 0 0", fontSize: 15, color: "#FF3B30" }}>
              Stockage plein
            </p>
          ) : null}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              marginTop: 10,
            }}
          >
            <button
              type="button"
              style={{ ...smallPill, background: "#F2F2F7" }}
              onClick={() => fileRef.current?.click()}
            >
              <Camera size={18} strokeWidth={2.2} aria-hidden />
              Photo
            </button>
            <span style={{ flex: 1 }} />
            <button
              type="button"
              style={{ ...smallPill, background: "#F2F2F7" }}
              onClick={close}
            >
              Annuler
            </button>
            <button
              type="button"
              disabled={!canSave}
              style={{
                ...smallPill,
                background: "#007AFF",
                color: "#FFFFFF",
                fontWeight: 600,
                opacity: canSave ? 1 : 0.4,
              }}
              onClick={save}
            >
              Ajouter
            </button>
          </div>
        </div>
      ) : null}

      {sorted.length === 0 ? (
        !composing ? (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              height: 64,
              borderRadius: 12,
              background: "#FFFFFF",
              color: "#8E8E93",
              fontSize: 17,
            }}
          >
            Aucune note pour l'instant
          </div>
        ) : null
      ) : (
        <div style={{ borderRadius: 12, overflow: "hidden", background: "#FFFFFF" }}>
          {sorted.map((e, i) => (
            <JournalRow
              key={e.id}
              entry={e}
              last={i === sorted.length - 1}
              onDelete={() => onDelete(e.id)}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function PhotosSection({
  sectionRef,
  photos,
  onAddClick,
  storageFull,
}: {
  sectionRef: RefObject<HTMLElement | null>;
  photos: ChantierPhoto[];
  onAddClick: () => void;
  storageFull: boolean;
}) {
  return (
    <section ref={sectionRef}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          marginBottom: 12,
        }}
      >
        <h3 style={sectionTitle}>Photos</h3>
        <button
          type="button"
          onClick={onAddClick}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 4,
            height: 34,
            padding: "0 14px",
            border: "none",
            borderRadius: 17,
            background: "#FFFFFF",
            color: "#007AFF",
            fontFamily: "inherit",
            fontSize: 17,
            cursor: "pointer",
            WebkitTapHighlightColor: "transparent",
          }}
        >
          <Plus size={18} strokeWidth={2.4} aria-hidden />
          Ajouter
        </button>
      </div>

      {storageFull ? (
        <p
          role="alert"
          style={{
            margin: "0 0 10px",
            fontSize: 15,
            lineHeight: 1.3,
            color: "#FF3B30",
            textAlign: "center",
          }}
        >
          Stockage plein
        </p>
      ) : null}

      {photos.length === 0 ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            height: 100,
            borderRadius: 12,
            background: "#FFFFFF",
            color: "#8E8E93",
            fontSize: 17,
          }}
        >
          <Camera size={20} strokeWidth={2} aria-hidden />
          Aucune photo pour l'instant
        </div>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(3, 1fr)",
            gap: 8,
          }}
        >
          {photos.map((photo, i) => (
            <img
              key={photo.id}
              src={photo.dataUrl}
              alt={`Photo ${i + 1}`}
              style={{
                display: "block",
                width: "100%",
                aspectRatio: "1 / 1",
                objectFit: "cover",
                borderRadius: 12,
                background: "#F2F2F7",
              }}
            />
          ))}
        </div>
      )}
    </section>
  );
}

const DOC_STATUS_COLOR: Record<ChantierDocumentStatus, string> = {
  Signé: "#34C759",
  Payée: "#34C759",
  "En attente": "#FF9500",
};

const DOC_ICON_PX = 44;
const DOC_ROW_INSET_PX = 16;
const DOC_ICON_GAP_PX = 12;

function formatAmount(amount: number) {
  return amount.toLocaleString("fr-FR", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

function formatDocDate(iso: string) {
  return new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function DocumentsSection({ documents }: { documents: ChantierDocument[] }) {
  return (
    <section style={{ marginTop: 28 }}>
      <h3 style={{ ...sectionTitle, marginBottom: 12 }}>Documents liés</h3>
      <div
        style={{
          background: "#FFFFFF",
          borderRadius: 12,
          overflow: "hidden",
        }}
      >
        {documents.length === 0 ? (
          <p
            style={{
              margin: 0,
              padding: "14px 16px",
              fontSize: 17,
              color: "#8E8E93",
            }}
          >
            Aucun document lié.
          </p>
        ) : (
          documents.map((d, i) => (
            <div
              key={d.id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: DOC_ICON_GAP_PX,
                paddingLeft: DOC_ROW_INSET_PX,
              }}
            >
              <span
                aria-hidden
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flex: "none",
                  width: DOC_ICON_PX,
                  height: DOC_ICON_PX,
                  borderRadius: 12,
                  background: "#F2F2F7",
                  color: "#007AFF",
                }}
              >
                <FileText size={22} strokeWidth={2} />
              </span>
              <div
                style={{
                  flex: 1,
                  minWidth: 0,
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: `12px ${DOC_ROW_INSET_PX}px 12px 0`,
                  borderBottom:
                    i === documents.length - 1
                      ? "none"
                      : "0.5px solid #E5E5EA",
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p
                    style={{
                      margin: 0,
                      fontSize: 17,
                      lineHeight: 1.25,
                      color: "#000",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {d.title}
                  </p>
                  <p
                    style={{
                      margin: "2px 0 0",
                      fontSize: 15,
                      lineHeight: 1.3,
                      color: "#8E8E93",
                    }}
                  >
                    <span style={{ fontWeight: 700, color: "#000" }}>
                      {formatAmount(d.amount)}
                    </span>
                    {" · "}
                    {formatDocDate(d.date)}
                  </p>
                </div>
                <span
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    flex: "none",
                    fontSize: 15,
                    color: "#3C3C43",
                  }}
                >
                  <span
                    aria-hidden
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: "50%",
                      background: DOC_STATUS_COLOR[d.status],
                    }}
                  />
                  {d.status}
                </span>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}

function ActionButton({
  icon,
  label,
  primary,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  primary?: boolean;
  onClick?: () => void;
}) {
  const [pressed, setPressed] = useState(false);
  const release = () => setPressed(false);
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      onPointerDown={() => onClick && setPressed(true)}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 4,
        minWidth: 0,
        height: 56,
        margin: 0,
        padding: "0 4px",
        border: "none",
        borderRadius: 12,
        background: primary ? "#007AFF" : "#FFFFFF",
        color: primary ? "#FFFFFF" : "#007AFF",
        fontFamily: "inherit",
        fontSize: 12,
        fontWeight: 600,
        lineHeight: 1.1,
        opacity: !onClick ? 0.4 : pressed ? 0.7 : 1,
        transition: "opacity 0.12s ease",
        cursor: onClick ? "pointer" : "default",
        WebkitTapHighlightColor: "transparent",
        boxSizing: "border-box",
      }}
    >
      <span
        aria-hidden
        style={{ display: "flex", flex: "none", lineHeight: 0 }}
      >
        {icon}
      </span>
      <span
        style={{
          maxWidth: "100%",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {label}
      </span>
    </button>
  );
}

function Row({
  label,
  value,
  onClick,
  muted,
  multiline,
  leading,
}: {
  label?: string;
  value: string;
  onClick?: () => void;
  muted?: boolean;
  multiline?: boolean;
  leading?: ReactNode;
}) {
  const content = (
    <>
      {leading}
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        {label ? (
          <span style={{ fontSize: 13, color: "#6E6E73" }}>{label}</span>
        ) : null}
        <span
          style={{
            fontSize: 17,
            lineHeight: 1.3,
            color: muted ? "#8E8E93" : onClick ? "#007AFF" : "#000",
            whiteSpace: multiline ? "pre-wrap" : undefined,
          }}
        >
          {value}
        </span>
      </span>
      {onClick ? (
        <ChevronRight size={18} strokeWidth={2} color="#C7C7CC" aria-hidden />
      ) : null}
    </>
  );
  const style: CSSProperties = {
    display: "flex",
    alignItems: "center",
    gap: 12,
    width: "100%",
    minHeight: 44,
    margin: 0,
    padding: "10px 16px",
    border: "none",
    borderBottom: "0.5px solid rgba(60, 60, 67, 0.16)",
    background: "transparent",
    textAlign: "left",
    boxSizing: "border-box",
    fontFamily: "inherit",
  };
  return onClick ? (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      style={{ ...style, cursor: "pointer", WebkitTapHighlightColor: "transparent" }}
    >
      {content}
    </button>
  ) : (
    <div style={style}>{content}</div>
  );
}

type ChantierFicheState = {
  open: (id: string) => void;
  close: () => void;
  chantier: Chantier | null;
  openEmployee: (memberId: string) => void;
  closeEmployee: () => void;
  employeeId: string | null;
};

const ChantierFicheContext = createContext<ChantierFicheState>({
  open: () => {},
  close: () => {},
  chantier: null,
  openEmployee: () => {},
  closeEmployee: () => {},
  employeeId: null,
});

export function useOpenChantierFiche() {
  return useContext(ChantierFicheContext).open;
}

export function useChantierFiche() {
  return useContext(ChantierFicheContext);
}

export function ChantierFicheProvider({ children }: { children: ReactNode }) {
  const { chantiers } = useChantiers();
  const { members } = useTeam();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [employeeId, setEmployeeId] = useState<string | null>(null);

  const chantier = useMemo(
    () =>
      selectedId ? chantiers.find((c) => c.id === selectedId) ?? null : null,
    [chantiers, selectedId],
  );

  const open = useCallback(
    (id: string) => {
      if (chantiers.some((c) => c.id === id)) setSelectedId(id);
    },
    [chantiers],
  );

  const close = useCallback(() => setSelectedId(null), []);

  const openEmployee = useCallback(
    (id: string) => {
      if (members.some((m) => m.id === id)) setEmployeeId(id);
    },
    [members],
  );

  const closeEmployee = useCallback(() => setEmployeeId(null), []);

  const value = useMemo(
    () => ({
      open,
      close,
      chantier,
      openEmployee,
      closeEmployee,
      employeeId,
    }),
    [open, close, chantier, openEmployee, closeEmployee, employeeId],
  );

  return (
    <ChantierFicheContext.Provider value={value}>
      {children}
    </ChantierFicheContext.Provider>
  );
}
