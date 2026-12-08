import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  BadgeCheck,
  Ban,
  Building2,
  CalendarClock,
  Check,
  ChevronLeft,
  CircleHelp,
  Clock,
  ListChecks,
  MessageSquare,
  Phone,
  ScrollText,
  ShieldAlert,
  Sparkles,
  Volume2,
  Wrench,
} from "lucide-react";
import { api, reloadAccount, useAccount } from "../../lib/accountApi";
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  type HTMLMotionProps,
} from "motion/react";
import {
  MOTION_CHECK_DRAW,
  MOTION_FADE,
  motionAppearEntering,
  motionTransitionSoft,
  motionTransitionStandard,
} from "../../lib/motion";
import { supabase } from "../../lib/supabase";
import { forwardSteps, type ForwardOperator } from "../../lib/voice/forward";
import {
  LIMITS,
  suggestedDefaults,
  type Faq,
  type ReceptionConfig,
  type Service,
} from "../../lib/voice/receptionist";
import {
  cloneReceptionnisteSettings,
  type ReceptionMode,
  type ReceptionUrgenceAction,
  type ReceptionVoiceId,
} from "../../store/receptionniste";
import {
  loadReception,
  RECEPTION_SAVE_ERROR,
  saveReception,
  settingsFromReception,
  settingsToSavePatch,
  type ReceptionUiMeta,
} from "../../store/reception";
import {
  DEPLACEMENT_CHOICES,
  DELAY_CHOICES,
  GARANTIE_LABELS,
  URGENCE_PLAGES,
  formatDisponibilites,
  parseDisponibilites,
  resolveTradeId,
  searchTradeProfiles,
  tradeProfile,
  tradeSetupHints,
  type DeplacementChoice,
  type DelayChoice,
  type GarantieLabel,
  type TradeId,
  type UrgencePlage,
} from "./tradeProfiles";
import {
  isReceptionSetupPreview,
  markReceptionSetupResume,
} from "./setupStatus";
import { VoicePreviewButton } from "./VoicePreviewButton";
import { normalizePlanId, type PlanId } from "../../onboarding/plans";
import "./ReceptionSetupFlow.css";

const MESSAGE_MAX = 300;

const VOICE_OPTIONS = [
  { id: "ara", label: "Féminine", description: "Chaleureuse et posée" },
  { id: "3ixfadarbuwy", label: "Masculine", description: "Grave et rassurante" },
] as const;

const MODE_OPTIONS: { id: ReceptionMode; label: string }[] = [
  { id: "si_pas_decroche", label: "Si je ne décroche pas" },
  { id: "a_ma_place", label: "Toujours" },
  { id: "hors_horaires", label: "En dehors de mes horaires" },
];

const URGENCE_OPTIONS: { id: ReceptionUrgenceAction; label: string }[] = [
  { id: "transfert_portable", label: "Transférer vers mon portable" },
  { id: "noter_notifier", label: "Noter et me notifier" },
];

type StepId =
  | "intro"
  | "voice"
  | "message"
  | "company"
  | "horaires"
  | "services"
  | "questions"
  | "rdv"
  | "devis"
  | "script"
  | "urgence"
  | "interdits"
  | "faq"
  | "prononciation"
  | "mode"
  | "numero"
  | "renvoi"
  | "done";

const TEST_AKNO_NUMBER = "01 23 45 67 89";

const DAY_IDS = ["lun", "mar", "mer", "jeu", "ven", "sam", "dim"] as const;
type DayId = (typeof DAY_IDS)[number];
const DAY_LABELS: Record<DayId, string> = {
  lun: "Lundi",
  mar: "Mardi",
  mer: "Mercredi",
  jeu: "Jeudi",
  ven: "Vendredi",
  sam: "Samedi",
  dim: "Dimanche",
};

type DayHours = { id: DayId; open: boolean; start: string; end: string };

function defaultHours(): DayHours[] {
  return DAY_IDS.map((id) => ({
    id,
    open: id !== "sam" && id !== "dim",
    start: "08:00",
    end: "18:00",
  }));
}

function parseHours(raw: Record<string, unknown> | null): DayHours[] | null {
  if (!raw || DAY_IDS.every((id) => !(id in raw))) return null;
  return DAY_IDS.map((id) => {
    const value = raw[id];
    if (Array.isArray(value) && value.length >= 2) {
      const start = String(value[0] ?? "08:00");
      const end = String(value[1] ?? "18:00");
      return { id, open: true, start, end };
    }
    return { id, open: false, start: "08:00", end: "18:00" };
  });
}

function serializeHours(days: DayHours[]): Record<DayId, [string, string] | null> {
  const out = {} as Record<DayId, [string, string] | null>;
  for (const day of days) {
    out[day.id] = day.open ? [day.start || "08:00", day.end || "18:00"] : null;
  }
  return out;
}

function describeHours(days: DayHours[]): string {
  return days
    .map((day) =>
      day.open
        ? `${DAY_LABELS[day.id]} ${day.start.replace(":", " h ")}-${day.end.replace(":", " h ")}`
        : `${DAY_LABELS[day.id]} fermé`,
    )
    .join(", ");
}

const OPERATOR_OPTIONS: { id: ForwardOperator | "autre"; label: string }[] = [
  { id: "orange", label: "Orange" },
  { id: "sfr", label: "SFR" },
  { id: "bouygues", label: "Bouygues" },
  { id: "free", label: "Free" },
  { id: "autre", label: "Autre" },
];

const STEPS: { id: StepId; title: string; subtitle: string }[] = [
  {
    id: "intro",
    title: "Ta réceptionniste IA",
    subtitle:
      "Quand tu es sur un chantier, elle décroche à ta place, prend le message et te l'envoie.",
  },
  {
    id: "voice",
    title: "Choisis sa voix",
    subtitle: "Féminine ou masculine, comme dans les réglages.",
  },
  {
    id: "message",
    title: "Son message d'accueil",
    subtitle: "Ce qu'elle dit en décrochant.",
  },
  {
    id: "company",
    title: "Ton entreprise",
    subtitle: "En quelques mots, qui vous êtes et ce que vous faites.",
  },
  {
    id: "horaires",
    title: "Tes horaires",
    subtitle: "Les jours où l'on peut te joindre, et à quelles heures.",
  },
  {
    id: "services",
    title: "Tes prestations",
    subtitle: "Ce qu'elle peut annoncer, et ta zone d'intervention.",
  },
  {
    id: "questions",
    title: "Ce qu'elle demande",
    subtitle: "Les informations à recueillir avant de prendre le message.",
  },
  {
    id: "rdv",
    title: "Rendez-vous et délais",
    subtitle: "Ce qu'elle propose, et sous quel délai.",
  },
  {
    id: "devis",
    title: "Devis et garanties",
    subtitle: "Ce qu'elle peut dire sur le devis, le déplacement et tes labels.",
  },
  {
    id: "urgence",
    title: "En cas d'urgence",
    subtitle: "Ce qu'elle fait, et ce qui compte comme une urgence.",
  },
  {
    id: "interdits",
    title: "À ne jamais dire",
    subtitle: "Facultatif. Une consigne qu'elle ne doit pas énoncer.",
  },
  {
    id: "faq",
    title: "Questions fréquentes",
    subtitle: "Facultatif. Des réponses prêtes si le client les pose.",
  },
  {
    id: "prononciation",
    title: "Prononciation",
    subtitle: "Facultatif. Un mot, et comment elle doit le dire.",
  },
  {
    id: "script",
    title: "Ton script",
    subtitle:
      "Les consignes que l'IA suit pendant l'appel. Générez-les ou rédigez-les vous-même.",
  },
  {
    id: "mode",
    title: "Quand doit-elle répondre ?",
    subtitle: "Le même choix que le mode des réglages.",
  },
  {
    id: "numero",
    title: "Ton numéro Akno",
    subtitle: "Ce numéro reçoit les appels que tu renvoies vers ta réceptionniste.",
  },
  {
    id: "renvoi",
    title: "Renvoie tes appels",
    subtitle: "Compose ce code depuis ton portable, avec le numéro Akno.",
  },
  {
    id: "done",
    title: "C'est prêt",
    subtitle:
      "Ta réceptionniste est configurée. Tu pourras tout modifier dans Réglages.",
  },
];

const SETUP_APPEAR_GAP = 0.04;
const SETUP_APPEAR_DURATION = 0.14;
const SETUP_SELECTED_FADE = { duration: 0.15, ease: [0.25, 0.1, 0.25, 1] as const };

