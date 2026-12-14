import { useEffect, useMemo, useState } from "react";
import { Bell, CalendarClock, Clock, Globe } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { loadServerPlan, api } from "../../lib/accountApi";
import { supabase } from "../../lib/supabase";
import { webOrigin } from "../../lib/native";
import { normalizePlanId, type PlanId } from "../../onboarding/plans";
import {
  agendaFromRaw,
  DEFAULT_AGENDA_DELAI,
  DEFAULT_AGENDA_PAUSE,
  saveAgendaSetup,
  type AgendaDelai,
  type AgendaDuree,
  type AgendaPause,
  type AgendaTrajet,
} from "./agendaSetupSave";
import { defaultSetupHours, parseSetupHours, type SetupDayHours } from "./setupHours";
import { SetupHoursEditor } from "./SetupHoursEditor";
import { ListGroup, ListRow, MenuRow, PrimaryButton } from "../ui";
import {
  SetupCheckRows,
  SetupCollapse,
  SetupDoneCheck,
  SetupFlowShell,
  setupHapticLight,
  useSetupBackgroundSave,
} from "./SetupFlowShell";
import "./ReceptionSetupFlow.css";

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

const DELAI_OPTIONS: { id: AgendaDelai; label: string }[] = [
  { id: "2h", label: "2 h" },
  { id: "lendemain", label: "Le lendemain" },
  { id: "48h", label: "48 h" },
];

