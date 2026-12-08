import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  ChevronLeft,
  Clock,
  MessageSquare,
  Phone,
  Sparkles,
} from "lucide-react";
import { useReducedMotion } from "motion/react";
import { supabase } from "../../lib/supabase";
import {
  cloneReceptionnisteSettings,
  type ReceptionMode,
  type ReceptionVoiceId,
} from "../../store/receptionniste";
import { VOICES } from "../../lib/voice/receptionist";
import {
  loadReception,
  RECEPTION_SAVE_ERROR,
  saveReceptionFromSettings,
  settingsFromReception,
} from "../../store/reception";
import { VoicePreviewButton } from "./VoicePreviewButton";
import "./ReceptionSetupFlow.css";

const MESSAGE_MAX = 300;

const VOICE_OPTIONS = [...VOICES].sort(
  (a, b) => Number(Boolean(b.reco)) - Number(Boolean(a.reco)) || a.name.localeCompare(b.name, "fr"),
);

const MODE_OPTIONS: { id: ReceptionMode; label: string }[] = [
  { id: "si_pas_decroche", label: "Si je ne décroche pas" },
  { id: "a_ma_place", label: "Toujours" },
  { id: "hors_horaires", label: "En dehors de mes horaires" },
];

const STEP_META = [
  {
    title: "Ta réceptionniste IA",
    subtitle:
      "Quand tu es sur un chantier, elle décroche à ta place, prend le message et te l'envoie.",
  },
  { title: "Choisis sa voix", subtitle: "Féminine ou masculine, comme dans les réglages." },
  {
    title: "Son message d'accueil",
    subtitle: "Ce qu'elle dit en décrochant.",
  },
  {
    title: "Quand doit-elle répondre ?",
    subtitle: "Le même choix que le mode des réglages.",
  },
  {
    title: "C'est prêt",
    subtitle: "Ta réceptionniste est configurée. Tu pourras tout modifier dans Réglages.",
  },
] as const;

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
  const [mode, setMode] = useState<ReceptionMode | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const id = session?.user?.id;
      let entreprise = "";
      let prenom = "";
      if (id) {
        const { data } = await supabase
          .from("artisans")
          .select("prenom, entreprise_nom, nom_entreprise")
          .eq("id", id)
          .maybeSingle();
        const row = data as {
          prenom?: string | null;
          entreprise_nom?: string | null;
          nom_entreprise?: string | null;
        } | null;
        prenom = (row?.prenom ?? "").trim();
        entreprise = (row?.entreprise_nom || row?.nom_entreprise || "").trim();
      }
      if (active) setMessage(greeting(entreprise, prenom));
    })();
    return () => {
      active = false;
    };
  }, []);

  const cta = useMemo(() => {
    if (step === 0) return "Commencer";
    if (step === 4) return "Terminé";
    return "Continuer";
  }, [step]);

  const ctaDisabled =
    saving ||
    (step === 1 && !voiceId) ||
    (step === 2 && message.trim().length === 0) ||
    (step === 3 && !mode);

  const goBack = () => {
    setError(null);
    if (step === 0) onClose();
    else setStep((s) => s - 1);
  };

  const finish = async () => {
    if (!voiceId || !mode) return;
    setSaving(true);
    setError(null);
    const base = await loadReception();
    if (!base) {
      setSaving(false);
      setError(RECEPTION_SAVE_ERROR);
      return;
    }
    const next = settingsFromReception(base);
    const merged = cloneReceptionnisteSettings({
      ...next,
      voix: { voiceId: voiceId as ReceptionVoiceId },
      statut: { ...next.statut, mode, iaRepondAuxAppels: true },
      script: { ...next.script, messageAccueil: message.trim().slice(0, MESSAGE_MAX) },
    });
    const res = await saveReceptionFromSettings(merged, base);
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
    if (step < 4) {
      hapticLight();
      setStep((s) => s + 1);
      return;
    }
    void finish();
  };

  const icon = [
    <Phone key="p" className="reception-setup__icon" strokeWidth={1.6} aria-hidden />,
    <Sparkles key="s" className="reception-setup__icon" strokeWidth={1.6} aria-hidden />,
    <MessageSquare key="m" className="reception-setup__icon" strokeWidth={1.6} aria-hidden />,
    <Clock key="c" className="reception-setup__icon" strokeWidth={1.6} aria-hidden />,
    null,
  ];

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
        <div className="reception-setup__dots" aria-hidden>
          {STEP_META.map((_, i) => (
            <span
              key={i}
              className={`reception-setup__dot${i === step ? " reception-setup__dot--on" : ""}`}
            />
          ))}
        </div>
      </header>
      <div className="reception-setup__viewport">
        <div
          className="reception-setup__track"
          style={{ transform: `translateX(-${step * 100}%)` }}
        >
          {STEP_META.map((meta, index) => (
            <section
              key={meta.title}
              className="reception-setup__screen"
              aria-hidden={index !== step}
            >
              {index === 4 ? (
                <svg className="reception-setup__check" viewBox="0 0 52 52" aria-hidden>
                  <circle cx="26" cy="26" r="24" />
                  <path d="M14 27l8 8 16-18" />
                </svg>
              ) : (
                icon[index]
              )}
              <h2
                id={index === step ? "reception-setup-title" : undefined}
                className="reception-setup__title"
              >
                {meta.title}
              </h2>
              <p className="reception-setup__subtitle">{meta.subtitle}</p>
              {index === 0 ? (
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
              {index === 1 ? (
                <div className="reception-setup__voices" role="radiogroup" aria-label="Voix">
                  {VOICE_OPTIONS.map((option) => {
                    const selected = voiceId === option.id;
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
                          <span className="reception-setup__voice-name">{option.name}</span>
                          <span className="reception-setup__voice-meta">{option.tone}</span>
                          <span className="reception-setup__voice-meta">{option.use}</span>
                        </button>
                        <VoicePreviewButton voiceId={option.id} label={option.name} />
                      </div>
                    );
                  })}
                </div>
              ) : null}
              {index === 2 ? (
                <label className="reception-setup__field">
                  <textarea
                    className="reception-setup__textarea"
                    aria-label="Message d'accueil"
                    value={message}
                    maxLength={MESSAGE_MAX}
                    onChange={(e) => setMessage(e.target.value.slice(0, MESSAGE_MAX))}
                    aria-describedby="reception-setup-count"
                  />
                  <p id="reception-setup-count" className="reception-setup__count">
                    {message.length}/{MESSAGE_MAX}
                  </p>
                </label>
              ) : null}
              {index === 3 ? (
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
