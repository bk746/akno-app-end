import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence } from "motion/react";
import { Calendar, FileText, HardHat, Phone } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { MOTION_FADE, MOTION_SPRING_SOFT, motionTransitionSoft } from "../../lib/motion";
import { peekStoredSession } from "../../lib/sessionUser";
import { supabase } from "../../lib/supabase";
import { useAccount } from "../../lib/accountApi";
import { AgendaSetupFlow } from "./AgendaSetupFlow";
import { ChantierSetupFlow } from "./ChantierSetupFlow";
import { FacturationSetupFlow } from "./FacturationSetupFlow";
import { ReceptionSetupFlow } from "./ReceptionSetupFlow";
import {
  clearReceptionSetupResume,
  fetchArtisanSetupRow,
  isPageConfigured,
  isSetupPreview,
  peekArtisanSetupRow,
  rememberArtisanSetupRow,
  readReceptionSetupResume,
  receptionIncludedFor,
  shouldShowSetupGate,
  subscribeArtisanSetup,
  type ArtisanSetupRow,
  type SetupPageId,
} from "./setupStatus";
import "./SetupGate.css";

type SetupGateProps = {
  page: SetupPageId;
};

function clearSetupQueryFromUrl(page: SetupPageId) {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (url.searchParams.get("setup") !== page) return;
  url.searchParams.delete("setup");
  const next = `${url.pathname}${url.search}${url.hash}`;
  window.history.replaceState(window.history.state, "", next);
  window.dispatchEvent(new Event("akno-setup-url"));
}

const SETUP_FLOW_EVENT = "akno-setup-flow";

/** AD-103 · pages dont la carte « Configure… » a déjà été affichée pendant cette session : elle ne rejoue
    plus son entrée (retour d'une configuration, remontage de l'onglet…). */
const gateAlreadyShown = new Set<SetupPageId>();

type StoredSessionLike = {
  user?: { id?: string; user_metadata?: Record<string, unknown> };
} | null;

/** État de la carte connu tout de suite (session et réglages en cache) : pas d'état vide puis carte en retard. */
function initialGateState(page: SetupPageId, account: Parameters<typeof receptionIncludedFor>[0]) {
  const stored = peekStoredSession<StoredSessionLike>();
  const uid = stored?.user?.id ?? null;
  const metaPlan = stored?.user?.user_metadata?.plan ?? null;
  const row = peekArtisanSetupRow(uid);
  if (!uid || !row) {
    return { uid, metaPlan, configured: null as boolean | null, gateVisible: false };
  }
  const preview = isSetupPreview(uid, page);
  return {
    uid,
    metaPlan,
    configured: isPageConfigured(page, row) as boolean | null,
    gateVisible: shouldShowSetupGate(page, row, preview, receptionIncludedFor(account, metaPlan)),
  };
}

const GATE_META: Record<
  Extract<SetupPageId, "reception" | "agenda" | "chantier" | "facturation">,
  { Icon: typeof Phone; title: string; body: string }
> = {
  reception: {
    Icon: Phone,
    title: "Configure ta réceptionniste",
    body: "Choisis sa voix, son message d'accueil et ses horaires. 2 minutes.",
  },
  agenda: {
    Icon: Calendar,
    title: "Configure ton agenda",
    body: "Tes horaires, tes rendez-vous et les rappels clients. 2 minutes.",
  },
  facturation: {
    Icon: FileText,
    title: "Configure ta facturation",
    body: "Ton entreprise, tes devis conformes et tes relances. 5 minutes.",
  },
  chantier: {
    Icon: HardHat,
    title: "Configure tes chantiers",
    body: "Ton métier et ta zone sur la carte. 3 minutes.",
  },
};

