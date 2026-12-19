import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Ellipsis, Pause, Send } from "lucide-react";
import {
  RELANCE_BUCKET_COLOR,
  fetchRelancesForArtisan,
  formatRelanceAmount,
  relanceCurrency,
  getRelanceDetail,
  markRelanceSeen,
  type RelanceDetail,
} from "../../store/relances";
import { postManualRelance, postPauseRelance } from "../../lib/relancesApi";

const BG = "#f2f2f7";
const NAV_TOP = "calc(env(safe-area-inset-top, 0px) + 6px)";
const NAV_H = 44;
const NAV_Z = 70;
const PUSH_BACK_GUTTER = 60;
const COLLAPSE_PX = 100;
const FOOTER_PAD_Y = 12;
const FOOTER_BTN_H = 50;

const FOOTER_SAFE_PAD = 8;
const SCROLL_PAD_BOTTOM = `calc(env(safe-area-inset-bottom, 0px) + ${
  FOOTER_PAD_Y + FOOTER_BTN_H + FOOTER_SAFE_PAD
}px)`;

const SHELL: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  flex: 1,
  width: "100%",
  minHeight: 0,
  height: "100%",
  maxHeight: "100%",
  background: BG,
  position: "relative",
  boxSizing: "border-box",
  WebkitFontSmoothing: "antialiased",
};

const SCROLL: CSSProperties = {
  flex: "1 1 auto",
  width: "100%",
  height: "100%",
  maxHeight: "100%",
  minHeight: 0,
  overflowY: "auto",
  overflowX: "hidden",
  WebkitOverflowScrolling: "touch",
  overscrollBehavior: "contain",
  touchAction: "pan-y",
  background: BG,
  paddingTop: `calc(${NAV_TOP} + ${NAV_H}px + 8px)`,
  paddingBottom: SCROLL_PAD_BOTTOM,
  boxSizing: "border-box",
  position: "relative",
  zIndex: 0,
};

const VALUE_GRAY = "rgba(60, 60, 67, 0.6)";

const SECTION_TITLE: CSSProperties = {
  margin: "0 0 6px 16px",
  padding: 0,
  color: "#6d6d72",
  fontSize: 13,
  fontWeight: 400,
  lineHeight: 1.2,
  letterSpacing: 0.01,
  textTransform: "uppercase",
};

const CARD: CSSProperties = {
  margin: "0 16px 20px",
  borderRadius: 10,
  background: "#fff",
  overflow: "hidden",
};

const TOAST_STYLE: CSSProperties = {
  position: "fixed",
  left: "50%",
  bottom: `calc(${SCROLL_PAD_BOTTOM} + 16px)`,
  transform: "translateX(-50%)",
  zIndex: 5000,
  margin: 0,
  padding: "10px 16px",
  borderRadius: 10,
  background: "rgba(0, 0, 0, 0.82)",
  color: "#fff",
  fontSize: 15,
  fontWeight: 500,
  pointerEvents: "none",
  maxWidth: "min(320px, calc(100vw - 32px))",
  textAlign: "center",
};

function docRef(relance: RelanceDetail): { devis_id?: string; facture_id?: string } {
  if (relance.devisId) return { devis_id: relance.devisId };
  if (relance.factureId) return { facture_id: relance.factureId };
  return {};
}

function statusDotColor(relance: RelanceDetail): string {
  return RELANCE_BUCKET_COLOR[relance.bucket];
}

function typeInformationsLabel(relance: RelanceDetail): string {
  return relance.docKind === "impaye" ? "Impayé" : "Devis";
}

