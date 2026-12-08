import { useEffect, useMemo, useState } from "react";
import { Bell, CalendarClock, Clock, Globe, Link2 } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { api } from "../../lib/accountApi";
import { supabase } from "../../lib/supabase";
import {
  agendaFromRaw,
  saveAgendaSetup,
  type AgendaDuree,
  type AgendaTrajet,
} from "./agendaSetupSave";
import {
  defaultSetupHours,
  parseSetupHours,
  SETUP_DAY_LABELS,
  type SetupDayHours,
} from "./setupHours";
import { isSetupPreview } from "./setupStatus";
import {
  SetupCollapse,
  SetupDoneCheck,
  SetupFlowShell,
  SetupPressable,
  setupHapticLight,
  useSetupBackgroundSave,
} from "./SetupFlowShell";
import "./ReceptionSetupFlow.css";

const DUREE_OPTIONS: { id: AgendaDuree; label: string }[] = [
  { id: 30, label: "30 min" },
  { id: 60, label: "1 h" },
  { id: 90, label: "1 h 30" },
  { id: 120, label: "2 h" },
];

const TRAJET_OPTIONS: { id: AgendaTrajet; label: string }[] = [
  { id: 0, label: "Aucun" },
  { id: 15, label: "15 min" },
  { id: 30, label: "30 min" },
  { id: 45, label: "45 min" },
];

const MAX_JOUR_OPTIONS = [4, 6, 8, 10, 12] as const;

const STEPS = [
  {
    id: "horaires",
    title: "Tes horaires",
    subtitle: "Les jours où tu es disponible pour les rendez-vous.",
  },
  {
    id: "rendez-vous",
    title: "Tes rendez-vous",
    subtitle: "Durée, trajet et limite par journée.",
  },
  {
    id: "rappels",
    title: "Rappels clients",
    subtitle: "Un SMS de rappel la veille du rendez-vous.",
  },
  {
    id: "booking",
    title: "Prise de rendez-vous en ligne",
    subtitle: "Partage un lien pour que les clients réservent seuls.",
  },
  {
    id: "done",
    title: "C'est prêt",
    subtitle: "Ton agenda est configuré. Tu pourras tout modifier dans Réglages.",
  },
] as const;

type StepId = (typeof STEPS)[number]["id"];

const SAVE_ERROR = "Enregistrement impossible, réessaie.";

function smsPreview(company: string, enabled: boolean): string {
  const name = company.trim() || "Votre entreprise";
  if (!enabled) {
    return "Les SMS de rappel sont désactivés.";
  }
  return `${name} : rappel de votre rendez-vous demain à 10 h00. Un empêchement ? Appelez-nous.`;
}

type AgendaSetupFlowProps = {
  onClose: () => void;
  onSaved: () => void;
};

