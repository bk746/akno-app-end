import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Bell,
  Building2,
  CreditCard,
  Eye,
  FileText,
  Image as ImageIcon,
  Percent,
  ScrollText,
  Shield,
} from "lucide-react";
import { useReducedMotion } from "motion/react";
import { formatSiretDisplay, isValidSiret, parseSiretInput } from "../../onboarding/siretUtils";
import {
  validateIban,
  validateTvaIntra,
} from "../../store/facturationSettings";
import { supabase } from "../../lib/supabase";
import { saveFacturationSetup } from "./facturationSetupSave";
import {
  SetupCollapse,
  SetupDoneCheck,
  SetupFlowShell,
  SetupPressable,
  scrollToFirstSetupFieldError,
  setupHapticLight,
  useSetupBackgroundSave,
} from "./SetupFlowShell";
import "./ReceptionSetupFlow.css";

const SAVE_ERROR = "Enregistrement impossible, réessaie.";

const FORME_OPTIONS = ["EI", "EURL", "SASU", "SARL", "SAS"] as const;
const DELAI_OPTIONS = [30, 45, 60] as const;
const ACOMPTE_OPTIONS = [0, 30, 40, 50] as const;
const VALIDITE_OPTIONS = [15, 30, 45, 60] as const;
const RELANCE_DELAIS = [7, 15, 30] as const;

const STEPS = [
  {
    id: "entreprise",
    title: "Ton entreprise",
    subtitle: "Ces informations apparaissent en haut de tes devis et factures.",
  },
  {
    id: "identifiants",
    title: "Identifiants légaux",
    subtitle: "SIRET, code APE et immatriculation au RCS ou au RM.",
  },
  {
    id: "tva",
    title: "TVA",
    subtitle: "Franchise en base ou numéro de TVA intracommunautaire.",
  },
  {
    id: "assurance",
    title: "Assurance décennale",
    subtitle: "Obligatoire sur les devis du BTP.",
  },
  {
    id: "branding",
    title: "Ton logo et tes couleurs",
    subtitle: "Facultatif. Personnalise l'apparence de tes documents.",
  },
  {
    id: "paiement",
    title: "Paiement",
    subtitle: "Coordonnées bancaires, délai et acompte habituel.",
  },
  {
    id: "devis",
    title: "Tes devis",
    subtitle: "Validité, conditions et médiateur de la consommation.",
  },
  {
    id: "relances",
    title: "Relances",
    subtitle: "Relances automatiques pour les devis sans réponse.",
  },
  {
    id: "apercu",
    title: "Aperçu",
    subtitle: "Vérifie l'en-tête et le pied de page avant de terminer.",
  },
  {
    id: "done",
    title: "C'est prêt",
    subtitle: "Ta facturation est configurée. Tu pourras tout modifier dans Réglages.",
  },
] as const;

type StepId = (typeof STEPS)[number]["id"];

type FacturationSetupFlowProps = {
  onClose: () => void;
  onSaved: () => void;
};

function SetupTextField({
  label,
  value,
  onChange,
  type = "text",
  inputMode,
  autoComplete,
  maxLength,
  placeholder,
  error,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
  autoComplete?: string;
  maxLength?: number;
  placeholder?: string;
  error?: string | null;
}) {
  return (
    <label className="reception-setup__field">
      <span className="reception-setup__section-label">{label}</span>
      <input
        className="reception-setup__tel"
        type={type}
        inputMode={inputMode}
        autoComplete={autoComplete}
        aria-label={label}
        aria-invalid={error ? true : undefined}
        placeholder={placeholder}
        value={value}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
      />
      {error ? (
        <p className="reception-setup__field-error" role="alert">
          {error}
        </p>
      ) : null}
    </label>
  );
}

