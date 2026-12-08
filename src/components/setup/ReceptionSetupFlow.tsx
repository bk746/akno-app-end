import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  Ban,
  Building2,
  Check,
  ChevronLeft,
  CircleHelp,
  Clock,
  ListChecks,
  MessageSquare,
  Phone,
  ShieldAlert,
  ScrollText,
  Sparkles,
  Wrench,
} from "lucide-react";
import { api } from "../../lib/accountApi";
import { useReducedMotion } from "motion/react";
import { supabase } from "../../lib/supabase";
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
} from "../../store/reception";
import {
  resolveTradeId,
  searchTradeProfiles,
  tradeProfile,
  type TradeId,
} from "./tradeProfiles";
import { VoicePreviewButton } from "./VoicePreviewButton";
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
  | "services"
  | "questions"
  | "script"
  | "urgence"
  | "interdits"
  | "faq"
  | "mode"
  | "done";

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
    id: "script",
    title: "Ton script",
    subtitle:
      "Les consignes que l'IA suit pendant l'appel. Générez-les ou rédigez-les vous-même.",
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
    id: "mode",
    title: "Quand doit-elle répondre ?",
    subtitle: "Le même choix que le mode des réglages.",
  },
  {
    id: "done",
    title: "C'est prêt",
    subtitle:
      "Ta réceptionniste est configurée. Tu pourras tout modifier dans Réglages.",
  },
];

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
};