function TopNav({
  clientName,
  scrollProgress,
  relance,
  menuOpen,
  onMenuToggle,
  onMenuClose,
  onStop,
}: {
  clientName: string;
  scrollProgress: number;
  relance: RelanceDetail;
  menuOpen: boolean;
  onMenuToggle: () => void;
  onMenuClose: () => void;
  onStop: () => void;
}) {
  return (
    <header
      style={{
        position: "absolute",
        insetInline: 0,
        top: 0,
        zIndex: NAV_Z,
        paddingTop: NAV_TOP,
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          height: NAV_H,
          padding: "0 16px 0 8px",
          boxSizing: "border-box",
        }}
      >
        <span style={{ width: PUSH_BACK_GUTTER, flexShrink: 0 }} aria-hidden />
        <div
          style={{
            flex: 1,
            minWidth: 0,
            padding: "0 8px",
            textAlign: "center",
            opacity: scrollProgress,
            pointerEvents: "none",
          }}
        >
          <span
            style={{
              display: "block",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              fontSize: 17,
              fontWeight: 600,
              color: "#000",
              lineHeight: `${NAV_H}px`,
            }}
          >
            {clientName}
          </span>
        </div>
        <div style={{ position: "relative", pointerEvents: "auto" }}>
          <button
            type="button"
            className="akno-bar-btn"
            aria-label="Plus d'options"
            aria-expanded={menuOpen}
            onClick={onMenuToggle}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 44,
              height: 44,
              margin: 0,
              padding: 0,
              border: "none",
              background: "transparent",
              cursor: "pointer",
              WebkitTapHighlightColor: "transparent",
            }}
          >
            <span
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 30,
                height: 30,
                borderRadius: "50%",
                background: "rgba(120, 120, 128, 0.16)",
                color: "#3c3c43",
              }}
              className="akno-bar-btn__bubble"
            >
              <Ellipsis size={16} strokeWidth={2.25} aria-hidden />
            </span>
          </button>
          {menuOpen ? (
            <div
              role="menu"
              style={{
                position: "absolute",
                top: 48,
                right: 0,
                minWidth: 220,
                padding: "6px 0",
                borderRadius: 12,
                background: "rgba(255, 255, 255, 0.98)",
                boxShadow: "0 8px 32px rgba(0, 0, 0, 0.12)",
                pointerEvents: "auto",
              }}
            >
              <button
                type="button"
                role="menuitem"
                style={{
                  display: "block",
                  width: "100%",
                  margin: 0,
                  padding: "12px 16px",
                  border: "none",
                  background: "transparent",
                  color: "#ff3b30",
                  fontSize: 17,
                  textAlign: "left",
                  cursor: "pointer",
                }}
                onClick={() => {
                  onStop();
                  onMenuClose();
                }}
              >
                Arrêter les relances
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}

function ActionChip({
  icon: Icon,
  label,
  onPress,
}: {
  icon: typeof Send;
  label: string;
  onPress: () => void;
}) {
  const [pressed, setPressed] = useState(false);

  return (
    <button
      type="button"
      aria-label={label}
      onClick={onPress}
      onPointerDown={() => setPressed(true)}
      onPointerUp={() => setPressed(false)}
      onPointerCancel={() => setPressed(false)}
      onPointerLeave={() => setPressed(false)}
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 4,
        height: 58,
        margin: 0,
        padding: "0 6px",
        border: "none",
        borderRadius: 12,
        background: "#fff",
        color: "#007aff",
        cursor: "pointer",
        opacity: pressed ? 0.5 : 1,
        transition: "opacity 0.12s ease",
        WebkitTapHighlightColor: "transparent",
      }}
    >
      <Icon size={20} strokeWidth={1.85} aria-hidden />
      <span
        style={{
          fontSize: 12,
          fontWeight: 500,
          lineHeight: 1.15,
          color: "#007aff",
        }}
      >
        {label}
      </span>
    </button>
  );
}

function GroupedRow({
  label,
  value,
  last,
}: {
  label: string;
  value: string;
  last?: boolean;
}) {
  return (
    <div
      style={{
        position: "relative",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        minHeight: 44,
        padding: "11px 16px",
        boxSizing: "border-box",
      }}
    >
      <span style={{ color: "#000", fontSize: 17, lineHeight: 1.25 }}>{label}</span>
      <span
        style={{
          flex: 1,
          minWidth: 0,
          color: VALUE_GRAY,
          fontSize: 17,
          lineHeight: 1.25,
          textAlign: "right",
        }}
      >
        {value}
      </span>
      {!last ? (
        <span
          aria-hidden
          style={{
            position: "absolute",
            right: 0,
            bottom: 0,
            left: 16,
            height: 0.5,
            background: "rgba(60, 60, 67, 0.12)",
          }}
        />
      ) : null}
    </div>
  );
}

