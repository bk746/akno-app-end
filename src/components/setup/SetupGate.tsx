import { useCallback, useEffect, useRef, useState } from "react";
import { Calendar, FileText, HardHat, Phone } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { MOTION_FADE, MOTION_SPRING_SOFT, motionTransitionSoft } from "../../lib/motion";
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
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [gateVisible, setGateVisible] = useState(false);
  const [flowOpen, setFlowOpen] = useState(() =>
    page === "reception" ? readReceptionSetupResume() : false,
  );
  const [leaving, setLeaving] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const blockedRef = useRef(false);
  const rowRef = useRef<ArtisanSetupRow | null>(null);
  const completedLocallyRef = useRef(false);
  const account = useAccount();
  const accountRef = useRef(account);
  accountRef.current = account;
  const [metaPlan, setMetaPlan] = useState<unknown>(null);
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
    setLeaving(false);
  }, []);

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent(SETUP_FLOW_EVENT, { detail: { open: flowOpen, page } }),
    );
  }, [flowOpen, page]);

  const applyRow = useCallback(
    (row: ArtisanSetupRow, uid: string | null) => {
      rowRef.current = row;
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
    if (configured === true) {
      setLeaving(true);
      const id = window.setTimeout(() => setLeaving(false), 250);
      return () => window.clearTimeout(id);
    }
  }, [configured, gateVisible, preview, reduceMotion]);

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

  if (page === "agenda" && configured === false && !gateVisible && !preview && !flowOpen) {
    return null;
  }

  const showGate = preview || gateVisible || leaving;
  if (!showGate && !flowOpen) return null;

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
          initial={{ opacity: 0 }}
          animate={{ opacity: gateAnimVisible ? 1 : 0 }}
          transition={reduceMotion ? MOTION_FADE : { duration: 0.25, ease: [0.25, 0.1, 0.25, 1] }}
        >
          <motion.div
            className="setup-gate__card"
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1 }}
            transition={
              reduceMotion
                ? MOTION_FADE
                : { ...MOTION_SPRING_SOFT, delay: 0.25 }
            }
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
      {flowOpen && page === "reception" ? (
        <ReceptionSetupFlow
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
          onClose={() => setFlowOpen(false)}
          onSaved={() => {
            markPageConfigured();
            setFlowOpen(false);
            void refresh();
          }}
        />
      ) : null}
    </>
  );
}