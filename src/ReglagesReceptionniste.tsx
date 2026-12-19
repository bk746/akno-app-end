import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Bell,
  Check,
  ChevronRight,
  CircleDot,
  HelpCircle,
  Languages,
  ListChecks,
  MessageSquareText,
  Mic,
  PhoneForwarded,
  Phone,
  ShieldAlert,
  Sparkles,
  Voicemail,
} from "lucide-react";
import "./ReglagesReceptionniste.css";
import { VoicePreviewButton } from "./components/setup/VoicePreviewButton";
import {
  DEFAULT_RECEPTIONNISTE_SETTINGS,
  cloneReceptionnisteSettings,
  RECEPTION_MODE_LABEL,
  RECEPTION_RETENTION_LABEL,
  RECEPTION_URGENCE_LABEL,
  textFilledSummary,
  type ReceptionMode,
  type ReceptionnisteSettings,
  type ReceptionRetentionDays,
  type ReceptionUrgenceAction,
  type ReceptionVoiceId,
} from "./store/receptionniste";
import {
  loadReception,
  getCachedReception,
  settingsFromReception,
  type ReceptionLoaded,
} from "./store/reception";
import {
  onReceptionSaved,
  pendingReceptionSettings,
  receptionSavesBusy,
  resumeReceptionBackups,
  scheduleReceptionConfigSave,
  scheduleReceptionSettingsSave,
} from "./store/receptionSave";
import { useLeaveSave } from "./components/Facturation/useLeaveSave";
import { motionPopoverPhase, motionTransitionStandard } from "./lib/motion";
import { loadServerPlan, api, openAbonnement, reloadAccount, useAccount } from "./lib/accountApi";
import { supabase } from "./lib/supabase";
import {
  OPERATORS,
  forwardSteps,
  isForwardOperator,
  type ForwardOperator,
} from "./lib/voice/forward";
import {
  emptyConfig,
  LIMITS,
  type Faq,
  type Pron,
  type ReceptionConfig,
} from "./lib/voice/receptionist";
import { formatPhonePairs } from "./components/ClientFiche/phone";
import { normalizePlanId, type PlanId } from "./onboarding/plans";
import {
  metierLabelFromRaw,
  requestReceptionConsignes,
  tradeIdFromMetierRaw,
} from "./lib/receptionScriptGenerate";
import {
  tradeProfile,
} from "./components/setup/tradeProfiles";

/* AD-97 · Réglages à jour pour les sous-écrans : ils étaient figés à l'ouverture (élément poussé),
   donc deux interrupteurs de suite s'écrasaient et l'affichage ne suivait pas. */
type ReceptionLive = {
  settings: ReceptionnisteSettings;
  getLatest: () => ReceptionnisteSettings;
};
const ReceptionLiveContext = createContext<ReceptionLive | null>(null);
function useReceptionLive(fallback: ReceptionnisteSettings): ReceptionLive {
  const live = useContext(ReceptionLiveContext);
  return live ?? { settings: fallback, getLatest: () => fallback };
}

const RECEPTION_VOICE_FEMININE = "ara";
const RECEPTION_VOICE_MASCULINE = "3ixfadarbuwy";

const RECEPTION_VOICE_OPTIONS = [
  { id: RECEPTION_VOICE_FEMININE, label: "Féminine" },
  { id: RECEPTION_VOICE_MASCULINE, label: "Masculine" },
] as const;

function normalizeReceptionVoiceId(
  voiceId: ReceptionVoiceId | string,
): typeof RECEPTION_VOICE_FEMININE | typeof RECEPTION_VOICE_MASCULINE {
  if (voiceId === RECEPTION_VOICE_MASCULINE) return RECEPTION_VOICE_MASCULINE;
  return RECEPTION_VOICE_FEMININE;
}

function receptionVoiceSummaryLabel(voiceId: ReceptionVoiceId | string): string {
  return normalizeReceptionVoiceId(voiceId) === RECEPTION_VOICE_MASCULINE
    ? "Masculine"
    : "Féminine";
}
import { isNative } from "./lib/native";
import {
  CARD,
  FOOTNOTE,
  IoSSwitch,
  ReglageChamp,
  ReglagesLargeTitle,
  ReglagesSubNav,
  ReglagesSwitchStyles,
  ReglagesTextEditorScreen,
  SCROLL,
  SECTION_TITLE,
  SEP,
  SHELL,
  useReglagesScroll,
} from "./components/Facturation/ReglageChamp";
import {
  ReglagesInternalNavHost,
  ReglagesPushNav,
  useReglagesNav,
} from "./components/Facturation/ReglagesInternalNav";

type PickAnchor = { top: number; left: number; width: number };

const RECEPTION_LINK_BTN: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  width: "100%",
  minHeight: 48,
  margin: 0,
  padding: "0 16px",
  border: "none",
  background: "transparent",
  color: "#007aff",
  fontSize: 17,
  textAlign: "center",
  textDecoration: "none",
  boxSizing: "border-box",
  cursor: "pointer",
};

/** AD-51 · Ouvre Compte › Abonnement (choix Standard / Pro) sans renvoyer l'artisan dans l'onboarding. */
async function openAknoForfaits() {
  openAbonnement();
}

function copyText(code: string) {
  void navigator.clipboard?.writeText(code).catch(() => {});
}

function ReceptionSwitchRow({
  label,
  checked,
  onChange,
  disabled,
  last,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  last?: boolean;
}) {
  return (
    <div className="reception-reglages__row reception-reglages__switch-row">
      <span className="reception-reglages__row-label">{label}</span>
      <span className="reception-reglages__row-switch">
        <IoSSwitch
          checked={checked}
          onChange={onChange}
          disabled={disabled}
          ariaLabel={label}
        />
      </span>
      {!last ? <span aria-hidden style={SEP} /> : null}
    </div>
  );
}

function ReceptionSettingsNavRow({
  label,
  summary,
  icon,
  iconBg,
  onPress,
  last,
  valueStyle,
}: {
  label: string;
  summary: string;
  icon: ReactElement;
  iconBg: string;
  onPress: () => void;
  last?: boolean;
  valueStyle?: CSSProperties;
}) {
  return (
    <button
      type="button"
      className="reception-reglages__row reception-reglages__nav-row reception-reglages__pick-row"
      onClick={onPress}
    >
      <span
        className="reception-reglages__row-icon"
        style={{ background: iconBg }}
        aria-hidden
      >
        {icon}
      </span>
      <span className="reception-reglages__row-label">{label}</span>
      <span className="reception-reglages__row-value" style={valueStyle}>
        {summary}
      </span>
      <ChevronRight
        className="reception-reglages__row-chevron"
        size={18}
        strokeWidth={2}
        color="rgba(60,60,67,0.3)"
        aria-hidden
      />
      {!last ? <span aria-hidden style={SEP} /> : null}
    </button>
  );
}

