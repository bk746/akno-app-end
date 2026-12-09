import { useEffect, useMemo, useRef, useState } from "react";
import { HardHat, MapPin, Users, Wrench } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { api } from "../../lib/accountApi";
import { supabase } from "../../lib/supabase";
import { useChantiers, type NewChantierInput } from "../../store/chantiers";
import {
  createEmploye,
  fetchTeamFromSupabase,
  type TeamMember,
} from "../../store/team";
import type { NewChantierDraft } from "../NewChantier/NewChantier";
import { formatPhonePairs } from "../ClientFiche/phone";
import {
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
  EditableListRow,
  ListAddRow,
  ListGroup,
  ListRow,
  MenuRow,
  PrimaryButton,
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
import "./ReceptionSetupFlow.css";

const SAVE_ERROR = "Enregistrement impossible, réessaie.";
const DEPOT_GEOCODE_ERROR =
  "Adresse introuvable. Ajoute le code postal et la ville.";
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

function isoToday(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

type ChantierSetupFlowProps = {
  onClose: () => void;
  onSaved: () => void;
};

export function ChantierSetupFlow({ onClose, onSaved }: ChantierSetupFlowProps) {
  const { addChantierAsync } = useChantiers();
  const reduceMotion = useReducedMotion() ?? false;
  const [step, setStep] = useState(0);
  const [navDir, setNavDir] = useState(1);
  const { bannerError, startSave, setBannerError } = useSetupBackgroundSave(SAVE_ERROR);
  const [metierError, setMetierError] = useState<string | null>(null);
  const [depotError, setDepotError] = useState<string | null>(null);
  const [equipeError, setEquipeError] = useState<string | null>(null);
  const [memberPrenomError, setMemberPrenomError] = useState<string | null>(null);
  const [memberRoleError, setMemberRoleError] = useState<string | null>(null);

  const [tradeId, setTradeId] = useState<TradeId | null>(null);
  const [depot, setDepot] = useState("");
  const [depotLat, setDepotLat] = useState<number | null>(null);
  const [depotLng, setDepotLng] = useState<number | null>(null);
  const [rayonKm, setRayonKm] = useState<ChantierRayonKm>(20);
  const [zoneGeocoding, setZoneGeocoding] = useState(false);
  const [teamMode, setTeamMode] = useState<TeamMode>("seul");
  const [quickMember, setQuickMember] = useState<QuickMember>({
    prenom: "",
    role: "",
    email: "",
  });
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [invitedMemberIds, setInvitedMemberIds] = useState<Set<string>>(() => new Set());
  const [memberFormOpen, setMemberFormOpen] = useState(false);
  const memberPrenomRef = useRef<HTMLTextAreaElement>(null);
  const [inviteHint, setInviteHint] = useState<string | null>(null);

  const [chantierTitle, setChantierTitle] = useState("");
  const [chantierClient, setChantierClient] = useState("");
  const [chantierPhone, setChantierPhone] = useState("");
  const [chantierAdresse, setChantierAdresse] = useState("");
  const [chantierStart, setChantierStart] = useState(() => isoToday());
  const [chantierEnd, setChantierEnd] = useState(() => isoToday(30));
  const [creatingChantier, setCreatingChantier] = useState(false);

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
      if (typeof zone?.depot_lat === "number" && typeof zone?.depot_lng === "number") {
        setDepotLat(zone.depot_lat);
        setDepotLng(zone.depot_lng);
      }

      const team = await fetchTeamFromSupabase();
      if (!active) return;
      setMembers(team);
      if (team.length > 0) setTeamMode("equipe");

      const { data: inviteRows } = await supabase
        .from("employes")
        .select("id, invite_status")
        .eq("artisan_id", session.user.id);
      if (!active || !inviteRows?.length) return;
      const alreadyInvited = new Set<string>();
      for (const r of inviteRows) {
        const row = r as { id: string; invite_status?: string | null };
        const status = (row.invite_status ?? "").trim();
        if (status === "pending" || status === "accepted") {
          alreadyInvited.add(row.id);
        }
      }
      setInvitedMemberIds(alreadyInvited);
    })();
    return () => {
      active = false;
    };
  }, []);

  const cta = useMemo(() => {
    if (current.id === "done") return "Terminé";
    if (current.id === "premier") {
      return chantierTitle.trim() ? "Créer le chantier" : "Passer cette étape";
    }
    return "Continuer";
  }, [current.id, chantierTitle]);

  const goBack = () => {
    setMetierError(null);
    setDepotError(null);
    setEquipeError(null);
    setMemberPrenomError(null);
    setMemberRoleError(null);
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
    let lat = depotLat;
    let lng = depotLng;
    if (lat == null || lng == null) {
      const geo = await geocodeDepotAddress(depot.trim());
      if (!geo) return false;
      lat = geo.lat;
      lng = geo.lng;
      setDepotLat(lat);
      setDepotLng(lng);
    }
    const res = await saveChantierSetup({
      metierLabel: tradeProfile(tradeId).label,
      depot,
      depotLat: lat,
      depotLng: lng,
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

  const handleCreateChantier = async (draft: NewChantierDraft) => {
    let coords: { lat: number | null; lng: number | null };
    if (typeof draft.lat === "number" && typeof draft.lng === "number") {
      coords = { lat: draft.lat, lng: draft.lng };
    } else {
      const geo = await geocodeDepotAddress(draft.adresse);
      coords = geo ? { lat: geo.lat, lng: geo.lng } : { lat: null, lng: null };
    }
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
      lat: coords.lat,
      lng: coords.lng,
    };
    const saved = await addChantierAsync(input, coords);
    if (!saved.ok) {
      setBannerError(SAVE_ERROR);
      return false;
    }
    setNavDir(1);
    setStep(last);
    setupHapticLight();
    startSave(() => persistSetup());
    return true;
  };

  const submitPremierChantier = async () => {
    const title = chantierTitle.trim();
    if (!title || creatingChantier) return;
    setCreatingChantier(true);
    setBannerError(null);
    const end =
      chantierEnd < chantierStart ? chantierStart : chantierEnd;
    const ok = await handleCreateChantier({
      title,
      client: chantierClient.trim(),
      phone: chantierPhone.replace(/\s/g, ""),
      adresse: chantierAdresse.trim(),
      startDate: chantierStart,
      endDate: end,
      status: "À venir",
      equipe: [],
      notes: "",
    });
    setCreatingChantier(false);
    if (!ok) {
      requestAnimationFrame(() => scrollToFirstSetupFieldError());
    }
  };

  const advanceFromZone = async () => {
    if (!depot.trim()) {
      setDepotError("Indique l'adresse de ton dépôt.");
      requestAnimationFrame(() => scrollToFirstSetupFieldError());
      return;
    }
    setZoneGeocoding(true);
    setDepotError(null);
    const geo = await geocodeDepotAddress(depot.trim());
    setZoneGeocoding(false);
    if (!geo) {
      setDepotError(DEPOT_GEOCODE_ERROR);
      requestAnimationFrame(() => scrollToFirstSetupFieldError());
      return;
    }
    setDepotLat(geo.lat);
    setDepotLng(geo.lng);
    advance();
  };

  const onPrimary = () => {
    if (creatingChantier || zoneGeocoding) return;
    if (!validateStep()) {
      requestAnimationFrame(() => scrollToFirstSetupFieldError());
      return;
    }

    if (current.id === "zone") {
      void advanceFromZone();
      return;
    }

    if (current.id === "premier") {
      if (chantierTitle.trim()) {
        void submitPremierChantier();
        return;
      }
      advance();
      startSave(() => persistSetup());
      return;
    }
    if (current.id === "done") {
      onSaved();
      return;
    }
    advance();
  };

  const addQuickMember = async () => {
    const prenom = quickMember.prenom.trim();
    const role = quickMember.role.trim();
    let hasError = false;
    if (!prenom) {
      setMemberPrenomError("Prénom obligatoire.");
      hasError = true;
    } else {
      setMemberPrenomError(null);
    }
    if (!role) {
      setMemberRoleError("Rôle obligatoire.");
      hasError = true;
    } else {
      setMemberRoleError(null);
    }
    if (hasError) {
      requestAnimationFrame(() => scrollToFirstSetupFieldError());
      return;
    }
    setEquipeError(null);
    setInviteHint(null);
    const r = await createEmploye({
      firstName: prenom,
      lastName: "",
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
    setMemberFormOpen(false);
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
    setInvitedMemberIds((prev) => new Set(prev).add(member.id));
    setInviteHint(`Invitation envoyée à ${member.firstName}.`);
    setupHapticLight();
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
      footer={<PrimaryButton onClick={onPrimary}>{cta}</PrimaryButton>}
    >
      {current.id === "metier" ? (
        <div className="reception-setup__list">
          <SetupCheckRows
            ariaLabel="Métier"
            options={TRADE_PROFILES.map((option) => option.id)}
            value={tradeId}
            onChange={(id) => {
              setTradeId(id);
              setMetierError(null);
            }}
            formatLabel={(id) => TRADE_PROFILES.find((option) => option.id === id)?.label ?? ""}
          />
          {metierError ? (
            <p className="reception-setup__field-error" role="alert">
              {metierError}
            </p>
          ) : null}
        </div>
      ) : null}

      {current.id === "zone" ? (
        <div className="reception-setup__list">
          <div className="ui-textfield">
            <ListGroup title="Dépôt (ton atelier ou ton entreprise)">
              <div className="ui-textfield__row">
                <input
                  className="ui-textfield__input"
                  name="akno-chantier-depot"
                  autoComplete="street-address"
                  autoCapitalize="sentences"
                  autoCorrect="on"
                  data-form-type="other"
                  value={depot}
                  placeholder="Rue, code postal, ville"
                  aria-label="Adresse du dépôt (ton atelier ou ton entreprise)"
                  aria-invalid={depotError ? true : undefined}
                  onChange={(event) => {
                    setDepot(event.target.value);
                    setDepotLat(null);
                    setDepotLng(null);
                    setDepotError(null);
                  }}
                />
                {depot.length > 0 ? (
                  <button
                    type="button"
                    className="ui-textfield__clear"
                    aria-label="Effacer"
                    onClick={() => {
                      setDepot("");
                      setDepotLat(null);
                      setDepotLng(null);
                      setDepotError(null);
                    }}
                  >
                    ×
                  </button>
                ) : null}
              </div>
            </ListGroup>
            {depotError ? (
              <p className="ui-textfield__error" role="alert">
                {depotError}
              </p>
            ) : null}
          </div>
          <ListGroup footer="Affiché autour de ton dépôt sur la carte des chantiers.">
            <MenuRow
              label="Rayon d'intervention"
              value={String(rayonKm)}
              placeholder="Choisir"
              ariaLabel="Rayon d'intervention"
              options={RAYON_OPTIONS.map((km) => ({
                value: String(km),
                label: `${km} km`,
              }))}
              onChange={(value) => setRayonKm(Number(value) as ChantierRayonKm)}
            />
          </ListGroup>
        </div>
      ) : null}

      {current.id === "equipe" ? (
        <div className="reception-setup__list">
          <SetupCheckRows
            ariaLabel="Mode équipe"
            options={["seul", "equipe"] as const}
            value={teamMode}
            onChange={setTeamMode}
            formatLabel={(id) => (id === "seul" ? "Je travaille seul" : "J'ai une équipe")}
          />
          {teamMode === "equipe" ? (
            <>
              <ListGroup title="Membres">
                {members.map((member) => {
                  const invited = invitedMemberIds.has(member.id);
                  return (
                    <ListRow
                      key={member.id}
                      label={member.firstName}
                      sublabel={member.role}
                      trailing={
                        member.email ? (
                          invited ? (
                            <span className="ui-list-row__sublabel">Invité</span>
                          ) : (
                            <PrimaryButton
                              variant="plain"
                              onClick={() => void inviteMember(member)}
                            >
                              Inviter
                            </PrimaryButton>
                          )
                        ) : undefined
                      }
                    />
                  );
                })}
                <ListAddRow
                  label="Ajouter un membre"
                  onPress={() => {
                    setMemberFormOpen(true);
                    setMemberPrenomError(null);
                    setMemberRoleError(null);
                    setEquipeError(null);
                    requestAnimationFrame(() => memberPrenomRef.current?.focus());
                  }}
                />
              </ListGroup>
              <SetupCollapse show={memberFormOpen} reduceMotion={reduceMotion}>
                <ListGroup>
                  <EditableListRow
                    fieldKey="chantier-member-prenom"
                    deleteAriaLabel="Fermer le formulaire membre"
                    onDelete={() => {
                      setQuickMember({ prenom: "", role: "", email: "" });
                      setMemberFormOpen(false);
                      setMemberPrenomError(null);
                      setMemberRoleError(null);
                    }}
                    fields={[
                      {
                        value: quickMember.prenom,
                        placeholder: "Prénom",
                        ariaLabel: "Prénom",
                        inputRef: memberPrenomRef,
                        onChange: (value) => {
                          setQuickMember((prev) => ({ ...prev, prenom: value }));
                          setMemberPrenomError(null);
                        },
                      },
                      {
                        value: quickMember.role,
                        placeholder: "Rôle",
                        ariaLabel: "Rôle",
                        onChange: (value) => {
                          setQuickMember((prev) => ({ ...prev, role: value }));
                          setMemberRoleError(null);
                        },
                      },
                      {
                        value: quickMember.email,
                        placeholder: "E-mail (facultatif)",
                        ariaLabel: "E-mail",
                        onChange: (value) =>
                          setQuickMember((prev) => ({ ...prev, email: value })),
                      },
                    ]}
                  />
                </ListGroup>
                {memberPrenomError ? (
                  <p className="ui-textfield__error" role="alert">
                    {memberPrenomError}
                  </p>
                ) : null}
                {memberRoleError ? (
                  <p className="ui-textfield__error" role="alert">
                    {memberRoleError}
                  </p>
                ) : null}
                {equipeError ? (
                  <p className="ui-textfield__error" role="alert">
                    {equipeError}
                  </p>
                ) : null}
                <PrimaryButton variant="plain" onClick={() => void addQuickMember()}>
                  Ajouter à l&apos;équipe
                </PrimaryButton>
              </SetupCollapse>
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
        <div className="reception-setup__list">
          <div className="ui-textfield">
            <ListGroup>
              <div className="ui-textfield__row">
                <input
                  className="ui-textfield__input"
                  name="akno-chantier-title"
                  autoComplete="off"
                  autoCapitalize="sentences"
                  value={chantierTitle}
                  placeholder="Nom du chantier"
                  aria-label="Nom du chantier"
                  onChange={(event) => setChantierTitle(event.target.value)}
                />
                {chantierTitle.length > 0 ? (
                  <button
                    type="button"
                    className="ui-textfield__clear"
                    aria-label="Effacer"
                    onClick={() => setChantierTitle("")}
                  >
                    ×
                  </button>
                ) : null}
              </div>
              <div className="ui-textfield__row">
                <input
                  className="ui-textfield__input"
                  name="akno-chantier-client"
                  autoComplete="name"
                  autoCapitalize="words"
                  value={chantierClient}
                  placeholder="Client"
                  aria-label="Client"
                  onChange={(event) => setChantierClient(event.target.value)}
                />
                {chantierClient.length > 0 ? (
                  <button
                    type="button"
                    className="ui-textfield__clear"
                    aria-label="Effacer"
                    onClick={() => setChantierClient("")}
                  >
                    ×
                  </button>
                ) : null}
              </div>
              <div className="ui-textfield__row">
                <input
                  className="ui-textfield__input"
                  name="akno-chantier-phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={chantierPhone}
                  placeholder="Téléphone du client"
                  aria-label="Téléphone du client"
                  onChange={(event) =>
                    setChantierPhone(
                      formatPhonePairs(event.target.value.replace(/\s/g, "")) ||
                        event.target.value,
                    )
                  }
                />
                {chantierPhone.length > 0 ? (
                  <button
                    type="button"
                    className="ui-textfield__clear"
                    aria-label="Effacer"
                    onClick={() => setChantierPhone("")}
                  >
                    ×
                  </button>
                ) : null}
              </div>
              <div className="ui-textfield__row">
                <input
                  className="ui-textfield__input"
                  name="akno-chantier-adresse"
                  autoComplete="street-address"
                  autoCapitalize="sentences"
                  value={chantierAdresse}
                  placeholder="Adresse du chantier"
                  aria-label="Adresse du chantier"
                  onChange={(event) => setChantierAdresse(event.target.value)}
                />
                {chantierAdresse.length > 0 ? (
                  <button
                    type="button"
                    className="ui-textfield__clear"
                    aria-label="Effacer"
                    onClick={() => setChantierAdresse("")}
                  >
                    ×
                  </button>
                ) : null}
              </div>
            </ListGroup>
          </div>
          <ListGroup>
            <ListRow
              label="Début"
              value={
                <input
                  className="ui-time-pill"
                  type="date"
                  aria-label="Date de début"
                  value={chantierStart}
                  onChange={(event) => {
                    const next = event.target.value;
                    setChantierStart(next);
                    if (chantierEnd < next) setChantierEnd(next);
                  }}
                />
              }
            />
            <ListRow
              label="Fin"
              value={
                <input
                  className="ui-time-pill"
                  type="date"
                  aria-label="Date de fin"
                  value={chantierEnd}
                  min={chantierStart}
                  onChange={(event) => setChantierEnd(event.target.value)}
                />
              }
            />
          </ListGroup>
        </div>
      ) : null}
    </SetupFlowShell>
  );
}