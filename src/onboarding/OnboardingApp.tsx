import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { createPortal, flushSync } from "react-dom";
import { motion, useReducedMotion } from "motion/react";
import { supabase } from "../lib/supabase";
import { webOrigin } from "../lib/native";
import { setTopColor } from "../lib/statusBarColor";
import { isSamePasswordError, mapAuthError } from "./authErrors";
import { dismissKeyboardAndWait } from "./keyboardDismiss";
import { installIosDocumentScrollLock } from "./iosDocumentScrollLock";
import { computeKeyboardInset, revealFocusedField } from "./keyboardInset";
import { keyboardHeight, moveWithKeyboard, onKeyboardChange } from "../lib/keyboard";
import { isNative } from "../lib/native";
import { iapAvailable } from "../lib/iap";
import {
  ONBOARDING_PHONE_STORAGE_KEY,
  isOnboardingPending,
} from "./onboardingPending";
import { OnboardingWelcomeExit } from "./OnboardingWelcomeExit";
import { OnboardingFrame, OnboardingScreen } from "./OnboardingScreen";
import { ObPanelSnapshotsContext } from "./OnboardingStack";
import { SignupPasswordScreen } from "./SignupPasswordScreen";
import { lightHaptic, OB_IOS_NAV_SPRING, OB_REDUCED_NAV_FADE } from "./onboardingMotion";
import { OtpCodeInput, type OtpCodeInputHandle } from "./OtpCodeInput";
import {
  formatFrenchPhoneDisplay,
  isValidEmail,
  isValidFrenchMobile,
  parsePhoneInput,
  toE164French,
} from "./phoneUtils";
import type { AuthSession } from "./supabaseClient";
import {
  Questionnaire,
  type QuestionnaireState,
} from "./Questionnaire";
import {
  bootFlowScreen,
  isPastPasswordStep,
  ONBOARDING_FLOW_SCREEN_TOTAL,
  progressIndexForFlowScreen,
  resolveQuestionnaireResumeStep,
  resolveResumeScreen,
  resumeScreenToFlowScreen,
} from "./questionnaireSteps";
import {
  completeOnboarding,
  fetchArtisanEntrepriseFields,
  recordCgvAcceptance,
  fetchArtisanOnboardingProfile,
  saveQuestionnaireMetadata,
  signInWithOtpEmail,
  signInWithPassword,
  updateArtisanEntreprise,
  updateArtisanIdentity,
  updateArtisanMetier,
  updateArtisanTelephone,
  updateOnboardingStep,
  updateUserPassword,
  verifyEmailOtp,
} from "./supabaseClient";
import { EntrepriseScreen, type EntrepriseSubmitPayload } from "./Entreprise";
import { resolveFormeJuridique } from "./natureJuridique";
import { isValidSiret } from "./siretUtils";
import { VerifEntrepriseScreen } from "./VerifEntreprise";
import ReceptionBot from "../components/BotHeader/ReceptionBot";
import { ForfaitsScreen } from "./Forfaits";
import { OnboardingSecurityScreen } from "./OnboardingSecurityScreen";
import type { PlanId, PlanPeriode } from "./plans";
import { normalizePlanId, planStatutFor } from "./plans";
import { lockConfigured } from "../lib/lock";
import "./OnboardingLayout.css";
import "./OnboardingScreen.css";
import "./Questionnaire.css";
import "./Entreprise.css";
import "./VerifEntreprise.css";
import "./Forfaits.css";
import "./OnboardingSecurity.css";

type ScreenId =
  | "signup-email"
  | "signup-phone"
  | "signup-otp"
  | "signup-password"
  | "login"
  | "questionnaire"
  | "entreprise"
  | "verif"
  | "forfaits"
  | "security";

const USE_ANOTHER_EMAIL_SCREENS: ScreenId[] = ["signup-password"];

const BACKGROUND_RETRY_MS = [0, 900, 2200];

function shouldShowVerifEntreprise(payload: EntrepriseSubmitPayload): boolean {
  if (!isValidSiret(payload.siret)) return false;
  return Boolean(
    payload.nom.trim() ||
      payload.adresse.trim() ||
      payload.cpVille.trim() ||
      payload.forme.trim() ||
      payload.ape.trim(),
  );
}

const EMPTY_ENTREPRISE_DRAFT: EntrepriseSubmitPayload = {
  siret: "",
  nom: "",
  adresse: "",
  cpVille: "",
  forme: "",
  ape: "",
};

/** AD-52 · message affiché sur l'écran Forfaits au retour d'un paiement annulé. */
export const CHECKOUT_CANCEL_HINT =
  "Paiement annulé, rien n'a été débité. Tu peux réessayer ou choisir un autre forfait.";

const CHECKOUT_POLL_MS = 2000;
const CHECKOUT_POLL_MAX_MS = 30000;
const CHECKOUT_SESSION_STORAGE_KEY = "akno_onboarding_checkout_session_id";

type CheckoutUrlState = {
  checkout?: "success" | "cancel";
  sessionId?: string;
};

function persistCheckoutSessionId(sessionId: string) {
  try {
    localStorage.setItem(CHECKOUT_SESSION_STORAGE_KEY, sessionId);
  } catch {
    /* quota / private mode */
  }
}

function readStoredCheckoutSessionId(): string | null {
  try {
    return localStorage.getItem(CHECKOUT_SESSION_STORAGE_KEY);
  } catch {
    return null;
  }
}

function clearStoredCheckoutSessionId() {
  try {
    localStorage.removeItem(CHECKOUT_SESSION_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

function consumeCheckoutQuery(): CheckoutUrlState {
  if (typeof window === "undefined") return {};
  const params = new URLSearchParams(window.location.search);
  const checkout = params.get("checkout");
  if (checkout !== "success" && checkout !== "cancel") return {};
  const sessionId = params.get("session_id");
  if (checkout === "success" && sessionId) {
    persistCheckoutSessionId(sessionId);
  }
  const url = new URL(window.location.href);
  url.searchParams.delete("checkout");
  url.searchParams.delete("session_id");
  const next =
    url.pathname +
    (url.searchParams.toString() ? `?${url.searchParams}` : "") +
    url.hash;
  window.history.replaceState(window.history.state, "", next);
  return {
    checkout,
    sessionId: sessionId || undefined,
  };
}

async function fetchPlanStatutAfterRefresh(): Promise<string | undefined> {
  await supabase.auth.refreshSession();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const statut = user?.user_metadata?.plan_statut;
  return typeof statut === "string" ? statut : undefined;
}

async function postStripeCheckoutConfirm(sessionId: string): Promise<boolean> {
  const {
    data: { session: liveSession },
  } = await supabase.auth.getSession();
  const accessToken = liveSession?.access_token;
  if (!accessToken) return false;
  try {
    const res = await fetch("/api/stripe-confirm", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ session_id: sessionId }),
    });
    if (!res.ok) return false;
    const body = (await res.json().catch(() => null)) as {
      plan_statut?: unknown;
    } | null;
    return body?.plan_statut === "actif";
  } catch {
    return false;
  }
}

function forfaitsPrefsFromMeta(
  meta: Record<string, unknown>,
): { plan: PlanId; billing: PlanPeriode } | null {
  const plan = normalizePlanId(meta.plan);
  if (!plan) return null;
  const billing: PlanPeriode =
    meta.plan_periode === "annuel" ? "annuel" : "mensuel";
  return { plan, billing };
}

function CheckoutActivatingPanel({
  mode,
  onRetry,
  reduceMotion,
  preventSubmitBlur,
}: {
  mode: "polling" | "timeout";
  onRetry: () => void;
  reduceMotion: boolean;
  preventSubmitBlur: (e: PointerEvent) => void;
}) {
  return (
    <motion.div
      className="ob-checkout-wait"
      role="status"
      aria-live="polite"
      initial={false}
      animate={{ opacity: 1 }}
      transition={reduceMotion ? OB_REDUCED_NAV_FADE : { duration: 0 }}
    >
      <div className="ob-checkout-wait__inner">
        <div className="ob-checkout-wait__bot">
          <ReceptionBot size={72} />
        </div>
        <h1 className="ob-checkout-wait__title">Activation de ton forfait…</h1>
        {mode === "timeout" ? (
          <>
            <p className="ob-checkout-wait__subtitle">
              Paiement reçu, l&apos;activation prend un peu plus de temps
            </p>
            <button
              type="button"
              className="ob-primary ob-checkout-wait__retry"
              onPointerDown={preventSubmitBlur}
              onClick={onRetry}
            >
              Réessayer
            </button>
          </>
        ) : (
          <div
            className="onboarding__spinner ob-checkout-wait__spinner"
            aria-label="Activation en cours"
          />
        )}
      </div>
    </motion.div>
  );
}

function bootInitialScreen(
  resumePending: boolean,
  initialScreen: ScreenId,
  bootStep: unknown,
): ScreenId {
  if (resumePending && bootStep === "forfait") {
    return "forfaits";
  }
  return bootFlowScreen(resumePending, initialScreen, bootStep) as ScreenId;
}

export type OnboardingAppProps = {
  initialScreen?: ScreenId;
  resumePending?: boolean;
  bootOnboardingStep?: unknown;
  onExit?: () => void;
  /** Retour depuis l’écran e-mail vers l’accueil (feuille welcome). */
  onWelcomeBack?: () => void | Promise<void>;
  welcomePanelExit?: boolean;
  onWelcomePanelExitComplete?: () => void;
  onLoginSuccess?: () => void;
  /** Monte l’app (Réception) sous la couche d’onboarding pendant la sortie finale. */
  onRevealAppUnderlay?: () => void;
  onSignupComplete?: () => void;
};

