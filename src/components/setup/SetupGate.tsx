import { useCallback, useEffect, useRef, useState } from "react";
import { Phone } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { MOTION_FADE, MOTION_SPRING_SOFT, motionTransitionSoft } from "../../lib/motion";
import { supabase } from "../../lib/supabase";
import { ReceptionSetupFlow } from "./ReceptionSetupFlow";
import {
  clearReceptionSetupResume,
  fetchArtisanSetupRow,
  isPageConfigured,
  isReceptionSetupPreview,
  readReceptionSetupResume,
  subscribeArtisanSetup,
  type SetupPageId,
} from "./setupStatus";
import "./SetupGate.css";

type SetupGateProps = {
  page: SetupPageId;
};

export function SetupGate({ page }: SetupGateProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [flowOpen, setFlowOpen] = useState(() => readReceptionSetupResume());
  const [leaving, setLeaving] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const blockedRef = useRef(false);

  const applyRow = useCallback(
    (row: { reception_config: unknown; message_accueil: string | null }) => {
      setConfigured(isPageConfigured(page, row));
    },
    [page],
  );

  const refresh = useCallback(async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const id = session?.user?.id ?? null;
    setUserId(id);
    if (!id) {
      setConfigured(true);
      return;
    }
    const row = await fetchArtisanSetupRow(id);
    if (!row) {
      setConfigured(false);
      return;
    }
    applyRow(row);
  }, [applyRow]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!userId) return;
    return subscribeArtisanSetup(userId, applyRow);
  }, [userId, applyRow]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  const preview = isReceptionSetupPreview(userId);
  const resumeNumber = readReceptionSetupResume();

  useEffect(() => {
    if (configured === false) blockedRef.current = true;
    if (configured !== true || preview || !blockedRef.current || reduceMotion) return;
    setLeaving(true);
    const id = window.setTimeout(() => setLeaving(false), 250);
    return () => window.clearTimeout(id);
  }, [configured, preview, reduceMotion]);

  useEffect(() => {
    if (preview || resumeNumber) setFlowOpen(true);
  }, [preview, resumeNumber]);

  const showGate = preview || configured === false || leaving;
  if (!showGate && !flowOpen) return null;

  const gateVisible = showGate && !leaving;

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
          animate={{ opacity: gateVisible ? 1 : 0 }}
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
              <Phone className="setup-gate__icon" strokeWidth={1.75} />
            </div>
            <h2 id="setup-gate-title" className="setup-gate__title">
              Configure ta réceptionniste
            </h2>
            <p id="setup-gate-desc" className="setup-gate__body">
              Choisis sa voix, son message d&apos;accueil et ses horaires. 2
              minutes.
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
      {flowOpen ? (
        <ReceptionSetupFlow
          resumeAtNumber={resumeNumber}
          onClose={() => {
            clearReceptionSetupResume();
            setFlowOpen(false);
          }}
          onSaved={() => {
            clearReceptionSetupResume();
            setFlowOpen(false);
            void refresh();
          }}
        />
      ) : null}
    </>
  );
}