import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useReducedMotion } from "motion/react";
import { hapticTap } from "../ClientFiche/haptics";
import { clickTourTarget } from "../tour/tourNav";
import { isGuidedTourOpen, requestPremierDevisMission } from "../tour/GuidedTour";
import { isOnboardingPending } from "../../onboarding/onboardingPending";
import { supabase } from "../../lib/supabase";
import {
  PREMIERS_PAS_ORDER,
  fetchPremiersPasFlags,
  premiersPasCompleteKey,
  premiersPasHiddenKey,
  type PremiersPasFlags,
  type PremiersPasStepId,
} from "./premiersPasData";
import "./premiers-pas.css";

const STEP_LABELS: Record<PremiersPasStepId, string> = {
  entreprise: "Compléter les infos entreprise (SIRET et adresse)",
  receptionniste: "Activer la réceptionniste (numéro Akno)",
  client: "Ajouter un premier client",
  devisCree: "Créer un premier devis",
  devisEnvoye: "Envoyer un premier devis",
};

const PREMIERS_PAS_NAV = "akno-premiers-pas-nav";
const PREMIERS_PAS_STEP_DONE = "akno-premiers-pas-step-done";

const SETUP_QUERY_PAGES = new Set(["reception", "agenda", "chantier", "facturation"]);
const SETUP_FLOW_EVENT = "akno-setup-flow";

function isSetupQueryActive(): boolean {
  const setup = new URL(window.location.href).searchParams.get("setup");
  return !!setup && SETUP_QUERY_PAGES.has(setup);
}

function isSetupConfigurationActive(flowOpenFromGate: boolean): boolean {
  if (flowOpenFromGate) return true;
  if (document.querySelector(".reception-setup")) return true;
  return isSetupQueryActive();
}

function isReceptionTabActive(): boolean {
  const active = document.querySelector(
    '.tab-bar__btn--active[data-tour="reception"]',
  );
  return !!active;
}

function countDone(flags: PremiersPasFlags) {
  return PREMIERS_PAS_ORDER.filter((id) => flags[id]).length;
}

function openStepScreen(id: PremiersPasStepId) {
  switch (id) {
    case "entreprise":
      clickTourTarget("compte");
      window.setTimeout(() => {
        window.dispatchEvent(
          new CustomEvent(PREMIERS_PAS_NAV, { detail: { step: "entreprise" } }),
        );
      }, 320);
      break;
    case "receptionniste":
      clickTourTarget("compte");
      window.setTimeout(() => {
        window.dispatchEvent(
          new CustomEvent(PREMIERS_PAS_NAV, {
            detail: { step: "receptionniste" },
          }),
        );
      }, 320);
      break;
    case "client":
      clickTourTarget("reception");
      window.setTimeout(() => {
        document
          .querySelector<HTMLButtonElement>(
            '.top-bar__btn[aria-label="Contacts"]',
          )
          ?.click();
      }, 400);
      break;
    case "devisCree":
      requestPremierDevisMission();
      break;
    case "devisEnvoye":
      clickTourTarget("devis");
      break;
    default:
      break;
  }
}

function ProgressRing({ done, total }: { done: number; total: number }) {
  const r = 12;
  const c = 2 * Math.PI * r;
  const ratio = total > 0 ? done / total : 0;
  const offset = c * (1 - ratio);
  return (
    <span className="premiers-pas-pill__ring" aria-hidden>
      <svg viewBox="0 0 28 28">
        <circle
          className="premiers-pas-pill__ring-bg"
          cx="14"
          cy="14"
          r={r}
        />
        <circle
          className="premiers-pas-pill__ring-fg"
          cx="14"
          cy="14"
          r={r}
          strokeDasharray={c}
          strokeDashoffset={offset}
        />
      </svg>
    </span>
  );
}