const PUSH_CONTENT_SETTLE_MS = 480;

function stabilizeDocumentScroll(): void {
  if (window.scrollY !== 0) {
    window.scrollTo(0, 0);
  }
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
}

function focusInput(el: HTMLInputElement | null | undefined) {
  if (!el) return;
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
  stabilizeDocumentScroll();
  requestAnimationFrame(stabilizeDocumentScroll);
}

function focusOtpInput(otp: OtpCodeInputHandle | null) {
  if (!otp) return;
  otp.focus();
  stabilizeDocumentScroll();
  requestAnimationFrame(stabilizeDocumentScroll);
}

function focusEntrepriseSiret() {
  const tryFocus = () => {
    const el = document.querySelector<HTMLInputElement>(
      ".onboarding__content .entreprise__siret-input",
    );
    if (!el) return false;
    focusInput(el);
    return true;
  };
  if (!tryFocus()) {
    requestAnimationFrame(() => {
      tryFocus();
    });
  }
}

function blurActiveField() {
  const ae = document.activeElement;
  if (
    ae instanceof HTMLInputElement ||
    ae instanceof HTMLTextAreaElement ||
    ae instanceof HTMLSelectElement
  ) {
    ae.blur();
  }
}

function screenHasTextField(id: ScreenId, qIndex: number): boolean {
  if (id === "questionnaire") return qIndex === 0;
  if (id === "verif" || id === "forfaits" || id === "security") return false;
  return (
    id === "signup-email" ||
    id === "signup-phone" ||
    id === "signup-otp" ||
    id === "signup-password" ||
    id === "login" ||
    id === "entreprise"
  );
}

function preventSubmitBlur(e: PointerEvent) {
  e.preventDefault();
}

function UseAnotherEmailLink({
  busy,
  onClick,
}: {
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="ob-use-another-email ob-use-another-email--in-scroll"
      disabled={busy}
      onPointerDown={preventSubmitBlur}
      onClick={onClick}
    >
      Utiliser une autre adresse e-mail
    </button>
  );
}

function AnotherEmailScrollPortal({
  active,
  transitionKey,
  busy,
  onClick,
}: {
  active: boolean;
  transitionKey: string;
  busy: boolean;
  onClick: () => void;
}) {
  const [mount, setMount] = useState<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (!active) {
      setMount(null);
      return;
    }

    let mountEl: HTMLElement | null = null;

    const attach = () => {
      const host = document.querySelector(".onboarding__host--another-email");
      const panel = host?.querySelector(
        ".onboarding__content .ob-screen",
      ) as HTMLElement | null;
      if (!panel || panel.classList.contains("forfaits-screen")) {
        setMount(null);
        return;
      }

      const scroll = panel.querySelector(
        ".ob-screen__scroll",
      ) as HTMLElement | null;
      const form = panel.querySelector(
        ".ob-screen__form",
      ) as HTMLElement | null;
      const container = scroll ?? form;
      if (!container) {
        setMount(null);
        return;
      }

      let el = container.querySelector(
        ".ob-another-email-mount",
      ) as HTMLElement | null;
      if (!el) {
        el = document.createElement("div");
        el.className = "ob-another-email-mount";
        if (scroll) {
          scroll.appendChild(el);
        } else if (form) {
          const footer = form.querySelector(
            ".ob-screen__footer-dock, .ob-screen__footer",
          );
          if (footer) {
            form.insertBefore(el, footer);
          } else {
            form.appendChild(el);
          }
        }
      }
      mountEl = el;
      setMount(el);
    };

    const frame = requestAnimationFrame(attach);
    return () => {
      cancelAnimationFrame(frame);
      mountEl?.remove();
      document
        .querySelectorAll(".ob-another-email-mount")
        .forEach((node) => node.remove());
      setMount(null);
    };
  }, [active, transitionKey]);

  if (!active || !mount) return null;
  return createPortal(
    <UseAnotherEmailLink busy={busy} onClick={onClick} />,
    mount,
  );
}

