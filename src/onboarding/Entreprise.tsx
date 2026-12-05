import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent,
} from "react";
import { motion, useReducedMotion } from "motion/react";
import { OnboardingScreen } from "./OnboardingScreen";
import { fetchEntrepriseBySiret, type EntrepriseLookup } from "./entrepriseApi";
import { obItemVariants } from "./onboardingMotion";
import {
  formatSiretDisplay,
  isCompleteSiret,
  isValidSiret,
  parseSiretInput,
} from "./siretUtils";
import { resolveFormeJuridique } from "./natureJuridique";
import "./Entreprise.css";

const EMPTY_LOOKUP: EntrepriseLookup = {
  nom: "",
  adresse: "",
  cpVille: "",
  forme: "",
  ape: "",
};

export type EntrepriseSubmitPayload = {
  siret: string;
  nom: string;
  adresse: string;
  cpVille: string;
  forme: string;
  ape: string;
};

type EntrepriseScreenProps = {
  direction: number;
  busy: boolean;
  error: string | null;
  initialDraft?: EntrepriseSubmitPayload | null;
  preventSubmitBlur: (e: PointerEvent) => void;
  onSubmit: (payload: EntrepriseSubmitPayload) => void;
};

function DetailField({
  index,
  direction,
  label,
  value,
  onChange,
  placeholder,
}: {
  index: number;
  direction: number;
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  const d = direction >= 0 ? 1 : -1;
  return (
    <motion.div
      className="entreprise__field-block"
      variants={obItemVariants(index, d, reduceMotion)}
      initial="hidden"
      animate="show"
      style={{ willChange: "transform, opacity" }}
    >
      <span className="entreprise__field-label">{label}</span>
      <input
        className="onboarding__field"
        type="text"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </motion.div>
  );
}

function payloadToLookup(d: EntrepriseSubmitPayload): EntrepriseLookup {
  return {
    nom: d.nom,
    adresse: d.adresse,
    cpVille: d.cpVille,
    forme: d.forme,
    ape: d.ape,
  };
}

export const EntrepriseScreen = memo(function EntrepriseScreen({
  direction,
  busy,
  error,
  initialDraft,
  preventSubmitBlur,
  onSubmit,
}: EntrepriseScreenProps) {
  const [siretDigits, setSiretDigits] = useState(
    () => initialDraft?.siret ?? "",
  );
  const [lookup, setLookup] = useState<EntrepriseLookup>(() =>
    initialDraft ? payloadToLookup(initialDraft) : EMPTY_LOOKUP,
  );
  const [showDetails, setShowDetails] = useState(() => Boolean(initialDraft));
  const [fetching, setFetching] = useState(false);
  const fetchGen = useRef(0);
  const skipFetchRef = useRef(Boolean(initialDraft?.siret));

  const siretInvalid = useMemo(
    () => isCompleteSiret(siretDigits) && !isValidSiret(siretDigits),
    [siretDigits],
  );

  useEffect(() => {
    if (!isValidSiret(siretDigits)) {
      if (!initialDraft?.siret) setShowDetails(false);
      setFetching(false);
      return;
    }

    if (skipFetchRef.current) {
      skipFetchRef.current = false;
      return;
    }

    const gen = ++fetchGen.current;
    setFetching(true);
    const ac = new AbortController();

    void fetchEntrepriseBySiret(siretDigits, ac.signal)
      .then((data) => {
        if (gen !== fetchGen.current) return;
        setLookup(data ?? EMPTY_LOOKUP);
        setShowDetails(true);
      })
      .catch(() => {
        if (gen !== fetchGen.current) return;
        setLookup(EMPTY_LOOKUP);
        setShowDetails(true);
      })
      .finally(() => {
        if (gen === fetchGen.current) setFetching(false);
      });

    return () => {
      ac.abort();
    };
  }, [siretDigits]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (siretInvalid) return;
    onSubmit({
      siret: siretDigits,
      nom: lookup.nom.trim(),
      adresse: lookup.adresse.trim(),
      cpVille: lookup.cpVille.trim(),
      forme: resolveFormeJuridique(lookup.forme),
      ape: lookup.ape.trim(),
    });
  };

  const canContinue = !siretInvalid && !fetching;

  let detailStartIndex = 2;

  return (
    <OnboardingScreen
      direction={direction}
      bodyStagger
      as="form"
      onSubmit={handleSubmit}
      title="Votre entreprise"
      subtitle="Entrez votre SIRET, on s'occupe du reste."
      error={error}
      footer={
        <button
          className={`ob-primary${busy ? " ob-primary--busy" : ""}`}
          type="submit"
          disabled={busy || !canContinue}
          onPointerDown={preventSubmitBlur}
        >
          {busy ? (
            <span className="onboarding__spinner" aria-label="Enregistrement" />
          ) : (
            "Continuer"
          )}
        </button>
      }
    >
      <>
      <div className="onboarding__card">
        <div className="entreprise__siret-wrap">
          <input
            className="onboarding__field entreprise__siret-input"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            placeholder="000 000 000 00000"
            value={formatSiretDisplay(siretDigits)}
            onChange={(e) => setSiretDigits(parseSiretInput(e.target.value))}
            aria-invalid={siretInvalid}
          />
          {fetching ? (
            <span className="entreprise__siret-spinner" aria-hidden>
              <span className="onboarding__spinner" aria-label="Recherche" />
            </span>
          ) : null}
        </div>
      </div>
      {siretInvalid ? (
        <p className="entreprise__siret-error" role="alert">
          Ce numéro de SIRET n&apos;est pas valide.
        </p>
      ) : null}
      {showDetails ? (
        <div className="entreprise__details onboarding__card">
          <DetailField
            index={detailStartIndex++}
            direction={direction}
            label="Raison sociale"
            placeholder="Nom de l'entreprise"
            value={lookup.nom}
            onChange={(nom) => setLookup((v) => ({ ...v, nom }))}
          />
          <div className="onboarding__sep" />
          <DetailField
            index={detailStartIndex++}
            direction={direction}
            label="Adresse"
            placeholder="Adresse"
            value={lookup.adresse}
            onChange={(adresse) => setLookup((v) => ({ ...v, adresse }))}
          />
          <div className="onboarding__sep" />
          <DetailField
            index={detailStartIndex++}
            direction={direction}
            label="Code postal et ville"
            placeholder="75001 Paris"
            value={lookup.cpVille}
            onChange={(cpVille) => setLookup((v) => ({ ...v, cpVille }))}
          />
          <div className="onboarding__sep" />
          <DetailField
            index={detailStartIndex++}
            direction={direction}
            label="Forme juridique"
            placeholder="SARL, SAS…"
            value={lookup.forme}
            onChange={(forme) => setLookup((v) => ({ ...v, forme }))}
          />
          <div className="onboarding__sep" />
          <DetailField
            index={detailStartIndex++}
            direction={direction}
            label="Code APE"
            placeholder="62.02A"
            value={lookup.ape}
            onChange={(ape) => setLookup((v) => ({ ...v, ape }))}
          />
        </div>
      ) : null}
      </>
    </OnboardingScreen>
  );
});