function ReceptionDetailRow({
  label,
  detail,
  actionLabel,
  onAction,
  confirmLabel,
  onConfirm,
  last,
}: {
  label: string;
  detail: string;
  actionLabel?: string;
  onAction?: () => void;
  confirmLabel?: string;
  onConfirm?: () => void;
  last?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const copiedTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    },
    [],
  );
  const handleAction = () => {
    onAction?.();
    setCopied(true);
    if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    copiedTimer.current = window.setTimeout(() => setCopied(false), 1800);
  };
  /* Pilules iOS : « Copier » bleu léger, « C'est fait » neutre (vert une fois validé). */
  const pill: CSSProperties = {
    flex: "none",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    minHeight: 32,
    padding: "6px 12px",
    border: "none",
    borderRadius: 999,
    fontFamily: "inherit",
    fontSize: 13,
    fontWeight: 600,
    lineHeight: 1,
    whiteSpace: "nowrap",
    cursor: "pointer",
    WebkitTapHighlightColor: "transparent",
  };
  const copyPill: CSSProperties = { ...pill, background: "rgba(0, 122, 255, 0.12)", color: "#007aff" };
  const confirmPill: CSSProperties = confirmed
    ? { ...pill, background: "rgba(52, 199, 89, 0.15)", color: "#248a3d" }
    : { ...pill, background: "rgba(120, 120, 128, 0.12)", color: "#1c1c1e" };
  return (
    <div
      className="reception-reglages__row reception-reglages__pick-row--plain"
      style={{ minHeight: 56, paddingTop: 8, paddingBottom: 8 }}
    >
      <span
        style={{
          flex: "1 1 auto",
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          gap: 2,
        }}
      >
        <span
          className="reception-reglages__row-label"
          style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
        >
          {label}
        </span>
        <span
          style={{
            fontSize: 13,
            lineHeight: 1.25,
            color: "#8e8e93",
            fontVariantNumeric: "tabular-nums",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {detail}
        </span>
      </span>
      <span style={{ flex: "none", display: "flex", alignItems: "center", gap: 8, marginLeft: 12 }}>
        {actionLabel && onAction ? (
          <button type="button" onClick={handleAction} style={copyPill} aria-live="polite">
            {copied ? "Copié" : actionLabel}
          </button>
        ) : null}
        {confirmLabel && onConfirm ? (
          <button
            type="button"
            onClick={() => {
              setConfirmed(true);
              onConfirm();
            }}
            style={confirmPill}
          >
            {confirmLabel}
          </button>
        ) : null}
      </span>
      {!last ? <span aria-hidden style={SEP} /> : null}
    </div>
  );
}

function ReceptionValuePickRow({
  label,
  value,
  icon,
  iconBg,
  onClick,
  buttonRef,
  last,
}: {
  label: string;
  value: string;
  icon: ReactElement;
  iconBg: string;
  onClick: () => void;
  buttonRef?: React.RefObject<HTMLButtonElement | null>;
  last?: boolean;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      className="reception-reglages__row reception-reglages__pick-row reception-reglages__pick-row--plain"
      onClick={onClick}
    >
      <span
        className="reception-reglages__row-icon"
        style={{ background: iconBg }}
        aria-hidden
      >
        {icon}
      </span>
      <span className="reception-reglages__row-label">{label}</span>
      <span className="reception-reglages__row-value">{value}</span>
      {!last ? <span aria-hidden style={SEP} /> : null}
    </button>
  );
}

function ReglagesValuePickMenu({
  anchor,
  options,
  onPick,
  onClose,
}: {
  anchor: PickAnchor;
  options: { id: string; label: string }[];
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  const transition = motionTransitionStandard(reduceMotion);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ top: anchor.top + 8, left: anchor.left, originY: 0 });

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const h = el.offsetHeight;
    const w = el.offsetWidth;
    const margin = 12;
    let top = anchor.top + 8;
    let originY = 0;
    let left = Math.min(anchor.left + anchor.width - w, window.innerWidth - w - margin);
    left = Math.max(margin, left);
    if (top + h > window.innerHeight - margin) {
      top = Math.max(margin, anchor.top - h - 8);
      originY = 1;
    }
    setPos({ top, left, originY });
  }, [anchor.left, anchor.top, anchor.width]);

  return createPortal(
    <AnimatePresence>
      <motion.div
        key="pick-veil"
        role="presentation"
        style={{ position: "fixed", inset: 0, zIndex: 28200 }}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={transition}
        onClick={onClose}
      />
      <motion.div
        ref={menuRef}
        role="menu"
        style={{
          position: "fixed",
          zIndex: 28201,
          top: pos.top,
          left: pos.left,
          minWidth: 220,
          borderRadius: 14,
          overflow: "hidden",
          background: "rgba(255,255,255,0.98)",
          boxShadow: "0 8px 24px rgba(0,0,0,0.16)",
          transformOrigin: `${pos.originY === 1 ? "bottom" : "top"} right`,
        }}
        initial={motionPopoverPhase(reduceMotion, "initial")}
        animate={motionPopoverPhase(reduceMotion, "animate")}
        exit={motionPopoverPhase(reduceMotion, "exit")}
        transition={transition}
        onClick={(e) => e.stopPropagation()}
      >
        {options.map((opt) => (
          <button
            key={opt.id}
            type="button"
            style={{
              display: "block",
              width: "100%",
              margin: 0,
              padding: "12px 16px",
              border: "none",
              background: "transparent",
              textAlign: "left",
              fontSize: 17,
              color: "#007aff",
              cursor: "pointer",
            }}
            onClick={() => {
              onClose();
              onPick(opt.id);
            }}
          >
            {opt.label}
          </button>
        ))}
      </motion.div>
    </AnimatePresence>,
    document.body,
  );
}

function ReglagesConsignesScreen({
  initial,
  metierLabel,
  receptionConfig,
  settings,
  onCommit,
}: {
  initial: string;
  metierLabel: string;
  receptionConfig: ReceptionConfig;
  settings: ReceptionnisteSettings;
  onCommit: (v: string) => void | Promise<void>;
}) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const { leave, markSaved, sheet } = useLeaveSave({
    value,
    baseline: initial,
    save: () => void onCommit(value),
  });

  const tradeBtnLabel = metierLabel.trim()
    ? `Générer pour ${metierLabel.trim()}`
    : "Générer le script parfait pour mon métier";

  const runGenerate = () => {
    if (busy) return;
    void (async () => {
      setBusy(true);
      setError(null);
      setHint(null);
      const tradeId = tradeIdFromMetierRaw(metierLabel);
      const profile = tradeId ? tradeProfile(tradeId) : null;
      const interditsMerged =
        receptionConfig.interdits.trim() || settings.script.neJamaisDire.trim();
      const tonParts = [
        profile?.ton ?? "",
        `Voix ${receptionVoiceSummaryLabel(settings.voix.voiceId).toLowerCase()}`,
        settings.script.messageAccueil.trim()
          ? `Accueil : « ${settings.script.messageAccueil.trim().slice(0, 220)} »`
          : "",
        receptionConfig.disponibilites.trim()
          ? `Disponibilités : ${receptionConfig.disponibilites.trim()}`
          : "",
        `Mode : ${RECEPTION_MODE_LABEL[settings.statut.mode]}`,
        `Urgences : ${RECEPTION_URGENCE_LABEL[settings.script.urgence]}`,
        settings.script.peutPrendreRdv ? "Peut proposer un créneau." : "",
        settings.script.peutPrendreMessage ? "Peut prendre un message." : "",
      ].filter(Boolean);
      const res = await requestReceptionConsignes({
        metier: metierLabel,
        fiche: profile ?? undefined,
        presentation: receptionConfig.presentation,
        services: receptionConfig.services.map((item) => item.nom),
        zone: receptionConfig.zone,
        questions: settings.script.questions,
        urgences: receptionConfig.urgences,
        interdits: interditsMerged,
        faq: receptionConfig.faq,
        prononciations: receptionConfig.prononciations,
        ton: tonParts.join(". "),
        messageAccueil: settings.script.messageAccueil,
        voix: receptionVoiceSummaryLabel(settings.voix.voiceId),
      });
      setBusy(false);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setValue(res.consignes);
      setHint("Script généré pour ton métier. Relis-le puis enregistre.");
    })();
  };

  return (
    <>
      <div className="reception-reglages" style={SHELL}>
        <ReglagesPushNav
          title="Script de la réceptionniste"
          onBack={leave}
          onOk={() => {
            void onCommit(value);
            markSaved();
            nav.pop();
          }}
        />
        <div
          ref={scrollRef}
          className="reception-reglages__scroll"
          style={{ ...SCROLL, paddingTop: 8 }}
        >
          <button
            type="button"
            className="reception-reglages__ai-generate"
            disabled={busy}
            onClick={runGenerate}
          >
            <Sparkles size={18} strokeWidth={2} aria-hidden />
            <span>{busy ? "Génération en cours…" : tradeBtnLabel}</span>
          </button>
          {!metierLabel.trim() && !busy ? (
            <p style={{ ...FOOTNOTE, marginTop: 8 }}>
              Aucun métier enregistré : un script BTP général sera proposé. Tu peux le compléter
              dans ton profil entreprise.
            </p>
          ) : null}
          {hint ? (
            <p className="reception-reglages__ai-hint" aria-live="polite">
              {hint}
            </p>
          ) : null}
          {error ? (
            <p className="reception-reglages__ai-error" role="alert">
              {error}
            </p>
          ) : null}
          <section className="reception-reglages__card" style={{ ...CARD, marginTop: 12 }}>
            <textarea
              className="reception-reglages__consignes-input"
              value={value}
              maxLength={LIMITS.consignes}
              aria-label="Script de la réceptionniste"
              onChange={(event) => setValue(event.target.value.slice(0, LIMITS.consignes))}
            />
          </section>
          <p style={FOOTNOTE}>
            Consignes lues par l&apos;IA au téléphone. Vouvoiement obligatoire pour le client.
          </p>
        </div>
      </div>
      {sheet}
    </>
  );
}