function FixedPrimaryAction({
  busy,
  onSend,
}: {
  busy: boolean;
  onSend: () => void;
}) {
  const label = busy ? "Envoi…" : "Envoyer maintenant";

  return (
    <div
      style={{
        position: "fixed",
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 100,
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          padding: `${FOOTER_PAD_Y}px 16px calc(env(safe-area-inset-bottom, 0px) + ${FOOTER_SAFE_PAD}px)`,
          background: "rgba(255, 255, 255, 0.72)",
          WebkitBackdropFilter: "blur(20px) saturate(180%)",
          backdropFilter: "blur(20px) saturate(180%)",
          borderTop: "0.5px solid rgba(60, 60, 67, 0.16)",
          boxSizing: "border-box",
          pointerEvents: "none",
        }}
      >
        <button
          type="button"
          data-tour="mission-relance-envoyer"
          disabled={busy}
          onClick={onSend}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: "100%",
            height: FOOTER_BTN_H,
            margin: 0,
            padding: "0 16px",
            border: "none",
            borderRadius: 12,
            background: "#007aff",
            color: "#fff",
            fontSize: 17,
            fontWeight: 600,
            cursor: "pointer",
            pointerEvents: "auto",
            WebkitTapHighlightColor: "transparent",
          }}
        >
          {label}
        </button>
      </div>
    </div>
  );
}

type RelanceFicheProps = {
  relanceId: string;
  /** Rafraîchit la liste de l'onglet Relance après un envoi ou un arrêt. */
  onChanged?: () => void;
};

