import { useCallback, useEffect, useState } from "react";
import { Mic, Phone } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { supabase } from "../../lib/supabase";
import { ReglagesReceptionniste } from "../../ReglagesReceptionniste";
import { PushPage } from "../PushPage/PushPage";
import {
  fetchArtisanSetupRow,
  isPageConfigured,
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
  const [reglagesOpen, setReglagesOpen] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);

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

  if (configured !== false) return null;

  return (
    <>
      <div
        className={`setup-gate${reduceMotion ? " setup-gate--reduce-motion" : " setup-gate--enter"}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="setup-gate-title"
        aria-describedby="setup-gate-desc"
      >
        <div className="setup-gate__card">
          <div className="setup-gate__icon-wrap" aria-hidden>
            <Mic className="setup-gate__icon" strokeWidth={2} />
            <Phone className="setup-gate__icon" strokeWidth={2} />
          </div>
          <h2 id="setup-gate-title" className="setup-gate__title">
            Configure ta réceptionniste
          </h2>
          <p id="setup-gate-desc" className="setup-gate__body">
            Choisis sa voix, son message d&apos;accueil et ses horaires. 2
            minutes.
          </p>
          <button
            type="button"
            className="setup-gate__cta"
            onClick={() => setReglagesOpen(true)}
          >
            Configurer
          </button>
        </div>
      </div>
      <PushPage
        open={reglagesOpen}
        onClose={() => {
          setReglagesOpen(false);
          void refresh();
        }}
        title=""
        transparentHeader
      >
        {reglagesOpen ? <ReglagesReceptionniste /> : null}
      </PushPage>
    </>
  );
}