function TextDraftPushed({
  title,
  footnote,
  initial,
  onCommit,
}: {
  title: string;
  footnote: string;
  initial: string;
  onCommit: (v: string) => void;
}) {
  const nav = useReglagesNav();
  const [value, setValue] = useState(initial);
  /* AD-97 · le texte saisi est gardé en revenant (flèche, glissement, fermeture, arrière-plan). */
  const { leave, markSaved, sheet } = useLeaveSave({
    value,
    baseline: initial,
    save: () => onCommit(value),
  });
  return (
    <>
      <ReglagesTextEditorScreen
        title={title}
        footnote={footnote}
        value={value}
        onChange={setValue}
        onBack={leave}
        onOk={() => {
          onCommit(value);
          markSaved();
          nav.pop();
        }}
      />
      {sheet}
    </>
  );
}

function ReglagesVoixScreen({
  voiceId,
  onPick,
}: {
  voiceId: ReceptionVoiceId;
  onPick: (id: ReceptionVoiceId) => void;
}) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const activeVoiceId = normalizeReceptionVoiceId(voiceId);
  return (
    <div className="reception-reglages" style={SHELL}>
      <ReglagesPushNav title="Voix" onBack={() => nav.pop()} />
      <div
        ref={scrollRef}
        className="reception-reglages__scroll"
        style={{ ...SCROLL, paddingTop: 8 }}
      >
        <section className="reception-reglages__card" style={CARD}>
          {RECEPTION_VOICE_OPTIONS.map((option, index) => {
            const selected = option.id === activeVoiceId;
            return (
              <div
                key={option.id}
                style={{
                  position: "relative",
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  width: "100%",
                  minHeight: 44,
                  margin: 0,
                  padding: "11px 16px",
                  boxSizing: "border-box",
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    onPick(option.id as ReceptionVoiceId);
                    nav.pop();
                  }}
                  style={{
                    flex: 1,
                    margin: 0,
                    padding: 0,
                    border: "none",
                    background: "transparent",
                    textAlign: "left",
                    cursor: "pointer",
                    fontSize: 17,
                    color: "#000",
                  }}
                >
                  {option.label}
                </button>
                <VoicePreviewButton voiceId={option.id} label={option.label} />
                {selected ? (
                  <Check size={20} strokeWidth={2.5} color="#007aff" aria-hidden />
                ) : (
                  <span style={{ width: 20 }} aria-hidden />
                )}
                {index < RECEPTION_VOICE_OPTIONS.length - 1 ? (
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
          })}
        </section>
      </div>
    </div>
  );
}

function ReglagesCapacitesScreen({
  settings,
  onChange,
}: {
  settings: ReceptionnisteSettings;
  onChange: (next: ReceptionnisteSettings) => void;
}) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const live = useReceptionLive(settings);
  const { script } = live.settings;
  const patch = (partial: Partial<ReceptionnisteSettings["script"]>) => {
    const latest = live.getLatest();
    void onChange({
      ...latest,
      script: { ...latest.script, ...partial },
    });
  };
  return (
    <div className="reception-reglages" style={SHELL}>
      <ReglagesPushNav title="Ce qu'elle peut faire" onBack={() => nav.pop()} />
      <div
        ref={scrollRef}
        className="reception-reglages__scroll"
        style={{ ...SCROLL, paddingTop: 8 }}
      >
        <section className="reception-reglages__card" style={CARD}>
          <ReceptionSwitchRow
            label="Prendre un RDV"
            checked={script.peutPrendreRdv}
            onChange={(peutPrendreRdv) => patch({ peutPrendreRdv })}
          />
          <ReceptionSwitchRow
            label="Prendre un message"
            checked={script.peutPrendreMessage}
            onChange={(peutPrendreMessage) => patch({ peutPrendreMessage })}
          />
          <ReceptionSwitchRow
            label="Donner un prix indicatif"
            checked={script.peutDonnerPrixIndicatif}
            onChange={(peutDonnerPrixIndicatif) =>
              patch({ peutDonnerPrixIndicatif })
            }
            last
          />
        </section>
      </div>
    </div>
  );
}

function ReglagesQuestionsScreen({
  settings,
  onChange,
}: {
  settings: ReceptionnisteSettings;
  onChange: (next: ReceptionnisteSettings) => void;
}) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const live = useReceptionLive(settings);
  const [editing, setEditing] = useState(false);
  const [initialQuestions] = useState(() => [...settings.script.questions]);
  const [draft, setDraft] = useState(() => [...settings.script.questions]);
  const [newQ, setNewQ] = useState("");

  /* AD-97 · quitter en mode Modifier enregistre (y compris une question tapée mais pas encore ajoutée). */
  const persist = () => {
    const latest = live.getLatest();
    const questions = draft.map((q) => q.trim()).filter(Boolean);
    if (newQ.trim()) questions.push(newQ.trim());
    void onChange({
      ...latest,
      script: { ...latest.script, questions },
    });
  };
  const { leave, markSaved, sheet } = useLeaveSave({
    value: { draft, newQ: newQ.trim() },
    baseline: { draft: initialQuestions, newQ: "" },
    active: editing,
    save: persist,
  });
  const save = () => {
    persist();
    markSaved();
    setEditing(false);
    nav.pop();
  };

  const move = (from: number, dir: -1 | 1) => {
    const to = from + dir;
    if (to < 0 || to >= draft.length) return;
    const next = [...draft];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    setDraft(next);
  };

  return (
    <div className="reception-reglages" style={SHELL}>
      <ReglagesPushNav
        title="Questions à poser"
        onBack={leave}
        onOk={editing ? save : () => setEditing(true)}
        okLabel={editing ? "OK" : "Modifier"}
      />
      <div
        ref={scrollRef}
        className="reception-reglages__scroll"
        style={{ ...SCROLL, paddingTop: 8 }}
      >
        <section className="reception-reglages__card" style={CARD}>
          {draft.length === 0 ? (
            <p style={{ margin: 0, padding: "12px 16px", color: "#8e8e93", fontSize: 15 }}>
              Aucune question.
            </p>
          ) : (
            draft.map((q, index) => (
              <div
                key={`${index}-${q}`}
                style={{
                  position: "relative",
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  minHeight: 44,
                  padding: editing ? "6px 12px 6px 8px" : "11px 16px",
                }}
              >
                {editing ? (
                  <>
                    <button
                      type="button"
                      aria-label="Supprimer"
                      onClick={() =>
                        setDraft(draft.filter((_, i) => i !== index))
                      }
                      style={{
                        width: 28,
                        height: 28,
                        border: "none",
                        borderRadius: "50%",
                        background: "#ff3b30",
                        color: "#fff",
                        fontSize: 18,
                        lineHeight: 1,
                        cursor: "pointer",
                        flexShrink: 0,
                      }}
                    >
                      −
                    </button>
                    <input
                      value={q}
                      onChange={(e) => {
                        const next = [...draft];
                        next[index] = e.target.value;
                        setDraft(next);
                      }}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        border: "none",
                        fontSize: 17,
                        fontFamily: "inherit",
                        background: "transparent",
                        outline: "none",
                      }}
                    />
                    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                      <button
                        type="button"
                        disabled={index === 0}
                        aria-label="Monter"
                        onClick={() => move(index, -1)}
                        style={{
                          border: "none",
                          background: "transparent",
                          color: "#007aff",
                          fontSize: 12,
                          cursor: index === 0 ? "default" : "pointer",
                          opacity: index === 0 ? 0.3 : 1,
                        }}
                      >
                        ▲
                      </button>
                      <button
                        type="button"
                        disabled={index === draft.length - 1}
                        aria-label="Descendre"
                        onClick={() => move(index, 1)}
                        style={{
                          border: "none",
                          background: "transparent",
                          color: "#007aff",
                          fontSize: 12,
                          cursor: index === draft.length - 1 ? "default" : "pointer",
                          opacity: index === draft.length - 1 ? 0.3 : 1,
                        }}
                      >
                        ▼
                      </button>
                    </div>
                  </>
                ) : (
                  <span style={{ fontSize: 17, color: "#000" }}>{q}</span>
                )}
                {index < draft.length - 1 ? (
                  <span
                    aria-hidden
                    style={{
                      position: "absolute",
                      right: 0,
                      bottom: 0,
                      left: editing ? 44 : 16,
                      height: 0.5,
                      background: "rgba(60, 60, 67, 0.12)",
                    }}
                  />
                ) : null}
              </div>
            ))
          )}
        </section>
        {editing ? (
          <>
            <section
              className="reception-reglages__card"
              style={{ ...CARD, marginTop: 16 }}
            >
              <ReglageChamp
                label="Nouvelle question"
                value={newQ}
                editing
                onChange={setNewQ}
                last
              />
            </section>
            <button
              type="button"
              onClick={() => {
                const t = newQ.trim();
                if (!t) return;
                setDraft([...draft, t]);
                setNewQ("");
              }}
              style={{
                display: "block",
                width: "calc(100% - 32px)",
                margin: "16px 16px 0",
                padding: "12px 16px",
                border: "none",
                borderRadius: 12,
                background: "#007aff",
                color: "#fff",
                fontSize: 17,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Ajouter
            </button>
          </>
        ) : null}
        <p style={FOOTNOTE}>
          L’assistante posera ces questions avant de prendre un message.
        </p>
      </div>
      {sheet}
    </div>
  );
}

