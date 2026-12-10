import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { conditionsAvecAcompte } from "../../lib/devisDoc";
import { Building2, CreditCard, FileText, Palette, ScrollText, Shield } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { formatSiretDisplay, isValidSiret, parseSiretInput } from "../../onboarding/siretUtils";
import {
  validateIban,
  validateTvaIntra,
} from "../../store/facturationSettings";
import { supabase } from "../../lib/supabase";
import { formatPhonePairs } from "../ClientFiche/phone";
import { saveFacturationSetup } from "./facturationSetupSave";
import { ListGroup, ListRow, MenuRow, PrimaryButton } from "../ui";
import {
  SetupCheckRows,
  SetupCollapse,
  SetupDoneCheck,
  SetupMultiCheckRows,
  setupHapticLight,
} from "./SetupFlowShell";
import { FacturationShell } from "./FacturationShell";
import { revealFirstFacturationError } from "./facturationScroll";
import {
  ASSUREURS_DECENNALE,
  MEDIATEURS_CONSOMMATION,
  SuggestList,
  matchSuggestions,
} from "./facturationSuggest";
import "./ReceptionSetupFlow.css";
import "./FacturationSetupFlow.css";
import { FacturationDevisPreview } from "./FacturationDevisPreview";
import { LogoCropper, type LogoCropFormat } from "./LogoCropper";
import { LogoActionSheet } from "./LogoActionSheet";
import { loadLogoImage, type LoadedLogo } from "./logoImage";

const SAVE_ERROR = "Enregistrement impossible, réessaie.";
const LOGO_ERROR = "Le logo n'a pas pu être enregistré. Le reste est enregistré.";

const FORME_OPTIONS = ["EI", "EURL", "SASU", "SARL", "SAS"] as const;
const DELAI_OPTIONS = [30, 45, 60] as const;
const ACOMPTE_OPTIONS = [0, 30, 40, 50] as const;
const VALIDITE_OPTIONS = [15, 30, 45, 60] as const;
const RELANCE_DELAIS = [7, 15, 30] as const;

const STEPS = [
  {
    id: "entreprise",
    title: "Ton entreprise",
    subtitle: "Affichée en haut de tes devis et factures.",
  },
  {
    id: "legal",
    title: "SIRET et TVA",
    subtitle: "Les mentions obligatoires de tes documents.",
  },
  {
    id: "assurance",
    title: "Assurance décennale",
    subtitle: "Obligatoire sur les devis du BTP.",
  },
  {
    id: "paiement",
    title: "Paiement",
    subtitle: "Ton IBAN, ton délai et ton acompte habituels.",
  },
  {
    id: "devis",
    title: "Tes devis",
    subtitle: "Validité, médiateur et relances automatiques.",
  },
  {
    id: "apparence",
    title: "Ton logo",
    subtitle: "Facultatif. Vérifie le rendu avant d'enregistrer.",
  },
  {
    id: "done",
    title: "C'est prêt",
    subtitle: "Ta facturation est configurée. Tu pourras tout modifier dans Réglages.",
  },
] as const;

type StepId = (typeof STEPS)[number]["id"];

/** « 74000 Annecy » → { cp: "74000", ville: "Annecy" } ; sinon tout va dans la ville. */
function splitCpVille(raw: string): { cp: string; ville: string } {
  const value = raw.trim();
  const match = /^(\d{5})\s*(.*)$/.exec(value);
  if (match) return { cp: match[1]!, ville: match[2]!.trim() };
  return { cp: "", ville: value };
}

function formatIbanDisplay(raw: string): string {
  return raw.replace(/(.{4})/g, "$1 ").trim();
}

/** Entrée = champ suivant de l'écran, ou fermeture du clavier sur le dernier. */
function focusNextField(event: KeyboardEvent<HTMLInputElement>) {
  if (event.key !== "Enter") return;
  event.preventDefault();
  const screen = event.currentTarget.closest(".facturation-setup__screen");
  if (!screen) return;
  const fields = Array.from(
    screen.querySelectorAll<HTMLInputElement>("input.facturation-setup__input"),
  );
  const index = fields.indexOf(event.currentTarget);
  const next = index >= 0 ? fields[index + 1] : undefined;
  if (next) next.focus();
  else event.currentTarget.blur();
}