export function SetupGate({ page }: SetupGateProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const account = useAccount();
  const [initial] = useState(() => initialGateState(page, account));
  const [configured, setConfigured] = useState<boolean | null>(initial.configured);
  const [gateVisible, setGateVisible] = useState(initial.gateVisible);
  const [flowOpen, setFlowOpen] = useState(() =>
    page === "reception" ? readReceptionSetupResume() : false,
  );
  const [leaving, setLeaving] = useState(false);
  /** Configuration encore à l'écran (animation de fermeture en cours) : on garde le composant monté. */
  const [flowMounted, setFlowMounted] = useState(flowOpen);
  useEffect(() => {
    if (flowOpen) setFlowMounted(true);
  }, [flowOpen]);
  const [userId, setUserId] = useState<string | null>(initial.uid);
  const blockedRef = useRef(false);
  const rowRef = useRef<ArtisanSetupRow | null>(peekArtisanSetupRow(initial.uid));
  const completedLocallyRef = useRef(false);
  /* Carte déjà connue au premier rendu, ou déjà vue pendant la session : affichée telle quelle,
     sans animation d'entrée. Sinon (réglages découverts après coup) : fondu doux. */
  const skipEntryRef = useRef(initial.gateVisible || gateAlreadyShown.has(page));
  const reduceMotionRef = useRef(reduceMotion);
  reduceMotionRef.current = reduceMotion;
  const accountRef = useRef(account);
  accountRef.current = account;
  const [metaPlan, setMetaPlan] = useState<unknown>(initial.metaPlan);
  const receptionIncluded = receptionIncludedFor(account, metaPlan);
  const receptionIncludedRef = useRef(receptionIncluded);
  receptionIncludedRef.current = receptionIncluded;

  const preview = isSetupPreview(userId, page);
  const resumeNumber = page === "reception" ? readReceptionSetupResume() : false;
  const meta = GATE_META[page as keyof typeof GATE_META] ?? null;

  const markPageConfigured = useCallback(() => {
    completedLocallyRef.current = true;
    setConfigured(true);
    setGateVisible(false);
    // AD-103 · la carte s'efface en fondu pendant que la configuration se referme (plus de coupure sèche).
    setLeaving(!reduceMotionRef.current);
  }, []);

  useEffect(() => {
    if (!leaving) return;
    const id = window.setTimeout(() => setLeaving(false), 320);
    return () => window.clearTimeout(id);
  }, [leaving]);

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent(SETUP_FLOW_EVENT, { detail: { open: flowOpen, page } }),
    );
  }, [flowOpen, page]);

  const applyRow = useCallback(
    (row: ArtisanSetupRow, uid: string | null) => {
      rowRef.current = row;
      if (uid) rememberArtisanSetupRow(uid, row);
      const previewNow = isSetupPreview(uid, page);
      const configuredNow = isPageConfigured(page, row);
      if (completedLocallyRef.current && configuredNow) {
        completedLocallyRef.current = false;
      }
      const showGate =
        !completedLocallyRef.current &&
        shouldShowSetupGate(page, row, previewNow, receptionIncludedRef.current);
      setConfigured(completedLocallyRef.current || configuredNow);
      setGateVisible(showGate);
    },
    [page],
  );

  const refresh = useCallback(async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const id = session?.user?.id ?? null;
    setUserId(id);
    const plan = session?.user?.user_metadata?.plan;
    setMetaPlan(plan);
    receptionIncludedRef.current = receptionIncludedFor(accountRef.current, plan);
    if (!id) {
      setConfigured(true);
      setGateVisible(false);
      return;
    }
    const row = await fetchArtisanSetupRow(id);
    if (!row) {
      setConfigured(false);
      setGateVisible((page === "reception" && receptionIncludedRef.current) || preview);
      return;
    }
    applyRow(row, id);
  }, [applyRow, page, preview]);

  // AD-53 · forfait connu (ou changé) après coup : on réapplique la règle sans refaire la requête.
  useEffect(() => {
    if (rowRef.current) applyRow(rowRef.current, userId);
  }, [receptionIncluded, applyRow, userId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!userId) return;
    return subscribeArtisanSetup(userId, (row) => applyRow(row, userId));
  }, [userId, applyRow]);


  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  useEffect(() => {
    if (gateVisible) blockedRef.current = true;
    if (!gateVisible || preview || !blockedRef.current || reduceMotion) return;
    if (configured === true) setLeaving(true);
  }, [configured, gateVisible, preview, reduceMotion]);

  const gateOnScreen = preview || gateVisible;
  useEffect(() => {
    if (gateOnScreen) gateAlreadyShown.add(page);
  }, [gateOnScreen, page]);

  useEffect(() => {
    if (resumeNumber) setFlowOpen(true);
  }, [resumeNumber]);

  if (
    page !== "reception" &&
    page !== "agenda" &&
    page !== "chantier" &&
    page !== "facturation"
  ) {
    return null;
  }
  if (!meta) return null;

  if (page === "agenda" && configured === false && !gateVisible && !preview && !flowOpen && !flowMounted) {
    return null;
  }

  const showGate = preview || gateVisible || leaving;
  if (!showGate && !flowOpen && !flowMounted) return null;

  const gateAnimVisible = showGate && !leaving;
  const { Icon } = meta;

  return (
    <>
      {showGate ? (
        <motion.div
          className={`setup-gate${reduceMotion ? " setup-gate--reduce-motion" : ""}`}
          role="dialog"
          aria-modal="true"
          aria-labelledby="setup-gate-title"
          aria-describedby="setup-gate-desc"
          initial={skipEntryRef.current ? false : { opacity: 0 }}
          animate={{ opacity: gateAnimVisible ? 1 : 0 }}
          transition={reduceMotion ? MOTION_FADE : { duration: 0.28, ease: [0.25, 0.1, 0.25, 1] }}
        >
          <motion.div
            className="setup-gate__card"
            initial={
              skipEntryRef.current
                ? false
                : reduceMotion
                  ? { opacity: 0 }
                  : { opacity: 0, scale: 0.96 }
            }
            animate={
              reduceMotion || !gateAnimVisible
                ? { opacity: gateAnimVisible ? 1 : 0 }
                : { opacity: 1, scale: 1 }
            }
            transition={reduceMotion ? MOTION_FADE : MOTION_SPRING_SOFT}
          >
            <div className="setup-gate__icon-wrap" aria-hidden>
              <Icon className="setup-gate__icon" strokeWidth={1.75} />
            </div>
            <h2 id="setup-gate-title" className="setup-gate__title">
              {meta.title}
            </h2>
            <p id="setup-gate-desc" className="setup-gate__body">
              {meta.body}
            </p>
            <motion.button
              type="button"
              className="setup-gate__cta"
              whileTap={reduceMotion ? undefined : { scale: 0.97 }}
              transition={motionTransitionSoft(reduceMotion)}
              onClick={() => setFlowOpen(true)}
            >
              Commencer
            </motion.button>
          </motion.div>
        </motion.div>
      ) : null}
      {/* AD-103 · la configuration se referme en glissant vers le bas (plus de disparition d'un coup). */}
      <AnimatePresence onExitComplete={() => setFlowMounted(false)}>
      {flowOpen && page === "reception" ? (
        <ReceptionSetupFlow
          key="reception-flow"
          resumeAtNumber={resumeNumber}
          onClose={() => {
            clearReceptionSetupResume();
            setFlowOpen(false);
          }}
          onSaved={() => {
            clearSetupQueryFromUrl("reception");
            clearReceptionSetupResume();
            markPageConfigured();
            setFlowOpen(false);
            void refresh();
          }}
        />
      ) : null}
      {flowOpen && page === "agenda" ? (
        <AgendaSetupFlow
          key="agenda-flow"
          onClose={() => setFlowOpen(false)}
          onSaved={() => {
            clearSetupQueryFromUrl("agenda");
            markPageConfigured();
            setFlowOpen(false);
            void refresh();
          }}
        />
      ) : null}
      {flowOpen && page === "facturation" ? (
        <FacturationSetupFlow
          key="facturation-flow"
          onClose={() => setFlowOpen(false)}
          onSaved={() => {
            markPageConfigured();
            setFlowOpen(false);
            void refresh();
          }}
        />
      ) : null}
      {flowOpen && page === "chantier" ? (
        <ChantierSetupFlow
          key="chantier-flow"
          onClose={() => setFlowOpen(false)}
          onSaved={() => {
            markPageConfigured();
            setFlowOpen(false);
            void refresh();
          }}
        />
      ) : null}
      </AnimatePresence>
    </>
  );
}