function getStepVariants(reduceMotion: boolean) {
  return {
    initial: (dir: number) =>
      reduceMotion
        ? { opacity: 0 }
        : dir > 0
          ? { x: "100%", opacity: 1 }
          : { x: "-30%", opacity: 0.92 },
    animate: reduceMotion ? { opacity: 1 } : { x: 0, opacity: 1 },
    exit: (dir: number) =>
      reduceMotion
        ? { opacity: 0 }
        : dir > 0
          ? { x: "-30%", opacity: 0.92 }
          : { x: "100%", opacity: 1 },
  };
}

function setupAppearProps(index: number, reduceMotion: boolean, extraDelay = 0) {
  const { initial, animate } = motionAppearEntering(reduceMotion, true);
  return {
    initial,
    animate,
    transition: {
      ...(reduceMotion
        ? MOTION_FADE
        : { duration: SETUP_APPEAR_DURATION, ease: [0.25, 0.1, 0.25, 1] as const }),
      delay: reduceMotion ? 0 : index * SETUP_APPEAR_GAP + extraDelay,
    },
  };
}

function SetupPressable({
  reduceMotion,
  children,
  ...rest
}: { reduceMotion: boolean } & HTMLMotionProps<"button">) {
  return (
    <motion.button
      {...rest}
      whileTap={reduceMotion ? undefined : { scale: 0.97 }}
      transition={motionTransitionStandard(reduceMotion)}
    >
      {children}
    </motion.button>
  );
}