export function ReceptionSetupFlow({ onClose, onSaved }: ReceptionSetupFlowProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const [step, setStep] = useState(0);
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
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const current = STEPS[step];
  const last = STEPS.length - 1;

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
      if (id) {
        setArtisanId(id);
        const { data } = await supabase
          .from("artisans")
          .select("prenom, entreprise_nom, nom_entreprise, entreprise_metier")
          .eq("id", id)
          .maybeSingle();
        const row = data as {
          prenom?: string | null;
          entreprise_nom?: string | null;
          nom_entreprise?: string | null;
          entreprise_metier?: string | null;
        } | null;
        prenom = (row?.prenom ?? "").trim();
        entreprise = (row?.entreprise_nom || row?.nom_entreprise || "").trim();
        metier = (row?.entreprise_metier ?? "").trim();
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
      if (resolved) {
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
    return "Continuer";
  }, [current.id]);

  const ctaDisabled =
    saving ||
    (current.id === "voice" && !voiceId) ||
    (current.id === "message" && message.trim().length === 0) ||
    (current.id === "company" && !tradeId) ||
    (current.id === "urgence" && !urgenceAction) ||
    (current.id === "mode" && !mode);

  const goBack = () => {
    setError(null);
    if (step === 0) onClose();
    else setStep((value) => value - 1);
  };

  const advance = () => {
    hapticLight();
    setStep((value) => Math.min(last, value + 1));
  };

  const skip = () => {
    if (current.id === "interdits") setInterdits("");
    if (current.id === "faq") setFaq([]);
    advance();
  };

  const finish = async () => {
    if (!voiceId || !mode || !urgenceAction) return;
    setSaving(true);
    setError(null);
    const base = await loadReception();
    if (!base) {
      setSaving(false);
      setError(RECEPTION_SAVE_ERROR);
      return;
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
      script: {
        ...next.script,
        messageAccueil: message.trim().slice(0, MESSAGE_MAX),
        questions: cleanQuestions,
        urgence: urgenceAction,
        neJamaisDire: cleanInterdits,
      },
    });
    const patch = settingsToSavePatch(merged, base);
    const config: ReceptionConfig = {
      ...base.config,
      ...patch.config,
      presentation: presentation.trim().slice(0, LIMITS.presentation),
      services: cleanServices,
      zone: zone.trim().slice(0, LIMITS.zone),
      urgences: urgences.trim().slice(0, LIMITS.urgences),
      interdits: cleanInterdits,
      faq: cleanFaq,
      consignes: consignes.trim().slice(0, LIMITS.consignes),
    };
    const res = await saveReception({ ...patch, config }, base);
    setSaving(false);
    if (!res.ok) {
      setError(RECEPTION_SAVE_ERROR);
      return;
    }
    hapticLight();
    onSaved();
  };

  const onPrimary = () => {
    if (ctaDisabled) return;
    if (current.id !== "done") {
      advance();
      return;
    }
    void finish();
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
    const tonParts = [
      profile?.ton ?? "",
      voiceMeta ? `Voix ${voiceMeta.label.toLowerCase()} (${voiceMeta.description})` : "",
      message.trim() ? `Accueil : « ${message.trim().slice(0, 220)} »` : "",
    ].filter(Boolean);
    const res = await api("/api/devis", {
      action: "generate",
      mode: "reception_consignes",
      metier: profile?.label ?? "",
      fiche: profile
        ? {
            services: profile.services,
            questions: profile.questions,
            urgences: profile.urgences,
            interdits: profile.interdits,
            ton: profile.ton,
          }
        : undefined,
      presentation: presentation.trim(),
      services: serviceList,
      zone: zone.trim(),
      questions: questionList,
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
    if (id === "services") return <Wrench {...common} />;
    if (id === "questions") return <ListChecks {...common} />;
    if (id === "script") return <ScrollText {...common} />;
    if (id === "urgence") return <ShieldAlert {...common} />;
    if (id === "interdits") return <Ban {...common} />;
    if (id === "faq") return <CircleHelp {...common} />;
    if (id === "mode") return <Clock {...common} />;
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
        <button
          type="button"
          className="reception-setup__back"
          onClick={goBack}
          aria-label="Retour"
        >
          <ChevronLeft size={28} strokeWidth={2.2} aria-hidden />
        </button>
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
            <div
              className="reception-setup__progress-fill"
              style={{ width: `${((step + 1) / STEPS.length) * 100}%` }}
            />
          </div>
        </div>
      </header>
      <div className="reception-setup__viewport">
        <div
          className="reception-setup__track"
          style={{ transform: `translateX(-${step * 100}%)` }}
        >
          {STEPS.map((meta, index) => (
            <section
              key={meta.id}
              className="reception-setup__screen"
              aria-hidden={index !== step}
            >
              {meta.id === "done" ? (
                <svg className="reception-setup__check" viewBox="0 0 52 52" aria-hidden>
                  <circle cx="26" cy="26" r="24" />
                  <path d="M14 27l8 8 16-18" />
                </svg>
              ) : (
                iconFor(meta.id)
              )}
              <h2
                id={index === step ? "reception-setup-title" : undefined}
                className="reception-setup__title"
              >
                {meta.title}
              </h2>
              <p className="reception-setup__subtitle">{meta.subtitle}</p>
              {meta.id === "intro" ? (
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
              {meta.id === "voice" ? (
                <div className="reception-setup__voices" role="radiogroup" aria-label="Voix">
                  {VOICE_OPTIONS.map((option) => {
                    const selected = voiceId === option.id;
                    const previewing = previewVoiceId === option.id;
                    return (
                      <div
                        key={option.id}
                        className={`reception-setup__voice${selected ? " reception-setup__voice--on" : ""}`}
                      >
                        <button
                          type="button"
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
                        </button>
                        <VoicePreviewButton
                          voiceId={option.id}
                          label={option.label}
                          onPlayingChange={(playing) =>
                            setPreviewVoiceId(playing ? option.id : null)
                          }
                        />
                      </div>
                    );
                  })}
                </div>
              ) : null}
              {meta.id === "message" ? (
                <CountField
                  label="Message d'accueil"
                  value={message}
                  max={MESSAGE_MAX}
                  onChange={setMessage}
                />
              ) : null}
              {meta.id === "company" ? (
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
                            <button
                              key={option.id}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              className={`reception-setup__radio${selected ? " reception-setup__radio--on" : ""}`}
                              onClick={() => chooseTrade(option.id)}
                            >
                              <span className="reception-setup__radio-mark" aria-hidden />
                              {option.label}
                            </button>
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
              {meta.id === "services" ? (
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
                      <button
                        type="button"
                        className="reception-setup__remove"
                        aria-label={`Supprimer la prestation ${serviceIndex + 1}`}
                        onClick={() =>
                          setServices((prev) => prev.filter((_, itemIndex) => itemIndex !== serviceIndex))
                        }
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  {services.length < LIMITS.services ? (
                    <button
                      type="button"
                      className="reception-setup__add"
                      onClick={() => setServices((prev) => [...prev, ""])}
                    >
                      Ajouter une prestation
                    </button>
                  ) : null}
                  <CountField
                    label="Zone d'intervention"
                    value={zone}
                    max={LIMITS.zone}
                    onChange={setZone}
                  />
                </div>
              ) : null}
              {meta.id === "questions" ? (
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
                  <button
                    type="button"
                    className="reception-setup__add"
                    onClick={() => setQuestions((prev) => [...prev, { text: "", on: true }])}
                  >
                    Ajouter une question
                  </button>
                </div>
              ) : null}
              {meta.id === "script" ? (
                <div className="reception-setup__script">
                  {consignes.trim().length === 0 && !scriptGenerating ? (
                    <button
                      type="button"
                      className="reception-setup__ai"
                      onClick={() => void generateScript()}
                    >
                      <Sparkles size={18} strokeWidth={2.2} aria-hidden />
                      Générer avec l&apos;IA
                    </button>
                  ) : null}
                  <label className="reception-setup__field reception-setup__field--script">
                    <textarea
                      className={`reception-setup__textarea reception-setup__textarea--script${scriptGenerating ? " reception-setup__textarea--loading" : ""}`}
                      aria-label="Consignes pour l'IA"
                      aria-busy={scriptGenerating}
                      value={scriptGenerating ? "" : consignes}
                      readOnly={scriptGenerating}
                      placeholder={
                        scriptGenerating
                          ? "Génération en cours…"
                          : "Consignes pour la réceptionniste pendant l'appel"
                      }
                      maxLength={LIMITS.consignes}
                      onChange={(event) =>
                        setConsignes(event.target.value.slice(0, LIMITS.consignes))
                      }
                    />
                    {!scriptGenerating ? (
                      <p className="reception-setup__count">
                        {consignes.length}/{LIMITS.consignes}
                      </p>
                    ) : null}
                  </label>
                  {consignes.trim().length > 0 || scriptGenerating ? (
                    <button
                      type="button"
                      className="reception-setup__ai reception-setup__ai--secondary"
                      disabled={scriptGenerating}
                      onClick={() => void generateScript()}
                    >
                      {scriptGenerating ? "Génération…" : "Régénérer"}
                    </button>
                  ) : null}
                  {scriptGenError ? (
                    <p className="reception-setup__script-error" role="alert">
                      {scriptGenError}
                    </p>
                  ) : null}
                </div>
              ) : null}
              {meta.id === "urgence" ? (
                <>
                  <div className="reception-setup__radios" role="radiogroup" aria-label="Urgence">
                    {URGENCE_OPTIONS.map((option) => {
                      const selected = urgenceAction === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          className={`reception-setup__radio${selected ? " reception-setup__radio--on" : ""}`}
                          onClick={() => setUrgenceAction(option.id)}
                        >
                          <span className="reception-setup__radio-mark" aria-hidden />
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                  <CountField
                    label="Ce qui compte comme une urgence"
                    value={urgences}
                    max={LIMITS.urgences}
                    onChange={setUrgences}
                  />
                </>
              ) : null}
              {meta.id === "interdits" ? (
                <CountField
                  label="À ne jamais dire"
                  value={interdits}
                  max={LIMITS.interdits}
                  onChange={setInterdits}
                />
              ) : null}
              {meta.id === "faq" ? (
                <div className="reception-setup__list">
                  {faq.map((item, faqIndex) => (
                    <div className="reception-setup__faq" key={`faq-${faqIndex}`}>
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
                      <button
                        type="button"
                        className="reception-setup__remove"
                        aria-label={`Supprimer la question ${faqIndex + 1}`}
                        onClick={() => setFaq((prev) => prev.filter((_, rowIndex) => rowIndex !== faqIndex))}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  {faq.length < LIMITS.faq ? (
                    <button
                      type="button"
                      className="reception-setup__add"
                      onClick={() => setFaq((prev) => [...prev, { q: "", r: "" }])}
                    >
                      Ajouter une question
                    </button>
                  ) : null}
                </div>
              ) : null}
              {meta.id === "mode" ? (
                <div className="reception-setup__radios" role="radiogroup" aria-label="Mode">
                  {MODE_OPTIONS.map((option) => {
                    const selected = mode === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={`reception-setup__radio${selected ? " reception-setup__radio--on" : ""}`}
                        onClick={() => setMode(option.id)}
                      >
                        <span className="reception-setup__radio-mark" aria-hidden />
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </section>
          ))}
        </div>
      </div>
      <footer className="reception-setup__footer">
        {current.id === "interdits" || current.id === "faq" ? (
          <button type="button" className="reception-setup__skip" onClick={skip}>
            Passer
          </button>
        ) : null}
        <button
          type="button"
          className="reception-setup__cta"
          disabled={ctaDisabled}
          onClick={onPrimary}
        >
          {saving ? "Enregistrement…" : cta}
        </button>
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