type FieldRowProps = {
  name: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** Libellé fixe à gauche (formulaires Réglages iOS). */
  label?: string;
  invalid?: boolean;
  type?: string;
  inputMode?: InputHTMLAttributes<HTMLInputElement>["inputMode"];
  /** `off` par défaut : iOS ne propose « Préremplir le contact » que sur les vraies coordonnées. */
  autoComplete?: string;
  autoCapitalize?: "off" | "none" | "sentences" | "words" | "characters";
  maxLength?: number;
  enterKeyHint?: "next" | "done";
  /** Classe en plus sur l'input (ex. IBAN). */
  inputClassName?: string;
  /** Suggestions affichées sous le champ actif. */
  suggestions?: readonly string[];
  /** Liste de choix (communes) : visible même champ vide ou déjà égal à un choix. */
  suggestionsPickList?: boolean;
};

function FieldRow({
  name,
  value,
  onChange,
  placeholder,
  label,
  invalid,
  type = "text",
  inputMode,
  autoComplete = "off",
  autoCapitalize = "sentences",
  maxLength,
  enterKeyHint = "next",
  inputClassName,
  suggestions,
  suggestionsPickList = false,
}: FieldRowProps) {
  const rowRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const noSpell = autoComplete === "off" || autoComplete === "tel" || autoComplete === "email";
  const items =
    focused && suggestions
      ? matchSuggestions(value, suggestions, { pickList: suggestionsPickList })
      : [];
  return (
    <>
      <div
        ref={rowRef}
        className={`ui-textfield__row facturation-setup__row${label ? " facturation-setup__row--labeled" : ""}`}
        onClick={(event) => {
          if (event.target === event.currentTarget) inputRef.current?.focus();
        }}
      >
        {label ? (
          <label className="facturation-setup__label" onClick={() => inputRef.current?.focus()}>
            {label}
          </label>
        ) : null}
        <input
          ref={inputRef}
          className={`ui-textfield__input facturation-setup__input${inputClassName ? ` ${inputClassName}` : ""}`}
          name={name}
          type={type}
          inputMode={inputMode}
          autoComplete={autoComplete}
          autoCapitalize={autoCapitalize}
          autoCorrect="off"
          spellCheck={noSpell ? false : undefined}
          enterKeyHint={enterKeyHint}
          maxLength={maxLength}
          value={value}
          placeholder={placeholder}
          aria-label={label ?? placeholder}
          aria-invalid={invalid ? true : undefined}
          aria-autocomplete={suggestions ? "list" : undefined}
          data-1p-ignore={autoComplete === "off" ? "true" : undefined}
          data-lpignore={autoComplete === "off" ? "true" : undefined}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={focusNextField}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />
        {value.length > 0 ? (
          <button
            type="button"
            className="ui-textfield__clear"
            aria-label={`Effacer ${placeholder}`}
            onClick={() => onChange("")}
          >
            ×
          </button>
        ) : null}
      </div>
      {suggestions ? (
        <SuggestList items={items} rowRef={rowRef} inputRef={inputRef} onPick={onChange} />
      ) : null}
    </>
  );
}

function Section({ errors, children }: { errors?: (string | null)[]; children: ReactNode }) {
  const shown = (errors ?? []).filter((message): message is string => Boolean(message));
  return (
    <div className="facturation-setup__section">
      {children}
      {shown.map((message) => (
        <p key={message} className="ui-textfield__error" role="alert">
          {message}
        </p>
      ))}
    </div>
  );
}

type FacturationSetupFlowProps = {
  onClose: () => void;
  onSaved: () => void;
};

