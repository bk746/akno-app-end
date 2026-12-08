import { useEffect, useMemo, useState } from "react";
import { HardHat, MapPin, Users, Wrench } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { api } from "../../lib/accountApi";
import { supabase } from "../../lib/supabase";
import type { NewChantierInput } from "../../store/chantiers";
import {
  createEmploye,
  fetchTeamFromSupabase,
  type TeamMember,
} from "../../store/team";
import { ModalSheet } from "../ModalSheet/ModalSheet";
import {
  NewChantier,
  type NewChantierDraft,
} from "../NewChantier/NewChantier";
import {
  appendChantierToLocalStorage,
  chantierFromRaw,
  geocodeDepotAddress,
  saveChantierSetup,
  type ChantierRayonKm,
} from "./chantierSetupSave";
import {
  TRADE_PROFILES,
  resolveTradeId,
  tradeProfile,
  type TradeId,
} from "./tradeProfiles";
import {
  SetupDoneCheck,
  SetupFlowShell,
  SetupPressable,
  scrollToFirstSetupFieldError,
  setupHapticLight,
  useSetupBackgroundSave,
} from "./SetupFlowShell";
import "./ReceptionSetupFlow.css";

const SAVE_ERROR = "Enregistrement impossible, réessaie.";
const RAYON_OPTIONS: ChantierRayonKm[] = [10, 20, 30, 50];

const STEPS = [
  {
    id: "metier",
    title: "Ton métier",
    subtitle: "Pour adapter les chantiers et les suggestions.",
  },
  {
    id: "zone",
    title: "Ta zone",
    subtitle: "Ton dépôt et le rayon affiché sur la carte des chantiers.",
  },
  {
    id: "equipe",
    title: "Ton équipe",
    subtitle: "Seul sur le terrain ou avec des collaborateurs.",
  },
  {
    id: "premier",
    title: "Ton premier chantier",
    subtitle: "Optionnel. Tu pourras en ajouter d'autres à tout moment.",
  },
  {
    id: "done",
    title: "C'est prêt",
    subtitle: "Tes chantiers sont configurés. Tu pourras tout modifier dans Réglages.",
  },
] as const;

type StepId = (typeof STEPS)[number]["id"];
type TeamMode = "seul" | "equipe";

type QuickMember = { prenom: string; role: string; email: string };

type ChantierSetupFlowProps = {
  onClose: () => void;
  onSaved: () => void;
};

