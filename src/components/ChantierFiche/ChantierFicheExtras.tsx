/**
 * Fiche chantier : itinéraire (choix Plans / Waze / Google Maps), devis et
 * factures liés (sélecteur + ouverture), message d'échec d'enregistrement.
 * Feuilles au style « action sheet » iOS déjà utilisé par la fiche.
 */
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { PushPage } from "../StablePushPage";
import {
  listLinkableChantierDocuments,
  useChantiers,
  type Chantier,
  type ChantierDocument,
  type LinkableChantierDocument,
} from "../../store/chantiers";
import {
  hasItineraryTarget,
  openItinerary,
  type ItineraryTarget,
} from "./chantierLinks";
import { fmtNumber } from "../../lib/intlCache";

const DevisFicheLazy = lazy(() =>
  import("../Facturation/DevisFiche").then((m) => ({ default: m.DevisFiche })),
);
const FactureFicheLazy = lazy(() =>
  import("../Facturation/FactureFiche").then((m) => ({
    default: m.FactureFiche,
  })),
);

const SHEET_Z = 30000;
const SEPARATOR = "0.5px solid rgba(60, 60, 67, 0.2)";
const noop = () => {};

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
  minHeight: 57,
  margin: 0,
  padding: 0,
  border: "none",
  background: "transparent",
  fontFamily: "inherit",
  fontSize: 20,
  color: "#007AFF",
  cursor: "pointer",
  WebkitTapHighlightColor: "transparent",
};

function SheetFrame({
  ariaLabel,
  heading,
  onCancel,
  children,
}: {
  ariaLabel: string;
  heading?: string;
  onCancel: () => void;
  children: ReactNode;
}) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(id);
  }, []);
  return createPortal(
    <div
      role="presentation"
      onClick={onCancel}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: SHEET_Z,
        display: "flex",
        flexDirection: "column",
        justifyContent: "flex-end",
        padding: "0 8px calc(8px + env(safe-area-inset-bottom, 0px))",
        background: shown ? "rgba(0, 0, 0, 0.3)" : "rgba(0, 0, 0, 0)",
        transition: "background 0.25s ease",
      }}
    >
      <div
        role="dialog"
        aria-label={ariaLabel}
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
          {heading ? (
            <p
              style={{
                margin: 0,
                padding: "14px 16px",
                textAlign: "center",
                fontSize: 13,
                lineHeight: 1.3,
                color: "#8E8E93",
                borderBottom: SEPARATOR,
              }}
            >
              {heading}
            </p>
          ) : null}
          {children}
        </div>
        <div style={groupBase}>
          <button
            type="button"
            onClick={onCancel}
            style={{ ...actionBtn, fontWeight: 600 }}
          >
            Annuler
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Choix de l'app de navigation (Plans, Waze, Google Maps). */
export function ItinerarySheet({
  target,
  onClose,
}: {
  target: ItineraryTarget;
  onClose: () => void;
}) {
  const go = (app: "plans" | "waze" | "google") => {
    onClose();
    openItinerary(app, target);
  };
  const apps: { id: "plans" | "waze" | "google"; label: string }[] = [
    { id: "plans", label: "Plans" },
    { id: "waze", label: "Waze" },
    { id: "google", label: "Google Maps" },
  ];
  return (
    <SheetFrame ariaLabel="Itinéraire" heading="Ouvrir l'itinéraire avec" onCancel={onClose}>
      {apps.map((a, i) => (
        <button
          key={a.id}
          type="button"
          onClick={() => go(a.id)}
          style={{ ...actionBtn, borderTop: i > 0 ? SEPARATOR : undefined }}
        >
          {a.label}
        </button>
      ))}
    </SheetFrame>
  );
}

/** Hook : bouton Itinéraire → feuille de choix. */
export function useItinerarySheet(target: ItineraryTarget) {
  const [open, setOpen] = useState(false);
  const available = hasItineraryTarget(target);
  const request = useCallback(() => {
    if (available) setOpen(true);
  }, [available]);
  const sheet = open ? (
    <ItinerarySheet target={target} onClose={() => setOpen(false)} />
  ) : null;
  return { requestItinerary: request, itineraryAvailable: available, itinerarySheet: sheet };
}

function formatEuro(n: number): string {
  return `${fmtNumber(n, "fr-FR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} €`;
}