const STEPS = [
  {
    id: "horaires",
    title: "Tes horaires",
    subtitle: "Les jours et heures où tu acceptes des rendez-vous.",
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
    title: "Réservation en ligne",
    subtitle:
      "Tes clients choisissent eux-mêmes un créneau libre selon tes horaires. Partage le lien sur Google, Instagram ou ton site.",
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
  return `${name} : rappel de votre rendez-vous demain à 10 h. Un empêchement ? Appelez-nous.`;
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
  const [hoursReady, setHoursReady] = useState(false);
  const [pause, setPause] = useState<AgendaPause>(DEFAULT_AGENDA_PAUSE);
  const [duree, setDuree] = useState<AgendaDuree | null>(60);
  const [trajet, setTrajet] = useState<AgendaTrajet | null>(30);
  const [maxJour, setMaxJour] = useState<number | null>(6);
  const [delai, setDelai] = useState<AgendaDelai>(DEFAULT_AGENDA_DELAI);
  const [agendaSms, setAgendaSms] = useState(true);
  const [planId, setPlanId] = useState<PlanId | null>(null);
  const [bookingOn, setBookingOn] = useState(false);
  const [bookingUrl, setBookingUrl] = useState("");
  const [company, setCompany] = useState("");
  const { bannerError, startSave, setBannerError } = useSetupBackgroundSave(SAVE_ERROR);
  const [copyHint, setCopyHint] = useState<string | null>(null);

  const current = STEPS[step] ?? STEPS[0]!;
  const last = STEPS.length - 1;
  const isLite = planId === "lite";

  useEffect(() => {
    let active = true;
    void (async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const id = session?.user?.id ?? null;
      if (!active) return;
      void loadServerPlan().then((p) => {
        if (active) setPlanId(normalizePlanId(p));
      });
      if (!id) {
        setHoursReady(true);
        return;
      }

      const { data } = await supabase
        .from("artisans")
        .select(
          "horaires, agenda_sms, booking_on, booking_token, booking_slug, entreprise_nom, nom_entreprise, reception_config",
        )
        .eq("id", id)
        .maybeSingle();

      if (!active) return;

      const row = data as {
        horaires?: Record<string, unknown> | null;
        agenda_sms?: boolean | null;
        booking_on?: boolean | null;
        booking_token?: string | null;
        booking_slug?: string | null;
        entreprise_nom?: string | null;
        nom_entreprise?: string | null;
        reception_config?: unknown;
      };

      if (data) {
        setCompany((row.entreprise_nom || row.nom_entreprise || "").trim());
        const parsedHours = parseSetupHours(
          row.horaires && typeof row.horaires === "object" && !Array.isArray(row.horaires)
            ? row.horaires
            : null,
        );
        setHours(parsedHours ?? defaultSetupHours());
        if (typeof row.agenda_sms === "boolean") setAgendaSms(row.agenda_sms);
        if (row.booking_on === true) setBookingOn(true);
        else setBookingOn(false);

        const prefs = agendaFromRaw(row.reception_config);
        if (prefs) {
          setDuree(prefs.duree);
          setTrajet(prefs.trajet);
          setMaxJour(prefs.max_jour);
          setDelai(prefs.delai);
          setPause(prefs.pause);
        }

        if (typeof window !== "undefined") {
          const base = webOrigin();
          const slug = (row.booking_slug || "").trim();
          if (slug) setBookingUrl(`${base}/r/${slug}`);
          else if (row.booking_token) setBookingUrl(`${base}/reserver/${row.booking_token}`);
        }
      }
      if (active) setHoursReady(true);
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!bookingOn || bookingUrl) return;
    void (async () => {
      const res = await api("/api/account", { action: "booking_link" });
      if (res.ok && typeof res.url === "string") setBookingUrl(res.url);
    })();
  }, [bookingOn, bookingUrl]);

  const cta = useMemo(() => {
    if (current.id === "done") return "Terminé";
    return "Continuer";
  }, [current.id]);

  const ctaDisabled =
    current.id === "rendez-vous" && (!duree || trajet === null || !maxJour || !delai);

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
    const sms = isLite ? false : agendaSms;
    const res = await saveAgendaSetup({
      hours,
      agendaSms: sms,
      bookingOn,
      prefs: {
        duree,
        trajet,
        max_jour: maxJour,
        delai,
        pause,
        done: true,
      },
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
    onSaved();
  };

  useEffect(() => {
    const root = document.querySelector<HTMLElement>(".reception-setup");
    if (!root) return;
    const on = current.id === "done";
    root.classList.toggle("reception-setup--done-step", on);
    return () => root.classList.remove("reception-setup--done-step");
  }, [current.id, step]);

  useEffect(() => {
    if (isLite) setAgendaSms(false);
  }, [isLite]);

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

  const shareLink = async () => {
    if (!bookingUrl) return;
    const title = company.trim() || "Réservation";
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title, url: bookingUrl });
        setupHapticLight();
      } catch {
        /* annulation partage */
      }
      return;
    }
    await copyLink();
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
          <PrimaryButton disabled={ctaDisabled} onClick={onPrimary}>
            {cta}
          </PrimaryButton>
        </>
      }
    >
      {current.id === "horaires" && hoursReady ? (
        <div className="reception-setup__list">
          <SetupHoursEditor hours={hours} onChange={setHours} reduceMotion={reduceMotion} />
          <ListGroup>
            <ListRow
              label="Pause déjeuner"
              accessory="switch"
              switchOn={pause.on}
              switchAriaLabel="Pause déjeuner"
              onSwitchChange={(on) => setPause((prev) => ({ ...prev, on }))}
            />
          </ListGroup>
          <SetupCollapse show={pause.on} reduceMotion={reduceMotion}>
            <ListGroup>
              <ListRow
                label="De"
                value={
                  <input
                    className="ui-time-pill"
                    type="time"
                    aria-label="Début de la pause déjeuner"
                    value={pause.start}
                    onChange={(event) =>
                      setPause((prev) => ({
                        ...prev,
                        start: roundSetupTime(event.target.value),
                      }))
                    }
                  />
                }
              />
              <ListRow
                label="À"
                value={
                  <input
                    className="ui-time-pill"
                    type="time"
                    aria-label="Fin de la pause déjeuner"
                    value={pause.end}
                    onChange={(event) =>
                      setPause((prev) => ({
                        ...prev,
                        end: roundSetupTime(event.target.value),
                      }))
                    }
                  />
                }
              />
            </ListGroup>
          </SetupCollapse>
        </div>
      ) : null}

      {current.id === "rendez-vous" ? (
        <div className="reception-setup__list">
          <ListGroup>
            <MenuRow
              label="Délai minimum"
              value={delai}
              placeholder="Choisir"
              ariaLabel="Délai minimum"
              options={DELAI_OPTIONS.map((option) => ({
                value: option.id,
                label: option.label,
              }))}
              onChange={(value) => setDelai(value as AgendaDelai)}
            />
            <MenuRow
              label="Durée par défaut"
              value={duree != null ? String(duree) : null}
              placeholder="Choisir"
              ariaLabel="Durée par défaut"
              options={DUREE_OPTIONS.map((option) => ({
                value: String(option.id),
                label: option.label,
              }))}
              onChange={(value) => setDuree(Number(value) as AgendaDuree)}
            />
            <MenuRow
              label="Trajet entre deux RDV"
              value={trajet != null ? String(trajet) : null}
              placeholder="Choisir"
              ariaLabel="Trajet entre deux RDV"
              options={TRAJET_OPTIONS.map((option) => ({
                value: String(option.id),
                label: option.label,
              }))}
              onChange={(value) => setTrajet(Number(value) as AgendaTrajet)}
            />
            <MenuRow
              label="Maximum par jour"
              value={maxJour != null ? String(maxJour) : null}
              placeholder="Choisir"
              ariaLabel="Maximum par jour"
              options={MAX_JOUR_OPTIONS.map((value) => ({
                value: String(value),
                label: String(value),
              }))}
              onChange={(value) => setMaxJour(Number(value))}
            />
          </ListGroup>
        </div>
      ) : null}

      {current.id === "rappels" ? (
        <div className="reception-setup__list">
          {isLite ? (
            <>
              <ListGroup>
                <ListRow
                  label="Activer les SMS la veille"
                  accessory="check"
                  selected={false}
                />
                <ListRow
                  label="Ne pas envoyer de SMS"
                  accessory="check"
                  selected
                />
              </ListGroup>
              <p className="reception-setup__section-label">Inclus dans l'offre Standard.</p>
              <p className="reception-setup__script-preview">
                {smsPreview(company, false)}
              </p>
            </>
          ) : (
            <>
              <SetupCheckRows
                ariaLabel="SMS de rappel"
                options={[true, false] as const}
                value={agendaSms}
                onChange={setAgendaSms}
                formatLabel={(on) =>
                  on ? "Activer les SMS la veille" : "Ne pas envoyer de SMS"
                }
              />
              <p className="reception-setup__section-label">Aperçu du message</p>
              <p className="reception-setup__script-preview">{smsPreview(company, agendaSms)}</p>
            </>
          )}
        </div>
      ) : null}

      {current.id === "booking" ? (
        <div className="reception-setup__list">
          <SetupCheckRows
            ariaLabel="Réservation en ligne"
            options={[true, false] as const}
            value={bookingOn}
            onChange={setBookingOn}
            formatLabel={(on) => (on ? "Activer le lien" : "Pas pour l'instant")}
          />
          <SetupCollapse show={bookingOn && Boolean(bookingUrl)} reduceMotion={reduceMotion}>
            <ListGroup>
              <ListRow label="Copier le lien" onPress={() => void copyLink()} />
              <ListRow label="Partager" onPress={() => void shareLink()} />
            </ListGroup>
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