export function OnboardingApp({
  initialScreen = "signup-email",
  resumePending = false,
  bootOnboardingStep,
  onExit,
  onWelcomeBack,
  welcomePanelExit = false,
  onWelcomePanelExitComplete,
  onLoginSuccess,
  onRevealAppUnderlay,
  onSignupComplete,
}: OnboardingAppProps) {
  const checkoutUrlRef = useRef<CheckoutUrlState | null>(null);
  if (checkoutUrlRef.current === null) {
    checkoutUrlRef.current = consumeCheckoutQuery();
  }
  const checkoutFromUrl = checkoutUrlRef.current.checkout;
  const checkoutSessionIdRef = useRef<string | null>(
    checkoutUrlRef.current.sessionId ?? readStoredCheckoutSessionId(),
  );
  const [forfaitsGate, setForfaitsGate] = useState<
    "hold" | "open" | "finish" | "confirm"
  >(
    () =>
      resumePending &&
      bootOnboardingStep === "forfait" &&
      checkoutFromUrl !== "success"
        ? "hold"
        : "open",
  );
  const welcomeStartedRef = useRef(false);
  const revealAppUnderlayRef = useRef(onRevealAppUnderlay);
  revealAppUnderlayRef.current = onRevealAppUnderlay;

  const resumeHydratedRef = useRef(false);
  const passwordDoneRef = useRef(
    resumePending && isPastPasswordStep(bootOnboardingStep),
  );
  const [screen, setScreen] = useState<ScreenId>(() =>
    bootInitialScreen(resumePending, initialScreen, bootOnboardingStep),
  );
  const [entrepriseDraft, setEntrepriseDraft] =
    useState<EntrepriseSubmitPayload | null>(null);
  const [phase, setPhase] = useState<"flow" | "welcome">("flow");
  const reduceMotion = useReducedMotion() ?? false;
  const completingRef = useRef(false);
  /* AD-52 · fin d'inscription : drapeaux séparés (avant, completingRef était levé par l'écran « Bienvenue »
     et une nouvelle tentative après une coupure réseau s'arrêtait sans rien enregistrer → boucle sur l'onboarding). */
  const finishedRef = useRef(false);
  const finishPromiseRef = useRef<Promise<boolean> | null>(null);
  const forfaitConfirmRef = useRef(false);
  /** Écran affiché après le forfait si la fin d'inscription échoue (sécurité ou forfaits). */
  const afterForfaitFlowRef = useRef<ScreenId>("forfaits");
  const pendingFinishRef = useRef<{
    taille_entreprise: string;
    pertes_temps: string[];
    source_acquisition: string;
  } | null>(null);
  const [botBounceKey, setBotBounceKey] = useState(0);
  const [direction, setDirection] = useState(1);
  const [email, setEmail] = useState("");
  const [phoneDigits, setPhoneDigits] = useState("");
  const [otp, setOtp] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [resetBusy, setResetBusy] = useState(false);
  const [resetInfo, setResetInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const [otpInvalidSignal, setOtpInvalidSignal] = useState(0);
  const verifyingOtpRef = useRef(false);
  const otpSendKeyRef = useRef<string | null>(null);
  const otpSendingRef = useRef(false);
  const switchingEmailRef = useRef(false);
  const skipAutoFocusRef = useRef(false);
  const panelSnapshotsRef = useRef<Map<string, ReactNode>>(new Map());
  const keyboardBridgeRef = useRef<HTMLInputElement>(null);
  const pushSettleTimerRef = useRef<number | null>(null);
  const [pushContentSettle, setPushContentSettle] = useState(false);
  const flowHistoryRef = useRef<ScreenId[]>([]);
  const [exitToWelcomeFade, setExitToWelcomeFade] = useState(false);
  /** AD-103 · « Bienvenue » ne s'efface qu'une fois l'inscription enregistrée (l'app est alors montée dessous). */
  const [welcomeReady, setWelcomeReady] = useState(false);
  const [checkoutWait, setCheckoutWait] = useState<"polling" | "timeout" | null>(
    () => (checkoutFromUrl === "success" ? "polling" : null),
  );
  const [checkoutPollEpoch, setCheckoutPollEpoch] = useState(0);
  const [forfaitsPrefs, setForfaitsPrefs] = useState<{
    plan: PlanId;
    billing: PlanPeriode;
  } | null>(null);
  const [forfaitsCancelHint, setForfaitsCancelHint] = useState<string | null>(
    null,
  );

  const emailRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const otpRef = useRef<OtpCodeInputHandle>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const loginEmailRef = useRef<HTMLInputElement>(null);
  const qPrenomRef = useRef<HTMLInputElement>(null);
  const [qStep, setQStep] = useState(() =>
    resumePending ? resolveQuestionnaireResumeStep(bootOnboardingStep) : 0,
  );
  const [qValues, setQValues] = useState<QuestionnaireState>({
    prenom: "",
    nom: "",
    metier: "",
    teamSize: "",
    timeLosses: [],
    source: "",
  });

  const focusFieldForScreen = useCallback((id: ScreenId, qIndex: number) => {
    if (!screenHasTextField(id, qIndex)) return;
    const map: Partial<Record<ScreenId, () => void>> = {
      "signup-email": () => focusInput(emailRef.current),
      "signup-phone": () => focusInput(phoneRef.current),
      "signup-otp": () => focusOtpInput(otpRef.current),
      "signup-password": () => focusInput(passwordRef.current),
      login: () => focusInput(loginEmailRef.current),
      entreprise: () => focusEntrepriseSiret(),
      questionnaire: () => {
        if (qIndex === 0) focusInput(qPrenomRef.current);
      },
    };
    map[id]?.();
  }, []);

  const beginPushContentSettle = useCallback(() => {
    setPushContentSettle(true);
    if (pushSettleTimerRef.current !== null) {
      window.clearTimeout(pushSettleTimerRef.current);
    }
    pushSettleTimerRef.current = window.setTimeout(() => {
      setPushContentSettle(false);
      pushSettleTimerRef.current = null;
    }, PUSH_CONTENT_SETTLE_MS);
  }, []);

  const retainKeyboardBridge = useCallback(() => {
    const bridge = keyboardBridgeRef.current;
    if (!bridge) return;
    const ae = document.activeElement;
    if (
      ae instanceof HTMLInputElement ||
      ae instanceof HTMLTextAreaElement
    ) {
      // AD-103 · même type de clavier que le champ quitté : pas de clavier qui change de disposition
      // (numérique → texte → numérique) pendant la transition entre deux écrans à champ.
      bridge.inputMode = ae.inputMode || (ae instanceof HTMLInputElement && ae.type === "tel" ? "tel" : "text");
      try {
        bridge.focus({ preventScroll: true });
      } catch {
        bridge.focus();
      }
    }
  }, []);

  const navigateFlow = useCallback(
    (flush: () => void, focusAfter?: () => void) => {
      skipAutoFocusRef.current = true;
      beginPushContentSettle();
      retainKeyboardBridge();
      flushSync(flush);
      focusAfter?.();
      stabilizeDocumentScroll();
    },
    [beginPushContentSettle, retainKeyboardBridge],
  );

  const navigateFlowNoField = useCallback(
    (flush: () => void) => {
      skipAutoFocusRef.current = true;
      beginPushContentSettle();
      flushSync(flush);
      blurActiveField();
    },
    [beginPushContentSettle],
  );

  useEffect(() => {
    setTopColor("#000");
  }, []);

  useEffect(() => {
    if (!resumePending || resumeHydratedRef.current) return;
    resumeHydratedRef.current = true;
    void (async () => {
      const { data: { session: s } } = await supabase.auth.getSession();
      if (!s?.user) return;
      if (s.user.email) setEmail(s.user.email);
      setSession({
        access_token: s.access_token,
        refresh_token: s.refresh_token,
        user: { id: s.user.id, email: s.user.email },
      });
      const storedPhone = sessionStorage.getItem(ONBOARDING_PHONE_STORAGE_KEY);
      if (storedPhone) setPhoneDigits(storedPhone);

      const meta = s.user.user_metadata ?? {};
      const resumeScreen = resolveResumeScreen(meta.onboarding_step);
      const artisan = await fetchArtisanOnboardingProfile(s.user.id);
      const entrepriseRow = await fetchArtisanEntrepriseFields(s.user.id);
      setQValues({
        prenom: artisan?.prenom ?? "",
        nom: typeof meta.nom === "string" ? meta.nom : "",
        metier: artisan?.entreprise_metier ?? "",
        teamSize:
          typeof meta.taille_entreprise === "string"
            ? meta.taille_entreprise
            : "",
        timeLosses: Array.isArray(meta.pertes_temps)
          ? (meta.pertes_temps as string[])
          : [],
        source:
          typeof meta.source_acquisition === "string"
            ? meta.source_acquisition
            : "",
      });

      pendingFinishRef.current = {
        taille_entreprise:
          typeof meta.taille_entreprise === "string"
            ? meta.taille_entreprise
            : "",
        pertes_temps: Array.isArray(meta.pertes_temps)
          ? (meta.pertes_temps as string[])
          : [],
        source_acquisition:
          typeof meta.source_acquisition === "string"
            ? meta.source_acquisition
            : "",
      };

      let flowScreen = resumeScreenToFlowScreen(resumeScreen);
      if (
        flowScreen === "signup-password" &&
        isPastPasswordStep(meta.onboarding_step)
      ) {
        flowScreen = "questionnaire";
      }

      if (resumeScreen === "questionnaire") {
        setQStep(resolveQuestionnaireResumeStep(meta.onboarding_step));
      }

      if (isPastPasswordStep(meta.onboarding_step)) {
        passwordDoneRef.current = true;
      }

      if (entrepriseRow) {
        const draft: EntrepriseSubmitPayload = {
          siret: entrepriseRow.entreprise_siret ?? "",
          nom: entrepriseRow.entreprise_nom ?? "",
          adresse: entrepriseRow.entreprise_adresse ?? "",
          cpVille: entrepriseRow.entreprise_cp_ville ?? "",
          forme: entrepriseRow.entreprise_forme ?? "",
          ape: entrepriseRow.entreprise_ape ?? "",
        };
        if (
          draft.siret ||
          draft.nom ||
          resumeScreen === "verif" ||
          resumeScreen === "entreprise" ||
          meta.onboarding_step === "forfait"
        ) {
          setEntrepriseDraft(draft);
        }
      }

      if (checkoutFromUrl === "success") {
        setForfaitsGate("open");
        return;
      }

      if (
        meta.plan_statut === "actif" &&
        isOnboardingPending(meta as Record<string, unknown>)
      ) {
        setForfaitsGate("finish");
        return;
      }

      if (meta.plan_statut === "paiement_en_attente") {
        const prefs = forfaitsPrefsFromMeta(meta);
        if (prefs) setForfaitsPrefs(prefs);
        const stored =
          checkoutSessionIdRef.current ?? readStoredCheckoutSessionId();
        if (stored) {
          checkoutSessionIdRef.current = stored;
          setForfaitsGate("confirm");
          return;
        }
        setForfaitsGate("open");
        setScreen("forfaits");
        return;
      }

      setForfaitsGate("open");

      if (meta.onboarding_step === "forfait") {
        setScreen("forfaits");
        return;
      }

      setScreen(flowScreen);
    })();
  }, [checkoutFromUrl, resumePending]);

  useEffect(() => {
    if (resumePending) return;
    if (checkoutFromUrl === "success" || checkoutFromUrl === "cancel") return;
    void (async () => {
      const {
        data: { session: s },
      } = await supabase.auth.getSession();
      if (!s?.user) return;
      const meta = (s.user.user_metadata ?? {}) as Record<string, unknown>;
      if (meta.plan_statut !== "paiement_en_attente") return;
      const storedSession =
        checkoutSessionIdRef.current ?? readStoredCheckoutSessionId();
      if (storedSession) {
        checkoutSessionIdRef.current = storedSession;
        revealAppUnderlayRef.current?.();
        const activated = await postStripeCheckoutConfirm(storedSession);
        if (activated) {
          enterWelcomeAfterPayment();
          return;
        }
      }
      const prefs = forfaitsPrefsFromMeta(meta);
      if (prefs) setForfaitsPrefs(prefs);
      setScreen("forfaits");
    })();
  }, [checkoutFromUrl, resumePending]);

  useEffect(() => {
    if (checkoutFromUrl !== "cancel") return;
    // AD-52 · paiement abandonné : on n'essaie plus de « confirmer » l'ancienne session Stripe.
    checkoutSessionIdRef.current = null;
    void (async () => {
      clearStoredCheckoutSessionId();
      const {
        data: { session: s },
      } = await supabase.auth.getSession();
      if (s?.user) {
        const meta = (s.user.user_metadata ?? {}) as Record<string, unknown>;
        const prefs = forfaitsPrefsFromMeta(meta);
        if (prefs) setForfaitsPrefs(prefs);
      }
      await supabase.auth.updateUser({
        data: { plan_statut: null },
      });
      setForfaitsCancelHint(CHECKOUT_CANCEL_HINT);
      setScreen("forfaits");
      setDirection(1);
    })();
  }, [checkoutFromUrl]);

  useEffect(() => installIosDocumentScrollLock(), []);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = window.setTimeout(() => setResendIn((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [resendIn]);

  const go = useCallback((next: ScreenId, dir: number) => {
    const navDir = dir >= 0 ? 1 : -1;
    setDirection(navDir);
    setError(null);
    if (navDir > 0) {
      flowHistoryRef.current.push(screen);
    }
    setScreen(next);
  }, [screen]);

  const popFlowBackTarget = useCallback((): ScreenId | null => {
    const draft = entrepriseDraft;
    let prev = flowHistoryRef.current.pop();
    while (prev === "verif" && (!draft || !shouldShowVerifEntreprise(draft))) {
      prev = flowHistoryRef.current.pop();
    }
    return prev ?? null;
  }, [entrepriseDraft]);

  const navigateBackTo = useCallback(
    (prev: ScreenId) => {
      const qIndex = prev === "questionnaire" ? 4 : qStep;
      const flush = () => {
        setDirection(-1);
        setError(null);
        if (prev === "questionnaire") {
          setQStep(4);
        }
        setScreen(prev);
      };
      if (screenHasTextField(prev, qIndex)) {
        navigateFlow(flush, () => focusFieldForScreen(prev, qIndex));
      } else {
        navigateFlowNoField(flush);
      }
    },
    [focusFieldForScreen, navigateFlow, navigateFlowNoField, qStep],
  );

  useLayoutEffect(() => {
    if (screen !== "verif") return;
    const data = entrepriseDraft ?? EMPTY_ENTREPRISE_DRAFT;
    if (shouldShowVerifEntreprise(data)) return;
    const prev = popFlowBackTarget() ?? "entreprise";
    navigateBackTo(prev);
  }, [entrepriseDraft, navigateBackTo, popFlowBackTarget, screen]);

  const resetLocalOnboardingState = useCallback(() => {
    resumeHydratedRef.current = false;
    passwordDoneRef.current = false;
    pendingFinishRef.current = null;
    completingRef.current = false;
    finishedRef.current = false;
    finishPromiseRef.current = null;
    forfaitConfirmRef.current = false;
    verifyingOtpRef.current = false;
    otpSendKeyRef.current = null;
    otpSendingRef.current = false;
    flowHistoryRef.current = [];
    setScreen("signup-email");
    setPhase("flow");
    setDirection(1);
    setEntrepriseDraft(null);
    setEmail("");
    setPhoneDigits("");
    setOtp("");
    setLoginPassword("");
    setError(null);
    setBusy(false);
    setOtpSending(false);
    setOtpVerifying(false);
    setSession(null);
    setResendIn(0);
    setOtpInvalidSignal(0);
    setQStep(0);
    setQValues({
      prenom: "",
      nom: "",
      metier: "",
      teamSize: "",
      timeLosses: [],
      source: "",
    });
    sessionStorage.removeItem(ONBOARDING_PHONE_STORAGE_KEY);
  }, []);

  const onUseAnotherEmail = useCallback(async () => {
    if (busy || switchingEmailRef.current) return;
    switchingEmailRef.current = true;
    setBusy(true);
    setError(null);
    try {
      await dismissKeyboardAndWait();
      setExitToWelcomeFade(true);
      await new Promise((r) => window.setTimeout(r, 250));
      await supabase.auth.signOut();
      resetLocalOnboardingState();
      setExitToWelcomeFade(false);
    } catch (err) {
      setExitToWelcomeFade(false);
      setError(mapAuthError(err));
    } finally {
      setBusy(false);
      switchingEmailRef.current = false;
    }
  }, [busy, resetLocalOnboardingState]);

  useLayoutEffect(() => {
    if (skipAutoFocusRef.current) {
      skipAutoFocusRef.current = false;
      return;
    }
    focusFieldForScreen(screen, qStep);
  }, [screen, qStep, focusFieldForScreen]);

  useEffect(() => {
    if (phase !== "flow") return;
    const host = document.querySelector<HTMLElement>(
      ".onboarding__host, .email-auth-shell:not(.email-auth-shell--welcome)",
    );
    if (!host) return;
    const vv = window.visualViewport;
    const native = isNative();
    if (!vv && !native) return;

    // AD-53 · partie du conteneur réellement cachée par le clavier (et plus innerHeight − vv.height,
    // faux dès que la hauteur du conteneur et innerHeight diffèrent), voir keyboardInset.ts.
    let revealFrame = 0;
    const reveal = () => {
      cancelAnimationFrame(revealFrame);
      revealFrame = requestAnimationFrame(() => revealFocusedField(host));
    };
    let currentInset = -1;
    const applyInset = (inset: number, animate: boolean) => {
      if (inset === currentInset) {
        if (inset > 0) reveal();
        return;
      }
      currentInset = inset;
      const mutate = () => {
        host.style.setProperty("--ob-keyboard-inset", `${inset}px`);
        host.classList.toggle("ob-keyboard-open", inset > 0);
      };
      if (animate) {
        // AD-103 · le pied (« Continuer », « Passer… ») suit le clavier au lieu de sauter.
        moveWithKeyboard(
          host.querySelectorAll<HTMLElement>(".ob-screen__footer, .ob-screen__footer-dock"),
          mutate,
        );
      } else {
        mutate();
      }
      if (inset > 0) reveal();
    };
    const syncKeyboardInset = () => {
      if (!vv) return;
      stabilizeDocumentScroll();
      const rect = host.getBoundingClientRect();
      applyInset(computeKeyboardInset(rect.bottom, rect.height, vv.offsetTop, vv.height), false);
    };
    /* AD-103 · app native : hauteur du clavier connue dès le DÉBUT de son animation (keyboardWillShow),
       la zone visible se calcule sans attendre visualViewport, et le pied glisse avec le clavier. */
    const syncFromNativeKeyboard = (kb: number) => {
      stabilizeDocumentScroll();
      const rect = host.getBoundingClientRect();
      applyInset(computeKeyboardInset(rect.bottom, rect.height, 0, window.innerHeight - kb), true);
    };

    let offNative: (() => void) | null = null;
    if (native) {
      syncFromNativeKeyboard(keyboardHeight());
      offNative = onKeyboardChange((kb) => syncFromNativeKeyboard(kb));
    } else if (vv) {
      syncKeyboardInset();
      vv.addEventListener("resize", syncKeyboardInset);
      vv.addEventListener("scroll", syncKeyboardInset);
    }
    host.addEventListener("focusin", reveal);
    return () => {
      cancelAnimationFrame(revealFrame);
      offNative?.();
      vv?.removeEventListener("resize", syncKeyboardInset);
      vv?.removeEventListener("scroll", syncKeyboardInset);
      host.removeEventListener("focusin", reveal);
      host.style.removeProperty("--ob-keyboard-inset");
      host.classList.remove("ob-keyboard-open");
    };
  }, [phase, screen, qStep]);

  useEffect(() => {
    if (screen !== "signup-password" || !email.trim()) return;
    const form = document.querySelector<HTMLFormElement>(
      ".onboarding__content form.ob-screen__form",
    );
    if (!form) return;
    let bridge = form.querySelector<HTMLInputElement>(
      "[data-ob-username-bridge]",
    );
    if (!bridge) {
      bridge = document.createElement("input");
      bridge.type = "email";
      bridge.name = "username";
      bridge.autocomplete = "username";
      bridge.tabIndex = -1;
      bridge.className = "ob-sr-only";
      bridge.setAttribute("data-ob-username-bridge", "1");
      form.prepend(bridge);
    }
    bridge.value = email.trim();
    return () => {
      bridge?.remove();
    };
  }, [email, screen, qStep]);

  const runBackgroundSync = useCallback((task: () => Promise<void>): Promise<boolean> => {
    return (async () => {
      for (let attempt = 0; attempt < BACKGROUND_RETRY_MS.length; attempt++) {
        if (BACKGROUND_RETRY_MS[attempt] > 0) {
          await new Promise((r) =>
            window.setTimeout(r, BACKGROUND_RETRY_MS[attempt]),
          );
        }
        try {
          await task();
          return true;
        } catch (err) {
          if (attempt === BACKGROUND_RETRY_MS.length - 1) {
            setError(mapAuthError(err));
          }
        }
      }
      return false;
    })();
  }, []);

  const goQuestionnaireStep = useCallback((next: number, dir: number) => {
    const navDir = dir >= 0 ? 1 : -1;
    setDirection(navDir);
    setError(null);
    setQStep(next);
    if (screen !== "questionnaire") {
      setScreen("questionnaire");
    }
  }, [screen]);

  const getUserId = useCallback(async () => {
    const { data: { session: live } } = await supabase.auth.getSession();
    return session?.user.id ?? live?.user.id ?? null;
  }, [session]);

  const finishToWelcomeCore = useCallback(async () => {
    if (finishedRef.current) return;
    if (!pendingFinishRef.current) {
      // Reprise sans questionnaire en mémoire : réponses relues dans les métadonnées du compte.
      const {
        data: { user },
      } = await supabase.auth.getUser();
      const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
      pendingFinishRef.current = {
        taille_entreprise: typeof meta.taille_entreprise === "string" ? meta.taille_entreprise : "",
        pertes_temps: Array.isArray(meta.pertes_temps) ? (meta.pertes_temps as string[]) : [],
        source_acquisition: typeof meta.source_acquisition === "string" ? meta.source_acquisition : "",
      };
    }
    const pending = pendingFinishRef.current;
    const userId = await getUserId();
    if (!userId) throw new Error("Session expirée.");
    await updateOnboardingStep("bienvenue");
    await completeOnboarding({
      userId,
      taille_entreprise: pending.taille_entreprise,
      pertes_temps: pending.pertes_temps,
      source_acquisition: pending.source_acquisition,
    });
    finishedRef.current = true;
    sessionStorage.removeItem(ONBOARDING_PHONE_STORAGE_KEY);
  }, [getUserId]);

  const ensurePendingFinish = useCallback(async () => {
    if (pendingFinishRef.current) return;
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
    pendingFinishRef.current = {
      taille_entreprise:
        typeof meta.taille_entreprise === "string" ? meta.taille_entreprise : "",
      pertes_temps: Array.isArray(meta.pertes_temps)
        ? (meta.pertes_temps as string[])
        : [],
      source_acquisition:
        typeof meta.source_acquisition === "string"
          ? meta.source_acquisition
          : "",
    };
  }, []);

  const beginWelcomeFinish = useCallback(() => {
    revealAppUnderlayRef.current?.();
    setPhase("welcome");
    finishPromiseRef.current = runBackgroundSync(async () => {
      const { error: metaErr } = await supabase.auth.updateUser({
        data: { onboarding_step: "bienvenue" },
      });
      if (metaErr) throw metaErr;
      await finishToWelcomeCore();
    });
  }, [finishToWelcomeCore, runBackgroundSync]);

  const goToSecurityOrWelcome = useCallback(async () => {
    await dismissKeyboardAndWait();
    const userId = await getUserId();
    if (userId && lockConfigured(userId)) {
      afterForfaitFlowRef.current = "forfaits";
      beginWelcomeFinish();
      return;
    }
    afterForfaitFlowRef.current = "security";
    navigateFlowNoField(() => go("security", 1));
  }, [beginWelcomeFinish, getUserId, go, navigateFlowNoField]);

  const enterWelcomeAfterPayment = useCallback(() => {
    if (welcomeStartedRef.current) return;
    welcomeStartedRef.current = true;
    setError(null);
    void (async () => {
      const statut = await fetchPlanStatutAfterRefresh();
      if (statut !== "actif") {
        welcomeStartedRef.current = false;
        setCheckoutWait("polling");
        return;
      }
      clearStoredCheckoutSessionId();
      await ensurePendingFinish();
      setCheckoutWait(null);
      await goToSecurityOrWelcome();
    })();
  }, [ensurePendingFinish, goToSecurityOrWelcome]);

  useEffect(() => {
    if (forfaitsGate !== "finish" && forfaitsGate !== "confirm") return;
    let cancelled = false;
    void (async () => {
      if (forfaitsGate === "confirm") {
        revealAppUnderlayRef.current?.();
        const stored =
          checkoutSessionIdRef.current ?? readStoredCheckoutSessionId();
        if (stored) {
          const activated = await postStripeCheckoutConfirm(stored);
          if (cancelled) return;
          if (activated) {
            enterWelcomeAfterPayment();
            return;
          }
        }
        if (cancelled) return;
        setForfaitsGate("open");
        setScreen("forfaits");
        return;
      }
      enterWelcomeAfterPayment();
    })();
    return () => {
      cancelled = true;
    };
  }, [enterWelcomeAfterPayment, forfaitsGate]);

  const retryCheckoutActivation = useCallback(() => {
    setCheckoutWait("polling");
    setCheckoutPollEpoch((n) => n + 1);
  }, []);

  useEffect(() => {
    if (checkoutWait !== "polling") return;
    let cancelled = false;

    revealAppUnderlayRef.current?.();
    void (async () => {
      const sessionId =
        checkoutSessionIdRef.current ?? readStoredCheckoutSessionId();
      if (sessionId) {
        const activated = await postStripeCheckoutConfirm(sessionId);
        if (!cancelled && activated) {
          enterWelcomeAfterPayment();
          return;
        }
      }

      const started = Date.now();
      while (!cancelled && Date.now() - started < CHECKOUT_POLL_MAX_MS) {
        const statut = await fetchPlanStatutAfterRefresh();
        if (statut === "actif") {
          enterWelcomeAfterPayment();
          return;
        }
        if (Date.now() - started >= CHECKOUT_POLL_MAX_MS) break;
        await new Promise((r) => window.setTimeout(r, CHECKOUT_POLL_MS));
      }
      if (!cancelled) setCheckoutWait("timeout");
    })();

    return () => {
      cancelled = true;
    };
  }, [checkoutWait, checkoutPollEpoch, enterWelcomeAfterPayment]);

  useEffect(() => {
    const map = panelSnapshotsRef.current;
    for (const key of [...map.keys()]) {
      if (key === "checkout" || key.startsWith("checkout-")) map.delete(key);
    }
  }, [checkoutWait]);

  const goBack = useCallback(() => {
    if (screen === "signup-email") {
      setError(null);
      setDirection(-1);
      void (async () => {
        emailRef.current?.blur();
        if (onWelcomeBack) {
          await onWelcomeBack();
          return;
        }
        await dismissKeyboardAndWait();
        if (onExit) {
          onExit();
        } else {
          await supabase.auth.signOut();
        }
      })();
      return;
    }
    if (screen === "security") {
      setError(null);
      welcomeStartedRef.current = false;
      forfaitConfirmRef.current = false;
      navigateBackTo("forfaits");
      return;
    }
    if (screen === "forfaits") {
      setError(null);
      const prev = popFlowBackTarget() ?? "entreprise";
      navigateBackTo(prev);
      return;
    }
    if (screen === "verif") {
      setError(null);
      const prev = popFlowBackTarget() ?? "entreprise";
      navigateBackTo(prev);
      return;
    }
    if (screen === "entreprise") {
      setError(null);
      const prev = popFlowBackTarget() ?? "questionnaire";
      navigateBackTo(prev);
      return;
    }
    if (screen === "questionnaire") {
      if (qStep > 0) {
        const nextQ = qStep - 1;
        if (nextQ === 0) {
          navigateFlow(
            () => goQuestionnaireStep(0, -1),
            () => focusInput(qPrenomRef.current),
          );
        } else {
          navigateFlowNoField(() => goQuestionnaireStep(nextQ, -1));
        }
        return;
      }
      navigateFlow(
        () => go("signup-password", -1),
        () => focusInput(passwordRef.current),
      );
      return;
    }
    const back: Partial<Record<ScreenId, ScreenId>> = {
      "signup-phone": "signup-email",
      "signup-otp": "signup-phone",
      "signup-password": "signup-otp",
      login: "signup-email",
    };
    const target = back[screen];
    if (target) {
      navigateFlow(
        () => go(target, -1),
        () => focusFieldForScreen(target, qStep),
      );
    }
  }, [
    focusFieldForScreen,
    go,
    goQuestionnaireStep,
    navigateBackTo,
    navigateFlow,
    navigateFlowNoField,
    onExit,
    onWelcomeBack,
    popFlowBackTarget,
    qStep,
    screen,
  ]);

  const startResendCooldown = () => setResendIn(60);

  const sendOtpForCurrentEmail = useCallback(async () => {
    if (otpSendingRef.current) return;
    otpSendingRef.current = true;
    setOtpSending(true);
    setBusy(true);
    setError(null);
    try {
      await signInWithOtpEmail(email);
      startResendCooldown();
      otpSendKeyRef.current = email;
    } catch (err) {
      setError(mapAuthError(err, "email"));
    } finally {
      otpSendingRef.current = false;
      setOtpSending(false);
      setBusy(false);
    }
  }, [email]);

  const onSubmitEmail = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!isValidEmail(trimmed)) {
      setError("Adresse e-mail invalide.");
      return;
    }
    navigateFlow(
      () => {
        setEmail(trimmed);
        go("signup-phone", 1);
      },
      () => focusInput(phoneRef.current),
    );
  };

  const onSubmitPhone = (e: FormEvent) => {
    e.preventDefault();
    if (otpSending) return;
    if (!isValidFrenchMobile(phoneDigits)) {
      setError(
        "Numéro invalide. Saisis un mobile français à 9 chiffres (6 ou 7).",
      );
      return;
    }
    otpSendKeyRef.current = null;
    setError(null);
    navigateFlow(
      () => go("signup-otp", 1),
      () => focusOtpInput(otpRef.current),
    );
    void sendOtpForCurrentEmail();
  };

  const hydrateProgressFromUser = useCallback(
    async (userId: string, meta: Record<string, unknown>) => {
      const artisan = await fetchArtisanOnboardingProfile(userId);
      const entrepriseRow = await fetchArtisanEntrepriseFields(userId);
      setQValues({
        prenom: artisan?.prenom ?? "",
        nom: typeof meta.nom === "string" ? meta.nom : "",
        metier: artisan?.entreprise_metier ?? "",
        teamSize:
          typeof meta.taille_entreprise === "string"
            ? meta.taille_entreprise
            : "",
        timeLosses: Array.isArray(meta.pertes_temps)
          ? (meta.pertes_temps as string[])
          : [],
        source:
          typeof meta.source_acquisition === "string"
            ? meta.source_acquisition
            : "",
      });
      pendingFinishRef.current = {
        taille_entreprise:
          typeof meta.taille_entreprise === "string"
            ? meta.taille_entreprise
            : "",
        pertes_temps: Array.isArray(meta.pertes_temps)
          ? (meta.pertes_temps as string[])
          : [],
        source_acquisition:
          typeof meta.source_acquisition === "string"
            ? meta.source_acquisition
            : "",
      };
      if (isPastPasswordStep(meta.onboarding_step)) {
        passwordDoneRef.current = true;
      }
      if (entrepriseRow) {
        const draft: EntrepriseSubmitPayload = {
          siret: entrepriseRow.entreprise_siret ?? "",
          nom: entrepriseRow.entreprise_nom ?? "",
          adresse: entrepriseRow.entreprise_adresse ?? "",
          cpVille: entrepriseRow.entreprise_cp_ville ?? "",
          forme: entrepriseRow.entreprise_forme ?? "",
          ape: entrepriseRow.entreprise_ape ?? "",
        };
        if (
          draft.siret ||
          draft.nom ||
          meta.onboarding_step === "verif" ||
          meta.onboarding_step === "entreprise" ||
          meta.onboarding_step === "forfait"
        ) {
          setEntrepriseDraft(draft);
        }
      }
    },
    [],
  );

  const exitOnboardingToApp = useCallback(async () => {
    await dismissKeyboardAndWait();
    setExitToWelcomeFade(true);
    await new Promise((r) => window.setTimeout(r, 250));
    onLoginSuccess?.();
    onRevealAppUnderlay?.();
  }, [onLoginSuccess, onRevealAppUnderlay]);

  const verifyOtp = useCallback(
    async (code: string) => {
      if (code.length !== 6 || verifyingOtpRef.current) return;
      verifyingOtpRef.current = true;
      setOtpVerifying(true);
      setError(null);
      otpRef.current?.focus();
      try {
        const nextSession = await verifyEmailOtp(email, code);
        sessionStorage.setItem(ONBOARDING_PHONE_STORAGE_KEY, phoneDigits);
        setSession(nextSession);
        const { data: { user } } = await supabase.auth.getUser();
        const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
        const userId = user?.id ?? nextSession.user.id;

        if (!isOnboardingPending(meta)) {
          setOtpVerifying(false);
          verifyingOtpRef.current = false;
          await exitOnboardingToApp();
          return;
        }

        await hydrateProgressFromUser(userId, meta);

        if (meta.onboarding_step === "forfait") {
          skipAutoFocusRef.current = true;
          flushSync(() => setScreen("forfaits"));
          return;
        }

        const resumeScreen = resolveResumeScreen(meta.onboarding_step);
        let flowScreen = resumeScreenToFlowScreen(resumeScreen);
        if (
          flowScreen === "signup-password" &&
          isPastPasswordStep(meta.onboarding_step)
        ) {
          flowScreen = "questionnaire";
        }

        const resumeQStep = resolveQuestionnaireResumeStep(meta.onboarding_step);
        const isNewSignup = !isPastPasswordStep(meta.onboarding_step);
        // AD-52 · CGV acceptées sur l'écran d'accueil : enregistrées dès que le compte existe
        // (et plus seulement à la toute fin, qu'un paiement finalisé par le webhook pouvait sauter).
        void recordCgvAcceptance();

        if (isNewSignup && flowScreen === "signup-password") {
          navigateFlow(
            () => go("signup-password", 1),
            () => focusInput(passwordRef.current),
          );
          runBackgroundSync(async () => {
            await updateOnboardingStep("password");
          });
          return;
        }

        const resumeQ = resumeScreen === "questionnaire" ? resumeQStep : qStep;
        navigateFlow(
          () => {
            if (resumeScreen === "questionnaire") {
              setQStep(resumeQStep);
            }
            go(flowScreen, 1);
          },
          () => {
            if (screenHasTextField(flowScreen, resumeQ)) {
              focusFieldForScreen(flowScreen, resumeQ);
            }
          },
        );
      } catch (err) {
        setError(mapAuthError(err, "otp"));
        setOtpInvalidSignal((n) => n + 1);
        setOtp("");
        otpRef.current?.focus();
      } finally {
        setOtpVerifying(false);
        verifyingOtpRef.current = false;
      }
    },
    [
      email,
      exitOnboardingToApp,
      focusFieldForScreen,
      go,
      hydrateProgressFromUser,
      navigateFlow,
      phoneDigits,
      qStep,
      runBackgroundSync,
    ],
  );

  const bumpBot = useCallback(() => {
    setBotBounceKey((k) => k + 1);
    lightHaptic();
  }, []);

  useEffect(() => {
    if (screen === "signup-otp" && otp.length === 6) {
      void verifyOtp(otp);
    }
  }, [otp, screen, verifyOtp]);

  const onResendCode = async () => {
    if (resendIn > 0 || otpVerifying || otpSending) return;
    otpSendKeyRef.current = null;
    setOtp("");
    await sendOtpForCurrentEmail();
    otpRef.current?.focus();
  };

  const onPasteOtp = async () => {
    const ok = await otpRef.current?.setDigitsFromClipboard();
    if (!ok) return;
    otpRef.current?.focus();
  };

  const onSubmitPassword = (password: string) => {
    setError(null);
    const alreadyPastPassword = passwordDoneRef.current;
    navigateFlow(
      () => {
        setQStep(0);
        go("questionnaire", 1);
      },
      () => focusInput(qPrenomRef.current),
    );

    void (async () => {
      for (let attempt = 0; attempt < BACKGROUND_RETRY_MS.length; attempt++) {
        if (BACKGROUND_RETRY_MS[attempt] > 0) {
          await new Promise((r) =>
            window.setTimeout(r, BACKGROUND_RETRY_MS[attempt]),
          );
        }
        try {
          const { data: { session: liveSession } } =
            await supabase.auth.getSession();
          const userId = session?.user.id ?? liveSession?.user.id;
          if (!userId) throw new Error("Session expirée.");
          try {
            await updateUserPassword(password);
          } catch (pwdErr) {
            // AD-52 · page rechargée après l'enregistrement du mot de passe : le même mot de passe n'est pas une erreur.
            if (!isSamePasswordError(pwdErr)) throw pwdErr;
            await updateOnboardingStep("q1");
          }
          passwordDoneRef.current = true;
          if (!alreadyPastPassword) {
            const e164 = toE164French(phoneDigits);
            await updateArtisanTelephone(userId, e164);
          }
          return;
        } catch (err) {
          if (attempt === BACKGROUND_RETRY_MS.length - 1) {
            setError(
              err instanceof Error && err.message === "ARTISAN_ROW_MISSING"
                ? mapAuthError("ARTISAN_ROW_MISSING")
                : mapAuthError(err),
            );
            navigateFlow(
              () => go("signup-password", -1),
              () => focusInput(passwordRef.current),
            );
          }
        }
      }
    })();
  };

  /** AD-51 · « Mot de passe oublié ? » : lien de réinitialisation Supabase (l'écran PasswordRecovery prend le relais). */
  const onForgotPassword = async () => {
    const trimmed = email.trim();
    setResetInfo(null);
    if (!isValidEmail(trimmed)) {
      setError("Saisis ton adresse e-mail, puis touche « Mot de passe oublié ? ».");
      focusInput(loginEmailRef.current);
      return;
    }
    setError(null);
    setResetBusy(true);
    const { error: resetErr } = await supabase.auth.resetPasswordForEmail(trimmed, {
      redirectTo: `${webOrigin()}/`,
    });
    setResetBusy(false);
    if (resetErr && !/not.?found|user/i.test(resetErr.message)) {
      setError(/rate|seconds|too many/i.test(resetErr.message) ? "Trop de demandes. Réessaie dans une minute." : "Envoi impossible pour le moment. Réessaie.");
      return;
    }
    // Même message que l'adresse existe ou non (on ne révèle pas les comptes).
    setResetInfo(`Si un compte existe pour ${trimmed}, tu vas recevoir un e-mail avec un lien pour choisir un nouveau mot de passe.`);
  };

  const onSubmitLogin = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!isValidEmail(trimmed)) {
      setError("Adresse e-mail invalide.");
      return;
    }
    if (!loginPassword) {
      setError("Saisis ton mot de passe.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const nextSession = await signInWithPassword(trimmed, loginPassword);
      setSession(nextSession);
      onLoginSuccess?.();
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const onQuestionnaireStep1 = (e: FormEvent) => {
    e.preventDefault();
    const prenom = qValues.prenom.trim();
    const nom = qValues.nom.trim();
    if (!prenom || !nom) {
      setError("Renseigne ton prénom et ton nom.");
      return;
    }
    setError(null);
    navigateFlowNoField(() => goQuestionnaireStep(1, 1));
    bumpBot();
    runBackgroundSync(async () => {
      const userId = await getUserId();
      if (!userId) throw new Error("Session expirée.");
      await updateArtisanIdentity(userId, prenom, nom);
      await updateOnboardingStep("q2");
    });
  };

  const onPickMetier = (metier: string) => {
    setError(null);
    navigateFlowNoField(() => {
      setQValues((v) => ({ ...v, metier }));
      goQuestionnaireStep(2, 1);
    });
    bumpBot();
    runBackgroundSync(async () => {
      const userId = await getUserId();
      if (!userId) throw new Error("Session expirée.");
      await updateArtisanMetier(userId, metier);
      await updateOnboardingStep("q3");
    });
  };

  const onPickTeamSize = (teamSize: string) => {
    setError(null);
    navigateFlowNoField(() => {
      setQValues((v) => ({ ...v, teamSize }));
      goQuestionnaireStep(3, 1);
    });
    bumpBot();
    runBackgroundSync(async () => {
      await saveQuestionnaireMetadata({ taille_entreprise: teamSize });
      await updateOnboardingStep("q4");
    });
  };

  const onToggleTimeLoss = (value: string) => {
    setQValues((v) => {
      const has = v.timeLosses.includes(value);
      return {
        ...v,
        timeLosses: has
          ? v.timeLosses.filter((x) => x !== value)
          : [...v.timeLosses, value],
      };
    });
  };

  const onQuestionnaireStep4 = (e: FormEvent) => {
    e.preventDefault();
    if (qValues.timeLosses.length === 0) {
      setError("Sélectionne au moins une réponse.");
      return;
    }
    setError(null);
    navigateFlowNoField(() => goQuestionnaireStep(4, 1));
    bumpBot();
    runBackgroundSync(async () => {
      await saveQuestionnaireMetadata({ pertes_temps: qValues.timeLosses });
      await updateOnboardingStep("q5");
    });
  };

  const onPickSource = (source: string) => {
    setError(null);
    navigateFlow(
      () => {
        setQValues((v) => ({ ...v, source }));
        pendingFinishRef.current = {
          taille_entreprise: qValues.teamSize,
          pertes_temps: qValues.timeLosses,
          source_acquisition: source,
        };
        go("entreprise", 1);
      },
      () => focusEntrepriseSiret(),
    );
    bumpBot();
    runBackgroundSync(async () => {
      await saveQuestionnaireMetadata({ source_acquisition: source });
      await updateOnboardingStep("entreprise");
    });
  };

  const goToForfaits = useCallback(() => {
    setError(null);
    navigateFlowNoField(() => go("forfaits", 1));
    bumpBot();
    runBackgroundSync(async () => {
      const { error: stepErr } = await supabase.auth.updateUser({
        data: { onboarding_step: "forfait" },
      });
      if (stepErr) throw stepErr;
    });
  }, [go, bumpBot, navigateFlowNoField, runBackgroundSync]);

  const onSkipEntreprise = useCallback(() => {
    goToForfaits();
  }, [goToForfaits]);

  const withFormeLabel = useCallback((payload: EntrepriseSubmitPayload) => ({
    ...payload,
    forme: resolveFormeJuridique(payload.forme),
  }), []);

  const onSubmitEntreprise = useCallback(
    (payload: EntrepriseSubmitPayload) => {
      setError(null);
      const row = withFormeLabel(payload);
      if (shouldShowVerifEntreprise(row)) {
        navigateFlowNoField(() => {
          setEntrepriseDraft(row);
          go("verif", 1);
        });
        runBackgroundSync(async () => {
          await updateOnboardingStep("verif");
        });
        return;
      }
      navigateFlowNoField(() => {
        setEntrepriseDraft(row);
        go("forfaits", 1);
      });
      bumpBot();
      runBackgroundSync(async () => {
        // AD-52 · SIRET valide sans fiche trouvée (API indisponible) : le SIRET est quand même enregistré.
        if (isValidSiret(row.siret)) {
          const userId = await getUserId();
          if (!userId) throw new Error("Session expirée.");
          await updateArtisanEntreprise(userId, {
            entreprise_siret: row.siret,
            entreprise_nom: row.nom,
            entreprise_adresse: row.adresse,
            entreprise_cp_ville: row.cpVille,
            entreprise_forme: row.forme,
            entreprise_ape: row.ape,
          });
        }
        const { error: stepErr } = await supabase.auth.updateUser({
          data: { onboarding_step: "forfait" },
        });
        if (stepErr) throw stepErr;
      });
    },
    [bumpBot, getUserId, go, navigateFlowNoField, runBackgroundSync, withFormeLabel],
  );

  const onConfirmVerif = useCallback(() => {
    const payload = entrepriseDraft ?? EMPTY_ENTREPRISE_DRAFT;
    const row = withFormeLabel(payload);
    setError(null);
    navigateFlowNoField(() => go("forfaits", 1));
    bumpBot();
    runBackgroundSync(async () => {
      const userId = await getUserId();
      if (!userId) throw new Error("Session expirée.");
      await updateArtisanEntreprise(userId, {
        entreprise_siret: row.siret,
        entreprise_nom: row.nom,
        entreprise_adresse: row.adresse,
        entreprise_cp_ville: row.cpVille,
        entreprise_forme: row.forme,
        entreprise_ape: row.ape,
      });
      const { error: stepErr } = await supabase.auth.updateUser({
        data: { onboarding_step: "forfait" },
      });
      if (stepErr) throw stepErr;
    });
  }, [
    bumpBot,
    entrepriseDraft,
    getUserId,
    go,
    navigateFlowNoField,
    runBackgroundSync,
    withFormeLabel,
  ]);

  const onConfirmForfaits = useCallback(
    (planId: PlanId) => {
      // AD-52 · double appui sur « Commencer gratuitement » : une seule fin d'inscription.
      if (forfaitConfirmRef.current) return;
      forfaitConfirmRef.current = true;
      setError(null);
      setForfaitsCancelHint(null);
      void (async () => {
        runBackgroundSync(async () => {
          const { error: metaErr } = await supabase.auth.updateUser({
            data: {
              plan: planId,
              plan_statut: planStatutFor(planId),
            },
          });
          if (metaErr) throw metaErr;
        });
        await goToSecurityOrWelcome();
      })();
    },
    [goToSecurityOrWelcome, runBackgroundSync],
  );

  const onSecurityDone = useCallback(() => {
    welcomeStartedRef.current = true;
    beginWelcomeFinish();
  }, [beginWelcomeFinish]);

  useEffect(() => {
    if (screen !== "forfaits") return;
    runBackgroundSync(async () => {
      const { error: stepErr } = await supabase.auth.updateUser({
        data: { onboarding_step: "forfait" },
      });
      if (stepErr) throw stepErr;
    });
  }, [runBackgroundSync, screen]);

  // App Store 3.1.1 · app native iOS : pas d'écran de choix de forfait (prix, paiement Stripe).
  // Dès que l'inscription arrive à l'étape forfait, elle se termine directement en Lite (gratuit).
  // App Store · avec l'achat Apple intégré, l'écran des forfaits s'affiche (prix App Store, paiement Apple).
  useEffect(() => {
    if (!isNative() || iapAvailable()) return;
    if (phase !== "flow" || screen !== "forfaits" || forfaitsGate !== "open") return;
    onConfirmForfaits("lite");
  }, [phase, screen, forfaitsGate, onConfirmForfaits]);

  const onEditVerif = useCallback(() => {
    setError(null);
    navigateFlow(
      () => go("entreprise", -1),
      () => focusEntrepriseSiret(),
    );
  }, [go, navigateFlow]);

  const transitionKey =
    checkoutWait !== null
      ? "checkout"
      : screen === "questionnaire"
        ? `questionnaire-${qStep}`
        : screen;

  useLayoutEffect(() => {
    if (screen !== "forfaits") return;
    document
      .querySelectorAll(".forfaits-screen .ob-another-email-mount")
      .forEach((node) => node.remove());
  }, [screen, transitionKey]);

  const showBack = phase === "flow" && checkoutWait === null;

  const primaryButtonProps = {
    onPointerDown: preventSubmitBlur,
  };

  const renderScreen = () => {
    switch (screen) {
      case "signup-email":
        return (
          <OnboardingScreen
            direction={direction}
            as="form"
            onSubmit={onSubmitEmail}
            title="Ton e-mail"
            error={error}
            footer={
              <>
                <button
                  className="ob-primary"
                  type="submit"
                  {...primaryButtonProps}
                >
                  Continuer
                </button>
                <button
                  type="button"
                  className="ob-link ob-link--active"
                  onPointerDown={preventSubmitBlur}
                  onClick={() => {
                    navigateFlow(
                      () => {
                        setLoginPassword("");
                        go("login", 1);
                      },
                      () => focusInput(loginEmailRef.current),
                    );
                  }}
                >
                  J’ai déjà un compte
                </button>
              </>
            }
          >
            <div className="onboarding__card">
              <input
                ref={emailRef}
                className="onboarding__field"
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder="nom@exemple.fr"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </OnboardingScreen>
        );

      case "signup-phone":
        return (
          <OnboardingScreen
            direction={direction}
            as="form"
            onSubmit={onSubmitPhone}
            title="Ton numéro"
            subtitle="Le code de vérification sera envoyé par e-mail, pas par SMS."
            error={error}
            footer={
              <button
                className={`ob-primary${otpSending ? " ob-primary--busy" : ""}`}
                type="submit"
                disabled={otpSending}
                aria-busy={otpSending}
                {...primaryButtonProps}
              >
                {otpSending ? (
                  <span
                    className="onboarding__spinner"
                    aria-label="Envoi en cours"
                  />
                ) : (
                  "Continuer"
                )}
              </button>
            }
          >
            <div className="onboarding__card">
              <div className="onboarding__phone-row">
                <span className="onboarding__phone-prefix">+33</span>
                <input
                  ref={phoneRef}
                  className="onboarding__field"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  placeholder="6 12 34 56 78"
                  value={formatFrenchPhoneDisplay(phoneDigits)}
                  onChange={(e) =>
                    setPhoneDigits(parsePhoneInput(e.target.value))
                  }
                />
              </div>
            </div>
          </OnboardingScreen>
        );

      case "signup-otp":
        return (
          <OnboardingScreen
            direction={direction}
            title="Code reçu par e-mail"
            error={error}
            help={
              <>
                <button
                  type="button"
                  className="ob-help-btn"
                  aria-disabled={otpVerifying}
                  onPointerDown={preventSubmitBlur}
                  onClick={() => {
                    if (otpVerifying) return;
                    void onPasteOtp();
                  }}
                >
                  Coller le code
                </button>
                <p className="ob-screen__help-email">{email}</p>
              </>
            }
            footer={
              <button
                type="button"
                className={
                  resendIn > 0 || otpVerifying || otpSending
                    ? "ob-link ob-link--muted"
                    : "ob-link ob-link--active"
                }
                disabled={resendIn > 0 || otpSending}
                aria-disabled={otpVerifying}
                onPointerDown={preventSubmitBlur}
                onClick={() => {
                  if (otpVerifying) return;
                  void onResendCode();
                }}
              >
                {resendIn > 0
                  ? `Renvoyer le code (${resendIn} s)`
                  : "Renvoyer le code"}
              </button>
            }
          >
            <div className={otpVerifying ? "ob-otp-verifying" : undefined}>
              <OtpCodeInput
                ref={otpRef}
                value={otp}
                onChange={setOtp}
                inputLocked={otpVerifying}
                invalidSignal={otpInvalidSignal}
              />
            </div>
          </OnboardingScreen>
        );

      case "signup-password":
        return (
          <SignupPasswordScreen
            direction={direction}
            busy={false}
            error={error}
            passwordRef={passwordRef}
            preventSubmitBlur={preventSubmitBlur}
            onSubmit={(pwd) => void onSubmitPassword(pwd)}
          />
        );

      case "login":
        return (
          <OnboardingScreen
            direction={direction}
            as="form"
            onSubmit={(ev) => void onSubmitLogin(ev)}
            title="Connexion"
            error={error}
            footer={
              <>
                <button
                  className={`ob-primary${busy ? " ob-primary--busy" : ""}`}
                  type="submit"
                  disabled={busy}
                  {...primaryButtonProps}
                >
                  {busy ? (
                    <span className="onboarding__spinner" aria-label="Connexion" />
                  ) : (
                    "Se connecter"
                  )}
                </button>
                <button
                  type="button"
                  className="ob-link ob-link--active"
                  onPointerDown={preventSubmitBlur}
                  onClick={() => void onForgotPassword()}
                  disabled={resetBusy}
                >
                  {resetBusy ? "Envoi…" : "Mot de passe oublié ?"}
                </button>
              </>
            }
          >
            <div className="onboarding__card">
              <input
                ref={loginEmailRef}
                className="onboarding__field"
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder="E-mail"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <div className="onboarding__sep" />
              <input
                className="onboarding__field"
                type="password"
                autoComplete="current-password"
                placeholder="Mot de passe"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
              />
            </div>
            {resetInfo ? (
              <p
                role="status"
                style={{ margin: "12px 16px 0", fontSize: 13, lineHeight: 1.35, color: "#8e8e93", textAlign: "center" }}
              >
                {resetInfo}
              </p>
            ) : null}
          </OnboardingScreen>
        );

      case "entreprise":
        return (
          <EntrepriseScreen
            direction={direction}
            busy={false}
            error={error}
            initialDraft={entrepriseDraft}
            preventSubmitBlur={preventSubmitBlur}
            onSubmit={(p) => void onSubmitEntreprise(p)}
          />
        );

      case "verif": {
        const verifData = entrepriseDraft ?? EMPTY_ENTREPRISE_DRAFT;
        if (!shouldShowVerifEntreprise(verifData)) {
          return null;
        }
        return (
          <VerifEntrepriseScreen
            direction={direction}
            busy={false}
            error={error}
            data={verifData}
            preventSubmitBlur={preventSubmitBlur}
            onConfirm={() => void onConfirmVerif()}
            onEdit={onEditVerif}
          />
        );
      }

      case "security": {
        const uid = session?.user.id;
        if (!uid) {
          return (
            <div className="ob-checkout-wait" aria-busy="true" role="status">
              <motion.div
                className="onboarding__spinner ob-checkout-wait__spinner"
                aria-label="Chargement"
              />
            </div>
          );
        }
        return (
          <OnboardingSecurityScreen
            direction={direction}
            userId={uid}
            userEmail={email.trim() || session?.user.email || ""}
            preventSubmitBlur={preventSubmitBlur}
            onDone={onSecurityDone}
          />
        );
      }

      case "forfaits":
        if (forfaitsGate !== "open" || (isNative() && !iapAvailable())) {
          return <div className="ob-checkout-wait" aria-busy="true" />;
        }
        return (
          <ForfaitsScreen
            direction={direction}
            busy={false}
            error={error}
            preventSubmitBlur={preventSubmitBlur}
            showAnotherEmail={showUseAnotherEmail}
            onUseAnotherEmail={() => void onUseAnotherEmail()}
            onConfirm={(id) => void onConfirmForfaits(id)}
            onAlreadySubscribed={() => {
              // AD-52 · abonnement déjà actif (paiement fait, fin d'inscription interrompue) : on termine l'inscription.
              welcomeStartedRef.current = false;
              enterWelcomeAfterPayment();
            }}
            initialPlanId={forfaitsPrefs?.plan}
            initialBilling={forfaitsPrefs?.billing}
            cancelHint={forfaitsCancelHint}
          />
        );

      case "questionnaire":
        return (
          <Questionnaire
            step={qStep}
            direction={direction}
            values={qValues}
            error={error}
            busy={false}
            onChange={(patch) => setQValues((v) => ({ ...v, ...patch }))}
            onStep1Submit={(ev) => void onQuestionnaireStep1(ev)}
            onStep4Submit={(ev) => void onQuestionnaireStep4(ev)}
            onPickMetier={(v) => void onPickMetier(v)}
            onPickTeamSize={(v) => void onPickTeamSize(v)}
            onPickSource={(v) => void onPickSource(v)}
            onToggleTimeLoss={onToggleTimeLoss}
            preventBlur={preventSubmitBlur}
            prenomRef={qPrenomRef}
          />
        );

      default:
        return null;
    }
  };

  const progressStep =
    phase === "flow" ? progressIndexForFlowScreen(screen, qStep) : null;

  const showUseAnotherEmail =
    phase === "flow" &&
    USE_ANOTHER_EMAIL_SCREENS.includes(screen) &&
    !exitToWelcomeFade;

  const shellClass = [
    phase === "welcome"
      ? "email-auth-shell email-auth-shell--welcome"
      : onRevealAppUnderlay
        ? "email-auth-shell"
        : "onboarding__host",
    showUseAnotherEmail ? "onboarding__host--another-email" : "",
    direction < 0 ? "ob-nav-back" : "",
    pushContentSettle ? "onboarding__host--push-content-settle" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const handleWelcomeExitComplete = useCallback(() => {
    // AD-52 · on n'entre dans l'app qu'une fois l'inscription réellement enregistrée
    // (sinon onboarding_pending restait vrai et l'artisan revenait sur l'onboarding au prochain lancement).
    void (async () => {
      const ok = finishPromiseRef.current ? await finishPromiseRef.current : true;
      if (!ok) {
        finishPromiseRef.current = null;
        forfaitConfirmRef.current = false;
        welcomeStartedRef.current = false;
        setPhase("flow");
        setDirection(-1);
        setScreen(afterForfaitFlowRef.current);
        return;
      }
      completingRef.current = true;
      onSignupComplete?.();
      onExit?.();
    })();
  }, [onExit, onSignupComplete]);

  const welcomePrenom = qValues.prenom.trim();

  useEffect(() => {
    if (phase !== "welcome") {
      setWelcomeReady(false);
      return;
    }
    let alive = true;
    const pending = finishPromiseRef.current;
    if (!pending) {
      setWelcomeReady(true);
      return;
    }
    void pending.finally(() => {
      if (alive) setWelcomeReady(true);
    });
    return () => {
      alive = false;
    };
  }, [phase]);

  const flowPanelContent =
    phase === "flow"
      ? checkoutWait !== null
        ? (
            <CheckoutActivatingPanel
              mode={checkoutWait}
              onRetry={retryCheckoutActivation}
              reduceMotion={reduceMotion}
              preventSubmitBlur={preventSubmitBlur}
            />
          )
        : renderScreen()
      : null;
  if (flowPanelContent !== null && checkoutWait === null) {
    panelSnapshotsRef.current.set(transitionKey, flowPanelContent);
  }

  return (
    <motion.div
      className={shellClass}
      style={{ transformOrigin: "center center" }}
      initial={false}
      animate={
        welcomePanelExit
          ? {
              x: "100%",
              transition: reduceMotion ? OB_REDUCED_NAV_FADE : OB_IOS_NAV_SPRING,
            }
          : exitToWelcomeFade
            ? {
                opacity: 0,
                scale: 0.98,
                transition: { duration: 0.25, ease: "easeOut" },
              }
            : { opacity: 1, scale: 1, x: 0 }
      }
      onAnimationComplete={() => {
        if (welcomePanelExit) onWelcomePanelExitComplete?.();
      }}
    >
      <input
        ref={keyboardBridgeRef}
        className="ob-keyboard-ghost"
        type="text"
        inputMode="text"
        tabIndex={-1}
        aria-hidden
        autoComplete="off"
      />
      <ObPanelSnapshotsContext.Provider value={panelSnapshotsRef}>
        <OnboardingFrame
          showBack={showBack}
          onBack={goBack}
          transitionKey={transitionKey}
          direction={direction}
          progressStep={progressStep}
          progressTotal={ONBOARDING_FLOW_SCREEN_TOTAL}
          botBounceKey={botBounceKey}
          welcomeMode={phase === "welcome"}
          chromeHidden={phase === "welcome" || checkoutWait !== null}
          skipLabel={
            screen === "entreprise" && phase === "flow" ? "Passer" : null
          }
          onSkip={
            screen === "entreprise" && phase === "flow" ? onSkipEntreprise : null
          }
          skipDisabled={busy}
        >
          {phase === "welcome" ? (
            <OnboardingWelcomeExit
              prenom={welcomePrenom}
              ready={welcomeReady}
              onExitComplete={handleWelcomeExitComplete}
            />
          ) : (
            flowPanelContent
          )}
        </OnboardingFrame>
      </ObPanelSnapshotsContext.Provider>
      <AnotherEmailScrollPortal
        active={showUseAnotherEmail}
        transitionKey={transitionKey}
        busy={busy}
        onClick={() => void onUseAnotherEmail()}
      />
    </motion.div>
  );
}