function ReglagesFaqScreen({
  faq,
  onCommit,
}: {
  faq: Faq[];
  onCommit: (next: Faq[]) => void | Promise<void>;
}) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const [editing, setEditing] = useState(false);
  const [initialFaq] = useState<Faq[]>(() => faq.map((item) => ({ ...item })));
  const [draft, setDraft] = useState<Faq[]>(() =>
    faq.length ? faq.map((item) => ({ ...item })) : [],
  );
  const [newQ, setNewQ] = useState("");
  const [newR, setNewR] = useState("");

  /* AD-97 · quitter en mode Modifier enregistre (y compris la question en cours d'ajout si elle est complète). */
  const persist = () => {
    const pending = newQ.trim() && newR.trim() ? [{ q: newQ, r: newR }] : [];
    void onCommit(cleanFaqList([...draft, ...pending]));
  };
  const { leave, markSaved, sheet } = useLeaveSave({
    value: { draft, newQ: newQ.trim(), newR: newR.trim() },
    baseline: { draft: initialFaq, newQ: "", newR: "" },
    active: editing,
    save: persist,
  });
  const save = () => {
    persist();
    markSaved();
    setEditing(false);
    nav.pop();
  };

  const move = (from: number, dir: -1 | 1) => {
    const to = from + dir;
    if (to < 0 || to >= draft.length) return;
    const next = [...draft];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    setDraft(next);
  };

  return (
    <div className="reception-reglages" style={SHELL}>
      <ReglagesPushNav
        title="Questions fréquentes"
        onBack={leave}
        onOk={editing ? save : () => setEditing(true)}
        okLabel={editing ? "OK" : "Modifier"}
      />
      <div
        ref={scrollRef}
        className="reception-reglages__scroll"
        style={{ ...SCROLL, paddingTop: 8 }}
      >
        <section className="reception-reglages__card" style={CARD}>
          {draft.length === 0 ? (
            <p style={{ margin: 0, padding: "12px 16px", color: "#8e8e93", fontSize: 15 }}>
              Aucune question.
            </p>
          ) : (
            draft.map((item, index) => (
              <div
                key={`${index}-${item.q}`}
                style={{
                  position: "relative",
                  display: "flex",
                  alignItems: editing ? "flex-start" : "center",
                  gap: 8,
                  minHeight: 44,
                  padding: editing ? "6px 12px 6px 8px" : "11px 16px",
                }}
              >
                {editing ? (
                  <>
                    <button
                      type="button"
                      aria-label="Supprimer"
                      onClick={() =>
                        setDraft(draft.filter((_, i) => i !== index))
                      }
                      style={{
                        width: 28,
                        height: 28,
                        marginTop: 4,
                        border: "none",
                        borderRadius: "50%",
                        background: "#ff3b30",
                        color: "#fff",
                        fontSize: 18,
                        lineHeight: 1,
                        cursor: "pointer",
                        flexShrink: 0,
                      }}
                    >
                      −
                    </button>
                    <div
                      style={{
                        flex: 1,
                        minWidth: 0,
                        display: "flex",
                        flexDirection: "column",
                        gap: 6,
                      }}
                    >
                      <input
                        value={item.q}
                        onChange={(e) => {
                          const next = [...draft];
                          next[index] = {
                            ...item,
                            q: e.target.value.slice(0, LIMITS.q),
                          };
                          setDraft(next);
                        }}
                        placeholder="Question"
                        style={{
                          width: "100%",
                          minWidth: 0,
                          border: "none",
                          fontSize: 17,
                          fontFamily: "inherit",
                          background: "transparent",
                          outline: "none",
                        }}
                      />
                      <input
                        value={item.r}
                        onChange={(e) => {
                          const next = [...draft];
                          next[index] = {
                            ...item,
                            r: e.target.value.slice(0, LIMITS.r),
                          };
                          setDraft(next);
                        }}
                        placeholder="Réponse"
                        style={{
                          width: "100%",
                          minWidth: 0,
                          border: "none",
                          fontSize: 15,
                          fontFamily: "inherit",
                          background: "transparent",
                          outline: "none",
                          color: "#3c3c43",
                        }}
                      />
                    </div>
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 2,
                        marginTop: 4,
                      }}
                    >
                      <button
                        type="button"
                        disabled={index === 0}
                        aria-label="Monter"
                        onClick={() => move(index, -1)}
                        style={{
                          border: "none",
                          background: "transparent",
                          color: "#007aff",
                          fontSize: 12,
                          cursor: index === 0 ? "default" : "pointer",
                          opacity: index === 0 ? 0.3 : 1,
                        }}
                      >
                        ▲
                      </button>
                      <button
                        type="button"
                        disabled={index === draft.length - 1}
                        aria-label="Descendre"
                        onClick={() => move(index, 1)}
                        style={{
                          border: "none",
                          background: "transparent",
                          color: "#007aff",
                          fontSize: 12,
                          cursor: index === draft.length - 1 ? "default" : "pointer",
                          opacity: index === draft.length - 1 ? 0.3 : 1,
                        }}
                      >
                        ▼
                      </button>
                    </div>
                  </>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    <span style={{ fontSize: 17, color: "#000" }}>{item.q}</span>
                    <span style={{ fontSize: 15, color: "#8e8e93" }}>{item.r}</span>
                  </div>
                )}
                {index < draft.length - 1 ? (
                  <span
                    aria-hidden
                    style={{
                      position: "absolute",
                      right: 0,
                      bottom: 0,
                      left: editing ? 44 : 16,
                      height: 0.5,
                      background: "rgba(60, 60, 67, 0.12)",
                    }}
                  />
                ) : null}
              </div>
            ))
          )}
        </section>
        {editing ? (
          <>
            <section
              className="reception-reglages__card"
              style={{ ...CARD, marginTop: 16 }}
            >
              <ReglageChamp
                label="Question"
                value={newQ}
                editing
                onChange={(v) => setNewQ(v.slice(0, LIMITS.q))}
              />
              <ReglageChamp
                label="Réponse"
                value={newR}
                editing
                multiline
                onChange={(v) => setNewR(v.slice(0, LIMITS.r))}
                last
              />
            </section>
            <button
              type="button"
              disabled={draft.length >= LIMITS.faq}
              onClick={() => {
                const q = newQ.trim();
                const r = newR.trim();
                if (!q || !r) return;
                setDraft([...draft, { q, r }]);
                setNewQ("");
                setNewR("");
              }}
              style={{
                display: "block",
                width: "calc(100% - 32px)",
                margin: "16px 16px 0",
                padding: "12px 16px",
                border: "none",
                borderRadius: 12,
                background: "#007aff",
                color: "#fff",
                fontSize: 17,
                fontWeight: 600,
                cursor: "pointer",
                opacity: draft.length >= LIMITS.faq ? 0.4 : 1,
              }}
            >
              Ajouter
            </button>
          </>
        ) : null}
        <p style={FOOTNOTE}>
          L’assistante s’appuie sur ces réponses pour les questions fréquentes.
        </p>
      </div>
      {sheet}
    </div>
  );
}