export function RelanceFiche({ relanceId, onChanged }: RelanceFicheProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const toastTimer = useRef<number | null>(null);
  const [stopped, setStopped] = useState(false);
  const lastRelance = useRef<RelanceDetail | undefined>(undefined);

  useEffect(() => {
    if (markRelanceSeen(relanceId)) onChanged?.();
  }, [onChanged, relanceId]);

  const live = getRelanceDetail(relanceId);
  if (live) lastRelance.current = live;
  // Après « Pause », la relance n'est plus programmée : on garde la fiche affichée avec son nouvel état.
  const relance: RelanceDetail | undefined =
    live && !stopped
      ? live
      : stopped && lastRelance.current
        ? {
            ...lastRelance.current,
            statusHeader: "Arrêtée",
            nextRelanceLabel: "Aucune",
          }
        : live;

  const showToast = useCallback((text: string) => {
    setToast(text);
    if (toastTimer.current != null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(
    () => () => {
      if (toastTimer.current != null) window.clearTimeout(toastTimer.current);
    },
    [],
  );

  const run = useCallback(
    async (kind: "send" | "stop") => {
      if (!relance || busy) return;
      const ref = docRef(relance);
      if (!ref.devis_id && !ref.facture_id) {
        showToast("Document introuvable.");
        return;
      }
      setBusy(true);
      const res =
        kind === "send" ? await postManualRelance(ref) : await postPauseRelance(ref);
      if (res.ok) {
        if (kind === "stop") setStopped(true);
        await fetchRelancesForArtisan();
        setTick((t) => t + 1);
        onChanged?.();
      }
      setBusy(false);
      showToast(
        res.ok
          ? kind === "send"
            ? "Relance envoyée"
            : "Relances arrêtées"
          : res.error || "Action impossible. Réessaie.",
      );
    },
    [busy, onChanged, relance, showToast],
  );

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => {
      const p = Math.min(1, Math.max(0, el.scrollTop / COLLAPSE_PX));
      setScrollProgress(p);
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    return () => el.removeEventListener("scroll", update);
  }, [relanceId]);

  if (!relance) {
    return (
      <div style={SHELL}>
        <div style={SCROLL}>
          <p style={{ padding: 24, color: "#8e8e93", textAlign: "center" }}>
            Relance introuvable
          </p>
        </div>
      </div>
    );
  }

  const dotColor = statusDotColor(relance);
  const relanceBadge = `Relance ${relance.relanceIndex}/${relance.relanceTotal}`;

  return (
    <div style={SHELL}>
      <TopNav
        clientName={relance.clientName}
        scrollProgress={scrollProgress}
        relance={relance}
        menuOpen={menuOpen}
        onMenuToggle={() => setMenuOpen((v) => !v)}
        onMenuClose={() => setMenuOpen(false)}
        onStop={() => void run("stop")}
      />

      <div ref={scrollRef} style={SCROLL}>
        <header
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            padding: "24px 24px",
            textAlign: "center",
          }}
        >
          <p
            style={{
              margin: "0 0 6px",
              fontSize: 40,
              fontWeight: 700,
              fontVariantNumeric: "tabular-nums",
              letterSpacing: -0.02,
              lineHeight: 1.05,
              color: "#000",
            }}
          >
            {formatRelanceAmount(relance.amountTtc, relanceCurrency(relance))}
          </p>
          <p
            style={{
              margin: "0 0 6px",
              fontSize: 17,
              fontWeight: 600,
              letterSpacing: -0.01,
              lineHeight: 1.2,
              color: "#000",
            }}
          >
            {relance.clientName}
          </p>
          <p
            style={{
              margin: 0,
              fontSize: 15,
              fontWeight: 400,
              lineHeight: 1.2,
            }}
          >
            <span style={{ color: "#8e8e93" }}>{relanceBadge}</span>
            <span style={{ color: "#8e8e93" }}> · </span>
            <span style={{ color: dotColor }}>● {relance.statusHeader}</span>
          </p>
        </header>

        <div
          style={{
            display: "flex",
            gap: 8,
            padding: "0 16px 20px",
            boxSizing: "border-box",
          }}
        >
          <ActionChip
            icon={Send}
            label="Envoyer maintenant"
            onPress={() => void run("send")}
          />
          <ActionChip
            icon={Pause}
            label="Pause"
            onPress={() => void run("stop")}
          />
        </div>

        <p style={SECTION_TITLE}>Informations</p>
        <section style={CARD} aria-label="Informations">
          <GroupedRow label="Type" value={typeInformationsLabel(relance)} />
          <GroupedRow label="Document lié" value={relance.linkedLabel} />
          <GroupedRow label="Canal" value={relance.channelLabel} />
          <GroupedRow
            label="Prochaine relance"
            value={relance.nextRelanceLabel}
            last
          />
        </section>

        <p style={SECTION_TITLE}>Message</p>
        <section style={CARD} aria-label="Message">
          <p
            style={{
              margin: 0,
              padding: "14px 16px",
              color: "#000",
              fontSize: 15,
              lineHeight: 1.45,
            }}
          >
            {relance.messagePreview}
          </p>
        </section>

        <p style={SECTION_TITLE}>Historique</p>
        <section style={CARD} aria-label="Historique">
          {relance.sentHistory.length === 0 ? (
            <p
              style={{
                margin: 0,
                padding: "14px 16px",
                color: VALUE_GRAY,
                fontSize: 15,
                lineHeight: 1.25,
              }}
            >
              Aucune relance envoyée
            </p>
          ) : (
            relance.sentHistory.map((h, i) => (
              <div
                key={`${h.label}-${h.date}`}
                style={{
                  position: "relative",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  minHeight: 44,
                  padding: "11px 16px",
                  boxSizing: "border-box",
                }}
              >
                <span style={{ color: "#000", fontSize: 15, lineHeight: 1.25 }}>
                  {h.label}
                </span>
                <span
                  style={{
                    flexShrink: 0,
                    color: VALUE_GRAY,
                    fontSize: 15,
                    lineHeight: 1.25,
                    textAlign: "right",
                  }}
                >
                  {h.date}
                </span>
                {i < relance.sentHistory.length - 1 ? (
                  <span
                    aria-hidden
                    style={{
                      position: "absolute",
                      right: 0,
                      bottom: 0,
                      left: 16,
                      height: 0.5,
                      background: "rgba(60, 60, 67, 0.12)",
                    }}
                  />
                ) : null}
              </div>
            ))
          )}
        </section>
      </div>

      <FixedPrimaryAction busy={busy} onSend={() => void run("send")} />
      {toast ? (
        <p style={TOAST_STYLE} role="status">
          {toast}
        </p>
      ) : null}
    </div>
  );
}

export default RelanceFiche;