export function ChantierSetupFlow({ onClose, onSaved }: ChantierSetupFlowProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const [step, setStep] = useState(0);
  const [navDir, setNavDir] = useState(1);
  const [finishing, setFinishing] = useState(false);
  const { bannerError, startSave, waitForSave, setBannerError } = useSetupBackgroundSave(SAVE_ERROR);
  const [metierError, setMetierError] = useState<string | null>(null);
  const [depotError, setDepotError] = useState<string | null>(null);
  const [equipeError, setEquipeError] = useState<string | null>(null);

  const [tradeId, setTradeId] = useState<TradeId | null>(null);
  const [depot, setDepot] = useState("");
  const [rayonKm, setRayonKm] = useState<ChantierRayonKm>(30);
  const [teamMode, setTeamMode] = useState<TeamMode>("seul");
  const [quickMember, setQuickMember] = useState<QuickMember>({
    prenom: "",
    role: "",
    email: "",
  });
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [inviteHint, setInviteHint] = useState<string | null>(null);
  const [newChantierOpen, setNewChantierOpen] = useState(false);

  const current = STEPS[step] ?? STEPS[0]!;
  const last = STEPS.length - 1;

  useEffect(() => {
    let active = true;
    void (async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!active || !session?.user?.id) return;

      const { data } = await supabase
        .from("artisans")
        .select(
          "entreprise_metier, entreprise_adresse, entreprise_cp_ville, reception_config",
        )
        .eq("id", session.user.id)
        .maybeSingle();

      if (!active || !data) return;
      const row = data as {
        entreprise_metier?: string | null;
        entreprise_adresse?: string | null;
        entreprise_cp_ville?: string | null;
        reception_config?: unknown;
      };

      const metier = (row.entreprise_metier ?? "").trim();
      const resolved = resolveTradeId(metier);
      if (resolved) setTradeId(resolved);

      const zone = chantierFromRaw(row.reception_config);
      if (zone?.depot) setDepot(zone.depot);
      else {
        const addr = (row.entreprise_adresse ?? "").trim();
        const cp = (row.entreprise_cp_ville ?? "").trim();
        setDepot([addr, cp].filter(Boolean).join(", "));
      }
      if (zone?.rayon_km) setRayonKm(zone.rayon_km);

      const team = await fetchTeamFromSupabase();
      if (!active) return;
      setMembers(team);
      if (team.length > 0) setTeamMode("equipe");
    })();
    return () => {
      active = false;
    };
  }, []);

  const cta = useMemo(() => {
    if (current.id === "done") return "Terminé";
    if (current.id === "premier") return "Plus tard";
    return "Continuer";
  }, [current.id]);

  const goBack = () => {
    setMetierError(null);
    setDepotError(null);
    setEquipeError(null);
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

  const persistSetup = async (): Promise<boolean> => {
    if (!tradeId) return false;
    const res = await saveChantierSetup({
      metierLabel: tradeProfile(tradeId).label,
      depot,
      rayonKm,
    });
    if (!res.ok) return false;
    setupHapticLight();
    return true;
  };

  const validateStep = (): boolean => {
    setMetierError(null);
    setDepotError(null);
    if (current.id === "metier" && !tradeId) {
      setMetierError("Choisis ton métier.");
      return false;
    }
    if (current.id === "zone" && !depot.trim()) {
      setDepotError("Indique l'adresse de ton dépôt.");
      return false;
    }
    return true;
  };

  const onPrimary = () => {
    if (finishing) return;
    if (!validateStep()) {
      requestAnimationFrame(() => scrollToFirstSetupFieldError());
      return;
    }

    if (current.id === "premier") {
      advance();
      startSave(() => persistSetup());
      return;
    }
    if (current.id === "done") {
      void (async () => {
        setFinishing(true);
        const ok = await waitForSave();
        setFinishing(false);
        if (!ok) return;
        onSaved();
      })();
      return;
    }
    advance();
  };

  const addQuickMember = async () => {
    const prenom = quickMember.prenom.trim();
    const role = quickMember.role.trim();
    if (!prenom || !role) {
      setEquipeError("Prénom et rôle sont obligatoires.");
      return;
    }
    setEquipeError(null);
    setInviteHint(null);
    const r = await createEmploye({
      firstName: prenom,
      lastName: prenom,
      role,
      phone: "",
      email: quickMember.email.trim(),
      hireDate: "",
      contractType: "CDI",
      hourlyRate: "",
      skills: [],
      color: "#007AFF",
      notes: "",
    });
    if (!r.ok) {
      setEquipeError(r.error);
      return;
    }
    setMembers((prev) => [...prev, r.member]);
    setQuickMember({ prenom: "", role: "", email: "" });
    setupHapticLight();
  };

  const inviteMember = async (member: TeamMember) => {
    setInviteHint(null);
    setEquipeError(null);
    const res = await api("/api/account", {
      action: "equipe_invite",
      employe_id: member.id,
    });
    if (!res.ok) {
      setInviteHint(
        typeof res.error === "string"
          ? res.error
          : "Invitation impossible pour le moment.",
      );
      return;
    }
    setInviteHint(`Invitation envoyée à ${member.firstName}.`);
    setupHapticLight();
  };

  const handleCreateChantier = async (draft: NewChantierDraft) => {
    const geo =
      typeof draft.lat === "number" && typeof draft.lng === "number"
        ? { lat: draft.lat, lng: draft.lng }
        : await geocodeDepotAddress(draft.adresse);
    const lat = geo.lat;
    const lng = geo.lng;
    const input: NewChantierInput = {
      title: draft.title,
      client: draft.client,
      adresse: draft.adresse,
      phone: draft.phone,
      startDate: draft.startDate,
      endDate: draft.endDate,
      status: draft.status,
      equipe: draft.equipe,
      notes: draft.notes,
      lat,
      lng,
    };
    appendChantierToLocalStorage(input);
    setNewChantierOpen(false);
    setNavDir(1);
    setStep(last);
    setupHapticLight();
    startSave(() => persistSetup());
  };

  const iconFor = (id: StepId) => {
    const common = {
      className: "reception-setup__icon",
      strokeWidth: 1.6,
      "aria-hidden": true as const,
    };
    if (id === "metier") return <Wrench {...common} />;
    if (id === "zone") return <MapPin {...common} />;
    if (id === "equipe") return <Users {...common} />;
    if (id === "premier") return <HardHat {...common} />;
    return null;
  };

  return (
    <>
      <SetupFlowShell
        reduceMotion={reduceMotion}
        steps={[...STEPS]}
        step={step}
        navDir={navDir}
        onBack={goBack}
        titleId="chantier-setup-title"
        saveBanner={
          bannerError
            ? { message: bannerError, onRetry: () => startSave(() => persistSetup()) }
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
            {current.id === "premier" ? (
              <SetupPressable
                type="button"
                reduceMotion={reduceMotion}
                className="reception-setup__skip"
                onClick={() => setNewChantierOpen(true)}
              >
                Créer mon premier chantier
              </SetupPressable>
            ) : null}
            <SetupPressable
              type="button"
              reduceMotion={reduceMotion}
              className="reception-setup__cta"
              disabled={finishing && current.id === "done"}
              onClick={onPrimary}
            >
              {finishing && current.id === "done" ? "Enregistrement…" : cta}
            </SetupPressable>
          </>
        }
      >
        {current.id === "metier" ? (
          <>
            <div className="reception-setup__radios" role="radiogroup" aria-label="Métier">
              {TRADE_PROFILES.map((option) => (
                <SetupPressable
                  key={option.id}
                  type="button"
                  reduceMotion={reduceMotion}
                  role="radio"
                  aria-checked={tradeId === option.id}
                  className={`reception-setup__radio${tradeId === option.id ? " reception-setup__radio--on" : ""}`}
                  onClick={() => {
                    setTradeId(option.id);
                    setMetierError(null);
                  }}
                >
                  <span className="reception-setup__radio-mark" aria-hidden />
                  {option.label}
                </SetupPressable>
              ))}
            </div>
            {metierError ? (
              <p className="reception-setup__field-error" role="alert">
                {metierError}
              </p>
            ) : null}
          </>
        ) : null}

        {current.id === "zone" ? (
          <div className="reception-setup__list">
            <label className="reception-setup__field">
              <span className="reception-setup__section-label">Adresse du dépôt</span>
              <input
                className="reception-setup__tel"
                type="text"
                aria-label="Adresse du dépôt"
                aria-invalid={depotError ? true : undefined}
                value={depot}
                onChange={(event) => {
                  setDepot(event.target.value);
                  setDepotError(null);
                }}
              />
              {depotError ? (
                <p className="reception-setup__field-error" role="alert">
                  {depotError}
                </p>
              ) : null}
            </label>
            <p className="reception-setup__section-label">Rayon d&apos;intervention</p>
            <div className="reception-setup__radios" role="radiogroup" aria-label="Rayon">
              {RAYON_OPTIONS.map((km) => (
                <SetupPressable
                  key={km}
                  type="button"
                  reduceMotion={reduceMotion}
                  role="radio"
                  aria-checked={rayonKm === km}
                  className={`reception-setup__radio${rayonKm === km ? " reception-setup__radio--on" : ""}`}
                  onClick={() => setRayonKm(km)}
                >
                  <span className="reception-setup__radio-mark" aria-hidden />
                  {km} km
                </SetupPressable>
              ))}
            </div>
          </div>
        ) : null}

        {current.id === "equipe" ? (
          <div className="reception-setup__list">
            <div className="reception-setup__radios" role="radiogroup" aria-label="Mode équipe">
              {(
                [
                  { id: "seul" as const, label: "Je travaille seul" },
                  { id: "equipe" as const, label: "J'ai une équipe" },
                ] as const
              ).map((option) => (
                <SetupPressable
                  key={option.id}
                  type="button"
                  reduceMotion={reduceMotion}
                  role="radio"
                  aria-checked={teamMode === option.id}
                  className={`reception-setup__radio${teamMode === option.id ? " reception-setup__radio--on" : ""}`}
                  onClick={() => setTeamMode(option.id)}
                >
                  <span className="reception-setup__radio-mark" aria-hidden />
                  {option.label}
                </SetupPressable>
              ))}
            </div>
            {teamMode === "equipe" ? (
              <>
                <div className="reception-setup__chip">
                  <input
                    type="text"
                    aria-label="Prénom"
                    placeholder="Prénom"
                    value={quickMember.prenom}
                    onChange={(event) =>
                      setQuickMember((prev) => ({ ...prev, prenom: event.target.value }))
                    }
                  />
                </div>
                <div className="reception-setup__chip">
                  <input
                    type="text"
                    aria-label="Rôle"
                    placeholder="Rôle (ex. Chef d'équipe)"
                    value={quickMember.role}
                    onChange={(event) =>
                      setQuickMember((prev) => ({ ...prev, role: event.target.value }))
                    }
                  />
                </div>
                <div className="reception-setup__chip">
                  <input
                    type="email"
                    aria-label="E-mail pour invitation"
                    placeholder="E-mail (invitation facultative)"
                    value={quickMember.email}
                    onChange={(event) =>
                      setQuickMember((prev) => ({ ...prev, email: event.target.value }))
                    }
                  />
                </div>
                <SetupPressable
                  type="button"
                  reduceMotion={reduceMotion}
                  className="reception-setup__add"
                  onClick={() => void addQuickMember()}
                >
                  Ajouter à l&apos;équipe
                </SetupPressable>
                {equipeError ? (
                  <p className="reception-setup__field-error" role="alert">
                    {equipeError}
                  </p>
                ) : null}
                {members.length > 0 ? (
                  <ul className="reception-setup__features">
                    {members.map((member) => (
                      <li className="reception-setup__feature" key={member.id}>
                        <span>
                          {member.firstName} — {member.role}
                        </span>
                        {member.email ? (
                          <SetupPressable
                            type="button"
                            reduceMotion={reduceMotion}
                            className="reception-setup__add"
                            onClick={() => void inviteMember(member)}
                          >
                            Inviter
                          </SetupPressable>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {inviteHint ? (
                  <p className="reception-setup__script-preview" role="status">
                    {inviteHint}
                  </p>
                ) : null}
              </>
            ) : null}
          </div>
        ) : null}

        {current.id === "premier" ? (
          <p className="reception-setup__script-preview">
            Pose ton premier chantier sur la carte maintenant, ou passe cette étape et
            reviens quand tu veux via le bouton + de la page Chantier.
          </p>
        ) : null}
      </SetupFlowShell>

      <ModalSheet
        open={newChantierOpen}
        onClose={() => setNewChantierOpen(false)}
        title=""
        headerBackground="#F2F2F7"
      >
        {newChantierOpen ? (
          <NewChantier
            heading="Premier chantier"
            submitLabel="Enregistrer"
            onClose={() => setNewChantierOpen(false)}
            onSave={handleCreateChantier}
          />
        ) : null}
      </ModalSheet>
    </>
  );
}