function ReglagesPrononciationScreen({
  prononciations,
  onCommit,
}: {
  prononciations: Pron[];
  onCommit: (next: Pron[]) => void | Promise<void>;
}) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const [editing, setEditing] = useState(false);
  const [initialPron] = useState<Pron[]>(() => prononciations.map((item) => ({ ...item })));
  const [draft, setDraft] = useState<Pron[]>(() =>
    prononciations.length
      ? prononciations.map((item) => ({ ...item }))
      : [],
  );
  const [newMot, setNewMot] = useState("");
  const [newDit, setNewDit] = useState("");

  /* AD-97 · quitter en mode Modifier enregistre (y compris le mot en cours d'ajout s'il est complet). */
  const persist = () => {
    const pending = newMot.trim() && newDit.trim() ? [{ mot: newMot, dit: newDit }] : [];
    void onCommit(cleanPronList([...draft, ...pending]));
  };
  const { leave, markSaved, sheet } = useLeaveSave({
    value: { draft, newMot: newMot.trim(), newDit: newDit.trim() },
    baseline: { draft: initialPron, newMot: "", newDit: "" },
    active: editing,
    save: persist,
  });
  const save = () => {
    persist();
    markSaved();
    setEditing(false);
    nav.pop();
  };

  const move = (from: number, dir: -1 | 1) => {
    const to = from + dir;
    if (to < 0 || to >= draft.length) return;
    const next = [...draft];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    setDraft(next);
  };

  return (
    <div className="reception-reglages" style={SHELL}>
      <ReglagesPushNav
        title="Prononciation"
        onBack={leave}
        onOk={editing ? save : () => setEditing(true)}
        okLabel={editing ? "OK" : "Modifier"}
      />
      <div
        ref={scrollRef}
        className="reception-reglages__scroll"
        style={{ ...SCROLL, paddingTop: 8 }}
      >
        <section className="reception-reglages__card" style={CARD}>
          {draft.length === 0 ? (
            <p style={{ margin: 0, padding: "12px 16px", color: "#8e8e93", fontSize: 15 }}>
              Aucune prononciation.
            </p>
          ) : (
            draft.map((item, index) => (
              <div
                key={`${index}-${item.mot}`}
                style={{
                  position: "relative",
                  display: "flex",
                  alignItems: editing ? "flex-start" : "center",
                  gap: 8,
                  minHeight: 44,
                  padding: editing ? "6px 12px 6px 8px" : "11px 16px",
                }}
              >
                {editing ? (
                  <>
                    <button
                      type="button"
                      aria-label="Supprimer"
                      onClick={() =>
                        setDraft(draft.filter((_, i) => i !== index))
                      }
                      style={{
                        width: 28,
                        height: 28,
                        marginTop: 4,
                        border: "none",
                        borderRadius: "50%",
                        background: "#ff3b30",
                        color: "#fff",
                        fontSize: 18,
                        lineHeight: 1,
                        cursor: "pointer",
                        flexShrink: 0,
                      }}
                    >
                      −
                    </button>
                    <div
                      style={{
                        flex: 1,
                        minWidth: 0,
                        display: "flex",
                        flexDirection: "column",
                        gap: 6,
                      }}
                    >
                      <input
                        value={item.mot}
                        onChange={(e) => {
                          const next = [...draft];
                          next[index] = {
                            ...item,
                            mot: e.target.value.slice(0, LIMITS.mot),
                          };
                          setDraft(next);
                        }}
                        placeholder="Mot"
                        style={{
                          width: "100%",
                          minWidth: 0,
                          border: "none",
                          fontSize: 17,
                          fontFamily: "inherit",
                          background: "transparent",
                          outline: "none",
                        }}
                      />
                      <input
                        value={item.dit}
                        onChange={(e) => {
                          const next = [...draft];
                          next[index] = {
                            ...item,
                            dit: e.target.value.slice(0, LIMITS.dit),
                          };
                          setDraft(next);
                        }}
                        placeholder="À dire"
                        style={{
                          width: "100%",
                          minWidth: 0,
                          border: "none",
                          fontSize: 15,
                          fontFamily: "inherit",
                          background: "transparent",
                          outline: "none",
                          color: "#3c3c43",
                        }}
                      />
                    </div>
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 2,
                        marginTop: 4,
                      }}
                    >
                      <button
                        type="button"
                        disabled={index === 0}
                        aria-label="Monter"
                        onClick={() => move(index, -1)}
                        style={{
                          border: "none",
                          background: "transparent",
                          color: "#007aff",
                          fontSize: 12,
                          cursor: index === 0 ? "default" : "pointer",
                          opacity: index === 0 ? 0.3 : 1,
                        }}
                      >
                        ▲
                      </button>
                      <button
                        type="button"
                        disabled={index === draft.length - 1}
                        aria-label="Descendre"
                        onClick={() => move(index, 1)}
                        style={{
                          border: "none",
                          background: "transparent",
                          color: "#007aff",
                          fontSize: 12,
                          cursor: index === draft.length - 1 ? "default" : "pointer",
                          opacity: index === draft.length - 1 ? 0.3 : 1,
                        }}
                      >
                        ▼
                      </button>
                    </div>
                  </>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    <span style={{ fontSize: 17, color: "#000" }}>{item.mot}</span>
                    <span style={{ fontSize: 15, color: "#8e8e93" }}>
                      {item.dit}
                    </span>
                  </div>
                )}
                {index < draft.length - 1 ? (
                  <span
                    aria-hidden
                    style={{
                      position: "absolute",
                      right: 0,
                      bottom: 0,
                      left: editing ? 44 : 16,
                      height: 0.5,
                      background: "rgba(60, 60, 67, 0.12)",
                    }}
                  />
                ) : null}
              </div>
            ))
          )}
        </section>
        {editing ? (
          <>
            <section
              className="reception-reglages__card"
              style={{ ...CARD, marginTop: 16 }}
            >
              <ReglageChamp
                label="Mot"
                value={newMot}
                editing
                onChange={(v) => setNewMot(v.slice(0, LIMITS.mot))}
              />
              <ReglageChamp
                label="À dire"
                value={newDit}
                editing
                onChange={(v) => setNewDit(v.slice(0, LIMITS.dit))}
                last
              />
            </section>
            <button
              type="button"
              disabled={draft.length >= LIMITS.prononciations}
              onClick={() => {
                const mot = newMot.trim();
                const dit = newDit.trim();
                if (!mot || !dit) return;
                setDraft([...draft, { mot, dit }]);
                setNewMot("");
                setNewDit("");
              }}
              style={{
                display: "block",
                width: "calc(100% - 32px)",
                margin: "16px 16px 0",
                padding: "12px 16px",
                border: "none",
                borderRadius: 12,
                background: "#007aff",
                color: "#fff",
                fontSize: 17,
                fontWeight: 600,
                cursor: "pointer",
                opacity: draft.length >= LIMITS.prononciations ? 0.4 : 1,
              }}
            >
              Ajouter
            </button>
          </>
        ) : null}
        <p style={FOOTNOTE}>
          Indique comment l’assistante doit prononcer certains mots (nom de l’entreprise, etc.).
        </p>
      </div>
      {sheet}
    </div>
  );
}

function ReglagesTransfertNumeroScreen({
  settings,
  onChange,
}: {
  settings: ReceptionnisteSettings;
  onChange: (next: ReceptionnisteSettings) => void;
}) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const live = useReceptionLive(settings);
  const [editing, setEditing] = useState(false);
  const [initialNumero] = useState(settings.transfert.numero);
  const [numero, setNumero] = useState(settings.transfert.numero);

  /* AD-97 · quitter en mode Modifier enregistre le numéro. */
  const persist = () => {
    const latest = live.getLatest();
    void onChange({
      ...latest,
      transfert: { ...latest.transfert, numero },
    });
  };
  const { leave, markSaved, sheet } = useLeaveSave({
    value: numero,
    baseline: initialNumero,
    active: editing,
    save: persist,
  });
  const save = () => {
    persist();
    markSaved();
    setEditing(false);
    nav.pop();
  };

  return (
    <div className="reception-reglages" style={SHELL}>
      <ReglagesPushNav
        title="Numéro de transfert"
        onBack={leave}
        onOk={editing ? save : () => setEditing(true)}
        okLabel={editing ? "OK" : "Modifier"}
      />
      <div
        ref={scrollRef}
        className="reception-reglages__scroll"
        style={{ ...SCROLL, paddingTop: 8 }}
      >
        <section className="reception-reglages__card" style={CARD}>
          <ReglageChamp
            label="Numéro"
            value={numero}
            editing={editing}
            inputMode="tel"
            onChange={setNumero}
            last
          />
        </section>
      </div>
      {sheet}
    </div>
  );
}