function SetupTextArea({
  label,
  value,
  onChange,
  maxLength,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
  hint?: string;
}) {
  return (
    <label className="reception-setup__field">
      <span className="reception-setup__section-label">{label}</span>
      {hint ? <p className="reception-setup__script-preview">{hint}</p> : null}
      <textarea
        className="reception-setup__textarea"
        aria-label={label}
        value={value}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

export function FacturationSetupFlow({ onClose, onSaved }: FacturationSetupFlowProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const fileRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState(0);
  const [navDir, setNavDir] = useState(1);
  const [finishing, setFinishing] = useState(false);
  const { bannerError, startSave, waitForSave, setBannerError } = useSetupBackgroundSave(SAVE_ERROR);
  const [entrepriseNomError, setEntrepriseNomError] = useState<string | null>(null);
  const [formeError, setFormeError] = useState<string | null>(null);
  const [adresseError, setAdresseError] = useState<string | null>(null);
  const [cpVilleError, setCpVilleError] = useState<string | null>(null);
  const [assuranceNomError, setAssuranceNomError] = useState<string | null>(null);
  const [assuranceNumeroError, setAssuranceNumeroError] = useState<string | null>(null);
  const [assuranceZoneError, setAssuranceZoneError] = useState<string | null>(null);
  const [assuranceAdresseError, setAssuranceAdresseError] = useState<string | null>(null);
  const [mediateurError, setMediateurError] = useState<string | null>(null);
  const [relanceDelaisError, setRelanceDelaisError] = useState<string | null>(null);

  const [entrepriseNom, setEntrepriseNom] = useState("");
  const [forme, setForme] = useState<string | null>(null);
  const [capital, setCapital] = useState("");
  const [adresse, setAdresse] = useState("");
  const [cpVille, setCpVille] = useState("");
  const [telephone, setTelephone] = useState("");
  const [email, setEmail] = useState("");

  const [siret, setSiret] = useState("");
  const [siretError, setSiretError] = useState<string | null>(null);
  const [ape, setApe] = useState("");
  const [rcsRm, setRcsRm] = useState("");

  const [tvaFranchise, setTvaFranchise] = useState(false);
  const [tvaIntra, setTvaIntra] = useState("");
  const [tvaError, setTvaError] = useState<string | null>(null);
  const [tvaSurDebits, setTvaSurDebits] = useState(false);

  const [assuranceNom, setAssuranceNom] = useState("");
  const [assuranceNumero, setAssuranceNumero] = useState("");
  const [assuranceZone, setAssuranceZone] = useState("");
  const [assuranceAdresse, setAssuranceAdresse] = useState("");

  const [devisCouleur, setDevisCouleur] = useState("#007aff");
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);

  const [iban, setIban] = useState("");
  const [ibanError, setIbanError] = useState<string | null>(null);
  const [bic, setBic] = useState("");
  const [delaiPaiement, setDelaiPaiement] = useState<number>(30);
  const [acomptePct, setAcomptePct] = useState<number>(30);

  const [validiteJours, setValiditeJours] = useState(30);
  const [devisConditions, setDevisConditions] = useState("");
  const [mediateur, setMediateur] = useState("");

  const [relancesAuto, setRelancesAuto] = useState(true);
  const [relanceDelais, setRelanceDelais] = useState<number[]>([7, 15, 30]);

  const current = STEPS[step] ?? STEPS[0]!;
  const last = STEPS.length - 1;
  const isEi = forme === "EI";

  useEffect(() => {
    let active = true;
    void (async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const id = session?.user?.id ?? null;
      if (!active || !id) return;

      const { data } = await supabase
        .from("artisans")
        .select(
          "nom_entreprise, entreprise_nom, entreprise_forme, entreprise_ei, entreprise_capital, entreprise_adresse, entreprise_cp_ville, entreprise_telephone, entreprise_email, entreprise_siret, entreprise_ape, entreprise_rcs_rm, entreprise_tva, tva_non_applicable, tva_sur_debits, assurance_nom, assurance_numero, assurance_zone, assurance_adresse, devis_couleur, logo_path, iban, bic, delai_paiement_jours, acompte_pct, devis_validite_jours, devis_conditions, entreprise_mediateur, relances_auto, relance_delais",
        )
        .eq("id", id)
        .maybeSingle();

      if (!active || !data) return;
      const row = data as Record<string, unknown>;
      const text = (key: string) => (row[key] == null ? "" : String(row[key]).trim());

      setEntrepriseNom(text("entreprise_nom") || text("nom_entreprise"));
      const savedForme = text("entreprise_forme");
      if (FORME_OPTIONS.includes(savedForme as (typeof FORME_OPTIONS)[number])) {
        setForme(savedForme);
      } else if (row.entreprise_ei === true) setForme("EI");
      setCapital(text("entreprise_capital"));
      setAdresse(text("entreprise_adresse"));
      setCpVille(text("entreprise_cp_ville"));
      setTelephone(text("entreprise_telephone"));
      setEmail(text("entreprise_email"));
      setSiret(parseSiretInput(text("entreprise_siret")));
      setApe(text("entreprise_ape"));
      setRcsRm(text("entreprise_rcs_rm"));

      const franchise = row.tva_non_applicable === true;
      setTvaFranchise(franchise);
      if (!franchise) setTvaIntra(text("entreprise_tva"));
      setTvaSurDebits(row.tva_sur_debits === true);

      setAssuranceNom(text("assurance_nom"));
      setAssuranceNumero(text("assurance_numero"));
      setAssuranceZone(text("assurance_zone"));
      setAssuranceAdresse(text("assurance_adresse"));

      const couleur = text("devis_couleur");
      if (/^#[0-9a-f]{6}$/i.test(couleur)) setDevisCouleur(couleur);

      setIban(text("iban").replace(/\s/g, "").toUpperCase());
      setBic(text("bic").toUpperCase());
      const delai = Number(row.delai_paiement_jours);
      if (delai === 30 || delai === 45 || delai === 60) setDelaiPaiement(delai);
      const acompte = Number(row.acompte_pct);
      if (ACOMPTE_OPTIONS.includes(acompte as (typeof ACOMPTE_OPTIONS)[number])) {
        setAcomptePct(acompte);
      }
      const validite = Number(row.devis_validite_jours);
      if (VALIDITE_OPTIONS.includes(validite as (typeof VALIDITE_OPTIONS)[number])) {
        setValiditeJours(validite);
      }
      setDevisConditions(text("devis_conditions"));
      setMediateur(text("entreprise_mediateur"));

      setRelancesAuto(row.relances_auto !== false);
      const delaisRaw = row.relance_delais;
      if (delaisRaw && typeof delaisRaw === "object" && !Array.isArray(delaisRaw)) {
        const devis = (delaisRaw as { devis?: unknown }).devis;
        if (Array.isArray(devis)) {
          const parsed = devis.map(Number).filter((n) => RELANCE_DELAIS.includes(n as 7 | 15 | 30));
          if (parsed.length) setRelanceDelais(parsed);
        }
      }

      const logoPath = text("logo_path");
      if (logoPath) {
        try {
          const { data: signed } = await supabase.storage
            .from("logos")
            .createSignedUrl(logoPath, 3600);
          if (signed?.signedUrl) setLogoPreview(signed.signedUrl);
        } catch {
          /* logo facultatif */
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const cta = useMemo(() => {
    if (current.id === "done") return "Terminé";
    if (current.id === "branding") return "Continuer";
    return "Continuer";
  }, [current.id]);

  const buildPayload = () => ({
    entrepriseNom,
    forme: forme ?? "",
    entrepriseEi: isEi,
    capital: isEi ? "" : capital,
    adresse,
    cpVille,
    telephone,
    email,
    siret: parseSiretInput(siret),
    ape,
    rcsRm,
    tvaNonApplicable: tvaFranchise,
    tvaIntra,
    tvaSurDebits,
    assuranceNom,
    assuranceNumero,
    assuranceZone,
    assuranceAdresse,
    devisCouleur,
    logoDataUrl,
    iban,
    bic,
    delaiPaiementJours: delaiPaiement,
    acomptePct,
    devisValiditeJours: validiteJours,
    devisConditions,
    mediateur,
    relancesAuto,
    relanceDelaisDevis: relanceDelais,
  });

  const validateCurrentStep = (): boolean => {
    setEntrepriseNomError(null);
    setFormeError(null);
    setAdresseError(null);
    setCpVilleError(null);
    setAssuranceNomError(null);
    setAssuranceNumeroError(null);
    setAssuranceZoneError(null);
    setAssuranceAdresseError(null);
    setMediateurError(null);
    setRelanceDelaisError(null);
    if (current.id === "entreprise") {
      let ok = true;
      if (!entrepriseNom.trim()) {
        setEntrepriseNomError("Renseigne la raison sociale.");
        ok = false;
      }
      if (!forme) {
        setFormeError("Choisis une forme juridique.");
        ok = false;
      }
      if (!adresse.trim()) {
        setAdresseError("Renseigne l'adresse.");
        ok = false;
      }
      if (!cpVille.trim()) {
        setCpVilleError("Renseigne le code postal et la ville.");
        ok = false;
      }
      return ok;
    }
    if (current.id === "identifiants") {
      const digits = parseSiretInput(siret);
      if (!isValidSiret(digits)) {
        setSiretError("SIRET invalide (14 chiffres, contrôle de Luhn).");
        return false;
      }
      setSiretError(null);
      return true;
    }
    if (current.id === "tva") {
      if (tvaFranchise) return true;
      const err = validateTvaIntra(tvaIntra);
      if (err || !tvaIntra.trim()) {
        setTvaError(err || "Indique ton numéro de TVA ou choisis la franchise en base.");
        return false;
      }
      setTvaError(null);
      return true;
    }
    if (current.id === "assurance") {
      let ok = true;
      if (!assuranceNom.trim()) {
        setAssuranceNomError("Renseigne l'assureur.");
        ok = false;
      }
      if (!assuranceNumero.trim()) {
        setAssuranceNumeroError("Renseigne le n° de contrat.");
        ok = false;
      }
      if (!assuranceZone.trim()) {
        setAssuranceZoneError("Renseigne la zone couverte.");
        ok = false;
      }
      if (!assuranceAdresse.trim()) {
        setAssuranceAdresseError("Renseigne l'adresse de l'assureur.");
        ok = false;
      }
      return ok;
    }
    if (current.id === "paiement") {
      if (iban.trim()) {
        const err = validateIban(iban);
        if (err) {
          setIbanError(err);
          return false;
        }
      }
      setIbanError(null);
      return true;
    }
    if (current.id === "devis") {
      if (!mediateur.trim()) {
        setMediateurError("Le médiateur de la consommation est obligatoire pour les devis.");
        return false;
      }
      return true;
    }
    if (current.id === "relances") {
      if (relancesAuto && relanceDelais.length === 0) {
        setRelanceDelaisError("Choisis au moins un délai de relance.");
        return false;
      }
      return true;
    }
    return true;
  };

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

  const persist = async (): Promise<boolean> => {
    const res = await saveFacturationSetup(buildPayload());
    if (!res.ok) return false;
    setupHapticLight();
    return true;
  };

  const onPrimary = () => {
    if (finishing) return;
    if (!validateCurrentStep()) {
      requestAnimationFrame(() => scrollToFirstSetupFieldError());
      return;
    }
    if (current.id === "relances") {
      advance();
      startSave(() => persist());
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

  const skipBranding = () => {
    setLogoDataUrl(null);
    advance();
  };

  const onLogoPick = (file: File | undefined) => {
    if (!file || !file.type.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = () => {
      const url = typeof reader.result === "string" ? reader.result : null;
      if (url) {
        setLogoPreview(url);
        setLogoDataUrl(url);
      }
    };
    reader.readAsDataURL(file);
  };

  const toggleRelanceDelai = (days: number) => {
    setRelanceDelais((prev) =>
      prev.includes(days) ? prev.filter((value) => value !== days) : [...prev, days].sort((a, b) => a - b),
    );
  };

  const iconFor = (id: StepId): ReactNode => {
    const common = { className: "reception-setup__icon", strokeWidth: 1.6, "aria-hidden": true as const };
    switch (id) {
      case "entreprise":
        return <Building2 {...common} />;
      case "identifiants":
        return <ScrollText {...common} />;
      case "tva":
        return <Percent {...common} />;
      case "assurance":
        return <Shield {...common} />;
      case "branding":
        return <ImageIcon {...common} />;
      case "paiement":
        return <CreditCard {...common} />;
      case "devis":
        return <FileText {...common} />;
      case "relances":
        return <Bell {...common} />;
      case "apercu":
        return <Eye {...common} />;
      default:
        return null;
    }
  };

  const accent = /^#[0-9a-f]{6}$/i.test(devisCouleur) ? devisCouleur : "#007aff";

  const footer = (
    <>
      {current.id === "branding" ? (
        <SetupPressable
          type="button"
          reduceMotion={reduceMotion}
          className="reception-setup__skip"
          onClick={skipBranding}
        >
          Passer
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
  );

  return (
    <SetupFlowShell
      reduceMotion={reduceMotion}
      steps={[...STEPS]}
      step={step}
      navDir={navDir}
      onBack={goBack}
      titleId="facturation-setup-title"
      saveBanner={
        bannerError
          ? { message: bannerError, onRetry: () => startSave(() => persist()) }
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
      footer={footer}
    >
      {current.id === "entreprise" ? (
        <div className="reception-setup__list">
          <SetupTextField
            label="Raison sociale"
            value={entrepriseNom}
            onChange={(value) => {
              setEntrepriseNom(value);
              setEntrepriseNomError(null);
            }}
            error={entrepriseNomError}
          />
          <p className="reception-setup__section-label">Forme juridique</p>
          <div className="reception-setup__radios" role="radiogroup" aria-label="Forme juridique">
            {FORME_OPTIONS.map((option) => (
              <SetupPressable
                key={option}
                type="button"
                reduceMotion={reduceMotion}
                role="radio"
                aria-checked={forme === option}
                className={`reception-setup__radio${forme === option ? " reception-setup__radio--on" : ""}`}
                onClick={() => {
                  setForme(option);
                  setFormeError(null);
                }}
              >
                <span className="reception-setup__radio-mark" aria-hidden />
                {option}
              </SetupPressable>
            ))}
          </div>
          {formeError ? (
            <p className="reception-setup__field-error" role="alert">
              {formeError}
            </p>
          ) : null}
          <SetupCollapse show={Boolean(forme && !isEi)} reduceMotion={reduceMotion}>
            <SetupTextField
              label="Capital social"
              value={capital}
              onChange={setCapital}
              placeholder="Ex. 1 000 €"
            />
          </SetupCollapse>
          <SetupTextField
            label="Adresse"
            value={adresse}
            onChange={(value) => {
              setAdresse(value);
              setAdresseError(null);
            }}
            error={adresseError}
          />
          <SetupTextField
            label="Code postal et ville"
            value={cpVille}
            onChange={(value) => {
              setCpVille(value);
              setCpVilleError(null);
            }}
            error={cpVilleError}
          />
          <SetupTextField
            label="Téléphone"
            value={telephone}
            onChange={setTelephone}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
          />
          <SetupTextField
            label="E-mail"
            value={email}
            onChange={setEmail}
            type="email"
            inputMode="email"
            autoComplete="email"
          />
        </div>
      ) : null}

      {current.id === "identifiants" ? (
        <div className="reception-setup__list">
          <SetupTextField
            label="SIRET"
            value={formatSiretDisplay(siret)}
            onChange={(value) => {
              setSiret(parseSiretInput(value));
              setSiretError(null);
            }}
            inputMode="numeric"
            error={siretError}
          />
          <SetupTextField label="Code APE" value={ape} onChange={setApe} placeholder="Ex. 4322A" />
          <SetupTextField label="RCS ou RM" value={rcsRm} onChange={setRcsRm} placeholder="Ex. RCS Annecy" />
        </div>
      ) : null}

      {current.id === "tva" ? (
        <div className="reception-setup__list">
          <div className="reception-setup__radios" role="radiogroup" aria-label="Régime TVA">
            <SetupPressable
              type="button"
              reduceMotion={reduceMotion}
              role="radio"
              aria-checked={tvaFranchise}
              className={`reception-setup__radio${tvaFranchise ? " reception-setup__radio--on" : ""}`}
              onClick={() => {
                setTvaFranchise(true);
                setTvaError(null);
              }}
            >
              <span className="reception-setup__radio-mark" aria-hidden />
              Franchise en base (art. 293 B du CGI)
            </SetupPressable>
            <SetupPressable
              type="button"
              reduceMotion={reduceMotion}
              role="radio"
              aria-checked={!tvaFranchise}
              className={`reception-setup__radio${!tvaFranchise ? " reception-setup__radio--on" : ""}`}
              onClick={() => setTvaFranchise(false)}
            >
              <span className="reception-setup__radio-mark" aria-hidden />
              Numéro de TVA intracommunautaire
            </SetupPressable>
          </div>
          <SetupCollapse show={!tvaFranchise} reduceMotion={reduceMotion}>
            <SetupTextField
              label="N° TVA"
              value={tvaIntra}
              onChange={(value) => {
                setTvaIntra(value.toUpperCase());
                setTvaError(null);
              }}
              placeholder="FR12345678901"
              error={tvaError}
            />
          </SetupCollapse>
          <div className="reception-setup__radios" role="radiogroup" aria-label="TVA sur les débits">
            {(
              [
                { on: true, label: "TVA sur les débits" },
                { on: false, label: "TVA sur les encaissements" },
              ] as const
            ).map((option) => (
              <SetupPressable
                key={String(option.on)}
                type="button"
                reduceMotion={reduceMotion}
                role="radio"
                aria-checked={tvaSurDebits === option.on}
                className={`reception-setup__radio${tvaSurDebits === option.on ? " reception-setup__radio--on" : ""}`}
                onClick={() => setTvaSurDebits(option.on)}
              >
                <span className="reception-setup__radio-mark" aria-hidden />
                {option.label}
              </SetupPressable>
            ))}
          </div>
        </div>
      ) : null}

      {current.id === "assurance" ? (
        <div className="reception-setup__list">
          <SetupTextField
            label="Assureur"
            value={assuranceNom}
            onChange={(value) => {
              setAssuranceNom(value);
              setAssuranceNomError(null);
            }}
            error={assuranceNomError}
          />
          <SetupTextField
            label="N° de contrat"
            value={assuranceNumero}
            onChange={(value) => {
              setAssuranceNumero(value);
              setAssuranceNumeroError(null);
            }}
            error={assuranceNumeroError}
          />
          <SetupTextField
            label="Zone couverte"
            value={assuranceZone}
            onChange={(value) => {
              setAssuranceZone(value);
              setAssuranceZoneError(null);
            }}
            error={assuranceZoneError}
          />
          <SetupTextField
            label="Adresse de l'assureur"
            value={assuranceAdresse}
            onChange={(value) => {
              setAssuranceAdresse(value);
              setAssuranceAdresseError(null);
            }}
            error={assuranceAdresseError}
          />
        </div>
      ) : null}

      {current.id === "branding" ? (
        <div className="reception-setup__list">
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="reception-setup__file"
            onChange={(event) => onLogoPick(event.target.files?.[0])}
          />
          <SetupPressable
            type="button"
            reduceMotion={reduceMotion}
            className="reception-setup__ai"
            onClick={() => fileRef.current?.click()}
          >
            {logoPreview ? "Changer le logo" : "Téléverser un logo"}
          </SetupPressable>
          {logoPreview ? (
            <img
              className="reception-setup__logo-preview"
              src={logoPreview}
              alt="Aperçu du logo"
            />
          ) : null}
          <label className="reception-setup__field">
            <span className="reception-setup__section-label">Couleur d'accent</span>
            <div className="reception-setup__chip">
              <input
                type="color"
                aria-label="Couleur d'accent"
                value={devisCouleur}
                onChange={(event) => setDevisCouleur(event.target.value)}
              />
              <span>{devisCouleur}</span>
            </div>
          </label>
        </div>
      ) : null}

      {current.id === "paiement" ? (
        <div className="reception-setup__list">
          <SetupTextField
            label="IBAN"
            value={iban}
            onChange={(value) => {
              setIban(value.toUpperCase());
              setIbanError(null);
            }}
            inputMode="text"
            error={ibanError}
          />
          <SetupTextField label="BIC" value={bic} onChange={(value) => setBic(value.toUpperCase())} />
          <p className="reception-setup__section-label">Délai de paiement</p>
          <div className="reception-setup__radios" role="radiogroup" aria-label="Délai de paiement">
            {DELAI_OPTIONS.map((option) => (
              <SetupPressable
                key={option}
                type="button"
                reduceMotion={reduceMotion}
                role="radio"
                aria-checked={delaiPaiement === option}
                className={`reception-setup__radio${delaiPaiement === option ? " reception-setup__radio--on" : ""}`}
                onClick={() => setDelaiPaiement(option)}
              >
                <span className="reception-setup__radio-mark" aria-hidden />
                {option} jours
              </SetupPressable>
            ))}
          </div>
          <p className="reception-setup__section-label">Acompte à la commande</p>
          <div className="reception-setup__radios" role="radiogroup" aria-label="Acompte">
            {ACOMPTE_OPTIONS.map((option) => (
              <SetupPressable
                key={option}
                type="button"
                reduceMotion={reduceMotion}
                role="radio"
                aria-checked={acomptePct === option}
                className={`reception-setup__radio${acomptePct === option ? " reception-setup__radio--on" : ""}`}
                onClick={() => setAcomptePct(option)}
              >
                <span className="reception-setup__radio-mark" aria-hidden />
                {option === 0 ? "Aucun acompte" : `${option} %`}
              </SetupPressable>
            ))}
          </div>
        </div>
      ) : null}

      {current.id === "devis" ? (
        <div className="reception-setup__list">
          <p className="reception-setup__section-label">Validité du devis</p>
          <div className="reception-setup__radios" role="radiogroup" aria-label="Validité">
            {VALIDITE_OPTIONS.map((option) => (
              <SetupPressable
                key={option}
                type="button"
                reduceMotion={reduceMotion}
                role="radio"
                aria-checked={validiteJours === option}
                className={`reception-setup__radio${validiteJours === option ? " reception-setup__radio--on" : ""}`}
                onClick={() => setValiditeJours(option)}
              >
                <span className="reception-setup__radio-mark" aria-hidden />
                {option} jours
              </SetupPressable>
            ))}
          </div>
          <SetupTextArea
            label="Conditions particulières"
            value={devisConditions}
            onChange={setDevisConditions}
            maxLength={800}
          />
          <SetupTextField
            label="Médiateur de la consommation"
            value={mediateur}
            onChange={(value) => {
              setMediateur(value);
              setMediateurError(null);
            }}
            placeholder="Nom et coordonnées du médiateur"
            error={mediateurError}
          />
          <p className="reception-setup__script-preview">
            Obligatoire pour les clients particuliers : indique comment les contacter en cas de litige.
          </p>
        </div>
      ) : null}

      {current.id === "relances" ? (
        <div className="reception-setup__list">
          <div className="reception-setup__radios" role="radiogroup" aria-label="Relances automatiques">
            {(
              [
                { on: true, label: "Relances automatiques activées" },
                { on: false, label: "Je relance moi-même" },
              ] as const
            ).map((option) => (
              <SetupPressable
                key={String(option.on)}
                type="button"
                reduceMotion={reduceMotion}
                role="radio"
                aria-checked={relancesAuto === option.on}
                className={`reception-setup__radio${relancesAuto === option.on ? " reception-setup__radio--on" : ""}`}
                onClick={() => setRelancesAuto(option.on)}
              >
                <span className="reception-setup__radio-mark" aria-hidden />
                {option.label}
              </SetupPressable>
            ))}
          </div>
          <SetupCollapse show={relancesAuto} reduceMotion={reduceMotion}>
            <p className="reception-setup__section-label">Délais de relance devis</p>
            <div className="reception-setup__radios" role="group" aria-label="Délais de relance">
              {RELANCE_DELAIS.map((days) => {
                const on = relanceDelais.includes(days);
                return (
                  <SetupPressable
                    key={days}
                    type="button"
                    reduceMotion={reduceMotion}
                    aria-pressed={on}
                    className={`reception-setup__radio${on ? " reception-setup__radio--on" : ""}`}
                    onClick={() => {
                      toggleRelanceDelai(days);
                      setRelanceDelaisError(null);
                    }}
                  >
                    <span className="reception-setup__radio-mark" aria-hidden />
                    J+{days}
                  </SetupPressable>
                );
              })}
            </div>
            {relanceDelaisError ? (
              <p className="reception-setup__field-error" role="alert">
                {relanceDelaisError}
              </p>
            ) : null}
          </SetupCollapse>
        </div>
      ) : null}

      {current.id === "apercu" ? (
        <div
          className="reception-setup__doc-preview"
          style={{ ["--setup-accent" as string]: accent }}
        >
          <div
            className="reception-setup__doc-preview-head"
            style={{ borderColor: accent }}
          >
            {logoPreview ? (
              <img className="reception-setup__doc-preview-logo" src={logoPreview} alt="" />
            ) : null}
            <p className="reception-setup__doc-preview-title">
              {entrepriseNom || "Votre entreprise"}
              {forme ? ` — ${forme}` : ""}
            </p>
            <p>{adresse}</p>
            <p>{cpVille}</p>
            <p>
              {[telephone, email].filter(Boolean).join(" · ")}
            </p>
            <p>SIRET {formatSiretDisplay(siret)}</p>
            {tvaFranchise ? (
              <p>TVA non applicable, art. 293 B du CGI</p>
            ) : tvaIntra ? (
              <p>TVA {tvaIntra}</p>
            ) : null}
          </div>
          <p className="reception-setup__doc-preview-body">
            Devis · validité {validiteJours} jours
          </p>
          <div className="reception-setup__doc-preview-foot">
            <p>
              Assurance décennale — {assuranceNom} n° {assuranceNumero} ({assuranceZone})
            </p>
            {iban ? <p>IBAN {iban}</p> : null}
            <p>
              Paiement à {delaiPaiement} jours
              {acomptePct > 0 ? ` · Acompte ${acomptePct} %` : ""}
            </p>
            {mediateur ? <p>Médiateur : {mediateur}</p> : null}
            {devisConditions ? <p>{devisConditions}</p> : null}
          </div>
        </div>
      ) : null}
    </SetupFlowShell>
  );
}