export function FacturationSetupFlow({ onClose, onSaved }: FacturationSetupFlowProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const fileRef = useRef<HTMLInputElement>(null);
  const savedLogoRef = useRef<string | null>(null);
  /** Image d'origine (avant recadrage) gardée pendant la session pour « Recadrer ». */
  const logoOriginalRef = useRef<LoadedLogo | null>(null);
  const logoFormatRef = useRef<LogoCropFormat | null>(null);
  const [step, setStep] = useState(0);
  const [navDir, setNavDir] = useState(1);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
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
  const [codePostal, setCodePostal] = useState("");
  const [ville, setVille] = useState("");
  const [communes, setCommunes] = useState<string[]>([]);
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
  const [cropLogo, setCropLogo] = useState<LoadedLogo | null>(null);
  const [logoRemoved, setLogoRemoved] = useState(false);
  const [logoActionsOpen, setLogoActionsOpen] = useState(false);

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
  const cpVille = [codePostal.trim(), ville.trim()].filter(Boolean).join(" ");

  /** Code postal à 5 chiffres : communes via l'API publique (3 s max, échec silencieux). */
  useEffect(() => {
    const cp = codePostal.trim();
    if (!/^\d{5}$/.test(cp)) {
      setCommunes([]);
      return;
    }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 3000);
    void (async () => {
      try {
        const res = await fetch(
          `https://geo.api.gouv.fr/communes?codePostal=${cp}&fields=nom`,
          { signal: controller.signal },
        );
        if (!res.ok) return;
        const data: unknown = await res.json();
        if (!Array.isArray(data)) return;
        const names = data
          .map((item) => (item && typeof (item as { nom?: unknown }).nom === "string" ? (item as { nom: string }).nom : ""))
          .filter(Boolean);
        if (controller.signal.aborted || names.length === 0) return;
        setCommunes(names);
        setVille((prev) => (prev.trim() ? prev : names[0]!));
        setCpVilleError(null);
      } catch {
        /* silencieux : la ville se saisit à la main */
      } finally {
        window.clearTimeout(timeout);
      }
    })();
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [codePostal]);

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
      const split = splitCpVille(text("entreprise_cp_ville"));
      setCodePostal(split.cp);
      setVille(split.ville);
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
      // integer[] en base ; ancien format objet { devis: [...] } accepté aussi.
      const devisList = Array.isArray(delaisRaw)
        ? delaisRaw
        : delaisRaw && typeof delaisRaw === "object"
          ? (delaisRaw as { devis?: unknown }).devis
          : undefined;
      if (Array.isArray(devisList)) {
        const parsed = devisList.map(Number).filter((n) => RELANCE_DELAIS.includes(n as 7 | 15 | 30));
        if (parsed.length) setRelanceDelais(parsed);
      }

      const logoPath = text("logo_path");
      if (logoPath) {
        try {
          const { data: signed } = await supabase.storage
            .from("logos")
            .createSignedUrl(logoPath, 3600);
          if (active && signed?.signedUrl) {
            savedLogoRef.current = signed.signedUrl;
            setLogoPreview((prev) => prev ?? signed.signedUrl);
          }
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
    if (current.id === "apparence") return "Enregistrer";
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
    logoRemoved,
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

  const clearErrors = () => {
    setEntrepriseNomError(null);
    setFormeError(null);
    setAdresseError(null);
    setCpVilleError(null);
    setSiretError(null);
    setTvaError(null);
    setAssuranceNomError(null);
    setAssuranceNumeroError(null);
    setAssuranceZoneError(null);
    setAssuranceAdresseError(null);
    setIbanError(null);
    setMediateurError(null);
    setRelanceDelaisError(null);
  };

  const validateCurrentStep = (): boolean => {
    clearErrors();
    if (current.id === "entreprise") {
      let ok = true;
      if (!entrepriseNom.trim()) {
        setEntrepriseNomError("Indique le nom de ton entreprise.");
        ok = false;
      }
      if (!forme) {
        setFormeError("Choisis ta forme juridique.");
        ok = false;
      }
      if (!adresse.trim()) {
        setAdresseError("Indique ton adresse.");
        ok = false;
      }
      if (!/^\d{5}$/.test(codePostal.trim()) || !ville.trim()) {
        setCpVilleError("Indique le code postal (5 chiffres) et la ville.");
        ok = false;
      }
      return ok;
    }
    if (current.id === "legal") {
      let ok = true;
      const digits = parseSiretInput(siret);
      if (!isValidSiret(digits)) {
        setSiretError("SIRET invalide : 14 chiffres, vérifie ton numéro.");
        ok = false;
      }
      if (!tvaFranchise) {
        const err = validateTvaIntra(tvaIntra);
        if (err || !tvaIntra.trim()) {
          setTvaError(err || "Indique ton numéro de TVA ou choisis la franchise.");
          ok = false;
        }
      }
      return ok;
    }
    if (current.id === "assurance") {
      let ok = true;
      if (!assuranceNom.trim()) {
        setAssuranceNomError("Indique ton assureur.");
        ok = false;
      }
      if (!assuranceNumero.trim()) {
        setAssuranceNumeroError("Indique le numéro de contrat.");
        ok = false;
      }
      if (!assuranceZone.trim()) {
        setAssuranceZoneError("Indique la zone couverte.");
        ok = false;
      }
      if (!assuranceAdresse.trim()) {
        setAssuranceAdresseError("Indique l'adresse de l'assureur.");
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
      return true;
    }
    if (current.id === "devis") {
      let ok = true;
      if (!mediateur.trim()) {
        setMediateurError("Le médiateur est obligatoire sur tes devis.");
        ok = false;
      }
      if (relancesAuto && relanceDelais.length === 0) {
        setRelanceDelaisError("Choisis au moins un délai.");
        ok = false;
      }
      return ok;
    }
    return true;
  };

  const goBack = () => {
    setBannerError(null);
    clearErrors();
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

  /** Enregistre puis passe à « C'est prêt » seulement si l'enregistrement a réussi. */
  const saveAndFinish = async () => {
    if (saving) return;
    setSaving(true);
    setBannerError(null);
    let res: Awaited<ReturnType<typeof saveFacturationSetup>>;
    try {
      res = await saveFacturationSetup(buildPayload());
    } catch (err) {
      console.error("[facturation-setup] enregistrement impossible :", err);
      res = { ok: false, error: SAVE_ERROR };
    }
    setSaving(false);
    if (!res.ok) {
      setBannerError(SAVE_ERROR);
      return;
    }
    if (res.logoFailed) {
      setBannerError(LOGO_ERROR);
    }
    setupHapticLight();
    advance();
  };

  const onPrimary = () => {
    if (typeof document !== "undefined") {
      (document.activeElement as HTMLElement | null)?.blur?.();
    }
    if (!validateCurrentStep()) {
      requestAnimationFrame(() => revealFirstFacturationError());
      return;
    }
    if (current.id === "apparence") {
      void saveAndFinish();
      return;
    }
    if (current.id === "done") {
      onSaved();
      return;
    }
    advance();
  };

  const openCropper = async (input: Blob | string) => {
    try {
      const loaded = await loadLogoImage(input);
      logoOriginalRef.current = loaded;
      logoFormatRef.current = null;
      setCropLogo(loaded);
    } catch (err) {
      console.error("[facturation-setup] lecture du logo impossible :", err);
    }
  };

  const onLogoPick = (file: File | undefined) => {
    if (fileRef.current) fileRef.current.value = "";
    if (!file || !file.type.startsWith("image/")) return;
    void openCropper(file);
  };

  /** Logo déjà présent : repart de l'image d'origine de la session, sinon du logo affiché. */
  const recropLogo = () => {
    if (logoOriginalRef.current) {
      setCropLogo(logoOriginalRef.current);
      return;
    }
    if (logoPreview) void openCropper(logoPreview);
  };

  const onLogoRowPress = () => {
    if (logoPreview) setLogoActionsOpen(true);
    else fileRef.current?.click();
  };

  const onCropValidate = (dataUrl: string, format: LogoCropFormat) => {
    logoFormatRef.current = format;
    setLogoRemoved(false);
    setLogoDataUrl(dataUrl);
    setLogoPreview(dataUrl);
    setCropLogo(null);
  };

  const deleteLogo = () => {
    setLogoDataUrl(null);
    setLogoPreview(null);
    logoOriginalRef.current = null;
    logoFormatRef.current = null;
    setLogoRemoved(true);
    if (fileRef.current) fileRef.current.value = "";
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
      case "legal":
        return <ScrollText {...common} />;
      case "assurance":
        return <Shield {...common} />;
      case "paiement":
        return <CreditCard {...common} />;
      case "devis":
        return <FileText {...common} />;
      case "apparence":
        return <Palette {...common} />;
      default:
        return null;
    }
  };

  const accent = /^#[0-9a-f]{6}$/i.test(devisCouleur) ? devisCouleur : "#007aff";

  return (
    <>
    <FacturationShell
      reduceMotion={reduceMotion}
      steps={[...STEPS]}
      step={step}
      navDir={navDir}
      onBack={goBack}
      titleId="facturation-setup-title"
      saveBanner={
        bannerError
          ? {
              message: bannerError,
              onRetry: () => {
                if (bannerError === LOGO_ERROR) setBannerError(null);
                else void saveAndFinish();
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
      footer={
        <PrimaryButton onClick={onPrimary} loading={saving}>
          {cta}
        </PrimaryButton>
      }
    >
      {current.id === "entreprise" ? (
        <div className="reception-setup__list facturation-setup__list">
          <Section errors={[entrepriseNomError, formeError]}>
            <ListGroup>
              <FieldRow
                name="fx_company_label"
                value={entrepriseNom}
                onChange={(value) => {
                  setEntrepriseNom(value);
                  setEntrepriseNomError(null);
                }}
                label="Nom"
                placeholder="Nom de ton entreprise"
                autoComplete="organization"
                autoCapitalize="words"
                invalid={Boolean(entrepriseNomError)}
              />
              <MenuRow
                label="Forme juridique"
                value={forme}
                placeholder="Choisir"
                ariaLabel="Forme juridique"
                options={FORME_OPTIONS.map((option) => ({ value: option, label: option }))}
                error={formeError}
                onChange={(value) => {
                  setForme(value);
                  setFormeError(null);
                }}
              />
              <SetupCollapse show={Boolean(forme && !isEi)} reduceMotion={reduceMotion}>
                <FieldRow
                  name="fx_share_capital"
                  value={capital}
                  onChange={setCapital}
                  placeholder="Capital social (ex. 1 000 €)"
                  inputMode="text"
                  autoCapitalize="none"
                />
              </SetupCollapse>
            </ListGroup>
          </Section>
          <Section errors={[adresseError, cpVilleError]}>
            <ListGroup title="Adresse">
              <FieldRow
                name="fx_company_street"
                value={adresse}
                onChange={(value) => {
                  setAdresse(value);
                  setAdresseError(null);
                }}
                label="Adresse"
                placeholder="Numéro et rue"
                autoComplete="address-line1"
                invalid={Boolean(adresseError)}
              />
              <FieldRow
                name="fx_company_zip"
                value={codePostal}
                onChange={(value) => {
                  setCodePostal(value.replace(/\D/g, "").slice(0, 5));
                  setCpVilleError(null);
                }}
                label="Code postal"
                placeholder="74000"
                inputMode="numeric"
                autoComplete="postal-code"
                maxLength={5}
                invalid={Boolean(cpVilleError) && !/^\d{5}$/.test(codePostal)}
              />
              <FieldRow
                name="fx_company_locality"
                value={ville}
                onChange={(value) => {
                  setVille(value);
                  setCpVilleError(null);
                }}
                label="Ville"
                placeholder="Annecy"
                autoComplete="off"
                autoCapitalize="words"
                suggestions={communes}
                suggestionsPickList
                invalid={Boolean(cpVilleError) && !ville.trim()}
              />
            </ListGroup>
          </Section>
          <Section>
            <ListGroup title="Contact" footer="Facultatif. Affiché sur tes documents.">
              <FieldRow
                name="fx_company_phone"
                type="tel"
                value={telephone}
                onChange={(value) =>
                  setTelephone(formatPhonePairs(value.replace(/\s/g, "")) || value)
                }
                label="Téléphone"
                placeholder="06 12 34 56 78"
                inputMode="tel"
                autoComplete="tel"
                autoCapitalize="none"
              />
              <FieldRow
                name="fx_company_mail"
                type="email"
                value={email}
                onChange={(value) => setEmail(value.trim())}
                label="E-mail"
                placeholder="contact@entreprise.fr"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                enterKeyHint="done"
              />
            </ListGroup>
          </Section>
        </div>
      ) : null}

      {current.id === "legal" ? (
        <div className="reception-setup__list facturation-setup__list">
          <Section errors={[siretError]}>
            <ListGroup
              title="Immatriculation"
              footer="SIRET : le numéro à 14 chiffres de ton entreprise, sur ton Kbis ou ton avis de situation INSEE. Code APE : ton code d'activité (4 chiffres et 1 lettre), sur le même avis. RCS / RM : ton numéro au Registre du commerce (société) ou au Répertoire des métiers (artisan). Seul le SIRET est obligatoire."
            >
              <FieldRow
                name="fx_registry_siret"
                value={formatSiretDisplay(siret)}
                onChange={(value) => {
                  setSiret(parseSiretInput(value));
                  setSiretError(null);
                }}
                label="SIRET"
                placeholder="123 456 789 00012"
                inputMode="numeric"
                autoCapitalize="none"
                maxLength={17}
                invalid={Boolean(siretError)}
              />
              <FieldRow
                name="fx_registry_naf"
                value={ape}
                onChange={(value) => setApe(value.toUpperCase())}
                label="Code APE"
                placeholder="4322A"
                autoCapitalize="characters"
                maxLength={6}
              />
              <FieldRow
                name="fx_registry_rcs_rm"
                value={rcsRm}
                onChange={setRcsRm}
                label="RCS / RM"
                placeholder="ex. RCS Annecy"
                autoCapitalize="words"
                enterKeyHint={tvaFranchise ? "done" : "next"}
              />
            </ListGroup>
          </Section>
          <Section>
            <SetupCheckRows
              title="TVA"
              ariaLabel="Régime de TVA"
              options={[true, false] as const}
              value={tvaFranchise}
              onChange={(on) => {
                setTvaFranchise(on);
                setTvaError(null);
              }}
              formatLabel={(on) =>
                on ? "Franchise en base, sans TVA" : "Je facture la TVA"
              }
            />
            {tvaFranchise ? (
              <p className="ui-list-group__footer facturation-setup__group-help">Franchise en base : tu ne factures pas la TVA (micro-entreprise sous le seuil). N° de TVA : FR + 11 caractères, dans ton espace professionnel impots.gouv.fr. TVA due sur : encaissements par défaut pour les travaux. Choisis débits seulement si tu as opté pour ce régime.</p>
            ) : null}
          </Section>
          <SetupCollapse show={!tvaFranchise} reduceMotion={reduceMotion}>
            <Section errors={[tvaError]}>
              <ListGroup>
                <FieldRow
                  name="fx_vat_number"
                  value={tvaIntra}
                  onChange={(value) => {
                    setTvaIntra(value.replace(/\s/g, "").toUpperCase().slice(0, 13));
                    setTvaError(null);
                  }}
                  label="N° de TVA"
                  placeholder="FR12345678901"
                  autoCapitalize="characters"
                  enterKeyHint="done"
                  invalid={Boolean(tvaError)}
                />
                <MenuRow
                  label="TVA due sur"
                  value={tvaSurDebits ? "debits" : "encaissements"}
                  ariaLabel="TVA due sur"
                  options={[
                    { value: "encaissements", label: "Encaissements" },
                    { value: "debits", label: "Débits" },
                  ]}
                  onChange={(value) => setTvaSurDebits(value === "debits")}
                />
              </ListGroup>
              <p className="ui-list-group__footer facturation-setup__group-help">Franchise en base : tu ne factures pas la TVA (micro-entreprise sous le seuil). N° de TVA : FR + 11 caractères, dans ton espace professionnel impots.gouv.fr. TVA due sur : encaissements par défaut pour les travaux. Choisis débits seulement si tu as opté pour ce régime.</p>
            </Section>
          </SetupCollapse>
        </div>
      ) : null}

      {current.id === "assurance" ? (
        <div className="reception-setup__list facturation-setup__list">
          <Section
            errors={[
              assuranceNomError,
              assuranceNumeroError,
              assuranceZoneError,
              assuranceAdresseError,
            ]}
          >
            <ListGroup footer="Ton attestation d'assurance décennale indique l'assureur, le numéro de contrat et la zone couverte. Ces infos sont obligatoires sur les devis du BTP.">
              <FieldRow
                name="fx_insurer_label"
                value={assuranceNom}
                onChange={(value) => {
                  setAssuranceNom(value);
                  setAssuranceNomError(null);
                }}
                label="Assureur"
                placeholder="ex. AXA France"
                autoCapitalize="words"
                suggestions={ASSUREURS_DECENNALE}
                invalid={Boolean(assuranceNomError)}
              />
              <FieldRow
                name="fx_policy_reference"
                value={assuranceNumero}
                onChange={(value) => {
                  setAssuranceNumero(value);
                  setAssuranceNumeroError(null);
                }}
                label="N° contrat"
                placeholder="Numéro de contrat"
                autoCapitalize="characters"
                invalid={Boolean(assuranceNumeroError)}
              />
              <FieldRow
                name="fx_policy_coverage_zone"
                value={assuranceZone}
                onChange={(value) => {
                  setAssuranceZone(value);
                  setAssuranceZoneError(null);
                }}
                label="Zone"
                placeholder="ex. France"
                invalid={Boolean(assuranceZoneError)}
              />
              <FieldRow
                name="fx_insurer_head_office"
                value={assuranceAdresse}
                onChange={(value) => {
                  setAssuranceAdresse(value);
                  setAssuranceAdresseError(null);
                }}
                label="Adresse"
                placeholder="Adresse de l'assureur"
                enterKeyHint="done"
                invalid={Boolean(assuranceAdresseError)}
              />
            </ListGroup>
          </Section>
        </div>
      ) : null}

      {current.id === "paiement" ? (
        <div className="reception-setup__list facturation-setup__list">
          <Section errors={[ibanError]}>
            <ListGroup
              title="Virement"
              footer="Facultatif. IBAN et BIC : sur ton RIB, dans l'appli de ta banque. Ils s'affichent sur tes factures pour être payé par virement."
            >
              <FieldRow
                name="fx_bank_iban"
                value={formatIbanDisplay(iban)}
                onChange={(value) => {
                  setIban(value.replace(/[^0-9a-z]/gi, "").toUpperCase().slice(0, 34));
                  setIbanError(null);
                }}
                label="IBAN"
                placeholder="FR76 …"
                autoCapitalize="characters"
                inputClassName="facturation-setup__input--iban"
                invalid={Boolean(ibanError)}
              />
              <FieldRow
                name="fx_bank_bic"
                value={bic}
                onChange={(value) => setBic(value.replace(/\s/g, "").toUpperCase().slice(0, 11))}
                label="BIC"
                placeholder="ex. AGRIFRPP"
                autoCapitalize="characters"
                maxLength={11}
                enterKeyHint="done"
              />
            </ListGroup>
          </Section>
          <Section>
            <ListGroup title="Par défaut" footer="Repris sur chaque nouveau devis.">
              <MenuRow
                label="Délai de paiement"
                value={String(delaiPaiement)}
                ariaLabel="Délai de paiement"
                options={DELAI_OPTIONS.map((days) => ({
                  value: String(days),
                  label: `${days} jours`,
                }))}
                onChange={(value) => setDelaiPaiement(Number(value))}
              />
              <MenuRow
                label="Acompte"
                value={String(acomptePct)}
                ariaLabel="Acompte à la commande"
                options={ACOMPTE_OPTIONS.map((pct) => ({
                  value: String(pct),
                  label: pct === 0 ? "Aucun" : `${pct} %`,
                }))}
                onChange={(value) => setAcomptePct(Number(value))}
              />
            </ListGroup>
          </Section>
        </div>
      ) : null}

      {current.id === "devis" ? (
        <div className="reception-setup__list facturation-setup__list">
          <Section errors={[mediateurError]}>
            <ListGroup footer="Obligatoire : le médiateur que tes clients peuvent saisir en cas de litige.">
              <MenuRow
                label="Validité du devis"
                value={String(validiteJours)}
                ariaLabel="Validité du devis"
                options={VALIDITE_OPTIONS.map((days) => ({
                  value: String(days),
                  label: `${days} jours`,
                }))}
                onChange={(value) => setValiditeJours(Number(value))}
              />
              <FieldRow
                name="fx_quote_mediator"
                value={mediateur}
                onChange={(value) => {
                  setMediateur(value);
                  setMediateurError(null);
                }}
                label="Médiateur"
                placeholder="ex. CM2C"
                autoCapitalize="words"
                suggestions={MEDIATEURS_CONSOMMATION}
                enterKeyHint="done"
                invalid={Boolean(mediateurError)}
              />
            </ListGroup>
          </Section>
          <Section errors={[relanceDelaisError]}>
            <ListGroup footer="Akno relance tes clients qui n'ont pas répondu à un devis.">
              <ListRow
                label="Relances automatiques"
                accessory="switch"
                switchOn={relancesAuto}
                switchAriaLabel="Relances automatiques"
                onSwitchChange={(on) => {
                  setRelancesAuto(on);
                  setRelanceDelaisError(null);
                }}
              />
            </ListGroup>
            <SetupCollapse show={relancesAuto} reduceMotion={reduceMotion}>
              <div className="facturation-setup__nested">
                <SetupMultiCheckRows
                  title="Relancer après"
                  ariaLabel="Délais de relance"
                  options={RELANCE_DELAIS}
                  selected={relanceDelais}
                  onToggle={(days) => {
                    toggleRelanceDelai(days);
                    setRelanceDelaisError(null);
                  }}
                  formatLabel={(days) => `${days} jours`}
                />
              </div>
            </SetupCollapse>
          </Section>
          <Section>
            <ListGroup title="Conditions particulières">
              <div className="ui-textfield__row facturation-setup__row facturation-setup__row--multiline">
                <textarea
                  className="ui-textfield__textarea facturation-setup__textarea"
                  name="fx_quote_special_terms"
                  value={devisConditions}
                  maxLength={800}
                  placeholder="Facultatif. Ex. : accès au chantier, évacuation des gravats…"
                  aria-label="Conditions particulières"
                  autoComplete="off"
                  autoCapitalize="sentences"
                  data-1p-ignore="true"
                  data-lpignore="true"
                  onChange={(event) => setDevisConditions(event.target.value)}
                />
              </div>
            </ListGroup>
            <span className="ui-textfield__count">{devisConditions.length}/800</span>
          </Section>
        </div>
      ) : null}

      {current.id === "apparence" ? (
        <div className="reception-setup__list facturation-setup__list">
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="reception-setup__file"
            tabIndex={-1}
            aria-hidden
            onChange={(event) => onLogoPick(event.target.files?.[0])}
          />
          <Section>
            <ListGroup footer="PNG ou JPG, idéalement sur fond transparent.">
              <ListRow
                label="Logo"
                value={logoPreview ? undefined : "Ajouter"}
                trailing={
                  logoPreview ? (
                    <img className="facturation-setup__logo-thumb" src={logoPreview} alt="" />
                  ) : undefined
                }
                accessory="chevron"
                onPress={onLogoRowPress}
              />
              <div className="ui-list-row facturation-setup__color-row">
                <div className="ui-list-row__main">
                  <span className="ui-list-row__label">Couleur des documents</span>
                </div>
                <span
                  className="facturation-setup__swatch"
                  style={{ background: accent }}
                  aria-hidden
                />
                <input
                  type="color"
                  className="facturation-setup__color-input"
                  aria-label="Couleur des documents"
                  value={accent}
                  onChange={(event) => setDevisCouleur(event.target.value)}
                />
              </div>
            </ListGroup>
          </Section>
          <Section>
            <p className="ui-list-group__title facturation-setup__preview-title">Aperçu</p>
            <FacturationDevisPreview
              accent={accent}
              logo={logoPreview}
              entrepriseNom={entrepriseNom}
              forme={forme}
              capital={capital}
              adresse={adresse}
              codePostal={codePostal}
              ville={ville}
              telephone={telephone}
              email={email}
              siret={siret}
              ape={ape}
              rcsRm={rcsRm}
              tvaFranchise={tvaFranchise}
              tvaIntra={tvaIntra}
              validiteJours={validiteJours}
              delaiPaiement={delaiPaiement}
              acomptePct={acomptePct}
              iban={iban}
              assuranceNom={assuranceNom}
              assuranceNumero={assuranceNumero}
              assuranceZone={assuranceZone}
              mediateur={mediateur}
              conditions={conditionsAvecAcompte(devisConditions, acomptePct)}
            />
            <p className="ui-list-group__footer">
              Aperçu de tes devis. Les factures auront la même présentation.
            </p>
          </Section>
        </div>
      ) : null}
    </FacturationShell>
    {cropLogo ? (
      <LogoCropper
        logo={cropLogo}
        initialFormat={logoFormatRef.current}
        reduceMotion={reduceMotion}
        onCancel={() => setCropLogo(null)}
        onValidate={onCropValidate}
      />
    ) : null}
    {logoActionsOpen ? (
      <LogoActionSheet
        reduceMotion={reduceMotion}
        onClose={() => setLogoActionsOpen(false)}
        actions={[
          { label: "Recadrer", onSelect: recropLogo },
          { label: "Changer", onSelect: () => fileRef.current?.click() },
          { label: "Supprimer", destructive: true, onSelect: deleteLogo },
        ]}
      />
    ) : null}
    </>
  );
}