function ReglagesRenvoiAppelScreen({
  settings,
  onChange,
}: {
  settings: ReceptionnisteSettings;
  onChange: (next: ReceptionnisteSettings) => void;
}) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const live = useReceptionLive(settings);
  const actif = live.settings.transfert.renvoiAppelActif;
  return (
    <div className="reception-reglages" style={SHELL}>
      <ReglagesPushNav title="Renvoi d'appel" onBack={() => nav.pop()} />
      <div
        ref={scrollRef}
        className="reception-reglages__scroll"
        style={{ ...SCROLL, paddingTop: 8 }}
      >
        <section className="reception-reglages__card" style={CARD}>
          <ReceptionSwitchRow
            label="Renvoi d'appel"
            checked={actif}
            onChange={(renvoiAppelActif) => {
              const latest = live.getLatest();
              void onChange({
                ...latest,
                transfert: { ...latest.transfert, renvoiAppelActif },
              });
            }}
            last
          />
        </section>
        <p style={FOOTNOTE}>
          Active le renvoi sur ta ligne mobile lorsque l’IA prend le relais ou hors horaires.
        </p>
      </div>
    </div>
  );
}

function CapacitesSummary(s: ReceptionnisteSettings["script"]): string {
  const n =
    (s.peutPrendreRdv ? 1 : 0) +
    (s.peutPrendreMessage ? 1 : 0) +
    (s.peutDonnerPrixIndicatif ? 1 : 0);
  return n > 0 ? `${n} activée${n > 1 ? "s" : ""}` : "Aucune";
}

function faqListSummary(faq: Faq[]): string {
  const n = faq.filter((item) => item.q.trim() && item.r.trim()).length;
  if (n === 0) return "Aucune";
  return n === 1 ? "1 question" : `${n} questions`;
}

function pronListSummary(prons: Pron[]): string {
  const n = prons.filter((item) => item.mot.trim() && item.dit.trim()).length;
  if (n === 0) return "Aucune";
  return n === 1 ? "1 prononciation" : `${n} prononciations`;
}

function cleanFaqList(items: Faq[]): Faq[] {
  return items
    .map((item) => ({
      q: item.q.trim().slice(0, LIMITS.q),
      r: item.r.trim().slice(0, LIMITS.r),
    }))
    .filter((item) => item.q && item.r)
    .slice(0, LIMITS.faq);
}

function cleanPronList(items: Pron[]): Pron[] {
  return items
    .map((item) => ({
      mot: item.mot.trim().slice(0, LIMITS.mot),
      dit: item.dit.trim().slice(0, LIMITS.dit),
    }))
    .filter((item) => item.mot && item.dit)
    .slice(0, LIMITS.prononciations);
}