export function PremiersPasHost() {
  const reduceMotion = useReducedMotion() ?? false;
  const [userId, setUserId] = useState<string | null>(null);
  const [flags, setFlags] = useState<PremiersPasFlags | null>(null);
  const [hidden, setHidden] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [onReception, setOnReception] = useState(false);
  const [setupActive, setSetupActive] = useState(false);
  const [popStep, setPopStep] = useState<PremiersPasStepId | null>(null);
  const prevFlagsRef = useRef<PremiersPasFlags | null>(null);
  const bravoAutoRef = useRef(false);
  const optimisticTrueRef = useRef(new Set<PremiersPasStepId>());
  const [setupFlowOpen, setSetupFlowOpen] = useState(false);
  const openSetupPagesRef = useRef(new Set<string>());

  const mergePremiersPasFlags = useCallback((fetched: PremiersPasFlags): PremiersPasFlags => {
    const next = { ...fetched };
    for (const id of optimisticTrueRef.current) {
      next[id] = true;
    }
    return next;
  }, []);

  const refresh = useCallback(async (uid: string) => {
    const next = mergePremiersPasFlags(await fetchPremiersPasFlags(uid));
    const prev = prevFlagsRef.current;
    if (prev) {
      for (const id of PREMIERS_PAS_ORDER) {
        if (!prev[id] && next[id]) {
          setPopStep(id);
          void hapticTap("light");
          window.setTimeout(() => setPopStep(null), 280);
          break;
        }
      }
    }
    prevFlagsRef.current = next;
    setFlags(next);
    if (
      countDone(next) >= PREMIERS_PAS_ORDER.length &&
      !bravoAutoRef.current
    ) {
      bravoAutoRef.current = true;
      setPanelOpen(true);
    }
  }, [mergePremiersPasFlags]);

  useEffect(() => {
    void supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return;
      if (isOnboardingPending(user.user_metadata as Record<string, unknown>))
        return;
      setUserId(user.id);
      try {
        setHidden(localStorage.getItem(premiersPasHiddenKey(user.id)) === "1");
        setCompleted(
          localStorage.getItem(premiersPasCompleteKey(user.id)) === "1",
        );
      } catch {
        /* ignore */
      }
      void refresh(user.id);
    });
  }, [refresh]);

  useEffect(() => {
    if (!userId) return;
    const id = window.setInterval(() => void refresh(userId), 8000);
    const onRefresh = () => void refresh(userId);
    window.addEventListener("akno-account-refresh", onRefresh);
    window.addEventListener("akno-refresh", onRefresh);
    return () => {
      clearInterval(id);
      window.removeEventListener("akno-account-refresh", onRefresh);
      window.removeEventListener("akno-refresh", onRefresh);
    };
  }, [userId, refresh]);

  useEffect(() => {
    const tick = () => setTourOpen(isGuidedTourOpen());
    tick();
    const id = window.setInterval(tick, 200);
    const obs = new MutationObserver(tick);
    obs.observe(document.body, { attributes: true, attributeFilter: ["data-akno-guided-tour"] });
    return () => {
      clearInterval(id);
      obs.disconnect();
    };
  }, []);

  useEffect(() => {
    const tick = () => setOnReception(isReceptionTabActive());
    tick();
    const id = window.setInterval(tick, 400);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onFlow = (event: Event) => {
      const detail = (event as CustomEvent<{ open?: boolean; page?: string }>).detail;
      const page = detail?.page;
      if (!page) return;
      if (detail.open) openSetupPagesRef.current.add(page);
      else openSetupPagesRef.current.delete(page);
      setSetupFlowOpen(openSetupPagesRef.current.size > 0);
    };
    window.addEventListener(SETUP_FLOW_EVENT, onFlow);
    return () => window.removeEventListener(SETUP_FLOW_EVENT, onFlow);
  }, []);

  useEffect(() => {
    const tick = () =>
      setSetupActive(isSetupConfigurationActive(setupFlowOpen));
    tick();
    const id = window.setInterval(tick, 200);
    const obs = new MutationObserver(tick);
    obs.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("popstate", tick);
    window.addEventListener("akno-setup-url", tick);
    return () => {
      clearInterval(id);
      obs.disconnect();
      window.removeEventListener("popstate", tick);
      window.removeEventListener("akno-setup-url", tick);
    };
  }, [setupFlowOpen]);

  useEffect(() => {
    const onStepDone = (event: Event) => {
      const step = (event as CustomEvent<{ step?: PremiersPasStepId }>).detail?.step;
      if (!step) return;
      optimisticTrueRef.current.add(step);
      setFlags((prev) => {
        if (!prev || prev[step]) return prev;
        const next = { ...prev, [step]: true };
        prevFlagsRef.current = next;
        setPopStep(step);
        void hapticTap("light");
        window.setTimeout(() => setPopStep(null), 280);
        return next;
      });
    };
    window.addEventListener(PREMIERS_PAS_STEP_DONE, onStepDone);
    return () => window.removeEventListener(PREMIERS_PAS_STEP_DONE, onStepDone);
  }, []);

  const done = flags ? countDone(flags) : 0;
  const total = PREMIERS_PAS_ORDER.length;
  const allDone = done >= total;

  const showPill =
    !!userId &&
    !!flags &&
    !hidden &&
    !completed &&
    !allDone &&
    !tourOpen &&
    onReception &&
    !setupActive &&
    !panelOpen;

  const closePanel = () => {
    setPanelOpen(false);
    if (allDone && userId) {
      setCompleted(true);
      try {
        localStorage.setItem(premiersPasCompleteKey(userId), "1");
      } catch {
        /* quota */
      }
    }
  };

  const hideForever = () => {
    if (!userId) return;
    setHidden(true);
    setPanelOpen(false);
    try {
      localStorage.setItem(premiersPasHiddenKey(userId), "1");
    } catch {
      /* quota */
    }
  };

  if (!userId || !flags) return null;

  return (
  <div
    className={`premiers-pas-host${reduceMotion ? " premiers-pas--reduce-motion" : ""}`}
  >
      {showPill ? (
        <button
          type="button"
          className="premiers-pas-pill"
          aria-label={`Premiers pas, ${done} sur ${total} terminées`}
          onClick={() => setPanelOpen(true)}
        >
          <ProgressRing done={done} total={total} />
          <span>
            Premiers pas {done}/{total}
          </span>
        </button>
      ) : null}

      {panelOpen
        ? createPortal(
            <div
              className={`premiers-pas-panel${reduceMotion ? " premiers-pas--reduce-motion" : ""}`}
              role="dialog"
              aria-modal="true"
              aria-labelledby="premiers-pas-title"
            >
              <header className="premiers-pas-panel__header">
                <h2 id="premiers-pas-title" className="premiers-pas-panel__title">
                  Premiers pas
                </h2>
                <button
                  type="button"
                  className="premiers-pas-panel__close"
                  onClick={closePanel}
                  aria-label="Fermer"
                >
                  Fermer
                </button>
              </header>
              <div className="premiers-pas-panel__scroll">
                {allDone ? (
                  <p className="premiers-pas-panel__bravo">
                    Bravo, tu es prêt
                  </p>
                ) : (
                  <p className="premiers-pas-panel__intro">
                    Cinq actions pour démarrer sereinement avec Akno.
                  </p>
                )}
                <ul className="premiers-pas-list">
                  {PREMIERS_PAS_ORDER.map((id) => {
                    const doneStep = flags[id];
                    return (
                      <li key={id}>
                        <button
                          type="button"
                          className={`premiers-pas-step${doneStep ? " premiers-pas-step--done" : ""}`}
                          onClick={() => {
                            setPanelOpen(false);
                            openStepScreen(id);
                          }}
                          aria-label={`${STEP_LABELS[id]}${doneStep ? ", terminé" : ""}`}
                        >
                          <span
                            className={`premiers-pas-step__mark${popStep === id ? " premiers-pas-step__mark--pop" : ""}`}
                            aria-hidden
                          >
                            {doneStep ? "✓" : ""}
                          </span>
                          <span className="premiers-pas-step__text">
                            {STEP_LABELS[id]}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <button
                  type="button"
                  className="premiers-pas-panel__hide"
                  onClick={hideForever}
                >
                  Masquer
                </button>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}