export function AgendaSetupFlow({ onClose, onSaved }: AgendaSetupFlowProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const [step, setStep] = useState(0);
  const [navDir, setNavDir] = useState(1);
  const [hours, setHours] = useState<SetupDayHours[]>(defaultSetupHours);
  const [duree, setDuree] = useState<AgendaDuree | null>(60);
  const [trajet, setTrajet] = useState<AgendaTrajet | null>(30);
  const [maxJour, setMaxJour] = useState<number | null>(6);
  const [agendaSms, setAgendaSms] = useState(true);
  const [bookingOn, setBookingOn] = useState(false);
  const [bookingUrl, setBookingUrl] = useState("");
  const [company, setCompany] = useState("");
  const [artisanId, setArtisanId] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const { bannerError, startSave, waitForSave, setBannerError } = useSetupBackgroundSave(SAVE_ERROR);
  const [copyHint, setCopyHint] = useState<string | null>(null);

  const current = STEPS[step] ?? STEPS[0]!;
  const last = STEPS.length - 1;
  const testMode = isSetupPreview(artisanId, "agenda");

  useEffect(() => {
    let active = true;
    void (async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const id = session?.user?.id ?? null;
      if (!active) return;
      setArtisanId(id);
      if (!id) return;

      const { data } = await supabase
        .from("artisans")
        .select(
          "horaires, agenda_sms, booking_on, booking_token, entreprise_nom, nom_entreprise, reception_config",
        )
        .eq("id", id)
        .maybeSingle();

      if (!active || !data) return;

      const row = data as {
        horaires?: Record<string, unknown> | null;
        agenda_sms?: boolean | null;
        booking_on?: boolean | null;
        booking_token?: string | null;
        entreprise_nom?: string | null;
        nom_entreprise?: string | null;
        reception_config?: unknown;
      };

      setCompany((row.entreprise_nom || row.nom_entreprise || "").trim());
      const parsedHours = parseSetupHours(
        row.horaires && typeof row.horaires === "object" && !Array.isArray(row.horaires)
          ? row.horaires
          : null,
      );
      if (parsedHours) setHours(parsedHours);
      if (typeof row.agenda_sms === "boolean") setAgendaSms(row.agenda_sms);
      else setAgendaSms(true);
      if (typeof row.booking_on === "boolean") setBookingOn(row.booking_on);

      const prefs = agendaFromRaw(row.reception_config);
      if (prefs) {
        setDuree(prefs.duree);
        setTrajet(prefs.trajet);
        setMaxJour(prefs.max_jour);
      }

      if (row.booking_token && typeof window !== "undefined") {
        const base = window.location.origin;
        setBookingUrl(`${base}/reserver/${row.booking_token}`);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!bookingOn || bookingUrl || testMode) return;
    void (async () => {
      const res = await api("/api/account", { action: "booking_link" });
      if (res.ok && typeof res.url === "string") setBookingUrl(res.url);
    })();
  }, [bookingOn, bookingUrl, testMode]);

  const cta = useMemo(() => {
    if (current.id === "done") return "Terminé";
    return "Continuer";
  }, [current.id]);

  const ctaDisabled =
    finishing || (current.id === "rendez-vous" && (!duree || trajet === null || !maxJour));

  const goBack = () => {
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

  const finish = async (): Promise<boolean> => {
    if (!duree || trajet === null || !maxJour) return false;
    const res = await saveAgendaSetup({
      hours,
      agendaSms,
      bookingOn,
      prefs: { duree, trajet, max_jour: maxJour, done: true },
      skipBookingApi: testMode,
    });
    if (!res.ok) return false;
    setupHapticLight();
    return true;
  };

  const onPrimary = () => {
    if (ctaDisabled) return;
    if (current.id === "booking") {
      setNavDir(1);
      setStep(last);
      setupHapticLight();
      startSave(() => finish());
      return;
    }
    if (current.id !== "done") {
      advance();
      return;
    }
    void (async () => {
      setFinishing(true);
      const ok = await waitForSave();
      setFinishing(false);
      if (!ok) return;
      onSaved();
    })();
  };

  const iconFor = (id: StepId) => {
    const common = {
      className: "reception-setup__icon",
      strokeWidth: 1.6,
      "aria-hidden": true as const,
    };
    if (id === "horaires") return <Clock {...common} />;
    if (id === "rendez-vous") return <CalendarClock {...common} />;
    if (id === "rappels") return <Bell {...common} />;
    if (id === "booking") return <Globe {...common} />;
    return null;
  };

  const copyLink = async () => {
    if (!bookingUrl) return;
    try {
      await navigator.clipboard.writeText(bookingUrl);
      setCopyHint("Lien copié");
      setupHapticLight();
    } catch {
      setCopyHint("Copie impossible");
    }
    window.setTimeout(() => setCopyHint(null), 2000);
  };

  return (
    <SetupFlowShell
      reduceMotion={reduceMotion}
      steps={[...STEPS]}
      step={step}
      navDir={navDir}
      onBack={goBack}
      titleId="agenda-setup-title"
      saveBanner={
        bannerError
          ? { message: bannerError, onRetry: () => startSave(() => finish()) }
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
      footer={
        <>
          <SetupPressable
            type="button"
            reduceMotion={reduceMotion}
            className="reception-setup__cta"
            disabled={ctaDisabled}
            onClick={onPrimary}
          >
            {finishing && current.id === "done" ? "Enregistrement…" : cta}
          </SetupPressable>
        </>
      }
    >
      {current.id === "horaires" ? (
        <div className="reception-setup__list">
          {hours.map((day) => (
            <div className="reception-setup__day" key={day.id}>
              <span className="reception-setup__day-name">{SETUP_DAY_LABELS[day.id]}</span>
              <label className="reception-setup__day-open">
                <input
                  type="checkbox"
                  checked={day.open}
                  aria-label={`${SETUP_DAY_LABELS[day.id]} ouvert`}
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
                <motion.div className="reception-setup__day-times" layout={!reduceMotion}>
                  <input
                    className="reception-setup__time"
                    type="time"
                    aria-label={`${SETUP_DAY_LABELS[day.id]} début`}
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
                    aria-label={`${SETUP_DAY_LABELS[day.id]} fin`}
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
          <SetupPressable
            type="button"
            reduceMotion={reduceMotion}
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

      {current.id === "rendez-vous" ? (
        <div className="reception-setup__list">
          <p className="reception-setup__section-label">Durée par défaut</p>
          <div className="reception-setup__radios" role="radiogroup" aria-label="Durée par défaut">
            {DUREE_OPTIONS.map((option) => (
              <SetupPressable
                key={option.id}
                type="button"
                reduceMotion={reduceMotion}
                role="radio"
                aria-checked={duree === option.id}
                className={`reception-setup__radio${duree === option.id ? " reception-setup__radio--on" : ""}`}
                onClick={() => setDuree(option.id)}
              >
                <span className="reception-setup__radio-mark" aria-hidden />
                {option.label}
              </SetupPressable>
            ))}
          </div>
          <p className="reception-setup__section-label">Temps de trajet entre deux rendez-vous</p>
          <div className="reception-setup__radios" role="radiogroup" aria-label="Temps de trajet">
            {TRAJET_OPTIONS.map((option) => (
              <SetupPressable
                key={option.id}
                type="button"
                reduceMotion={reduceMotion}
                role="radio"
                aria-checked={trajet === option.id}
                className={`reception-setup__radio${trajet === option.id ? " reception-setup__radio--on" : ""}`}
                onClick={() => setTrajet(option.id)}
              >
                <span className="reception-setup__radio-mark" aria-hidden />
                {option.label}
              </SetupPressable>
            ))}
          </div>
          <p className="reception-setup__section-label">Maximum par jour</p>
          <div className="reception-setup__radios" role="radiogroup" aria-label="Maximum par jour">
            {MAX_JOUR_OPTIONS.map((value) => (
              <SetupPressable
                key={value}
                type="button"
                reduceMotion={reduceMotion}
                role="radio"
                aria-checked={maxJour === value}
                className={`reception-setup__radio${maxJour === value ? " reception-setup__radio--on" : ""}`}
                onClick={() => setMaxJour(value)}
              >
                <span className="reception-setup__radio-mark" aria-hidden />
                {value} rendez-vous
              </SetupPressable>
            ))}
          </div>
        </div>
      ) : null}

      {current.id === "rappels" ? (
        <div className="reception-setup__list">
          <motion.div
            className="reception-setup__radios"
            role="radiogroup"
            aria-label="SMS de rappel"
          >
            {(
              [
                { on: true, label: "Activer les SMS la veille" },
                { on: false, label: "Ne pas envoyer de SMS" },
              ] as const
            ).map((option) => (
              <SetupPressable
                key={String(option.on)}
                type="button"
                reduceMotion={reduceMotion}
                role="radio"
                aria-checked={agendaSms === option.on}
                className={`reception-setup__radio${agendaSms === option.on ? " reception-setup__radio--on" : ""}`}
                onClick={() => setAgendaSms(option.on)}
              >
                <span className="reception-setup__radio-mark" aria-hidden />
                {option.label}
              </SetupPressable>
            ))}
          </motion.div>
          <p className="reception-setup__section-label">Aperçu du message</p>
          <p className="reception-setup__script-preview">{smsPreview(company, agendaSms)}</p>
        </div>
      ) : null}

      {current.id === "booking" ? (
        <div className="reception-setup__list">
          <motion.div
            className="reception-setup__radios"
            role="radiogroup"
            aria-label="Réservation en ligne"
          >
            {(
              [
                { on: true, label: "Activer le lien de réservation" },
                { on: false, label: "Désactiver pour l'instant" },
              ] as const
            ).map((option) => (
              <SetupPressable
                key={String(option.on)}
                type="button"
                reduceMotion={reduceMotion}
                role="radio"
                aria-checked={bookingOn === option.on}
                className={`reception-setup__radio${bookingOn === option.on ? " reception-setup__radio--on" : ""}`}
                onClick={() => setBookingOn(option.on)}
              >
                <span className="reception-setup__radio-mark" aria-hidden />
                {option.label}
              </SetupPressable>
            ))}
          </motion.div>
          <SetupCollapse show={bookingOn && Boolean(bookingUrl)} reduceMotion={reduceMotion}>
            <motion.div className="reception-setup__chip" layout={!reduceMotion}>
              <input
                type="text"
                readOnly
                aria-label="Lien de réservation"
                value={bookingUrl}
                onFocus={(event) => event.currentTarget.select()}
              />
              <SetupPressable
                type="button"
                reduceMotion={reduceMotion}
                className="reception-setup__remove"
                aria-label="Copier le lien"
                onClick={() => void copyLink()}
              >
                <Link2 size={18} strokeWidth={2.2} aria-hidden />
              </SetupPressable>
            </motion.div>
            {copyHint ? (
              <p className="reception-setup__count" role="status">
                {copyHint}
              </p>
            ) : null}
          </SetupCollapse>
        </div>
      ) : null}
    </SetupFlowShell>
  );
}