function ReglagesHome({
  settings,
  onSettingsChange,
  receptionConfig,
  aknoNumber,
  aknoPending,
  metierLabel,
  onReceptionConfigPatch,
}: {
  settings: ReceptionnisteSettings;
  onSettingsChange: (next: ReceptionnisteSettings) => void | Promise<void>;
  receptionConfig: ReceptionConfig;
  aknoNumber: string;
  aknoPending: boolean;
  metierLabel: string;
  onReceptionConfigPatch: (part: Partial<ReceptionConfig>) => void | Promise<void>;
}) {
  const nav = useReglagesNav();
  const { scrollRef, scrollProgress } = useReglagesScroll();
  const modePickRef = useRef<HTMLButtonElement>(null);
  const urgencePickRef = useRef<HTMLButtonElement>(null);
  const retentionPickRef = useRef<HTMLButtonElement>(null);
  const operatorPickRef = useRef<HTMLButtonElement>(null);
  const [modePick, setModePick] = useState<PickAnchor | null>(null);
  const [urgencePick, setUrgencePick] = useState<PickAnchor | null>(null);
  const [retentionPick, setRetentionPick] = useState<PickAnchor | null>(null);
  const [operatorPick, setOperatorPick] = useState<PickAnchor | null>(null);
  const [planId, setPlanId] = useState<PlanId | null>(null);
  const [provisionBusy, setProvisionBusy] = useState(false);
  const [provisionMsg, setProvisionMsg] = useState("");
  useEffect(() => {
    void loadServerPlan().then((p) => setPlanId(normalizePlanId(p)));
  }, []);

  const isLite = planId === "lite";
  const operator = receptionConfig.operator;
  const operatorLabel =
    OPERATORS.find((o) => o.id === operator)?.l ?? "Orange";
  const formattedAkno = aknoNumber ? formatPhonePairs(aknoNumber) : "";
  const telTest = aknoNumber
    ? `tel:${aknoNumber.replace(/\D/g, "")}`
    : undefined;

  // Code d'activation selon le mode : toujours calculé depuis « off » pour rester affiché
  // même quand le renvoi est déjà marqué comme appliqué.
  const activationTarget =
    settings.statut.mode === "a_ma_place" ? "direct" : "fallback";
  const activateSteps = aknoNumber
    ? forwardSteps(operator, aknoNumber, "off", activationTarget)
    : [];
  const activateCode =
    activateSteps.find((st) => st.id === activationTarget)?.code ??
    activateSteps[0]?.code ??
    "";
  // Désactivation : on part de « direct » pour obtenir le code même si forwardApplied vaut « off ».
  const cancelSteps = aknoNumber
    ? forwardSteps(operator, aknoNumber, "direct", "off")
    : [];
  const cancelCode = aknoNumber ? cancelSteps[0]?.code || "##002#" : "";
  const forwardActivationApplied =
    settings.statut.mode === "a_ma_place" ? "direct" : "fallback";

  const requestNumber = () => {
    if (provisionBusy || aknoPending) return;
    void (async () => {
      setProvisionBusy(true);
      setProvisionMsg("");
      const r = await api("/api/account", { action: "provision_number" });
      await reloadAccount();
      setProvisionBusy(false);
      if (r.ok && typeof r.phone === "string" && r.phone) {
        setProvisionMsg("Numéro attribué. Compose le renvoi depuis ton portable.");
        return;
      }
      if (r.pending) {
        setProvisionMsg(
          typeof r.error === "string" && r.error
            ? r.error
            : "Attribution de ton numéro en cours…",
        );
        return;
      }
      setProvisionMsg(
        typeof r.error === "string" && r.error
          ? r.error
          : "Attribution impossible pour le moment.",
      );
    })();
  };

  const openOperatorMenu = () => {
    const el = operatorPickRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setModePick(null);
    setUrgencePick(null);
    setRetentionPick(null);
    setOperatorPick({ top: rect.top, left: rect.left, width: rect.width });
  };

  const open = (key: string, screen: ReactElement) => nav.push(key, screen);

  const patch = (partial: Partial<ReceptionnisteSettings>) => {
    void onSettingsChange({ ...settings, ...partial });
  };
  /* AD-97 · texte validé depuis un sous-écran : appliqué sur les réglages à jour (pas la copie de l'ouverture). */
  const liveHome = useReceptionLive(settings);
  const patchScriptLatest = (partial: Partial<ReceptionnisteSettings["script"]>) => {
    const latest = liveHome.getLatest();
    void onSettingsChange({ ...latest, script: { ...latest.script, ...partial } });
  };

  const openModeMenu = () => {
    const el = modePickRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setUrgencePick(null);
    setRetentionPick(null);
    setModePick({ top: rect.top, left: rect.left, width: rect.width });
  };

  const openUrgenceMenu = () => {
    const el = urgencePickRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setModePick(null);
    setRetentionPick(null);
    setUrgencePick({ top: rect.top, left: rect.left, width: rect.width });
  };

  const openRetentionMenu = () => {
    const el = retentionPickRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setModePick(null);
    setUrgencePick(null);
    setRetentionPick({ top: rect.top, left: rect.left, width: rect.width });
  };

  return (
    <div className="reception-reglages" style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesSubNav
        title="Réglages"
        scrollProgress={scrollProgress}
        editing={false}
        showEditControls={false}
        onEdit={() => {}}
        onCancel={() => {}}
        onSave={() => {}}
      />
      <div ref={scrollRef} className="reception-reglages__scroll" style={SCROLL}>
        <ReglagesLargeTitle opacity={Math.max(0, 1 - scrollProgress)}>
          Réglages
        </ReglagesLargeTitle>

        <section className="reception-reglages__card" style={CARD}>
          <ReceptionSwitchRow
            label="Réceptionniste active"
            checked={receptionConfig.enabled}
            onChange={(enabled) => void onReceptionConfigPatch({ enabled })}
            last
          />
        </section>
        <p style={FOOTNOTE}>
          En pause, l&apos;IA ne répond plus. Tes clients peuvent laisser un message vocal.
        </p>

        <p style={{ ...SECTION_TITLE, marginTop: 24 }}>Mon numéro Akno</p>
        <section className="reception-reglages__card" style={CARD}>
          {isLite ? (
            <ReceptionSettingsNavRow
              label="Mon numéro Akno"
              summary={isNative() ? "Inclus dans les forfaits Standard et Pro" : "Disponible avec Standard ou Pro"}
              icon={<Phone size={17} strokeWidth={2.2} />}
              iconBg="#34c759"
              onPress={() => void openAknoForfaits()}
              last
            />
          ) : !formattedAkno ? (
            <>
              <ReceptionSettingsNavRow
                label="Mon numéro Akno"
                summary={
                  aknoPending || provisionBusy
                    ? "Attribution en cours…"
                    : "Non attribué"
                }
                icon={<Phone size={17} strokeWidth={2.2} />}
                iconBg="#34c759"
                onPress={() => {}}
                last
              />
            </>
          ) : (
            <>
              <ReceptionSettingsNavRow
                label="Numéro Akno"
                summary={formattedAkno}
                valueStyle={{
                  flex: "1 0 auto",
                  whiteSpace: "nowrap",
                  overflow: "visible",
                  textOverflow: "clip",
                  fontSize: 15,
                  fontVariantNumeric: "tabular-nums",
                }}
                icon={<Phone size={17} strokeWidth={2.2} />}
                iconBg="#34c759"
                onPress={() => {}}
              />
              <ReceptionValuePickRow
                buttonRef={operatorPickRef}
                label="Opérateur"
                value={operatorLabel}
                icon={<PhoneForwarded size={17} strokeWidth={2.2} />}
                iconBg="#ff9500"
                onClick={openOperatorMenu}
              />
              {activateCode ? (
                <ReceptionDetailRow
                  label="Activer le renvoi"
                  detail={activateCode}
                  actionLabel="Copier"
                  onAction={() => copyText(activateCode)}
                  confirmLabel="C'est fait"
                  onConfirm={() =>
                    void onReceptionConfigPatch({
                      forwardApplied: forwardActivationApplied,
                    })
                  }
                />
              ) : null}
              {cancelCode ? (
                <ReceptionDetailRow
                  label="Désactiver le renvoi"
                  detail={cancelCode}
                  actionLabel="Copier"
                  onAction={() => copyText(cancelCode)}
                  confirmLabel="C'est fait"
                  onConfirm={() =>
                    void onReceptionConfigPatch({ forwardApplied: "off" })
                  }
                  last={!telTest}
                />
              ) : null}
              {telTest ? (
                <a href={telTest} style={RECEPTION_LINK_BTN}>
                  Appeler pour tester
                </a>
              ) : null}
            </>
          )}
        </section>
        {!isLite && !formattedAkno ? (
          <>
            <button
              type="button"
              disabled={provisionBusy || aknoPending}
              onClick={requestNumber}
              style={RECEPTION_LINK_BTN}
            >
              {provisionBusy || aknoPending
                ? "Attribution en cours…"
                : "Obtenir mon numéro"}
            </button>
            {provisionMsg ? (
              <p style={{ ...FOOTNOTE, color: "#8e8e93" }}>{provisionMsg}</p>
            ) : (
              <p style={FOOTNOTE}>
                Attribution d&apos;un numéro français pour la réceptionniste.
              </p>
            )}
          </>
        ) : isLite ? (
          <p style={FOOTNOTE}>
            La réceptionniste et un numéro dédié sont inclus avec Standard ou
            Pro.
          </p>
        ) : formattedAkno ? (
          <p style={FOOTNOTE}>
            Copie un code puis colle-le dans le clavier Téléphone de ton iPhone
            et appuie sur Appeler.
          </p>
        ) : null}

        <p style={{ ...SECTION_TITLE, marginTop: 24 }}>Statut</p>
        <section className="reception-reglages__card" style={CARD}>
          <ReceptionSwitchRow
            label="L'IA répond aux appels"
            checked={settings.statut.iaRepondAuxAppels}
            onChange={(iaRepondAuxAppels) =>
              patch({ statut: { ...settings.statut, iaRepondAuxAppels } })
            }
          />
          <ReceptionValuePickRow
            buttonRef={modePickRef}
            label="Mode"
            value={RECEPTION_MODE_LABEL[settings.statut.mode]}
            icon={<CircleDot size={17} strokeWidth={2.2} />}
            iconBg="#ff9500"
            onClick={openModeMenu}
          />
        </section>
        <p style={FOOTNOTE}>
          Hors horaires utilise les horaires de l&apos;Agenda.
        </p>

        <p style={{ ...SECTION_TITLE, marginTop: 24 }}>Voix</p>
        <section className="reception-reglages__card" style={CARD}>
          <ReceptionSettingsNavRow
            label="Voix"
            summary={receptionVoiceSummaryLabel(settings.voix.voiceId)}
            icon={<Mic size={17} strokeWidth={2.2} />}
            iconBg="#5856d6"
            onPress={() =>
              open(
                "voix",
                <ReglagesVoixScreen
                  voiceId={settings.voix.voiceId}
                  onPick={(voiceId) =>
                    patch({ voix: { voiceId } })
                  }
                />,
              )
            }
            last
          />
        </section>

        <p style={{ ...SECTION_TITLE, marginTop: 24 }}>Script</p>
        <section className="reception-reglages__card" style={CARD}>
          <ReceptionSettingsNavRow
            label="Message d'accueil"
            summary={textFilledSummary(settings.script.messageAccueil)}
            icon={<MessageSquareText size={17} strokeWidth={2.2} />}
            iconBg="#007aff"
            onPress={() =>
              open(
                "accueil",
                <TextDraftPushed
                  title="Message d'accueil"
                  footnote="Court = mieux. 1 à 2 phrases."
                  initial={settings.script.messageAccueil}
                  onCommit={(messageAccueil) =>
                    patchScriptLatest({ messageAccueil })
                  }
                />,
              )
            }
          />
          <ReceptionSettingsNavRow
            label="Script de la réceptionniste"
            summary={textFilledSummary(receptionConfig.consignes)}
            icon={<Sparkles size={17} strokeWidth={2.2} />}
            iconBg="#007aff"
            onPress={() =>
              open(
                "consignes",
                <ReglagesConsignesScreen
                  initial={receptionConfig.consignes}
                  metierLabel={metierLabel}
                  receptionConfig={receptionConfig}
                  settings={settings}
                  onCommit={(consignes) =>
                    void onReceptionConfigPatch({ consignes })
                  }
                />,
              )
            }
          />
          <ReceptionSettingsNavRow
            label="Ce qu'elle peut faire"
            summary={CapacitesSummary(settings.script)}
            icon={<ListChecks size={17} strokeWidth={2.2} />}
            iconBg="#34c759"
            onPress={() =>
              open(
                "capacites",
                <ReglagesCapacitesScreen
                  settings={settings}
                  onChange={onSettingsChange}
                />,
              )
            }
          />
          <ReceptionSettingsNavRow
            label="Questions à poser"
            summary={String(settings.script.questions.length)}
            icon={<Voicemail size={17} strokeWidth={2.2} />}
            iconBg="#5856d6"
            onPress={() =>
              open(
                "questions",
                <ReglagesQuestionsScreen
                  settings={settings}
                  onChange={onSettingsChange}
                />,
              )
            }
          />
          <ReceptionValuePickRow
            buttonRef={urgencePickRef}
            label="Urgences"
            value={RECEPTION_URGENCE_LABEL[settings.script.urgence]}
            icon={<ShieldAlert size={17} strokeWidth={2.2} />}
            iconBg="#ff3b30"
            onClick={openUrgenceMenu}
          />
          <ReceptionSettingsNavRow
            label="À ne jamais dire"
            summary={textFilledSummary(settings.script.neJamaisDire)}
            icon={<ShieldAlert size={17} strokeWidth={2.2} />}
            iconBg="#8e8e93"
            onPress={() =>
              open(
                "interdits",
                <TextDraftPushed
                  title="À ne jamais dire"
                  footnote="Consignes que l'IA ne doit jamais énoncer au client."
                  initial={settings.script.neJamaisDire}
                  onCommit={(neJamaisDire) =>
                    patchScriptLatest({ neJamaisDire })
                  }
                />,
              )
            }
          />
          <ReceptionSettingsNavRow
            label="Questions fréquentes"
            summary={faqListSummary(receptionConfig.faq)}
            icon={<HelpCircle size={17} strokeWidth={2.2} />}
            iconBg="#ff9500"
            onPress={() =>
              open(
                "faq",
                <ReglagesFaqScreen
                  faq={receptionConfig.faq}
                  onCommit={(faq) => void onReceptionConfigPatch({ faq })}
                />,
              )
            }
          />
          <ReceptionSettingsNavRow
            label="Prononciation"
            summary={pronListSummary(receptionConfig.prononciations)}
            icon={<Languages size={17} strokeWidth={2.2} />}
            iconBg="#5856d6"
            onPress={() =>
              open(
                "prononciation",
                <ReglagesPrononciationScreen
                  prononciations={receptionConfig.prononciations}
                  onCommit={(prononciations) =>
                    void onReceptionConfigPatch({ prononciations })
                  }
                />,
              )
            }
            last
          />
        </section>

        <p style={{ ...SECTION_TITLE, marginTop: 24 }}>Transfert</p>
        <section className="reception-reglages__card" style={CARD}>
          <ReceptionSettingsNavRow
            label="Numéro de transfert"
            summary={settings.transfert.numero.trim() || "Vide"}
            icon={<PhoneForwarded size={17} strokeWidth={2.2} />}
            iconBg="#34c759"
            onPress={() =>
              open(
                "transfert-num",
                <ReglagesTransfertNumeroScreen
                  settings={settings}
                  onChange={onSettingsChange}
                />,
              )
            }
          />
          <ReceptionSettingsNavRow
            label="Renvoi d'appel"
            summary={settings.transfert.renvoiAppelActif ? "Activé" : "Désactivé"}
            icon={<PhoneForwarded size={17} strokeWidth={2.2} />}
            iconBg="#007aff"
            onPress={() =>
              open(
                "renvoi",
                <ReglagesRenvoiAppelScreen
                  settings={settings}
                  onChange={onSettingsChange}
                />,
              )
            }
            last
          />
        </section>

        <p style={{ ...SECTION_TITLE, marginTop: 24 }}>Enregistrement</p>
        <section className="reception-reglages__card" style={CARD}>
          <ReceptionSwitchRow
            label="Enregistrer les appels"
            checked={settings.enregistrement.actif}
            onChange={(actif) =>
              patch({
                enregistrement: { ...settings.enregistrement, actif },
              })
            }
          />
          <ReceptionValuePickRow
            buttonRef={retentionPickRef}
            label="Conservation"
            value={
              RECEPTION_RETENTION_LABEL[settings.enregistrement.conservationJours]
            }
            icon={<Bell size={17} strokeWidth={2.2} />}
            iconBg="#8e8e93"
            onClick={openRetentionMenu}
            last
          />
        </section>
        <p style={FOOTNOTE}>
          Le client est prévenu que l&apos;appel est enregistré.
        </p>
      </div>

      {modePick ? (
        <ReglagesValuePickMenu
          anchor={modePick}
          options={(
            Object.entries(RECEPTION_MODE_LABEL) as [ReceptionMode, string][]
          ).map(([id, label]) => ({ id, label }))}
          onPick={(id) =>
            patch({
              statut: {
                ...settings.statut,
                mode: id as ReceptionMode,
              },
            })
          }
          onClose={() => setModePick(null)}
        />
      ) : null}
      {urgencePick ? (
        <ReglagesValuePickMenu
          anchor={urgencePick}
          options={(
            Object.entries(RECEPTION_URGENCE_LABEL) as [
              ReceptionUrgenceAction,
              string,
            ][]
          ).map(([id, label]) => ({ id, label }))}
          onPick={(id) =>
            patch({
              script: {
                ...settings.script,
                urgence: id as ReceptionUrgenceAction,
              },
            })
          }
          onClose={() => setUrgencePick(null)}
        />
      ) : null}
      {retentionPick ? (
        <ReglagesValuePickMenu
          anchor={retentionPick}
          options={(
            [30, 90, 365] as ReceptionRetentionDays[]
          ).map((id) => ({
            id: String(id),
            label: RECEPTION_RETENTION_LABEL[id],
          }))}
          onPick={(id) =>
            patch({
              enregistrement: {
                ...settings.enregistrement,
                conservationJours: Number(id) as ReceptionRetentionDays,
              },
            })
          }
          onClose={() => setRetentionPick(null)}
        />
      ) : null}
      {operatorPick ? (
        <ReglagesValuePickMenu
          anchor={operatorPick}
          options={OPERATORS.map((o) => ({ id: o.id, label: o.l }))}
          onPick={(id) => {
            if (!isForwardOperator(id)) return;
            void onReceptionConfigPatch({ operator: id });
          }}
          onClose={() => setOperatorPick(null)}
        />
      ) : null}
    </div>
  );
}

