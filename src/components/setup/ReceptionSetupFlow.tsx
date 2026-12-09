import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type InputHTMLAttributes,
} from "react";
import {
  Building2,
  CalendarClock,
  Check,
  Clock,
  ListChecks,
  MessageSquare,
  Phone,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { api, reloadAccount, useAccount } from "../../lib/accountApi";
import { useReducedMotion } from "motion/react";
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
  delayLabel,
  foldTradeKey,
  parseDisponibilites,
  resolveTradeId,
  TRADE_PROFILES,
  tradeProfile,
  tradeSetupHints,
  type DeplacementChoice,
  type DelayChoice,
  type GarantieLabel,
  type TradeId,
  type UrgencePlage,
} from "./tradeProfiles";
import {
  agendaFromRaw,
  readReceptionConfigBlob,
  restoreAgendaOnReceptionConfig,
} from "./agendaSetupSave";
import {
  chantierFromRaw,
  restoreChantierOnReceptionConfig,
} from "./chantierSetupSave";
import {
  facturationFromRaw,
  restoreFacturationOnReceptionConfig,
} from "./facturationSetupSave";
import {
  defaultSetupHours,
  describeSetupHours,
  hoursVaryByDay,
  parseSetupHours,
  pickCommonHours,
  serializeSetupHours,
  SETUP_DAY_LABELS,
  SETUP_DAY_PILL_LABELS,
  type SetupDayHours,
  type SetupDayId,
} from "./setupHours";
import {
  isReceptionSetupPreview,
  markReceptionSetupResume,
} from "./setupStatus";
import {
  DayPillStrip,
  EditableListRow,
  ListAddRow,
  ListGroup,
  ListRow,
  MenuRow,
  PrimaryButton,
  TextField,
} from "../ui";
import {
  SetupCheckRows,
  SetupCollapse,
  SetupDoneCheck,
  SetupFlowShell,
  scrollToFirstSetupFieldError,
  setupHapticLight,
  useSetupBackgroundSave,
} from "./SetupFlowShell";
import { stopVoicePreview, useVoicePreview } from "./VoicePreviewButton";
import { normalizePlanId, type PlanId } from "../../onboarding/plans";
import "./ReceptionSetupFlow.css";

const PREMIERS_PAS_STEP_DONE = "akno-premiers-pas-step-done";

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
  | "accueil"
  | "entreprise"
  | "horaires"
  | "appels"
  | "urgence"
  | "activation"
  | "done";

type FieldErrorKey =
  | "voice"
  | "message"
  | "metier"
  | "urgence"
  | "mode"
  | "numero"
  | "mobile";

const TEST_AKNO_NUMBER = "01 23 45 67 89";

const SETUP_DELAY_MENU_LABELS: Record<DelayChoice, string> = {
  "24h": "24 h",
  "48h": "48 h",
  "1w": "1 semaine",
  "2w": "2 semaines",
  variable: "Variable",
};

const METIER_SAVED_VALUE = "__saved_metier__";

type UrgenceDelayChoice = "jour" | "24h" | "48h" | "variable";

const URGENCE_DELAY_OPTIONS: {
  id: UrgenceDelayChoice;
  label: string;
  saveLabel: string;
}[] = [
  { id: "jour", label: "Le jour même", saveLabel: "Le jour même" },
  { id: "24h", label: "Sous 24 h", saveLabel: "Sous 24 h" },
  { id: "48h", label: "Sous 48 h", saveLabel: "Sous 48 h" },
  { id: "variable", label: "Variable", saveLabel: "Variable" },
];

function normalizeUrgenceDelayChoice(
  value: DelayChoice | UrgenceDelayChoice | null | undefined,
): UrgenceDelayChoice | null {
  if (!value) return null;
  if (value === "jour" || value === "24h" || value === "48h" || value === "variable") {
    return value;
  }
  if (value === "1w" || value === "2w") return "24h";
  return "24h";
}

function parseUrgenceDelayFromDisponibilites(raw: string): UrgenceDelayChoice | null {
  if (raw.includes("Délai urgence : Le jour même")) return "jour";
  for (const option of URGENCE_DELAY_OPTIONS) {
    if (raw.includes(`Délai urgence : ${option.saveLabel}`)) return option.id;
  }
  return null;
}

function formatDisponibilitesForSetup(
  habituel: DelayChoice,
  urgence: UrgenceDelayChoice,
): string {
  const urgLabel =
    URGENCE_DELAY_OPTIONS.find((option) => option.id === urgence)?.saveLabel ?? urgence;
  return `Délai habituel : ${delayLabel(habituel)}. Délai urgence : ${urgLabel}.`;
}

function roundSetupTime(value: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) return value;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return value;
  let total = Math.round((hours * 60 + minutes) / 15) * 15;
  if (total >= 24 * 60) total = 23 * 60 + 45;
  const roundedHours = Math.floor(total / 60);
  const roundedMinutes = total % 60;
  return `${String(roundedHours).padStart(2, "0")}:${String(roundedMinutes).padStart(2, "0")}`;
}

function tradeIdFromEntrepriseMetier(raw: string): TradeId | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const folded = foldTradeKey(trimmed);
  for (const profile of TRADE_PROFILES) {
    if (foldTradeKey(profile.label) === folded) return profile.id;
  }
  return resolveTradeId(trimmed);
}