function SetupCollapse({
  show,
  reduceMotion,
  children,
}: {
  show: boolean;
  reduceMotion: boolean;
  children: ReactNode;
}) {
  return (
    <AnimatePresence initial={false}>
      {show ? (
        <motion.div
          key="show"
          initial={
            reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }
          }
          animate={reduceMotion ? { opacity: 1 } : { opacity: 1, height: "auto" }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
          transition={
            reduceMotion
              ? MOTION_FADE
              : { type: "spring", stiffness: 400, damping: 40 }
          }
          style={{ overflow: "hidden", width: "min(100%, 360px)" }}
        >
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

function DoneCheck({ reduceMotion }: { reduceMotion: boolean }) {
  return (
    <svg className="reception-setup__check" viewBox="0 0 52 52" aria-hidden>
      <circle cx="26" cy="26" r="24" />
      <motion.path
        className="reception-setup__check-path"
        d="M14 27l8 8 16-18"
        initial={reduceMotion ? false : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={reduceMotion ? MOTION_FADE : MOTION_CHECK_DRAW}
      />
    </svg>
  );
}

function hapticLight() {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    navigator.vibrate(10);
  }
}

function greeting(entreprise: string, prenom: string) {
  const company = entreprise.trim() || "nous";
  const who = prenom.trim() || "L'artisan";
  return `Bonjour, vous êtes bien chez ${company}. ${who} est sur un chantier, je prends votre message.`.slice(
    0,
    MESSAGE_MAX,
  );
}

type ReceptionSetupFlowProps = {
  onClose: () => void;
  onSaved: () => void;
  resumeAtNumber?: boolean;
};

export function ReceptionSetupFlow({
  onClose,
  onSaved,
  resumeAtNumber = false,
}: ReceptionSetupFlowProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const account = useAccount();
  const numeroStep = STEPS.findIndex((item) => item.id === "numero");
  const renvoiStep = STEPS.findIndex((item) => item.id === "renvoi");
  const doneStep = STEPS.findIndex((item) => item.id === "done");
  const [step, setStep] = useState(resumeAtNumber ? Math.max(0, numeroStep) : 0);
  const [navDir, setNavDir] = useState(1);
  const stepVariants = useMemo(() => getStepVariants(reduceMotion), [reduceMotion]);
  const stepTransition = useMemo(
    () => motionTransitionStandard(reduceMotion),
    [reduceMotion],
  );
  const [planId, setPlanId] = useState<PlanId | null>(null);
  const [provisionBusy, setProvisionBusy] = useState(false);
  const [provisionError, setProvisionError] = useState<string | null>(null);
  const [assignedNumber, setAssignedNumber] = useState("");
  const [voiceId, setVoiceId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [presentation, setPresentation] = useState("");
  const [services, setServices] = useState<string[]>([]);
  const [zone, setZone] = useState("");
  const [questions, setQuestions] = useState<{ text: string; on: boolean }[]>([]);
  const [urgenceAction, setUrgenceAction] =
    useState<ReceptionUrgenceAction | null>(null);
  const [urgences, setUrgences] = useState("");
  const [interdits, setInterdits] = useState("");
  const [faq, setFaq] = useState<Faq[]>([]);
  const [mode, setMode] = useState<ReceptionMode | null>(null);
  const [consignes, setConsignes] = useState("");
  const [scriptGenerating, setScriptGenerating] = useState(false);
  const [scriptGenError, setScriptGenError] = useState<string | null>(null);
  const [previewVoiceId, setPreviewVoiceId] = useState<string | null>(null);
  const [tradeId, setTradeId] = useState<TradeId | null>(null);
  const [tradeFromAccount, setTradeFromAccount] = useState(false);
  const [tradeQuery, setTradeQuery] = useState("");
  const [artisanId, setArtisanId] = useState<string | null>(null);
  const [hours, setHours] = useState<DayHours[]>(defaultHours);
  const [mobile, setMobile] = useState("");
  const [urgencePlage, setUrgencePlage] = useState<UrgencePlage | null>(null);
  const [bookingMode, setBookingMode] = useState<"creneau" | "message" | null>(null);
  const [delaiHabituel, setDelaiHabituel] = useState<DelayChoice | null>(null);
  const [delaiUrgence, setDelaiUrgence] = useState<DelayChoice | null>(null);
  const [disponibilitesSaved, setDisponibilitesSaved] = useState("");
  const [devisGratuit, setDevisGratuit] = useState<boolean | null>(null);
  const [deplacement, setDeplacement] = useState<DeplacementChoice | null>(null);
  const [deplacementMontant, setDeplacementMontant] = useState("");
  const [decennale, setDecennale] = useState<boolean | null>(null);
  const [labels, setLabels] = useState<GarantieLabel[]>([]);
  const [labelsTouched, setLabelsTouched] = useState(false);
  const [prons, setProns] = useState<{ mot: string; dit: string }[]>([]);
  const [operatorId, setOperatorId] = useState<ForwardOperator | "autre">("orange");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const current = STEPS[step] ?? STEPS[0]!;
  const last = STEPS.length - 1;
  const testMode = isReceptionSetupPreview(artisanId);
  const realAknoNumber = (account?.integrations.twilio_number ?? "").trim();
  const shownAknoNumber = testMode ? TEST_AKNO_NUMBER : assignedNumber || realAknoNumber;
  const isLite = planId === "lite";

  useEffect(() => {
    const readPlan = () => {
      void supabase.auth.getUser().then(({ data: { user } }) => {
        setPlanId(normalizePlanId(user?.user_metadata?.plan));
      });
    };
    readPlan();
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void reloadAccount();
        readPlan();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const id = session?.user?.id;
      let entreprise = "";
      let prenom = "";
      let metier = "";
      let accountPhone = "";
      let bookingOn: boolean | null = null;
      if (id) {
        setArtisanId(id);
        const { data } = await supabase
          .from("artisans")
          .select(
            "prenom, entreprise_nom, nom_entreprise, entreprise_metier, telephone, entreprise_telephone, booking_on",
          )
          .eq("id", id)
          .maybeSingle();
        const row = data as {
          prenom?: string | null;
          entreprise_nom?: string | null;
          nom_entreprise?: string | null;
          entreprise_metier?: string | null;
          telephone?: string | null;
          entreprise_telephone?: string | null;
          booking_on?: boolean | null;
        } | null;
        prenom = (row?.prenom ?? "").trim();
        entreprise = (row?.entreprise_nom || row?.nom_entreprise || "").trim();
        metier = (row?.entreprise_metier ?? "").trim();
        accountPhone = (row?.telephone || row?.entreprise_telephone || "").trim();
        bookingOn = typeof row?.booking_on === "boolean" ? row.booking_on : null;
      }
      if (!active) return;
      const loaded = await loadReception();
      if (!active) return;
      const hints = suggestedDefaults({ company: entreprise, metier });
      const settings = loaded ? settingsFromReception(loaded) : null;
      const savedMessage = loaded?.messageAccueil.trim() ?? "";
      setMessage((savedMessage || greeting(entreprise, prenom)).slice(0, MESSAGE_MAX));
      setPresentation(
        (loaded?.config.presentation.trim() || hints.presentation).slice(0, LIMITS.presentation),
      );
      const savedServices = (loaded?.config.services ?? [])
        .map((item) => item.nom.trim())
        .filter(Boolean);
      const savedUrgences = (loaded?.config.urgences.trim() ?? "").slice(0, LIMITS.urgences);
      const savedInterdits = (loaded?.config.interdits.trim() ?? "").slice(0, LIMITS.interdits);
      setServices(savedServices.slice(0, LIMITS.services));
      setZone((loaded?.config.zone.trim() || hints.zone).slice(0, LIMITS.zone));
      setConsignes((loaded?.config.consignes.trim() ?? "").slice(0, LIMITS.consignes));
      setUrgences(savedUrgences);
      setInterdits(savedInterdits);
      const savedFaq = (loaded?.config.faq ?? []).filter((item) => item.q.trim() && item.r.trim());
      setFaq(
        savedFaq.length
          ? savedFaq.slice(0, LIMITS.faq)
          : [{ q: "Quels sont vos délais ?", r: "Nous vous rappelons pour confirmer un créneau." }],
      );
      const savedQuestions = (loaded?.ui.questions ?? []).filter(
        (item): item is string => typeof item === "string" && item.trim().length > 0,
      );
      setQuestions(savedQuestions.map((text) => ({ text, on: true })));
      const resolved = resolveTradeId(metier);
      const setup = resolved ? tradeSetupHints(resolved) : null;
      if (resolved && setup) {
        setTradeId(resolved);
        setTradeFromAccount(true);
        const profile = tradeProfile(resolved);
        if (!savedServices.length) {
          setServices(profile.services.slice(0, LIMITS.services));
        }
        if (!savedQuestions.length) {
          setQuestions(profile.questions.map((text) => ({ text, on: true })));
        }
        if (!savedUrgences) setUrgences(profile.urgences.slice(0, LIMITS.urgences));
        if (!savedInterdits) {
          setInterdits(profile.interdits.join(" ").slice(0, LIMITS.interdits));
        }
      }
      const extra = (loaded?.ui ?? {}) as Record<string, unknown>;
      const savedDisp = (loaded?.config.disponibilites ?? "").trim();
      const parsedDisp = parseDisponibilites(savedDisp);
      if (parsedDisp) {
        setDelaiHabituel(parsedDisp.habituel);
        setDelaiUrgence(parsedDisp.urgence);
      } else if (savedDisp) {
        setDisponibilitesSaved(savedDisp.slice(0, LIMITS.disponibilites));
      } else if (setup) {
        setDelaiHabituel(setup.delaiHabituel);
        setDelaiUrgence(setup.delaiUrgence);
      }
      const savedHours = parseHours(loaded?.horaires ?? null);
      if (savedHours) setHours(savedHours);
      const savedMobile = (loaded?.telephoneUrgence || accountPhone).trim();
      if (savedMobile) setMobile(savedMobile);
      const savedPlage = extra.urgencePlage;
      if (savedPlage === "toujours" || savedPlage === "horaires" || savedPlage === "jamais_nuit") {
        setUrgencePlage(savedPlage);
      } else if (setup) setUrgencePlage(setup.urgencePlage);
      if (bookingOn === true) setBookingMode("creneau");
      else if (bookingOn === false) setBookingMode("message");
      else if (setup) setBookingMode(setup.proposerCreneau ? "creneau" : "message");
      if (typeof extra.devisGratuit === "boolean") setDevisGratuit(extra.devisGratuit);
      else if (setup) setDevisGratuit(setup.devisGratuit);
      if (extra.deplacement === "gratuit" || extra.deplacement === "payant" || extra.deplacement === "zone") {
        setDeplacement(extra.deplacement);
      } else if (setup) setDeplacement(setup.deplacement);
      if (typeof extra.deplacementMontant === "string") setDeplacementMontant(extra.deplacementMontant);
      if (typeof extra.assuranceDecennale === "boolean") setDecennale(extra.assuranceDecennale);
      else if (setup) setDecennale(setup.assuranceDecennale);
      if (Array.isArray(extra.labels) && extra.labels.length) {
        setLabels(
          extra.labels.filter((item): item is GarantieLabel =>
            GARANTIE_LABELS.some((label) => label.id === item),
          ),
        );
        setLabelsTouched(true);
      } else if (setup) setLabels(setup.labels);
      const savedProns = loaded?.config.prononciations ?? [];
      if (savedProns.length) {
        setProns(savedProns.map((item) => ({ mot: item.mot, dit: item.dit })));
      } else if (entreprise) {
        setProns([{ mot: entreprise.slice(0, LIMITS.mot), dit: "" }]);
      }
      if (extra.operatorExtra === "autre") setOperatorId("autre");
      else if (
        loaded?.config.operator === "sfr" ||
        loaded?.config.operator === "bouygues" ||
        loaded?.config.operator === "free" ||
        loaded?.config.operator === "orange"
      ) {
        setOperatorId(loaded.config.operator);
      }
      const savedVoice = settings?.voix.voiceId ?? "";
      if (savedVoice === "3ixfadarbuwy") setVoiceId(savedVoice);
      else if (loaded?.config.voice.trim()) setVoiceId("ara");
      const savedMode = loaded?.ui.mode;
      if (
        savedMode === "a_ma_place" ||
        savedMode === "si_pas_decroche" ||
        savedMode === "hors_horaires"
      ) {
        setMode(savedMode);
      } else if (loaded?.config.pickup === "direct") {
        setMode("a_ma_place");
      }
      const savedUrgence = loaded?.ui.urgence;
      if (savedUrgence === "transfert_portable" || savedUrgence === "noter_notifier") {
        setUrgenceAction(savedUrgence);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const cta = useMemo(() => {
    if (current.id === "intro") return "Commencer";
    if (current.id === "done") return "Terminé";
    if (current.id === "renvoi") return "C'est fait";
    return "Continuer";
  }, [current.id]);

  const ctaDisabled =
    saving ||
    (current.id === "voice" && !voiceId) ||
    (current.id === "message" && message.trim().length === 0) ||
    (current.id === "company" && !tradeId) ||
    (current.id === "urgence" && !urgenceAction) ||
    (current.id === "mode" && !mode) ||
    (current.id === "numero" && !shownAknoNumber) ||
    provisionBusy;

  const goBack = () => {
    setError(null);
    if (step === 0) onClose();
    else {
      setNavDir(-1);
      setStep((value) => value - 1);
    }
  };

  const advance = () => {
    hapticLight();
    setNavDir(1);
    setStep((value) => Math.min(last, value + 1));
  };

  const skip = () => {
    if (current.id === "interdits") setInterdits("");
    if (current.id === "faq") setFaq([]);
    if (current.id === "prononciation") setProns([]);
    advance();
  };

  const finish = async (
    forwardApplied?: "direct" | "fallback",
  ): Promise<boolean> => {
    if (!voiceId || !mode || !urgenceAction) return false;
    setSaving(true);
    setError(null);
    const base = await loadReception();
    if (!base) {
      setSaving(false);
      setError(RECEPTION_SAVE_ERROR);
      return false;
    }
    const next = settingsFromReception(base);
    const cleanServices: Service[] = services
      .map((nom) => nom.trim())
      .filter(Boolean)
      .slice(0, LIMITS.services)
      .map((nom) => ({ nom: nom.slice(0, LIMITS.nom) }));
    const cleanFaq: Faq[] = faq
      .map((item) => ({
        q: item.q.trim().slice(0, LIMITS.q),
        r: item.r.trim().slice(0, LIMITS.r),
      }))
      .filter((item) => item.q && item.r)
      .slice(0, LIMITS.faq);
    const cleanQuestions = questions
      .filter((item) => item.on && item.text.trim())
      .map((item) => item.text.trim());
    const cleanInterdits = interdits.trim().slice(0, LIMITS.interdits);
    const merged = cloneReceptionnisteSettings({
      ...next,
      voix: { voiceId: voiceId as ReceptionVoiceId },
      statut: { ...next.statut, mode, iaRepondAuxAppels: true },
      transfert: {
        ...next.transfert,
        numero:
          urgenceAction === "transfert_portable"
            ? mobile.trim()
            : next.transfert.numero,
      },
      script: {
        ...next.script,
        messageAccueil: message.trim().slice(0, MESSAGE_MAX),
        questions: cleanQuestions,
        urgence: urgenceAction,
        neJamaisDire: cleanInterdits,
        peutPrendreRdv: bookingMode === "creneau",
        peutPrendreMessage: true,
      },
    });
    const patch = settingsToSavePatch(merged, base);
    const disponibilites = (
      delaiHabituel && delaiUrgence
        ? formatDisponibilites(delaiHabituel, delaiUrgence)
        : disponibilitesSaved
    ).slice(0, LIMITS.disponibilites);
    const config: ReceptionConfig = {
      ...base.config,
      ...patch.config,
      operator: operatorId === "autre" ? base.config.operator || "orange" : operatorId,
      ...(forwardApplied ? { forwardApplied } : {}),
      presentation: presentation.trim().slice(0, LIMITS.presentation),
      services: cleanServices,
      zone: zone.trim().slice(0, LIMITS.zone),
      urgences: urgences.trim().slice(0, LIMITS.urgences),
      interdits: cleanInterdits,
      faq: cleanFaq,
      consignes: consignes.trim().slice(0, LIMITS.consignes),
      disponibilites,
      prononciations: prons
        .map((item) => ({
          mot: item.mot.trim().slice(0, LIMITS.mot),
          dit: item.dit.trim().slice(0, LIMITS.dit),
        }))
        .filter(
          (item) =>
            item.mot.length >= 2 &&
            item.dit.length > 0 &&
            item.mot.toLowerCase() !== item.dit.toLowerCase(),
        )
        .slice(0, LIMITS.prononciations),
    };
    const ui = {
      ...patch.ui,
      urgencePlage,
      devisGratuit,
      deplacement,
      deplacementMontant: deplacement === "payant" ? deplacementMontant.trim() : "",
      assuranceDecennale: decennale,
      labels,
      operatorExtra: operatorId === "autre" ? "autre" : "",
    } as ReceptionUiMeta;
    const res = await saveReception(
      {
        ...patch,
        config,
        ui,
        horaires: serializeHours(hours),
        telephoneUrgence:
          urgenceAction === "transfert_portable" ? mobile.trim() : patch.telephoneUrgence,
      },
      base,
    );
    if (res.ok && bookingMode) {
      await api("/api/account", {
        action: "booking_link",
        booking_on: bookingMode === "creneau",
      });
    }
    setSaving(false);
    if (!res.ok) {
      setError(RECEPTION_SAVE_ERROR);
      return false;
    }
    hapticLight();
    return true;
  };

  const obtainNumber = async () => {
    if (testMode || provisionBusy) return;
    setProvisionBusy(true);
    setProvisionError(null);
    const res = await api("/api/account", { action: "provision_number" });
    await reloadAccount();
    setProvisionBusy(false);
    if (res.ok && typeof res.phone === "string" && res.phone.trim()) {
      setAssignedNumber(res.phone.trim());
      return;
    }
    setProvisionError(
      typeof res.error === "string" && res.error
        ? res.error
        : res.pending
          ? "Attribution de ton numéro en cours…"
          : "Attribution impossible pour le moment.",
    );
  };

  const openOffers = async () => {
    const saved = await finish();
    if (!saved) return;
    markReceptionSetupResume();
    const { error: authError } = await supabase.auth.updateUser({
      data: { onboarding_pending: true, onboarding_step: "forfait" },
    });
    if (authError) {
      setError("Impossible d'ouvrir les offres. Réessaie.");
      return;
    }
    await supabase.auth.refreshSession();
  };

  const onPrimary = () => {
    if (ctaDisabled) return;
    if (current.id === "mode") {
      void (async () => {
        const saved = await finish();
        if (!saved) return;
        setNavDir(1);
        if (!testMode && realAknoNumber) setStep(renvoiStep);
        else setStep(numeroStep);
      })();
      return;
    }
    if (current.id === "renvoi") {
      void (async () => {
        const applied = mode === "a_ma_place" ? "direct" : "fallback";
        const saved = await finish(applied);
        if (!saved) return;
        setNavDir(1);
        setStep(doneStep);
      })();
      return;
    }
    if (current.id !== "done") {
      advance();
      return;
    }
    onSaved();
  };

  const chooseTrade = (id: TradeId) => {
    setTradeId(id);
    const profile = tradeProfile(id);
    setServices((prev) =>
      prev.some((item) => item.trim()) ? prev : profile.services.slice(0, LIMITS.services),
    );
    setQuestions((prev) =>
      prev.some((item) => item.text.trim())
        ? prev
        : profile.questions.map((text) => ({ text, on: true })),
    );
    setUrgences((prev) => (prev.trim() ? prev : profile.urgences.slice(0, LIMITS.urgences)));
    setInterdits((prev) =>
      prev.trim() ? prev : profile.interdits.join(" ").slice(0, LIMITS.interdits),
    );
    const setup = tradeSetupHints(id);
    setUrgencePlage((prev) => prev ?? setup.urgencePlage);
    setBookingMode((prev) => prev ?? (setup.proposerCreneau ? "creneau" : "message"));
    setDelaiHabituel((prev) => prev ?? setup.delaiHabituel);
    setDelaiUrgence((prev) => prev ?? setup.delaiUrgence);
    setDevisGratuit((prev) => prev ?? setup.devisGratuit);
    setDeplacement((prev) => prev ?? setup.deplacement);
    setDecennale((prev) => prev ?? setup.assuranceDecennale);
    setLabels((prev) => (labelsTouched || prev.length ? prev : setup.labels));
    if (artisanId) {
      void supabase
        .from("artisans")
        .update({ entreprise_metier: profile.label })
        .eq("id", artisanId);
    }
  };

  const generateScript = async () => {
    if (scriptGenerating) return;
    setScriptGenError(null);
    setScriptGenerating(true);
    const voiceMeta = VOICE_OPTIONS.find((option) => option.id === voiceId);
    const questionList = questions
      .filter((item) => item.on && item.text.trim())
      .map((item) => item.text.trim());
    const serviceList = services.map((nom) => nom.trim()).filter(Boolean);
    const profile = tradeId ? tradeProfile(tradeId) : null;
    const setupBrief = [
      `Horaires : ${describeHours(hours)}`,
      urgenceAction === "transfert_portable"
        ? `Urgence : transférer vers ${mobile.trim() || "le portable"}, plage ${URGENCE_PLAGES.find((item) => item.id === urgencePlage)?.label ?? "non précisée"}.`
        : urgenceAction === "noter_notifier"
          ? "Urgence : noter et notifier, sans transfert."
          : "",
      bookingMode === "creneau"
        ? "Rendez-vous : proposer un créneau dans l'agenda."
        : bookingMode === "message"
          ? "Rendez-vous : prendre seulement le message."
          : "",
      delaiHabituel && delaiUrgence
        ? formatDisponibilites(delaiHabituel, delaiUrgence)
        : disponibilitesSaved,
      devisGratuit === null ? "" : `Devis ${devisGratuit ? "gratuit" : "payant"}.`,
      deplacement
        ? `Déplacement : ${DEPLACEMENT_CHOICES.find((item) => item.id === deplacement)?.label ?? deplacement}${deplacement === "payant" && deplacementMontant.trim() ? ` (${deplacementMontant.trim()} €)` : ""}.`
        : "",
      decennale === null ? "" : `Assurance décennale : ${decennale ? "oui" : "non"}.`,
      labels.length ? `Labels : ${labels.join(", ")}.` : "",
      `Opérateur : ${OPERATOR_OPTIONS.find((item) => item.id === operatorId)?.label ?? "Orange"}.`,
      mode ? `Mode : ${MODE_OPTIONS.find((item) => item.id === mode)?.label ?? mode}.` : "",
    ]
      .filter(Boolean)
      .join(" ");
    const tonParts = [
      profile?.ton ?? "",
      voiceMeta ? `Voix ${voiceMeta.label.toLowerCase()} (${voiceMeta.description})` : "",
      message.trim() ? `Accueil : « ${message.trim().slice(0, 220)} »` : "",
      setupBrief,
    ].filter(Boolean);
    const faqForApi = faq
      .map((item) => ({
        q: item.q.trim().slice(0, LIMITS.q),
        r: item.r.trim().slice(0, LIMITS.r),
      }))
      .filter((item) => item.q && item.r)
      .slice(0, LIMITS.faq);
    const pronsForApi = prons
      .map((item) => ({
        mot: item.mot.trim().slice(0, LIMITS.mot),
        dit: item.dit.trim().slice(0, LIMITS.dit),
      }))
      .filter(
        (item) =>
          item.mot.length >= 2 &&
          item.dit.length > 0 &&
          item.mot.toLowerCase() !== item.dit.toLowerCase(),
      )
      .slice(0, LIMITS.prononciations);
    const urgencesText = urgences.trim().slice(0, LIMITS.urgences);
    const interditsText = interdits.trim().slice(0, LIMITS.interdits);
    const interditsForFiche = [
      ...new Set([
        ...(interditsText ? [interditsText] : []),
        ...(profile?.interdits ?? []),
      ]),
    ];
    const res = await api("/api/devis", {
      action: "generate",
      mode: "reception_consignes",
      metier: profile?.label ?? "",
      fiche:
        profile || urgencesText || interditsForFiche.length
          ? {
              services: profile?.services ?? serviceList,
              questions: profile?.questions ?? questionList,
              urgences: urgencesText || profile?.urgences || "",
              interdits: interditsForFiche,
              ton: [profile?.ton ?? "", setupBrief].filter(Boolean).join(" "),
            }
          : undefined,
      presentation: presentation.trim(),
      services: serviceList,
      zone: zone.trim(),
      questions: questionList,
      urgences: urgencesText,
      interdits: interditsText,
      faq: faqForApi,
      prononciations: pronsForApi,
      ton: tonParts.join(". "),
      message_accueil: message.trim(),
      voix: voiceMeta?.label ?? "",
    });
    setScriptGenerating(false);
    if (!res.ok || typeof res.consignes !== "string") {
      setScriptGenError(res.error || "Génération impossible. Réessayez.");
      return;
    }
    setConsignes(res.consignes.slice(0, LIMITS.consignes));
    hapticLight();
  };

  const iconFor = (id: StepId) => {
    const common = { className: "reception-setup__icon", strokeWidth: 1.6, "aria-hidden": true as const };
    if (id === "intro") return <Phone {...common} />;
    if (id === "voice") return <Sparkles {...common} />;
    if (id === "message") return <MessageSquare {...common} />;
    if (id === "company") return <Building2 {...common} />;
    if (id === "horaires") return <Clock {...common} />;
    if (id === "services") return <Wrench {...common} />;
    if (id === "questions") return <ListChecks {...common} />;
    if (id === "rdv") return <CalendarClock {...common} />;
    if (id === "devis") return <BadgeCheck {...common} />;
    if (id === "script") return <ScrollText {...common} />;
    if (id === "urgence") return <ShieldAlert {...common} />;
    if (id === "interdits") return <Ban {...common} />;
    if (id === "faq") return <CircleHelp {...common} />;
    if (id === "prononciation") return <Volume2 {...common} />;
    if (id === "mode" || id === "numero" || id === "renvoi") return <Phone {...common} />;
    return null;
  };

  return createPortal(
    <div
      className={`reception-setup${reduceMotion ? " reception-setup--reduce" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="reception-setup-title"
    >
      <header className="reception-setup__top">
        <SetupPressable
          type="button"
          reduceMotion={reduceMotion}
          className="reception-setup__back"
          onClick={goBack}
          aria-label="Retour"
        >
          <ChevronLeft size={28} strokeWidth={2.2} aria-hidden />
        </SetupPressable>
        <div className="reception-setup__progress">
          <p className="reception-setup__progress-label">
            Étape {step + 1} sur {STEPS.length}
          </p>
          <div
            className="reception-setup__progress-track"
            role="progressbar"
            aria-valuemin={1}
            aria-valuemax={STEPS.length}
            aria-valuenow={step + 1}
            aria-label={`Étape ${step + 1} sur ${STEPS.length}`}
          >
            <motion.div
              className="reception-setup__progress-fill"
              animate={{ width: `${((step + 1) / STEPS.length) * 100}%` }}
              transition={motionTransitionSoft(reduceMotion)}
            />
          </div>
        </div>
      </header>
      <div className="reception-setup__viewport">
        <AnimatePresence mode="sync" custom={navDir} initial={false}>
          <motion.section
            key={current.id}
            custom={navDir}
            variants={stepVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            transition={stepTransition}
            className="reception-setup__screen"
          >
            <motion.div
              className="reception-setup__screen-hero"
              {...setupAppearProps(0, reduceMotion)}
            >
              {current.id === "done" ? (
                <DoneCheck reduceMotion={reduceMotion} />
              ) : (
                iconFor(current.id)
              )}
            </motion.div>
            <motion.h2
              id="reception-setup-title"
              className="reception-setup__title"
              {...setupAppearProps(
                1,
                reduceMotion,
                current.id === "done" && !reduceMotion ? 0.22 : 0,
              )}
            >
              {current.id === "numero" && isLite && !testMode
                ? "Active ta réceptionniste"
                : current.title}
            </motion.h2>
            <motion.p
              className="reception-setup__subtitle"
              {...setupAppearProps(
                2,
                reduceMotion,
                current.id === "done" && !reduceMotion ? 0.26 : 0,
              )}
            >
              {current.id === "numero" && isLite && !testMode
                ? "Ta configuration est enregistrée."
                : current.subtitle}
            </motion.p>
            <motion.div
              className="reception-setup__screen-body"
              {...setupAppearProps(3, reduceMotion)}
            >
              {current.id === "intro" ? (
                <ul className="reception-setup__features">
                  <li className="reception-setup__feature">
                    <Clock aria-hidden />
                    Elle répond 24 h/24
                  </li>
                  <li className="reception-setup__feature">
                    <MessageSquare aria-hidden />
                    Elle note le besoin du client
                  </li>
                  <li className="reception-setup__feature">
                    <Check aria-hidden />
                    Tu reçois un résumé
                  </li>
                </ul>
              ) : null}
              {current.id === "voice" ? (
                <div className="reception-setup__voices" role="radiogroup" aria-label="Voix">
                  {VOICE_OPTIONS.map((option) => {
                    const selected = voiceId === option.id;
                    const previewing = previewVoiceId === option.id;
                    return (
                      <motion.div
                        key={option.id}
                        className={`reception-setup__voice${selected ? " reception-setup__voice--on" : ""}`}
                        animate={{
                          borderColor: selected ? "#007aff" : "rgba(0, 0, 0, 0)",
                        }}
                        transition={reduceMotion ? MOTION_FADE : SETUP_SELECTED_FADE}
                      >
                        <SetupPressable
                          type="button"
                          reduceMotion={reduceMotion}
                          role="radio"
                          aria-checked={selected}
                          className="reception-setup__voice-hit"
                          onClick={() => setVoiceId(option.id)}
                        >
                          <span className="reception-setup__voice-title-row">
                            <span className="reception-setup__voice-name">{option.label}</span>
                            {previewing && !reduceMotion ? (
                              <span className="reception-setup__voice-wave" aria-hidden>
                                <span />
                                <span />
                                <span />
                                <span />
                              </span>
                            ) : null}
                          </span>
                          <span className="reception-setup__voice-meta">{option.description}</span>
                        </SetupPressable>
                        <VoicePreviewButton
                          voiceId={option.id}
                          label={option.label}
                          onPlayingChange={(playing) =>
                            setPreviewVoiceId(playing ? option.id : null)
                          }
                        />
                      </motion.div>
                    );
                  })}
                </div>
              ) : null}
              {current.id === "message" ? (
                <CountField
                  label="Message d'accueil"
                  value={message}
                  max={MESSAGE_MAX}
                  onChange={setMessage}
                />
              ) : null}
              {current.id === "company" ? (
                <>
                  {tradeFromAccount && tradeId ? (
                    <div className="reception-setup__list">
                      <div className="reception-setup__chip">
                        <span className="reception-setup__voice-name">
                          {tradeProfile(tradeId).label}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="reception-setup__list">
                      <div className="reception-setup__chip">
                        <input
                          type="search"
                          aria-label="Rechercher un métier"
                          placeholder="Rechercher un métier"
                          value={tradeQuery}
                          onChange={(event) => setTradeQuery(event.target.value)}
                        />
                      </div>
                      <div
                        className="reception-setup__radios"
                        role="radiogroup"
                        aria-label="Métier"
                      >
                        {searchTradeProfiles(tradeQuery).map((option) => {
                          const selected = tradeId === option.id;
                          return (
                            <SetupPressable reduceMotion={reduceMotion}
                              key={option.id}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              className={`reception-setup__radio${selected ? " reception-setup__radio--on" : ""}`}
                              onClick={() => chooseTrade(option.id)}
                            >
                              <span className="reception-setup__radio-mark" aria-hidden />
                              {option.label}
                            </SetupPressable>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  <CountField
                    label="Présentation"
                    value={presentation}
                    max={LIMITS.presentation}
                    onChange={setPresentation}
                  />
                </>
              ) : null}
              {current.id === "horaires" ? (
                <div className="reception-setup__list">
                  {hours.map((day) => (
                    <div className="reception-setup__day" key={day.id}>
                      <span className="reception-setup__day-name">{DAY_LABELS[day.id]}</span>
                      <label className="reception-setup__day-open">
                        <input
                          type="checkbox"
                          checked={day.open}
                          aria-label={`${DAY_LABELS[day.id]} ouvert`}
                          onChange={(event) =>
                            setHours((prev) =>
                              prev.map((row) =>
                                row.id === day.id ? { ...row, open: event.target.checked } : row,
                              ),
                            )
                          }
                        />
                        {day.open ? "Ouvert" : "Fermé"}
                      </label>
                      <SetupCollapse show={day.open} reduceMotion={reduceMotion}>
                        <motion.div
                          className="reception-setup__day-times"
                          layout={!reduceMotion}
                        >
                          <input
                            className="reception-setup__time"
                            type="time"
                            aria-label={`${DAY_LABELS[day.id]} début`}
                            value={day.start}
                            onChange={(event) =>
                              setHours((prev) =>
                                prev.map((row) =>
                                  row.id === day.id ? { ...row, start: event.target.value } : row,
                                ),
                              )
                            }
                          />
                          <input
                            className="reception-setup__time"
                            type="time"
                            aria-label={`${DAY_LABELS[day.id]} fin`}
                            value={day.end}
                            onChange={(event) =>
                              setHours((prev) =>
                                prev.map((row) =>
                                  row.id === day.id ? { ...row, end: event.target.value } : row,
                                ),
                              )
                            }
                          />
                        </motion.div>
                      </SetupCollapse>
                    </div>
                  ))}
                  <SetupPressable reduceMotion={reduceMotion}
                    type="button"
                    className="reception-setup__add"
                    onClick={() =>
                      setHours((prev) =>
                        prev.map((day) => ({
                          ...day,
                          open: prev[0]?.open ?? true,
                          start: prev[0]?.start ?? "08:00",
                          end: prev[0]?.end ?? "18:00",
                        })),
                      )
                    }
                  >
                    Copier sur tous les jours
                  </SetupPressable>
                </div>
              ) : null}
              {current.id === "services" ? (
                <div className="reception-setup__list">
                  {services.map((nom, serviceIndex) => (
                    <div className="reception-setup__chip" key={`service-${serviceIndex}`}>
                      <input
                        type="text"
                        aria-label={`Prestation ${serviceIndex + 1}`}
                        value={nom}
                        maxLength={LIMITS.nom}
                        onChange={(event) =>
                          setServices((prev) =>
                            prev.map((item, itemIndex) =>
                              itemIndex === serviceIndex ? event.target.value : item,
                            ),
                          )
                        }
                      />
                      <SetupPressable reduceMotion={reduceMotion}
                        type="button"
                        className="reception-setup__remove"
                        aria-label={`Supprimer la prestation ${serviceIndex + 1}`}
                        onClick={() =>
                          setServices((prev) => prev.filter((_, itemIndex) => itemIndex !== serviceIndex))
                        }
                      >
                        ×
                      </SetupPressable>
                    </div>
                  ))}
                  {services.length < LIMITS.services ? (
                    <SetupPressable reduceMotion={reduceMotion}
                      type="button"
                      className="reception-setup__add"
                      onClick={() => setServices((prev) => [...prev, ""])}
                    >
                      Ajouter une prestation
                    </SetupPressable>
                  ) : null}
                  <CountField
                    label="Zone d'intervention"
                    value={zone}
                    max={LIMITS.zone}
                    onChange={setZone}
                  />
                </div>
              ) : null}
              {current.id === "questions" ? (
                <div className="reception-setup__list">
                  {questions.map((item, questionIndex) => (
                    <label className="reception-setup__chip" key={`question-${questionIndex}`}>
                      <input
                        type="checkbox"
                        checked={item.on}
                        aria-label={`Poser : ${item.text || "question"}`}
                        onChange={(event) =>
                          setQuestions((prev) =>
                            prev.map((row, rowIndex) =>
                              rowIndex === questionIndex
                                ? { ...row, on: event.target.checked }
                                : row,
                            ),
                          )
                        }
                      />
                      <input
                        type="text"
                        value={item.text}
                        aria-label={`Question ${questionIndex + 1}`}
                        onChange={(event) =>
                          setQuestions((prev) =>
                            prev.map((row, rowIndex) =>
                              rowIndex === questionIndex
                                ? { ...row, text: event.target.value }
                                : row,
                            ),
                          )
                        }
                      />
                    </label>
                  ))}
                  <SetupPressable reduceMotion={reduceMotion}
                    type="button"
                    className="reception-setup__add"
                    onClick={() => setQuestions((prev) => [...prev, { text: "", on: true }])}
                  >
                    Ajouter une question
                  </SetupPressable>
                </div>
              ) : null}
              {current.id === "rdv" ? (
                <div className="reception-setup__list">
                  <div className="reception-setup__radios" role="radiogroup" aria-label="Rendez-vous">
                    <SetupPressable reduceMotion={reduceMotion}
                      type="button"
                      role="radio"
                      aria-checked={bookingMode === "creneau"}
                      className={`reception-setup__radio${bookingMode === "creneau" ? " reception-setup__radio--on" : ""}`}
                      onClick={() => setBookingMode("creneau")}
                    >
                      <span className="reception-setup__radio-mark" aria-hidden />
                      Proposer un créneau dans mon agenda
                    </SetupPressable>
                    <SetupPressable reduceMotion={reduceMotion}
                      type="button"
                      role="radio"
                      aria-checked={bookingMode === "message"}
                      className={`reception-setup__radio${bookingMode === "message" ? " reception-setup__radio--on" : ""}`}
                      onClick={() => setBookingMode("message")}
                    >
                      <span className="reception-setup__radio-mark" aria-hidden />
                      Prendre seulement le message
                    </SetupPressable>
                  </div>
                  <p className="reception-setup__section-label">Délai habituel</p>
                  <div className="reception-setup__radios" role="radiogroup" aria-label="Délai habituel">
                    {DELAY_CHOICES.map((option) => (
                      <SetupPressable reduceMotion={reduceMotion}
                        key={option.id}
                        type="button"
                        role="radio"
                        aria-checked={delaiHabituel === option.id}
                        className={`reception-setup__radio${delaiHabituel === option.id ? " reception-setup__radio--on" : ""}`}
                        onClick={() => setDelaiHabituel(option.id)}
                      >
                        <span className="reception-setup__radio-mark" aria-hidden />
                        {option.label}
                      </SetupPressable>
                    ))}
                  </div>
                  <p className="reception-setup__section-label">Délai pour une urgence</p>
                  <div className="reception-setup__radios" role="radiogroup" aria-label="Délai urgence">
                    {DELAY_CHOICES.map((option) => (
                      <SetupPressable reduceMotion={reduceMotion}
                        key={`urg-${option.id}`}
                        type="button"
                        role="radio"
                        aria-checked={delaiUrgence === option.id}
                        className={`reception-setup__radio${delaiUrgence === option.id ? " reception-setup__radio--on" : ""}`}
                        onClick={() => setDelaiUrgence(option.id)}
                      >
                        <span className="reception-setup__radio-mark" aria-hidden />
                        {option.label}
                      </SetupPressable>
                    ))}
                  </div>
                </div>
              ) : null}
              {current.id === "devis" ? (
                <div className="reception-setup__list">
                  <p className="reception-setup__section-label">Devis gratuit</p>
                  <div className="reception-setup__radios" role="radiogroup" aria-label="Devis gratuit">
                    {[true, false].map((value) => (
                      <SetupPressable reduceMotion={reduceMotion}
                        key={String(value)}
                        type="button"
                        role="radio"
                        aria-checked={devisGratuit === value}
                        className={`reception-setup__radio${devisGratuit === value ? " reception-setup__radio--on" : ""}`}
                        onClick={() => setDevisGratuit(value)}
                      >
                        <span className="reception-setup__radio-mark" aria-hidden />
                        {value ? "Oui" : "Non"}
                      </SetupPressable>
                    ))}
                  </div>
                  <p className="reception-setup__section-label">Déplacement</p>
                  <div className="reception-setup__radios" role="radiogroup" aria-label="Déplacement">
                    {DEPLACEMENT_CHOICES.map((option) => (
                      <SetupPressable reduceMotion={reduceMotion}
                        key={option.id}
                        type="button"
                        role="radio"
                        aria-checked={deplacement === option.id}
                        className={`reception-setup__radio${deplacement === option.id ? " reception-setup__radio--on" : ""}`}
                        onClick={() => setDeplacement(option.id)}
                      >
                        <span className="reception-setup__radio-mark" aria-hidden />
                        {option.label}
                      </SetupPressable>
                    ))}
                  </div>
                  <SetupCollapse show={deplacement === "payant"} reduceMotion={reduceMotion}>
                    <div className="reception-setup__chip">
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label="Montant du déplacement"
                        placeholder="Montant en euros"
                        value={deplacementMontant}
                        onChange={(event) => setDeplacementMontant(event.target.value.slice(0, 12))}
                      />
                    </div>
                  </SetupCollapse>
                  <p className="reception-setup__section-label">Assurance décennale</p>
                  <div className="reception-setup__radios" role="radiogroup" aria-label="Assurance décennale">
                    {[true, false].map((value) => (
                      <SetupPressable reduceMotion={reduceMotion}
                        key={`dec-${String(value)}`}
                        type="button"
                        role="radio"
                        aria-checked={decennale === value}
                        className={`reception-setup__radio${decennale === value ? " reception-setup__radio--on" : ""}`}
                        onClick={() => setDecennale(value)}
                      >
                        <span className="reception-setup__radio-mark" aria-hidden />
                        {value ? "Oui" : "Non"}
                      </SetupPressable>
                    ))}
                  </div>
                  <p className="reception-setup__section-label">Labels</p>
                  <div className="reception-setup__radios" role="group" aria-label="Labels">
                    {GARANTIE_LABELS.map((option) => {
                      const selected = labels.includes(option.id);
                      return (
                        <SetupPressable reduceMotion={reduceMotion}
                          key={option.id}
                          type="button"
                          aria-pressed={selected}
                          className={`reception-setup__radio${selected ? " reception-setup__radio--on" : ""}`}
                          onClick={() => {
                            setLabelsTouched(true);
                            setLabels((prev) => {
                              if (option.id === "aucun") return ["aucun"];
                              const next = prev.filter((item) => item !== "aucun" && item !== option.id);
                              return prev.includes(option.id) ? next : [...next, option.id];
                            });
                          }}
                        >
                          <span className="reception-setup__radio-mark" aria-hidden />
                          {option.label}
                        </SetupPressable>
                      );
                    })}
                  </div>
                </div>
              ) : null}
              {current.id === "script" ? (
                <div className="reception-setup__script">
                  {consignes.trim().length === 0 && !scriptGenerating ? (
                    <SetupPressable
                      type="button"
                      reduceMotion={reduceMotion}
                      className="reception-setup__ai"
                      onClick={() => void generateScript()}
                    >
                      <Sparkles size={18} strokeWidth={2.2} aria-hidden />
                      Générer avec l&apos;IA
                    </SetupPressable>
                  ) : null}
                  <label className="reception-setup__field reception-setup__field--script">
                    {scriptGenerating ? (
                      <motion.textarea
                        key="script-loading"
                        className="reception-setup__textarea reception-setup__textarea--script reception-setup__textarea--shimmer"
                        aria-label="Consignes pour l'IA"
                        aria-busy
                        readOnly
                        placeholder="Génération en cours…"
                        animate={{ opacity: 1 }}
                        initial={{ opacity: 1 }}
                      />
                    ) : (
                      <motion.textarea
                        key={`script-${consignes.length > 0 ? "filled" : "empty"}`}
                        className="reception-setup__textarea reception-setup__textarea--script"
                        aria-label="Consignes pour l'IA"
                        value={consignes}
                        placeholder="Consignes pour la réceptionniste pendant l'appel"
                        maxLength={LIMITS.consignes}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={MOTION_FADE}
                        onChange={(event) =>
                          setConsignes(event.target.value.slice(0, LIMITS.consignes))
                        }
                      />
                    )}
                    {!scriptGenerating ? (
                      <p className="reception-setup__count">
                        {consignes.length}/{LIMITS.consignes}
                      </p>
                    ) : null}
                  </label>
                  {consignes.trim().length > 0 || scriptGenerating ? (
                    <SetupPressable
                      type="button"
                      reduceMotion={reduceMotion}
                      className="reception-setup__ai reception-setup__ai--secondary"
                      disabled={scriptGenerating}
                      onClick={() => void generateScript()}
                    >
                      {scriptGenerating ? "Génération…" : "Régénérer"}
                    </SetupPressable>
                  ) : null}
                  {scriptGenError ? (
                    <p className="reception-setup__script-error" role="alert">
                      {scriptGenError}
                    </p>
                  ) : null}
                </div>
              ) : null}
              {current.id === "urgence" ? (
                <>
                  <div className="reception-setup__radios" role="radiogroup" aria-label="Urgence">
                    {URGENCE_OPTIONS.map((option) => {
                      const selected = urgenceAction === option.id;
                      return (
                        <SetupPressable reduceMotion={reduceMotion}
                          key={option.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          className={`reception-setup__radio${selected ? " reception-setup__radio--on" : ""}`}
                          onClick={() => setUrgenceAction(option.id)}
                        >
                          <span className="reception-setup__radio-mark" aria-hidden />
                          {option.label}
                        </SetupPressable>
                      );
                    })}
                  </div>
                  <SetupCollapse
                    show={urgenceAction === "transfert_portable"}
                    reduceMotion={reduceMotion}
                  >
                    <label className="reception-setup__field">
                      <span className="reception-setup__section-label">Portable</span>
                      <input
                        className="reception-setup__tel"
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel"
                        aria-label="Numéro de portable"
                        value={mobile}
                        onChange={(event) => setMobile(event.target.value)}
                      />
                    </label>
                    <div
                      className="reception-setup__radios"
                      role="radiogroup"
                      aria-label="Plages où l'on peut te déranger"
                    >
                      {URGENCE_PLAGES.map((option) => (
                        <SetupPressable reduceMotion={reduceMotion}
                          key={option.id}
                          type="button"
                          role="radio"
                          aria-checked={urgencePlage === option.id}
                          className={`reception-setup__radio${urgencePlage === option.id ? " reception-setup__radio--on" : ""}`}
                          onClick={() => setUrgencePlage(option.id)}
                        >
                          <span className="reception-setup__radio-mark" aria-hidden />
                          {option.label}
                        </SetupPressable>
                      ))}
                    </div>
                  </SetupCollapse>
                  <CountField
                    label="Ce qui compte comme une urgence"
                    value={urgences}
                    max={LIMITS.urgences}
                    onChange={setUrgences}
                  />
                </>
              ) : null}
              {current.id === "interdits" ? (
                <CountField
                  label="À ne jamais dire"
                  value={interdits}
                  max={LIMITS.interdits}
                  onChange={setInterdits}
                />
              ) : null}
              {current.id === "faq" ? (
                <motion.div className="reception-setup__list" layout={!reduceMotion}>
                  <AnimatePresence initial={false}>
                  {faq.map((item, faqIndex) => (
                    <motion.div
                      className="reception-setup__faq"
                      key={`faq-${faqIndex}`}
                      layout={!reduceMotion}
                      initial={reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                      animate={reduceMotion ? { opacity: 1 } : { opacity: 1, height: "auto" }}
                      exit={reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                      transition={
                        reduceMotion
                          ? MOTION_FADE
                          : { type: "spring", stiffness: 400, damping: 40 }
                      }
                    >
                      <input
                        className="reception-setup__faq-q"
                        type="text"
                        aria-label={`Question fréquente ${faqIndex + 1}`}
                        value={item.q}
                        maxLength={LIMITS.q}
                        onChange={(event) =>
                          setFaq((prev) =>
                            prev.map((row, rowIndex) =>
                              rowIndex === faqIndex ? { ...row, q: event.target.value } : row,
                            ),
                          )
                        }
                      />
                      <textarea
                        className="reception-setup__faq-r"
                        aria-label={`Réponse ${faqIndex + 1}`}
                        value={item.r}
                        maxLength={LIMITS.r}
                        onChange={(event) =>
                          setFaq((prev) =>
                            prev.map((row, rowIndex) =>
                              rowIndex === faqIndex ? { ...row, r: event.target.value } : row,
                            ),
                          )
                        }
                      />
                      <SetupPressable reduceMotion={reduceMotion}
                        type="button"
                        className="reception-setup__remove"
                        aria-label={`Supprimer la question ${faqIndex + 1}`}
                        onClick={() => setFaq((prev) => prev.filter((_, rowIndex) => rowIndex !== faqIndex))}
                      >
                        ×
                      </SetupPressable>
                    </motion.div>
                  ))}
                  </AnimatePresence>
                  {faq.length < LIMITS.faq ? (
                    <SetupPressable reduceMotion={reduceMotion}
                      type="button"
                      className="reception-setup__add"
                      onClick={() => setFaq((prev) => [...prev, { q: "", r: "" }])}
                    >
                      Ajouter une question
                    </SetupPressable>
                  ) : null}
                </motion.div>
              ) : null}
              {current.id === "prononciation" ? (
                <motion.div className="reception-setup__list" layout={!reduceMotion}>
                  <AnimatePresence initial={false}>
                  {prons.map((item, pronIndex) => (
                    <motion.div
                      className="reception-setup__pron"
                      key={`pron-${pronIndex}`}
                      layout={!reduceMotion}
                      initial={reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                      animate={reduceMotion ? { opacity: 1 } : { opacity: 1, height: "auto" }}
                      exit={reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                      transition={
                        reduceMotion
                          ? MOTION_FADE
                          : { type: "spring", stiffness: 400, damping: 40 }
                      }
                    >
                      <input
                        type="text"
                        aria-label={`Mot ${pronIndex + 1}`}
                        placeholder="Mot"
                        value={item.mot}
                        maxLength={LIMITS.mot}
                        onChange={(event) =>
                          setProns((prev) =>
                            prev.map((row, rowIndex) =>
                              rowIndex === pronIndex ? { ...row, mot: event.target.value } : row,
                            ),
                          )
                        }
                      />
                      <input
                        type="text"
                        aria-label={`Comment dire le mot ${pronIndex + 1}`}
                        placeholder="Comment le dire"
                        value={item.dit}
                        maxLength={LIMITS.dit}
                        onChange={(event) =>
                          setProns((prev) =>
                            prev.map((row, rowIndex) =>
                              rowIndex === pronIndex ? { ...row, dit: event.target.value } : row,
                            ),
                          )
                        }
                      />
                      <SetupPressable reduceMotion={reduceMotion}
                        type="button"
                        className="reception-setup__remove"
                        aria-label={`Supprimer la ligne ${pronIndex + 1}`}
                        onClick={() => setProns((prev) => prev.filter((_, rowIndex) => rowIndex !== pronIndex))}
                      >
                        ×
                      </SetupPressable>
                    </motion.div>
                  ))}
                  </AnimatePresence>
                  {prons.length < LIMITS.prononciations ? (
                    <SetupPressable reduceMotion={reduceMotion}
                      type="button"
                      className="reception-setup__add"
                      onClick={() => setProns((prev) => [...prev, { mot: "", dit: "" }])}
                    >
                      Ajouter un mot
                    </SetupPressable>
                  ) : null}
                </motion.div>
              ) : null}
              {current.id === "mode" ? (
                <div className="reception-setup__list">
                  <div className="reception-setup__radios" role="radiogroup" aria-label="Mode">
                    {MODE_OPTIONS.map((option) => {
                      const selected = mode === option.id;
                      return (
                        <SetupPressable reduceMotion={reduceMotion}
                          key={option.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          className={`reception-setup__radio${selected ? " reception-setup__radio--on" : ""}`}
                          onClick={() => setMode(option.id)}
                        >
                          <span className="reception-setup__radio-mark" aria-hidden />
                          {option.label}
                        </SetupPressable>
                      );
                    })}
                  </div>
                  <p className="reception-setup__section-label">Opérateur</p>
                  <div className="reception-setup__radios" role="radiogroup" aria-label="Opérateur">
                    {OPERATOR_OPTIONS.map((option) => {
                      const selected = operatorId === option.id;
                      return (
                        <SetupPressable reduceMotion={reduceMotion}
                          key={option.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          className={`reception-setup__radio${selected ? " reception-setup__radio--on" : ""}`}
                          onClick={() => setOperatorId(option.id)}
                        >
                          <span className="reception-setup__radio-mark" aria-hidden />
                          {option.label}
                        </SetupPressable>
                      );
                    })}
                  </div>
                </div>
              ) : null}
              {current.id === "numero" ? (
                <div className="reception-setup__list">
                  {isLite && !testMode ? (
                    <SetupPressable reduceMotion={reduceMotion}
                      type="button"
                      className="reception-setup__ai"
                      onClick={() => void openOffers()}
                    >
                      Voir les offres
                    </SetupPressable>
                  ) : testMode || shownAknoNumber ? (
                    <p className="reception-setup__number">
                      {shownAknoNumber}
                      {testMode ? (
                        <span className="reception-setup__test">Test</span>
                      ) : null}
                    </p>
                  ) : (
                    <SetupPressable reduceMotion={reduceMotion}
                      type="button"
                      className="reception-setup__ai"
                      disabled={provisionBusy}
                      onClick={() => void obtainNumber()}
                    >
                      {provisionBusy ? "Attribution…" : "Obtenir mon numéro"}
                    </SetupPressable>
                  )}
                  {provisionError ? (
                    <p className="reception-setup__script-error" role="alert">
                      {provisionError}
                    </p>
                  ) : null}
                </div>
              ) : null}
              {current.id === "renvoi" ? (
                <ForwardGuide
                  operatorId={operatorId}
                  mode={mode}
                  aknoNumber={shownAknoNumber}
                  testMode={testMode}
                />
              ) : null}
            </motion.div>
          </motion.section>
        </AnimatePresence>
      </div>
      <footer className="reception-setup__footer">
        {current.id === "interdits" || current.id === "faq" || current.id === "prononciation" ? (
          <SetupPressable
            type="button"
            reduceMotion={reduceMotion}
            className="reception-setup__skip"
            onClick={skip}
          >
            Passer
          </SetupPressable>
        ) : null}
        <SetupPressable
          type="button"
          reduceMotion={reduceMotion}
          className="reception-setup__cta"
          disabled={ctaDisabled}
          onClick={onPrimary}
        >
          {saving ? "Enregistrement…" : cta}
        </SetupPressable>
        {error ? (
          <p className="reception-setup__error" role="alert">
            {error}
          </p>
        ) : null}
      </footer>
    </div>,
    document.body,
  );
}

function ForwardGuide({
  operatorId,
  mode,
  aknoNumber,
  testMode,
}: {
  operatorId: ForwardOperator | "autre";
  mode: ReceptionMode | null;
  aknoNumber: string;
  testMode?: boolean;
}) {
  const guideOperator: ForwardOperator = operatorId === "autre" ? "free" : operatorId;
  const target = mode === "a_ma_place" ? "direct" : "fallback";
  const steps = aknoNumber.trim()
    ? forwardSteps(guideOperator, aknoNumber, "", target)
    : [];
  return (
    <div className="reception-setup__guide">
      {aknoNumber ? (
        <p className="reception-setup__number">
          {aknoNumber}
          {testMode ? <span className="reception-setup__test">Test</span> : null}
        </p>
      ) : null}
      {operatorId === "autre" ? (
        <p className="reception-setup__guide-note">
          Codes de la norme GSM, à adapter selon votre opérateur.
        </p>
      ) : null}
      {steps.length === 0 ? (
        <p className="reception-setup__guide-note">
          Ton numéro Akno n&apos;est pas encore attribué. Le code à composer
          apparaîtra ici dès qu&apos;il sera actif.
        </p>
      ) : (
        steps.map((step) => (
          <div className="reception-setup__guide-step" key={step.id}>
            <p className="reception-setup__guide-label">{step.label}</p>
            <p className="reception-setup__guide-hint">{step.hint}</p>
            <p className="reception-setup__code">{step.code}</p>
            <a className="reception-setup__composer" href={step.tel}>
              Composer
            </a>
          </div>
        ))
      )}
    </div>
  );
}

function CountField({
  label,
  value,
  max,
  onChange,
}: {
  label: string;
  value: string;
  max: number;
  onChange: (value: string) => void;
}) {
  const countId = `${label}-count`;
  return (
    <label className="reception-setup__field">
      <textarea
        className="reception-setup__textarea"
        aria-label={label}
        value={value}
        maxLength={max}
        onChange={(event) => onChange(event.target.value.slice(0, max))}
        aria-describedby={countId}
      />
      <p id={countId} className="reception-setup__count">
        {value.length}/{max}
      </p>
    </label>
  );
}