export function ReglagesReceptionniste() {
  const account = useAccount();
  // AD-58 · démarrage synchrone depuis le cache mémoire (rempli au préchargement) : plus de saut défaut → réel.
  const cachedRef = useRef<ReceptionLoaded | null | undefined>(undefined);
  if (cachedRef.current === undefined) cachedRef.current = getCachedReception();
  const [loaded, setLoaded] = useState<ReceptionLoaded | null>(cachedRef.current);
  const [settings, setSettings] = useState(() => {
    /* AD-97 · une modification pas encore écrite en base prime sur la copie de la base. */
    const pending = pendingReceptionSettings();
    if (pending) return cloneReceptionnisteSettings(pending);
    return cachedRef.current
      ? settingsFromReception(cachedRef.current)
      : cloneReceptionnisteSettings(DEFAULT_RECEPTIONNISTE_SETTINGS);
  });
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const aknoNumber = account?.integrations.twilio_number || "";
  const aknoPending = !!account?.integrations.twilio_number_pending;
  const [metierLabel, setMetierLabel] = useState("");

  useEffect(() => {
    let active = true;
    void supabase.auth.getSession().then(async ({ data: { session } }) => {
      const id = session?.user?.id;
      if (!id || !active) return;
      const { data } = await supabase
        .from("artisans")
        .select("entreprise_metier")
        .eq("id", id)
        .maybeSingle();
      if (!active) return;
      const raw = (data as { entreprise_metier?: string | null } | null)?.entreprise_metier ?? "";
      setMetierLabel(metierLabelFromRaw(raw));
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void loadReception().then(async (data) => {
      if (!active || !data) return;
      setLoaded(data);
      /* Reprise d'une modification restée non écrite (app fermée, hors ligne). */
      const restored = await resumeReceptionBackups();
      if (!active) return;
      const next = restored ?? pendingReceptionSettings();
      if (next) {
        settingsRef.current = cloneReceptionnisteSettings(next);
        setSettings(settingsRef.current);
        return;
      }
      if (receptionSavesBusy()) return;
      settingsRef.current = settingsFromReception(data);
      setSettings(settingsRef.current);
    });
    /* Chaque écriture réussie : la fiche suit la base, sauf si une saisie plus récente attend encore. */
    const off = onReceptionSaved((data) => {
      if (!active) return;
      setLoaded(data);
      if (!receptionSavesBusy()) {
        settingsRef.current = settingsFromReception(data);
        setSettings(settingsRef.current);
      }
    });
    return () => {
      active = false;
      off();
    };
  }, []);

  /* AD-97 · la valeur reste affichée tout de suite ; l'écriture part en arrière-plan, l'une après
     l'autre, avec nouvel essai automatique en cas d'échec (avant : retour à l'ancienne valeur). */
  const commitSettings = useCallback(async (next: ReceptionnisteSettings) => {
    const merged = cloneReceptionnisteSettings(next);
    settingsRef.current = merged;
    setSettings(merged);
    scheduleReceptionSettingsSave(merged);
  }, []);

  const patchReceptionConfig = useCallback(async (part: Partial<ReceptionConfig>) => {
    setLoaded((prev) => {
      if (!prev) return prev;
      let config: ReceptionConfig = { ...prev.config, ...part };
      if (part.operator && part.operator !== prev.config.operator) {
        config = { ...config, forwardApplied: "" };
      }
      return { ...prev, config };
    });
    scheduleReceptionConfigSave(part);
  }, []);

  const [live] = useState<{ current: ReceptionLive }>(() => ({
    current: { settings, getLatest: () => settingsRef.current },
  }));
  const liveValue: ReceptionLive = { settings, getLatest: live.current.getLatest };

  return (
    <div className="reception-reglages reception-reglages--root">
      <ReceptionLiveContext.Provider value={liveValue}>
      <ReglagesInternalNavHost>
        <ReglagesHome
          settings={settings}
          onSettingsChange={commitSettings}
          receptionConfig={loaded?.config ?? emptyConfig()}
          aknoNumber={aknoNumber}
          aknoPending={aknoPending}
          metierLabel={metierLabel}
          onReceptionConfigPatch={patchReceptionConfig}
        />
      </ReglagesInternalNavHost>
      </ReceptionLiveContext.Provider>
    </div>
  );
}

export default ReglagesReceptionniste;