function receptionForwardTextTu(text: string): string {
  return text
    .replace(/\bVotre portable\b/g, "Ton portable")
    .replace(/\bvotre portable\b/g, "ton portable")
    .replace(/à votre place/g, "à ta place")
    .replace(/si vous ne décrochez pas/g, "si tu ne décroches pas");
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
    id: "accueil",
    title: "Sa voix et son accueil",
    subtitle: "Choisis sa voix et ce qu'elle dit en décrochant.",
  },
  {
    id: "entreprise",
    title: "Ton entreprise",
    subtitle: "Qui tu es, tes prestations et ta zone.",
  },
  {
    id: "horaires",
    title: "Tes horaires",
    subtitle: "Les jours où l'on peut te joindre, et à quelles heures.",
  },
  {
    id: "appels",
    title: "Les appels",
    subtitle: "Ce qu'elle demande, les rendez-vous, les délais et les garanties.",
  },
  {
    id: "urgence",
    title: "En cas d'urgence",
    subtitle: "Ce qu'elle fait, et ce qui compte comme une urgence.",
  },
  {
    id: "activation",
    title: "Activation",
    subtitle: "Quand elle répond, ton numéro Akno et le renvoi d'appels.",
  },
  {
    id: "done",
    title: "C'est prêt",
    subtitle: "Ta réceptionniste est configurée.",
  },
];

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
  const activationStep = STEPS.findIndex((item) => item.id === "activation");
  const doneStep = STEPS.findIndex((item) => item.id === "done");
  const [step, setStep] = useState(resumeAtNumber ? Math.max(0, activationStep) : 0);
  const [navDir, setNavDir] = useState(1);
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
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<FieldErrorKey, string>>>({});
  const { playingVoiceId, togglePreview } = useVoicePreview();
  const [hoursPerDay, setHoursPerDay] = useState(false);
  const [tradeId, setTradeId] = useState<TradeId | null>(null);
  const [savedMetierLabel, setSavedMetierLabel] = useState<string | null>(null);
  const [artisanId, setArtisanId] = useState<string | null>(null);
  const artisanIdRef = useRef<string | null>(null);
  const setupLoadGenRef = useRef(0);
  const [hours, setHours] = useState<SetupDayHours[]>(defaultSetupHours);
  const [mobile, setMobile] = useState("");
  const [urgencePlage, setUrgencePlage] = useState<UrgencePlage | null>(null);
  const [bookingMode, setBookingMode] = useState<"creneau" | "message" | null>(null);
  const [delaiHabituel, setDelaiHabituel] = useState<DelayChoice | null>(null);
  const [delaiUrgence, setDelaiUrgence] = useState<UrgenceDelayChoice | null>(null);
  const [disponibilitesSaved, setDisponibilitesSaved] = useState("");
  const [devisGratuit, setDevisGratuit] = useState<boolean | null>(null);
  const [deplacement, setDeplacement] = useState<DeplacementChoice | null>(null);
  const [deplacementMontant, setDeplacementMontant] = useState("");
  const [decennale, setDecennale] = useState<boolean | null>(null);
  const [labels, setLabels] = useState<GarantieLabel[]>([]);
  const [labelsTouched, setLabelsTouched] = useState(false);
  const [prons, setProns] = useState<{ mot: string; dit: string }[]>([]);
  const [operatorId, setOperatorId] = useState<ForwardOperator | "autre">("orange");
  const [error, setError] = useState<string | null>(null);
  const { bannerError, startSave, runSave, setBannerError } = useSetupBackgroundSave(RECEPTION_SAVE_ERROR);
  const [serviceDraftIndex, setServiceDraftIndex] = useState<number | null>(null);
  const [questionDraftIndex, setQuestionDraftIndex] = useState<number | null>(null);
  const [faqDraftIndex, setFaqDraftIndex] = useState<number | null>(null);
  const [pronDraftIndex, setPronDraftIndex] = useState<number | null>(null);
  const serviceDraftRef = useRef<HTMLTextAreaElement>(null);
  const questionDraftRef = useRef<HTMLTextAreaElement>(null);
  const faqDraftRef = useRef<HTMLTextAreaElement>(null);
  const pronDraftRef = useRef<HTMLTextAreaElement>(null);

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
    artisanIdRef.current = artisanId;
  }, [artisanId]);

  useEffect(() => {
    const loadGen = ++setupLoadGenRef.current;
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
        artisanIdRef.current = id;
        setArtisanId(id);
        const { data, error: artisanError } = await supabase
          .from("artisans")
          .select(
            "prenom, entreprise_nom, nom_entreprise, entreprise_metier, telephone, entreprise_telephone, booking_on",
          )
          .eq("id", id)
          .maybeSingle();
        if (artisanError) {
          console.error("[ReceptionSetupFlow] load artisan row failed", artisanError);
        }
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
      if (loadGen !== setupLoadGenRef.current) return;
      const loaded = await loadReception();
      if (loadGen !== setupLoadGenRef.current) return;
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
      const resolved = tradeIdFromEntrepriseMetier(metier);
      const setup = resolved ? tradeSetupHints(resolved) : null;
      if (resolved) {
        setTradeId(resolved);
        setSavedMetierLabel(null);
        setFieldErrors((prev) => {
          if (!prev.metier) return prev;
          const next = { ...prev };
          delete next.metier;
          return next;
        });
      } else if (metier) {
        setTradeId(null);
        setSavedMetierLabel(metier);
      }
      if (resolved && setup) {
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
        setDelaiUrgence(
          parseUrgenceDelayFromDisponibilites(savedDisp) ??
            normalizeUrgenceDelayChoice(parsedDisp.urgence),
        );
      } else if (savedDisp) {
        const urgFromRaw = parseUrgenceDelayFromDisponibilites(savedDisp);
        if (urgFromRaw) setDelaiUrgence(urgFromRaw);
        setDisponibilitesSaved(savedDisp.slice(0, LIMITS.disponibilites));
      } else if (setup) {
        setDelaiHabituel(setup.delaiHabituel);
        setDelaiUrgence(normalizeUrgenceDelayChoice(setup.delaiUrgence));
      }
      const savedHours = parseSetupHours(loaded?.horaires ?? null);
      if (savedHours) {
        setHours(savedHours);
        setHoursPerDay(hoursVaryByDay(savedHours));
      }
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
  }, []);

  const cta = useMemo(() => {
    if (current.id === "intro") return "Commencer";
    if (current.id === "done") return "Terminé";
    return "Continuer";
  }, [current.id]);

  const ctaDisabled = provisionBusy;

  const validateCurrentStep = (): boolean => {
    const errors: Partial<Record<FieldErrorKey, string>> = {};
    if (current.id === "accueil") {
      if (!voiceId) errors.voice = "Choisis une voix.";
      if (!message.trim()) errors.message = "Ajoute un message d'accueil.";
    }
    if (current.id === "entreprise") {
      if (!tradeId && !savedMetierLabel) errors.metier = "Choisis un métier.";
    }
    if (current.id === "urgence") {
      if (!urgenceAction) errors.urgence = "Choisis une action en cas d'urgence.";
      if (urgenceAction === "transfert_portable" && !mobile.trim()) {
        errors.mobile = "Indique ton numéro de portable.";
      }
    }
    if (current.id === "activation") {
      if (!mode) errors.mode = "Choisis quand elle doit répondre.";
      if (!isLite && !testMode && !shownAknoNumber) {
        errors.numero = "Obtiens ton numéro Akno pour continuer.";
      }
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const goBack = () => {
    setError(null);
    setFieldErrors({});
    setBannerError(null);
    if (step === 0) onClose();
    else {
      setNavDir(-1);
      setStep((value) => value - 1);
    }
  };

  const advance = () => {
    setupHapticLight();
    setNavDir(1);
    setStep((value) => Math.min(last, value + 1));
  };

  const finish = async (
    forwardApplied?: "direct" | "fallback",
    consignesOverride?: string,
  ): Promise<boolean> => {
    if (!voiceId || !mode || !urgenceAction) return false;
    const configBefore = await readReceptionConfigBlob();
    const agendaSnap = agendaFromRaw(configBefore);
    const facturationSnap = facturationFromRaw(configBefore);
    const chantierSnap = chantierFromRaw(configBefore);
    const base = await loadReception();
    if (!base) return false;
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
        ? formatDisponibilitesForSetup(delaiHabituel, delaiUrgence)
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
      consignes: (consignesOverride ?? consignes).trim().slice(0, LIMITS.consignes),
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
        horaires: serializeSetupHours(hours),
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
    if (!res.ok) return false;
    const metierLabelToSave = tradeId
      ? tradeProfile(tradeId).label
      : savedMetierLabel?.trim() ?? "";
    if (metierLabelToSave) {
      await persistEntrepriseMetier(metierLabelToSave);
    }
    if (agendaSnap?.done) {
      await restoreAgendaOnReceptionConfig(agendaSnap);
    }
    if (facturationSnap?.done) {
      await restoreFacturationOnReceptionConfig(facturationSnap);
    }
    if (chantierSnap?.done) {
      await restoreChantierOnReceptionConfig(chantierSnap);
    }
    setupHapticLight();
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
    const saved = await runSave(() => finish());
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
    if (current.id === "intro") {
      advance();
      return;
    }
    if (current.id === "done") {
      if (testMode && typeof window !== "undefined") {
        const url = new URL(window.location.href);
        if (url.searchParams.get("setup") === "reception") {
          url.searchParams.delete("setup");
          window.history.replaceState(
            window.history.state,
            "",
            `${url.pathname}${url.search}${url.hash}`,
          );
        }
      }
      window.dispatchEvent(
        new CustomEvent(PREMIERS_PAS_STEP_DONE, {
          detail: { step: "receptionniste" },
        }),
      );
      onSaved();
      return;
    }
    if (!validateCurrentStep()) {
      requestAnimationFrame(() => scrollToFirstSetupFieldError());
      return;
    }
    setFieldErrors({});
    if (current.id === "activation") {
      const applied = mode === "a_ma_place" ? "direct" : "fallback";
      setNavDir(1);
      setStep(doneStep);
      setupHapticLight();
      startSave(async () => {
        const generated = await fetchGeneratedConsignes();
        if (generated) setConsignes(generated);
        return finish(applied, generated ?? undefined);
      });
      return;
    }
    advance();
  };

  useEffect(() => {
    if (serviceDraftIndex !== null) serviceDraftRef.current?.focus();
  }, [serviceDraftIndex, services.length]);

  useEffect(() => {
    if (questionDraftIndex !== null) questionDraftRef.current?.focus();
  }, [questionDraftIndex, questions.length]);

  useEffect(() => {
    if (faqDraftIndex !== null) faqDraftRef.current?.focus();
  }, [faqDraftIndex, faq.length]);

  useEffect(() => {
    if (pronDraftIndex !== null) pronDraftRef.current?.focus();
  }, [pronDraftIndex, prons.length]);

  useEffect(() => {
    if (current.id !== "accueil") stopVoicePreview();
  }, [current.id]);

  useEffect(() => {
    const root = document.querySelector<HTMLElement>(".reception-setup");
    const screen = root?.querySelector<HTMLElement>(".reception-setup__screen");
    const stack = root?.querySelector<HTMLElement>(".reception-setup__screen-stack");
    if (!screen || !stack) return;

    if (current.id !== "done") return;

    const prevScreen = {
      justifyContent: screen.style.justifyContent,
      overflow: screen.style.overflow,
    };
    const prevStack = {
      margin: stack.style.margin,
      flex: stack.style.flex,
    };

    screen.style.justifyContent = "center";
    screen.style.overflow = "hidden";
    stack.style.margin = "0";
    stack.style.flex = "0 1 auto";

    return () => {
      screen.style.justifyContent = prevScreen.justifyContent;
      screen.style.overflow = prevScreen.overflow;
      stack.style.margin = prevStack.margin;
      stack.style.flex = prevStack.flex;
    };
  }, [current.id, step]);

  const onVoiceRowPress = (id: string) => {
    setVoiceId(id);
    togglePreview(id);
  };

  const toggleDayOpen = (dayId: SetupDayId) => {
    setHours((prev) =>
      prev.map((row) => (row.id === dayId ? { ...row, open: !row.open } : row)),
    );
  };

  const onHoursPerDayChange = (enabled: boolean) => {
    setHoursPerDay(enabled);
    if (enabled) {
      setHours((prev) => {
        const { start, end } = pickCommonHours(prev);
        return prev.map((row) => (row.open ? { ...row, start, end } : row));
      });
    }
  };

  const commonHours = pickCommonHours(hours);

  const setCommonStart = (start: string) => {
    const rounded = roundSetupTime(start);
    setHours((prev) => prev.map((row) => (row.open ? { ...row, start: rounded } : row)));
  };

  const setCommonEnd = (end: string) => {
    const rounded = roundSetupTime(end);
    setHours((prev) => prev.map((row) => (row.open ? { ...row, end: rounded } : row)));
  };

  const setDayTime = (
    dayId: SetupDayId,
    field: "start" | "end",
    value: string,
  ) => {
    const rounded = roundSetupTime(value);
    setHours((prev) =>
      prev.map((row) => (row.id === dayId ? { ...row, [field]: rounded } : row)),
    );
  };

  const metierMenuOptions = useMemo(() => {
    const base = TRADE_PROFILES.map((option) => ({
      value: option.id,
      label: option.label,
    }));
    if (savedMetierLabel && !tradeId) {
      return [...base, { value: METIER_SAVED_VALUE, label: savedMetierLabel }];
    }
    return base;
  }, [savedMetierLabel, tradeId]);

  const metierMenuValue =
    tradeId ?? (savedMetierLabel ? METIER_SAVED_VALUE : null);
  const metierValueLabel =
    (tradeId ? tradeProfile(tradeId).label : null) ?? savedMetierLabel;

  const persistEntrepriseMetier = async (label: string) => {
    const uid = artisanIdRef.current;
    const trimmed = label.trim();
    if (!uid || !trimmed) return;
    const { error } = await supabase
      .from("artisans")
      .update({ entreprise_metier: trimmed })
      .eq("id", uid);
    if (error) {
      console.error("[ReceptionSetupFlow] entreprise_metier update failed", error);
    }
  };

  const pruneEmptyService = (index: number) => {
    window.setTimeout(() => {
      setServices((prev) => {
        const row = prev[index];
        if (row !== undefined && !row.trim()) {
          return prev.filter((_, rowIndex) => rowIndex !== index);
        }
        return prev;
      });
      setServiceDraftIndex((current) => (current === index ? null : current));
    }, 0);
  };

  const pruneEmptyQuestion = (index: number) => {
    window.setTimeout(() => {
      setQuestions((prev) => {
        const row = prev[index];
        if (row && !row.text.trim()) {
          return prev.filter((_, rowIndex) => rowIndex !== index);
        }
        return prev;
      });
      setQuestionDraftIndex((current) => (current === index ? null : current));
    }, 0);
  };

  const pruneEmptyFaq = (index: number) => {
    window.setTimeout(() => {
      setFaq((prev) => {
        const row = prev[index];
        if (row && !row.q.trim() && !row.r.trim()) {
          return prev.filter((_, rowIndex) => rowIndex !== index);
        }
        return prev;
      });
      setFaqDraftIndex((current) => (current === index ? null : current));
    }, 0);
  };

  const pruneEmptyPron = (index: number) => {
    window.setTimeout(() => {
      setProns((prev) => {
        const row = prev[index];
        if (row && !row.mot.trim() && !row.dit.trim()) {
          return prev.filter((_, rowIndex) => rowIndex !== index);
        }
        return prev;
      });
      setPronDraftIndex((current) => (current === index ? null : current));
    }, 0);
  };

  const chooseTrade = (id: TradeId) => {
    setTradeId(id);
    setSavedMetierLabel(null);
    setFieldErrors((prev) => {
      if (!prev.metier) return prev;
      const next = { ...prev };
      delete next.metier;
      return next;
    });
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
    setDelaiUrgence((prev) => prev ?? normalizeUrgenceDelayChoice(setup.delaiUrgence));
    setDevisGratuit((prev) => prev ?? setup.devisGratuit);
    setDeplacement((prev) => prev ?? setup.deplacement);
    setDecennale((prev) => prev ?? setup.assuranceDecennale);
    setLabels((prev) => (labelsTouched || prev.length ? prev : setup.labels));
    void persistEntrepriseMetier(profile.label);
  };

  const fetchGeneratedConsignes = async (): Promise<string | null> => {
    const voiceMeta = VOICE_OPTIONS.find((option) => option.id === voiceId);
    const questionList = questions
      .filter((item) => item.on && item.text.trim())
      .map((item) => item.text.trim());
    const serviceList = services.map((nom) => nom.trim()).filter(Boolean);
    const profile = tradeId ? tradeProfile(tradeId) : null;
    const metierLabel = profile?.label ?? savedMetierLabel ?? "";
    const setupBrief = [
      `Horaires : ${describeSetupHours(hours)}`,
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
        ? formatDisponibilitesForSetup(delaiHabituel, delaiUrgence)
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
      metier: metierLabel,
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
    if (!res.ok || typeof res.consignes !== "string") {
      return null;
    }
    return res.consignes.slice(0, LIMITS.consignes);
  };

  const iconFor = (id: StepId) => {
    const common = { className: "reception-setup__icon", strokeWidth: 1.6, "aria-hidden": true as const };
    if (id === "intro") return <Phone {...common} />;
    if (id === "accueil") return <Sparkles {...common} />;
    if (id === "entreprise") return <Building2 {...common} />;
    if (id === "horaires") return <Clock {...common} />;
    if (id === "appels") return <CalendarClock {...common} />;
    if (id === "urgence") return <ShieldAlert {...common} />;
    if (id === "activation") return <Phone {...common} />;
    return null;
  };

  return (
    <SetupFlowShell
      reduceMotion={reduceMotion}
      steps={STEPS}
      step={step}
      navDir={navDir}
      onBack={goBack}
      titleId="reception-setup-title"
      saveBanner={
        bannerError
          ? {
              message: bannerError,
              onRetry: () => {
                if (current.id === "activation" || step >= doneStep) {
                  const applied = mode === "a_ma_place" ? "direct" : "fallback";
                  startSave(async () => {
                    const generated = await fetchGeneratedConsignes();
                    if (generated) setConsignes(generated);
                    return finish(applied, generated ?? undefined);
                  });
                } else {
                  startSave(() => finish());
                }
              },
            }
          : null
      }
      titleAppearExtra={current.id === "done" && !reduceMotion ? 0.22 : 0}
      subtitleAppearExtra={current.id === "done" && !reduceMotion ? 0.26 : 0}
      renderHero={(stepItem) =>
        stepItem.id === "done" ? (
          <SetupDoneCheck reduceMotion={reduceMotion} />
        ) : (
          iconFor(stepItem.id as StepId)
        )
      }
      renderTitle={(stepItem) =>
        stepItem.id === "activation" && isLite && !testMode
          ? "Active ta réceptionniste"
          : stepItem.title
      }
      renderSubtitle={(stepItem) => {
        if (stepItem.id === "done") {
          return (
            <>
              <span>{stepItem.subtitle}</span>
              <p className="reception-setup__done-note">
                Tu peux affiner son script, sa FAQ et la prononciation dans Réglages.
              </p>
            </>
          );
        }
        if (stepItem.id === "activation" && isLite && !testMode) {
          return "Ta configuration est enregistrée.";
        }
        return stepItem.subtitle;
      }}
      footer={
        <>
          <PrimaryButton disabled={ctaDisabled} onClick={onPrimary}>
            {cta}
          </PrimaryButton>
          {error ? (
            <p className="reception-setup__error" role="alert">
              {error}
            </p>
          ) : null}
        </>
      }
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
              {current.id === "accueil" ? (
                <div
                  className="reception-setup__list reception-setup__list--voices"
                  role="radiogroup"
                  aria-label="Voix"
                >
                  <ListGroup title="Voix" footer="Touche une voix pour l'écouter.">
                    {VOICE_OPTIONS.map((option) => {
                      const selected = voiceId === option.id;
                      const previewing = playingVoiceId === option.id;
                      return (
                        <ListRow
                          key={option.id}
                          accessory="check"
                          selected={selected}
                          onPress={() => onVoiceRowPress(option.id)}
                        >
                          <span className="reception-setup__voice-title-row">
                            <span className="reception-setup__voice-name">{option.label}</span>
                            {previewing && !reduceMotion ? (
                              <span className="reception-setup__voice-wave" aria-hidden>
                                <span />
                                <span />
                                <span />
                              </span>
                            ) : null}
                          </span>
                          <span className="reception-setup__voice-meta">{option.description}</span>
                        </ListRow>
                      );
                    })}
                  </ListGroup>
                  {fieldErrors.voice ? (
                    <p className="reception-setup__field-error" role="alert" aria-invalid="true">
                      {fieldErrors.voice}
                    </p>
                  ) : null}
                  <CountField
                    label="Message d'accueil"
                    inputName="akno-f-0"
                    value={message}
                    max={MESSAGE_MAX}
                    error={fieldErrors.message}
                    onChange={setMessage}
                  />
                </div>
              ) : null}
              {current.id === "entreprise" ? (
                <div className="reception-setup__list">
                  <ListGroup>
                    <MenuRow
                      label="Métier"
                      value={metierMenuValue}
                      valueLabel={metierValueLabel}
                      placeholder="Choisir"
                      ariaLabel="Métier"
                      error={fieldErrors.metier}
                      options={metierMenuOptions}
                      onChange={(value) => {
                        if (value === METIER_SAVED_VALUE) return;
                        chooseTrade(value as TradeId);
                      }}
                    />
                  </ListGroup>
                  {fieldErrors.metier ? (
                    <p className="reception-setup__field-error" role="alert">
                      {fieldErrors.metier}
                    </p>
                  ) : null}
                  <CountField
                    label="Présentation"
                    inputName="akno-f-1"
                    value={presentation}
                    max={LIMITS.presentation}
                    onChange={setPresentation}
                  />
                  <ListGroup title="Prestations">
                    {services.map((nom, serviceIndex) => {
                      if (!nom.trim() && serviceDraftIndex !== serviceIndex) return null;
                      return (
                        <EditableListRow
                          key={`service-${serviceIndex}`}
                          fieldKey={`s${serviceIndex}`}
                          deleteAriaLabel={`Supprimer la prestation ${serviceIndex + 1}`}
                          onDelete={() =>
                            setServices((prev) =>
                              prev.filter((_, itemIndex) => itemIndex !== serviceIndex),
                            )
                          }
                          fields={[
                            {
                              value: nom,
                              maxLength: LIMITS.nom,
                              ariaLabel: `Prestation ${serviceIndex + 1}`,
                              inputRef:
                                serviceDraftIndex === serviceIndex ? serviceDraftRef : undefined,
                              onChange: (value) =>
                                setServices((prev) =>
                                  prev.map((item, itemIndex) =>
                                    itemIndex === serviceIndex ? value : item,
                                  ),
                                ),
                              onBlur: () => pruneEmptyService(serviceIndex),
                            },
                          ]}
                        />
                      );
                    })}
                    {services.length < LIMITS.services ? (
                      <ListAddRow
                        label="Ajouter une prestation"
                        onPress={() => {
                          const nextIndex = services.length;
                          setServices((prev) => [...prev, ""]);
                          setServiceDraftIndex(nextIndex);
                        }}
                      />
                    ) : null}
                  </ListGroup>
                  <CountField
                    label="Zone d'intervention"
                    inputName="akno-f-2"
                    value={zone}
                    max={LIMITS.zone}
                    onChange={setZone}
                  />
                </div>
              ) : null}
              {current.id === "horaires" ? (
                <div className="reception-setup__list">
                  {!hoursPerDay ? (
                    <ListGroup>
                      <DayPillStrip
                        items={hours.map((day) => ({
                          id: day.id,
                          label: SETUP_DAY_PILL_LABELS[day.id],
                          on: day.open,
                          ariaLabel: `${SETUP_DAY_LABELS[day.id]} ${day.open ? "ouvert" : "fermé"}`,
                        }))}
                        onToggle={(id) => toggleDayOpen(id as SetupDayId)}
                      />
                    </ListGroup>
                  ) : null}
                  {hoursPerDay ? (
                    <SetupCollapse show reduceMotion={reduceMotion}>
                      <ListGroup>
                        {hours.map((day) => (
                          <ListRow
                            key={day.id}
                            accessory="switch"
                            switchOn={day.open}
                            switchAriaLabel={`${SETUP_DAY_LABELS[day.id]} ouvert`}
                            onSwitchChange={(open) =>
                              setHours((prev) =>
                                prev.map((row) => (row.id === day.id ? { ...row, open } : row)),
                              )
                            }
                          >
                            <span className="ui-list-row__label">{SETUP_DAY_LABELS[day.id]}</span>
                            {day.open ? (
                              <div className="ui-list-row__day-times">
                                <input
                                  className="ui-time-pill"
                                  type="time"
                                  aria-label={`${SETUP_DAY_LABELS[day.id]} début`}
                                  value={day.start}
                                  onClick={(event) => event.stopPropagation()}
                                  onChange={(event) =>
                                    setDayTime(day.id, "start", event.target.value)
                                  }
                                />
                                <input
                                  className="ui-time-pill"
                                  type="time"
                                  aria-label={`${SETUP_DAY_LABELS[day.id]} fin`}
                                  value={day.end}
                                  onClick={(event) => event.stopPropagation()}
                                  onChange={(event) =>
                                    setDayTime(day.id, "end", event.target.value)
                                  }
                                />
                              </div>
                            ) : null}
                          </ListRow>
                        ))}
                      </ListGroup>
                    </SetupCollapse>
                  ) : (
                    <ListGroup>
                      <ListRow
                        label="De"
                        value={
                          <input
                            className="ui-time-pill"
                            type="time"
                            aria-label="Heure de début pour les jours ouverts"
                            value={commonHours.start}
                            onChange={(event) => setCommonStart(event.target.value)}
                          />
                        }
                      />
                      <ListRow
                        label="À"
                        value={
                          <input
                            className="ui-time-pill"
                            type="time"
                            aria-label="Heure de fin pour les jours ouverts"
                            value={commonHours.end}
                            onChange={(event) => setCommonEnd(event.target.value)}
                          />
                        }
                      />
                    </ListGroup>
                  )}
                  <ListGroup>
                    <ListRow
                      label="Horaires différents selon les jours"
                      accessory="switch"
                      switchOn={hoursPerDay}
                      switchAriaLabel="Horaires différents selon les jours"
                      onSwitchChange={onHoursPerDayChange}
                    />
                  </ListGroup>
                </div>
              ) : null}
              {current.id === "appels" ? (
                <div className="reception-setup__list">
                  <ListGroup title="Ce qu'elle demande">
                    {questions.map((item, questionIndex) => {
                      if (!item.text.trim() && questionDraftIndex !== questionIndex) return null;
                      return (
                        <EditableListRow
                          key={`question-${questionIndex}`}
                          fieldKey={`q${questionIndex}`}
                          deleteAriaLabel={`Supprimer la question ${questionIndex + 1}`}
                          onDelete={() =>
                            setQuestions((prev) =>
                              prev.filter((_, rowIndex) => rowIndex !== questionIndex),
                            )
                          }
                          fields={[
                            {
                              value: item.text,
                              ariaLabel: `Question ${questionIndex + 1}`,
                              inputRef:
                                questionDraftIndex === questionIndex ? questionDraftRef : undefined,
                              onChange: (value) =>
                                setQuestions((prev) =>
                                  prev.map((row, rowIndex) =>
                                    rowIndex === questionIndex ? { ...row, text: value } : row,
                                  ),
                                ),
                              onBlur: () => pruneEmptyQuestion(questionIndex),
                            },
                          ]}
                        />
                      );
                    })}
                    <ListAddRow
                      label="Ajouter une question"
                      onPress={() => {
                        const nextIndex = questions.length;
                        setQuestions((prev) => [...prev, { text: "", on: true }]);
                        setQuestionDraftIndex(nextIndex);
                      }}
                    />
                  </ListGroup>
                  <SetupCheckRows
                    title="Rendez-vous"
                    ariaLabel="Rendez-vous"
                    options={["creneau", "message"] as const}
                    value={bookingMode}
                    onChange={setBookingMode}
                    formatLabel={(id) =>
                      id === "creneau"
                        ? "Proposer un créneau dans mon agenda"
                        : "Prendre seulement le message"
                    }
                  />
                  <ListGroup>
                    <MenuRow
                      label="Délai habituel"
                      value={delaiHabituel}
                      placeholder="Choisir"
                      ariaLabel="Délai habituel"
                      options={DELAY_CHOICES.map((option) => ({
                        value: option.id,
                        label: SETUP_DELAY_MENU_LABELS[option.id],
                      }))}
                      onChange={(value) => setDelaiHabituel(value as DelayChoice)}
                    />
                  </ListGroup>
                  <ListGroup>
                    <MenuRow
                      label="Délai pour une urgence"
                      value={delaiUrgence}
                      placeholder="Choisir"
                      ariaLabel="Délai pour une urgence"
                      options={URGENCE_DELAY_OPTIONS.map((option) => ({
                        value: option.id,
                        label: option.label,
                      }))}
                      onChange={(value) =>
                        setDelaiUrgence(value as UrgenceDelayChoice)
                      }
                    />
                  </ListGroup>
                  <ListGroup title="Devis et garanties">
                    <ListRow
                      label="Devis gratuit"
                      accessory="switch"
                      switchOn={devisGratuit === true}
                      switchAriaLabel="Devis gratuit"
                      onSwitchChange={(on) => setDevisGratuit(on)}
                    />
                  </ListGroup>
                  <ListGroup>
                    <MenuRow
                      label="Déplacement"
                      value={deplacement}
                      placeholder="Choisir"
                      ariaLabel="Déplacement"
                      options={DEPLACEMENT_CHOICES.map((option) => ({
                        value: option.id,
                        label: option.label,
                      }))}
                      onChange={(value) => setDeplacement(value as DeplacementChoice)}
                    />
                  </ListGroup>
                  <SetupCollapse show={deplacement === "payant"} reduceMotion={reduceMotion}>
                    <SetupFlowInput
                      inputName="akno-f-3"
                      ariaLabel="Montant du déplacement"
                      inputMode="decimal"
                      value={deplacementMontant}
                      maxLength={12}
                      onChange={(value) => setDeplacementMontant(value.slice(0, 12))}
                    />
                  </SetupCollapse>
                  <ListGroup>
                    <ListRow
                      label="Assurance décennale"
                      accessory="switch"
                      switchOn={decennale === true}
                      switchAriaLabel="Assurance décennale"
                      onSwitchChange={(on) => setDecennale(on)}
                    />
                  </ListGroup>
                  <div role="group" aria-label="Labels">
                    <ListGroup title="Labels">
                      {GARANTIE_LABELS.map((option) => (
                        <ListRow
                          key={option.id}
                          label={option.label}
                          accessory="check"
                          selected={labels.includes(option.id)}
                          onPress={() => {
                            setLabelsTouched(true);
                            setLabels((prev) => {
                              if (option.id === "aucun") return ["aucun"];
                              const withoutAucun = prev.filter((item) => item !== "aucun");
                              if (withoutAucun.includes(option.id)) {
                                return withoutAucun.filter((item) => item !== option.id);
                              }
                              return [...withoutAucun, option.id];
                            });
                          }}
                        />
                      ))}
                    </ListGroup>
                  </div>
                </div>
              ) : null}
              {current.id === "urgence" ? (
                <div className="reception-setup__list">
                  <SetupCheckRows
                    title="Action en cas d'urgence"
                    ariaLabel="Urgence"
                    options={URGENCE_OPTIONS.map((option) => option.id)}
                    value={urgenceAction}
                    onChange={setUrgenceAction}
                    formatLabel={(id) =>
                      URGENCE_OPTIONS.find((option) => option.id === id)?.label ?? ""
                    }
                  />
                  {fieldErrors.urgence ? (
                    <p className="reception-setup__field-error" role="alert" aria-invalid="true">
                      {fieldErrors.urgence}
                    </p>
                  ) : null}
                  <SetupCollapse
                    show={urgenceAction === "transfert_portable"}
                    reduceMotion={reduceMotion}
                  >
                    <div className="ui-textfield">
                      <span className="ui-textfield__label">Portable</span>
                      <ListGroup>
                        <div className="ui-textfield__row">
                          <input
                            className="ui-textfield__input"
                            type="tel"
                            inputMode="tel"
                            autoComplete="tel"
                            aria-label="Numéro de portable"
                            aria-invalid={fieldErrors.mobile ? true : undefined}
                            value={mobile}
                            onChange={(event) => setMobile(event.target.value)}
                          />
                          {mobile.length > 0 ? (
                            <button
                              type="button"
                              className="ui-textfield__clear"
                              aria-label="Effacer"
                              onClick={() => setMobile("")}
                            >
                              ×
                            </button>
                          ) : null}
                        </div>
                        <MenuRow
                          label="Te joindre"
                          value={urgencePlage}
                          placeholder="Choisir"
                          ariaLabel="Te joindre"
                          options={URGENCE_PLAGES.map((option) => ({
                            value: option.id,
                            label: option.label,
                          }))}
                          onChange={(value) => setUrgencePlage(value as UrgencePlage)}
                        />
                      </ListGroup>
                      {fieldErrors.mobile ? (
                        <p className="ui-textfield__error" role="alert">
                          {fieldErrors.mobile}
                        </p>
                      ) : null}
                    </div>
                  </SetupCollapse>
                  <CountField
                    label="Ce qui compte comme une urgence"
                    inputName="akno-f-4"
                    value={urgences}
                    max={LIMITS.urgences}
                    onChange={setUrgences}
                  />
                </div>
              ) : null}
              {current.id === "activation" ? (
                <div className="reception-setup__list">
                  <SetupCheckRows
                    title="Quand doit-elle répondre ?"
                    ariaLabel="Mode"
                    options={MODE_OPTIONS.map((option) => option.id)}
                    value={mode}
                    onChange={setMode}
                    formatLabel={(id) =>
                      MODE_OPTIONS.find((option) => option.id === id)?.label ?? ""
                    }
                  />
                  {fieldErrors.mode ? (
                    <p className="reception-setup__field-error" role="alert" aria-invalid="true">
                      {fieldErrors.mode}
                    </p>
                  ) : null}
                  <ListGroup>
                    <MenuRow
                      label="Opérateur"
                      value={operatorId}
                      placeholder="Choisir"
                      ariaLabel="Opérateur"
                      options={OPERATOR_OPTIONS.map((option) => ({
                        value: option.id,
                        label: option.label,
                      }))}
                      onChange={(value) =>
                        setOperatorId(value as ForwardOperator | "autre")
                      }
                    />
                  </ListGroup>
                  {isLite && !testMode ? (
                    <PrimaryButton onClick={() => void openOffers()}>Voir les offres</PrimaryButton>
                  ) : !testMode && !shownAknoNumber ? (
                    <>
                      <PrimaryButton
                        disabled={provisionBusy}
                        loading={provisionBusy}
                        onClick={() => void obtainNumber()}
                      >
                        Obtenir mon numéro
                      </PrimaryButton>
                      {fieldErrors.numero ? (
                        <p className="reception-setup__field-error" role="alert" aria-invalid="true">
                          {fieldErrors.numero}
                        </p>
                      ) : null}
                    </>
                  ) : null}
                  {provisionError ? (
                    <p className="reception-setup__script-error" role="alert">
                      {provisionError}
                    </p>
                  ) : null}
                  <ForwardGuide
                    operatorId={operatorId}
                    mode={mode}
                    aknoNumber={shownAknoNumber}
                    testMode={testMode}
                    testFooter={
                      testMode
                        ? "Numéro d’essai pour prévisualiser le parcours. Il ne reçoit pas de vrais appels."
                        : undefined
                    }
                  />
                </div>
              ) : null}
    </SetupFlowShell>
  );
}

function ForwardGuide({
  operatorId,
  mode,
  aknoNumber,
  testMode,
  testFooter,
}: {
  operatorId: ForwardOperator | "autre";
  mode: ReceptionMode | null;
  aknoNumber: string;
  testMode?: boolean;
  testFooter?: string;
}) {
  const guideOperator: ForwardOperator = operatorId === "autre" ? "free" : operatorId;
  const target = mode === "a_ma_place" ? "direct" : "fallback";
  const steps = aknoNumber.trim()
    ? forwardSteps(guideOperator, aknoNumber, "", target)
    : [];
  const operatorNote =
    operatorId === "autre"
      ? "Codes de la norme GSM, à adapter selon ton opérateur."
      : undefined;
  const composeStep = steps.length ? steps[steps.length - 1]! : null;
  const preludeStep = steps.length > 1 ? steps[0]! : null;
  const groupFooter = [
    preludeStep
      ? `${receptionForwardTextTu(preludeStep.label)} : ${preludeStep.code}`
      : null,
    composeStep?.hint ? receptionForwardTextTu(composeStep.hint) : null,
    testFooter,
    operatorNote,
  ]
    .filter(Boolean)
    .join(" ");

  if (!composeStep) {
    return (
      <p className="reception-setup__guide-note">
        {aknoNumber.trim()
          ? "Le code à composer apparaîtra dès que le renvoi sera prêt."
          : "Ton numéro Akno n'est pas encore attribué. Le code à composer apparaîtra ici dès qu'il sera actif."}
      </p>
    );
  }

  return (
    <div className="reception-setup__list reception-setup__list--guide">
      <div className="reception-setup__guide-block">
        <ListGroup title="Renvoi d'appel" footer={groupFooter || undefined}>
          <ListRow
            label="Numéro Akno"
            value={
              <span className="reception-setup__number-inline">
                {aknoNumber}
                {testMode ? <span className="reception-setup__test">Test</span> : null}
              </span>
            }
          />
          <ListRow
            label="Code"
            value={<span className="ui-code-value">{composeStep.code}</span>}
          />
        </ListGroup>
        <a className="reception-setup__composer-link" href={composeStep.tel}>
          <PrimaryButton variant="soft">Composer</PrimaryButton>
        </a>
      </div>
    </div>
  );
}

function SetupFlowInput({
  inputName,
  ariaLabel,
  value,
  maxLength,
  inputMode,
  onChange,
}: {
  inputName: string;
  ariaLabel: string;
  value: string;
  maxLength?: number;
  inputMode?: InputHTMLAttributes<HTMLInputElement>["inputMode"];
  onChange: (value: string) => void;
}) {
  return (
    <div className="ui-textfield">
      <ListGroup>
        <div className="ui-textfield__row">
          <input
            className="ui-textfield__input"
            name={inputName}
            autoComplete="off"
            autoCapitalize="sentences"
            autoCorrect="on"
            data-form-type="other"
            inputMode={inputMode}
            value={value}
            maxLength={maxLength}
            aria-label={ariaLabel}
            onChange={(event) => onChange(event.target.value)}
          />
        </div>
      </ListGroup>
    </div>
  );
}

function CountField({
  label,
  inputName,
  value,
  max,
  error,
  onChange,
}: {
  label: string;
  inputName: string;
  value: string;
  max: number;
  error?: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="ui-textfield">
      <span className="ui-textfield__label">{label}</span>
      <ListGroup>
        <div className="ui-textfield__row">
          <textarea
            className="ui-textfield__textarea"
            name={inputName}
            autoComplete="off"
            autoCapitalize="sentences"
            autoCorrect="on"
            data-form-type="other"
            value={value}
            maxLength={max}
            aria-label={label}
            aria-invalid={error ? true : undefined}
            onChange={(event) => onChange(event.target.value.slice(0, max))}
          />
        </div>
      </ListGroup>
      {error ? (
        <p className="ui-textfield__error" role="alert">
          {error}
        </p>
      ) : null}
      <span className="ui-textfield__count">
        {value.length}/{max}
      </span>
    </div>
  );
}
