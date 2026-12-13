import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { ChevronRight } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { hapticTap } from "../ClientFiche/haptics";
import { clickTourTarget } from "../tour/tourNav";
import { isGuidedTourOpen, requestPremierDevisMission } from "../tour/GuidedTour";
import { isOnboardingPending } from "../../onboarding/onboardingPending";
import { supabase } from "../../lib/supabase";
import { useAccount } from "../../lib/accountApi";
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
export const PREMIERS_PAS_STEP_DONE = "akno-premiers-pas-step-done";

const SETUP_QUERY_PAGES = new Set(["reception", "agenda", "chantier", "facturation"]);
const SETUP_FLOW_EVENT = "akno-setup-flow";

const EMPTY_FLAGS: PremiersPasFlags = {
  entreprise: false,
  receptionniste: false,
  client: false,
  devisCree: false,
  devisEnvoye: false,
};

function premiersPasLocalDoneKey(userId: string) {
  return `akno_premiers_pas_done_${userId}`;
}

type LocalDoneMap = Partial<Record<PremiersPasStepId, boolean>>;

function readLocalDone(userId: string): LocalDoneMap {
  try {
    const raw = localStorage.getItem(premiersPasLocalDoneKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as LocalDoneMap;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function persistPremiersPasStepDone(userId: string, step: PremiersPasStepId) {
  const local = readLocalDone(userId);
  local[step] = true;
  try {
    localStorage.setItem(premiersPasLocalDoneKey(userId), JSON.stringify(local));
  } catch {
    /* quota */
  }
}

type ApplyStepDoneFn = (step: PremiersPasStepId, uid: string) => void;
let applyPremiersPasStepDone: ApplyStepDoneFn | null = null;

/** Persiste (clé auth) et met à jour le provider sans passer par le seul événement window. */
export async function notifyPremiersPasStepDone(step: PremiersPasStepId) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const uid = session?.user?.id;
  if (!uid) return;
  persistPremiersPasStepDone(uid, step);
  applyPremiersPasStepDone?.(step, uid);
  window.dispatchEvent(
    new CustomEvent(PREMIERS_PAS_STEP_DONE, { detail: { step } }),
  );
}

function applyLocalDone(userId: string, flags: PremiersPasFlags): PremiersPasFlags {
  const local = readLocalDone(userId);
  const next = { ...flags };
  for (const id of PREMIERS_PAS_ORDER) {
    if (local[id]) next[id] = true;
  }
  return next;
}

function isSetupQueryActive(): boolean {
  const setup = new URL(window.location.href).searchParams.get("setup");
  return !!setup && SETUP_QUERY_PAGES.has(setup);
}

function isSetupConfigurationActive(flowOpenFromGate: boolean): boolean {
  if (flowOpenFromGate) return true;
  if (document.querySelector(".reception-setup")) return true;
  return isSetupQueryActive();
}

/** AD-51 · en Lite, la réceptionniste n'est pas incluse : l'étape est retirée de la liste (plus de 4/5 bloqué). */
export function premiersPasSteps(lite: boolean): PremiersPasStepId[] {
  return lite ? PREMIERS_PAS_ORDER.filter((id) => id !== "receptionniste") : [...PREMIERS_PAS_ORDER];
}

function countDone(flags: PremiersPasFlags, steps: readonly PremiersPasStepId[]) {
  return steps.filter((id) => flags[id]).length;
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
    <span className="premiers-pas-ring" aria-hidden>
      <svg viewBox="0 0 28 28">
        <circle className="premiers-pas-ring__bg" cx="14" cy="14" r={r} />
        <circle
          className="premiers-pas-ring__fg"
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

type PremiersPasContextValue = {
  showReceptionRow: boolean;
  done: number;
  total: number;
  flags: PremiersPasFlags | null;
  openPanel: () => void;
};

const PremiersPasContext = createContext<PremiersPasContextValue | null>(null);

function usePremiersPasContext() {
  return useContext(PremiersPasContext);
}

export function PremiersPasReceptionRow() {
  const ctx = usePremiersPasContext();
  if (!ctx?.showReceptionRow) return null;

  const { done, total, openPanel } = ctx;
  return (
    <div className="premiers-pas-reception">
      <button
        type="button"
        className="premiers-pas-reception-row"
        aria-label={`Premiers pas, ${done} sur ${total} terminées`}
        onClick={openPanel}
      >
        <ProgressRing done={done} total={total} />
        <span className="premiers-pas-reception-row__labels">
          <span className="premiers-pas-reception-row__title">Premiers pas</span>
          <span className="premiers-pas-reception-row__meta">
            {done} sur {total}
          </span>
        </span>
        <ChevronRight
          className="premiers-pas-reception-row__chevron"
          size={20}
          strokeWidth={2.2}
          aria-hidden
        />
      </button>
    </div>
  );
}

type PremiersPasProviderProps = {
  children: ReactNode;
};

export function PremiersPasProvider({ children }: PremiersPasProviderProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const [userId, setUserId] = useState<string | null>(null);
  const [flags, setFlags] = useState<PremiersPasFlags | null>(null);
  const [hidden, setHidden] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [setupActive, setSetupActive] = useState(false);
  const [popStep, setPopStep] = useState<PremiersPasStepId | null>(null);
  const prevFlagsRef = useRef<PremiersPasFlags | null>(null);
  const optimisticTrueRef = useRef(new Set<PremiersPasStepId>());
  const [setupFlowOpen, setSetupFlowOpen] = useState(false);
  const openSetupPagesRef = useRef(new Set<string>());

  const mergePremiersPasFlags = useCallback(
    (fetched: PremiersPasFlags, uid: string): PremiersPasFlags => {
      let next = applyLocalDone(uid, fetched);
      for (const id of optimisticTrueRef.current) {
        next[id] = true;
      }
      return next;
    },
    [],
  );

  const applyStepDone = useCallback((step: PremiersPasStepId, uid: string) => {
    optimisticTrueRef.current.add(step);
    persistPremiersPasStepDone(uid, step);
    setFlags((prev) => {
      const base = prev ?? applyLocalDone(uid, EMPTY_FLAGS);
      if (base[step]) return base;
      const next = { ...base, [step]: true };
      prevFlagsRef.current = next;
      setPopStep(step);
      void hapticTap("light");
      window.setTimeout(() => setPopStep(null), 280);
      return next;
    });
  }, []);

  useEffect(() => {
    applyPremiersPasStepDone = applyStepDone;
    return () => {
      applyPremiersPasStepDone = null;
    };
  }, [applyStepDone]);

  const refresh = useCallback(
    async (uid: string) => {
      const next = mergePremiersPasFlags(await fetchPremiersPasFlags(uid), uid);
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
    },
    [mergePremiersPasFlags],
  );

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

  /* Perf · sondage toutes les 8 s seulement app au premier plan et tant que les premiers pas ne sont pas
     terminés ; rafraîchissement immédiat au retour au premier plan. */
  const pollDoneRef = useRef(false);
  useEffect(() => {
    if (!userId) return;
    let id: number | undefined;
    const stop = () => {
      if (id !== undefined) window.clearInterval(id);
      id = undefined;
    };
    const start = () => {
      if (id !== undefined || pollDoneRef.current) return;
      id = window.setInterval(() => {
        if (pollDoneRef.current) {
          stop();
          return;
        }
        void refresh(userId);
      }, 8000);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        if (pollDoneRef.current) return;
        void refresh(userId);
        start();
      } else {
        stop();
      }
    };
    if (document.visibilityState === "visible") start();
    document.addEventListener("visibilitychange", onVisibility);
    const onRefresh = () => void refresh(userId);
    window.addEventListener("akno-account-refresh", onRefresh);
    window.addEventListener("akno-refresh", onRefresh);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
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
      if (!step || !userId) return;
      applyStepDone(step, userId);
    };
    window.addEventListener(PREMIERS_PAS_STEP_DONE, onStepDone);
    return () => window.removeEventListener(PREMIERS_PAS_STEP_DONE, onStepDone);
  }, [userId, applyStepDone]);

  const account = useAccount();
  const isLite =
    !!account?.entitlements.billingEnabled &&
    !account.entitlements.override &&
    account.entitlements.aknoPlan === "lite";
  const steps = premiersPasSteps(isLite);
  const done = flags ? countDone(flags, steps) : 0;
  const total = steps.length;
  const allDone = done >= total;
  // Toutes les étapes faites : plus besoin de sonder le serveur (les événements akno-refresh restent écoutés).
  pollDoneRef.current = allDone || completed;

  const showReceptionRow =
    !!userId &&
    !!flags &&
    !hidden &&
    !completed &&
    !allDone &&
    !tourOpen &&
    !setupActive;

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

  const ctxValue: PremiersPasContextValue = {
    showReceptionRow,
    done,
    total,
    flags,
    openPanel: () => setPanelOpen(true),
  };

  return (
    <PremiersPasContext.Provider value={ctxValue}>
      {children}
      {userId && flags && panelOpen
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
                  <p className="premiers-pas-panel__bravo">Bravo, tu es prêt</p>
                ) : (
                  <p className="premiers-pas-panel__intro">
                    Cinq actions pour démarrer sereinement avec Akno.
                  </p>
                )}
                <ul className="premiers-pas-list">
                  {steps.map((id) => {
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
    </PremiersPasContext.Provider>
  );
}

/** @deprecated Utiliser PremiersPasProvider */
export function PremiersPasHost() {
  return null;
}