function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Sélecteur : devis et factures existants à lier au chantier. */
export function ChantierDocLinkSheet({
  chantier,
  onClose,
}: {
  chantier: Pick<Chantier, "id" | "client" | "documents">;
  onClose: () => void;
}) {
  const { linkChantierDocument } = useChantiers();
  const [docs, setDocs] = useState<LinkableChantierDocument[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void listLinkableChantierDocuments().then((list) => {
      if (cancelled) return;
      if (!list) setFailed(true);
      else setDocs(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const sections = useMemo(() => {
    if (!docs) return [];
    const linked = new Set(chantier.documents.map((d) => `${d.kind}:${d.id}`));
    const client = normalize(chantier.client || "");
    const rank = (d: LinkableChantierDocument) =>
      client && normalize(d.clientNom) === client ? 0 : 1;
    const avail = docs
      .filter((d) => !linked.has(`${d.kind}:${d.id}`))
      .sort((a, b) => rank(a) - rank(b));
    return [
      { title: "Devis", items: avail.filter((d) => d.kind === "devis") },
      { title: "Factures", items: avail.filter((d) => d.kind === "facture") },
    ].filter((s) => s.items.length > 0);
  }, [docs, chantier.client, chantier.documents]);

  const pick = async (d: LinkableChantierDocument) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyId(d.id);
    setLinkError(null);
    const res = await linkChantierDocument(chantier.id, { kind: d.kind, id: d.id });
    busyRef.current = false;
    setBusyId(null);
    if (res === "ok") {
      onClose();
      return;
    }
    setLinkError(
      res === "too_long"
        ? "Notes du chantier trop longues pour lier ce document."
        : "Lien non enregistré, réessaie.",
    );
  };

  const muted: CSSProperties = {
    margin: 0,
    padding: "18px 16px",
    textAlign: "center",
    fontSize: 15,
    lineHeight: 1.3,
    color: "#8E8E93",
  };

  return (
    <SheetFrame
      ariaLabel="Lier un devis ou une facture"
      heading="Lier un devis ou une facture"
      onCancel={onClose}
    >
      {linkError ? (
        <p role="alert" style={{ ...muted, color: "#FF3B30", padding: "12px 16px" }}>
          {linkError}
        </p>
      ) : null}
      <div
        style={{
          maxHeight: "min(60vh, 520px)",
          overflowY: "auto",
          WebkitOverflowScrolling: "touch",
          overscrollBehavior: "contain",
        }}
      >
        {failed ? (
          <p style={muted}>Chargement impossible, réessaie.</p>
        ) : docs === null ? (
          <p style={muted}>Chargement…</p>
        ) : sections.length === 0 ? (
          <p style={muted}>Aucun devis ni facture à lier.</p>
        ) : (
          sections.map((section) => (
            <div key={section.title}>
              <p
                style={{
                  margin: 0,
                  padding: "10px 16px 6px",
                  fontSize: 13,
                  fontWeight: 600,
                  color: "#8E8E93",
                  textTransform: "uppercase",
                  letterSpacing: 0.2,
                  background: "rgba(242, 242, 247, 0.9)",
                  position: "sticky",
                  top: 0,
                }}
              >
                {section.title}
              </p>
              {section.items.map((d, i) => (
                <button
                  key={`${d.kind}:${d.id}`}
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => void pick(d)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    width: "100%",
                    minHeight: 60,
                    margin: 0,
                    padding: "10px 16px",
                    border: "none",
                    borderTop: i > 0 ? SEPARATOR : undefined,
                    background: "transparent",
                    fontFamily: "inherit",
                    textAlign: "left",
                    cursor: "pointer",
                    opacity: busyId && busyId !== d.id ? 0.4 : 1,
                    WebkitTapHighlightColor: "transparent",
                  }}
                >
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span
                      style={{
                        display: "block",
                        fontSize: 17,
                        lineHeight: 1.25,
                        color: "#000",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {d.title}
                    </span>
                    <span
                      style={{
                        display: "block",
                        marginTop: 2,
                        fontSize: 15,
                        lineHeight: 1.3,
                        color: "#8E8E93",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {[d.clientNom, d.objet].filter(Boolean).join(" · ") || d.status}
                    </span>
                  </span>
                  <span
                    style={{
                      flex: "none",
                      fontSize: 15,
                      fontWeight: 600,
                      color: "#000",
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {busyId === d.id ? "…" : formatEuro(d.amount)}
                  </span>
                </button>
              ))}
            </div>
          ))
        )}
      </div>
    </SheetFrame>
  );
}

type OpenDoc = { kind: "devis" | "facture"; id: string };

/** Ouvre un devis ou une facture (même fiche que dans Facturation). */
export function ChantierDocumentViewer({
  doc,
  onClose,
  onChanged,
}: {
  doc: OpenDoc | null;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const [current, setCurrent] = useState<OpenDoc | null>(doc);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setCurrent(doc);
  }, [doc]);

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    if (!current) return undefined;
    if (current.kind === "devis") {
      setReady(true);
      return undefined;
    }
    void import("../../store/factures")
      .then((m) => m.refreshFactureFromSupabase(current.id))
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [current]);

  const loading = (
    <p style={{ padding: 24, textAlign: "center", color: "#8E8E93", fontSize: 15 }}>
      Chargement…
    </p>
  );

  return (
    <PushPage open={current != null} onClose={onClose} title="" transparentHeader>
      {current && ready ? (
        <Suspense fallback={loading}>
          {current.kind === "devis" ? (
            <DevisFicheLazy
              devisId={current.id}
              onEditDevis={noop}
              onDuplicateDevis={noop}
              onFacturerSolde={noop}
              onFacturerAcompte={noop}
              onDevisSigned={() => onChanged?.()}
              onOpenFacture={(id) => setCurrent({ kind: "facture", id })}
              onDevisDeleted={() => {
                onChanged?.();
                onClose();
              }}
              onDocumentsChanged={() => onChanged?.()}
            />
          ) : (
            <FactureFicheLazy
              factureId={current.id}
              onOpenNouveauDoc={noop}
              onOpenDevis={(id) => setCurrent({ kind: "devis", id })}
              onFactureDeleted={() => {
                onChanged?.();
                onClose();
              }}
              onDocumentsChanged={() => onChanged?.()}
            />
          )}
        </Suspense>
      ) : current ? (
        loading
      ) : null}
    </PushPage>
  );
}

/** Hook : « Lier un devis ou une facture » + ouverture d'un document lié. */
export function useChantierDocumentsUi(
  chantier: Pick<Chantier, "id" | "client" | "documents">,
) {
  const { refreshChantierDocuments } = useChantiers();
  const [linkOpen, setLinkOpen] = useState(false);
  const [openDoc, setOpenDoc] = useState<OpenDoc | null>(null);
  const chantierId = chantier.id;

  useEffect(() => {
    void refreshChantierDocuments(chantierId);
  }, [chantierId, refreshChantierDocuments]);

  const requestLink = useCallback(() => setLinkOpen(true), []);
  const openDocument = useCallback((d: ChantierDocument) => {
    if (d.kind !== "devis" && d.kind !== "facture") return;
    setOpenDoc({ kind: d.kind, id: d.id });
  }, []);

  const overlays = (
    <>
      {linkOpen ? (
        <ChantierDocLinkSheet chantier={chantier} onClose={() => setLinkOpen(false)} />
      ) : null}
      <ChantierDocumentViewer
        doc={openDoc}
        onClose={() => {
          setOpenDoc(null);
          void refreshChantierDocuments(chantierId);
        }}
        onChanged={() => void refreshChantierDocuments(chantierId)}
      />
    </>
  );

  return { requestLink, openDocument, documentOverlays: overlays };
}

let toastOwners = 0;

/** Message court en haut de l'écran quand un enregistrement échoue. */
export function ChantierSaveErrorToast() {
  const { saveError, clearSaveError } = useChantiers();
  const [owner, setOwner] = useState(false);
  useEffect(() => {
    toastOwners += 1;
    setOwner(toastOwners === 1);
    return () => {
      toastOwners -= 1;
    };
  }, []);
  useEffect(() => {
    if (!saveError) return undefined;
    const t = window.setTimeout(clearSaveError, 4000);
    return () => window.clearTimeout(t);
  }, [saveError, clearSaveError]);
  if (!owner || !saveError) return null;
  return createPortal(
    <div
      role="alert"
      onClick={clearSaveError}
      style={{
        position: "fixed",
        left: 16,
        right: 16,
        top: "calc(env(safe-area-inset-top, 0px) + 10px)",
        zIndex: SHEET_Z + 1,
        display: "flex",
        justifyContent: "center",
        pointerEvents: "auto",
      }}
    >
      <span
        style={{
          maxWidth: 420,
          padding: "12px 18px",
          borderRadius: 14,
          background: "rgba(255, 255, 255, 0.96)",
          boxShadow: "0 8px 24px rgba(0, 0, 0, 0.16)",
          fontSize: 15,
          lineHeight: 1.3,
          color: "#FF3B30",
          textAlign: "center",
        }}
      >
        {saveError.message}
      </span>
    </div>,
    document.body,
  );
}
