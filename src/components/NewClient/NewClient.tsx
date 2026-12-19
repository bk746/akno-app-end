import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import { AnimatePresence } from "motion/react";
import { hapticTap } from "../ClientFiche/haptics";
import { EnvoiSuccessView } from "../EnvoiSuccessView";
import { measureKeyboardHeight, pinWindowScroll } from "../../hooks/useKeyboardInset";
import { ListRow } from "../ui/ListRow";
import { cleanSiren, formatSiren } from "../../lib/clientPro";
import "./NewClient.css";

const SAVE_CONFIRM_MS = 350;
/** Même durée que « Devis créé » (NouveauDoc). */
const SAVE_CELEBRATION_MS = 1100;

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function tapPushPageBack(backBtn: HTMLButtonElement) {
  const rect = backBtn.getBoundingClientRect();
  const clientX = rect.left + rect.width / 2;
  const clientY = rect.top + rect.height / 2;
  const init = {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
    pointerId: 1,
    pointerType: "touch" as const,
    buttons: 1,
  };
  backBtn.dispatchEvent(new PointerEvent("pointerdown", init));
  backBtn.dispatchEvent(
    new PointerEvent("pointerup", { ...init, buttons: 0 }),
  );
}

/**
 * Hauteur du clavier iOS (visualViewport). En PWA le clavier se superpose à la page sans la
 * redimensionner : sans compensation, le bas du formulaire reste caché derrière le clavier et le
 * défilement « bute » sur le bas de la zone, en dessous des champs visibles.
 */
function useKeyboardHeight(rootRef: MutableRefObject<HTMLDivElement | null>): number {
  const [height, setHeight] = useState(0);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    let last = -1;
    let current = 0;
    let timer: number | undefined;

    /** Fait défiler UNIQUEMENT la zone du formulaire (jamais la page ni la feuille parente) pour garder le champ actif visible. */
    const revealActive = () => {
      const root = rootRef.current;
      const active = document.activeElement;
      if (
        !root ||
        !(active instanceof HTMLElement) ||
        !root.contains(active) ||
        !(active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement)
      ) {
        return;
      }
      const scroller = root.querySelector<HTMLElement>(".new-client__scroll");
      if (!scroller) return;
      const s = scroller.getBoundingClientRect();
      const f = active.getBoundingClientRect();
      const gap = 12;
      let delta = 0;
      if (f.bottom > s.bottom - gap) delta = f.bottom - (s.bottom - gap);
      else if (f.top < s.top + gap) delta = f.top - (s.top + gap);
      if (Math.abs(delta) < 1) return;
      const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      const top = Math.max(0, Math.min(max, scroller.scrollTop + delta));
      if (prefersReducedMotion()) scroller.scrollTop = top;
      else scroller.scrollTo({ top, behavior: "smooth" });
    };
    const scheduleReveal = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        revealActive();
        pinWindowScroll();
      }, 60);
    };

    const sync = () => {
      pinWindowScroll();
      const h = measureKeyboardHeight();
      if (Math.abs(h - last) < 2) return;
      const opening = h > last;
      last = h;
      current = h;
      setHeight(h);
      if (opening && h > 0) scheduleReveal();
    };
    // Passage d'un champ à l'autre clavier déjà ouvert : pas d'événement de redimensionnement.
    const onFocusIn = () => {
      if (current > 0) scheduleReveal();
    };
    const root = rootRef.current;
    sync();
    root?.addEventListener("focusin", onFocusIn);
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    window.addEventListener("scroll", pinWindowScroll, { passive: true });
    return () => {
      window.clearTimeout(timer);
      root?.removeEventListener("focusin", onFocusIn);
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
      window.removeEventListener("scroll", pinWindowScroll);
    };
  }, [rootRef]);

  return height;
}

export type NewClientDraft = {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
  /** Client professionnel : son SIREN (9 chiffres) figure sur les factures. */
  pro: boolean;
  /** SIREN sans espaces ; vide si non renseigné. */
  siren: string;
};

export type NewClientProps = {
  onClose: () => void;
  onSave: (draft: NewClientDraft) => void;
  /** Animation plein écran « Client enregistré » (page Clients). */
  saveCelebration?: boolean;
  /**
   * Intégré dans une feuille avec barre de navigation : pas de grand titre ni
   * de bouton en bas (le parent affiche « Ajouter » en haut à droite), et pas
   * de préremplissage de contact iOS.
   */
  embedded?: boolean;
  /** Reçoit la fonction d'enregistrement (bouton de la barre du parent). */
  submitRef?: MutableRefObject<(() => void) | null>;
  onCanSaveChange?: (canSave: boolean) => void;
  /** AD-134 · Modification d'un client existant : titre « Modifier le client » et champs préremplis. */
  edit?: boolean;
  initial?: Partial<NewClientDraft>;
};

function formatNewClientAddress(
  street: string,
  postal: string,
  city: string,
): string {
  const s = street.trim();
  const p = postal.trim();
  const c = city.trim();
  const cpCity = [p, c].filter(Boolean).join(" ");
  if (s && cpCity) return `${s}, ${cpCity}`;
  if (s) return s;
  return cpCity;
}

/** Découpe « rue, CP ville » comme parseFrenchAddress du store. */
function splitClientAddress(full: string): { street: string; postal: string; city: string } {
  const t = full.trim();
  const m = /^(.+?),\s*(\d{5})\s+(.+)$/.exec(t);
  if (m) return { street: m[1]!.trim(), postal: m[2]!, city: m[3]!.trim() };
  const m2 = /^(\d{5})\s+(.+)$/.exec(t);
  if (m2) return { street: "", postal: m2[1]!, city: m2[2]!.trim() };
  return { street: t, postal: "", city: "" };
}

/** Prénom / nom : civilité retirée ; un seul mot (société, syndic…) va dans « Nom ». */
function splitClientName(full: string): { first: string; last: string } {
  const parts = full
    .trim()
    .replace(/^(m\.|mme|mr|monsieur|madame)\s+/i, "")
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length <= 1) return { first: "", last: parts[0] ?? "" };
  return { first: parts[0]!, last: parts.slice(1).join(" ") };
}

export function NewClient({
  onClose,
  onSave,
  saveCelebration = false,
  embedded = false,
  submitRef,
  onCanSaveChange,
  edit = false,
  initial,
}: NewClientProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const firstRef = useRef<HTMLInputElement>(null);
  const saveLockRef = useRef(false);
  const [saveState, setSaveState] = useState<"idle" | "saved">("idle");
  const [savedHud, setSavedHud] = useState<{ title: string; subtitle: string } | null>(
    null,
  );
  const initialName = splitClientName(`${initial?.firstName ?? ""} ${initial?.lastName ?? ""}`);
  const initialAddress = splitClientAddress(initial?.address ?? "");
  const [firstName, setFirstName] = useState(initialName.first);
  const [lastName, setLastName] = useState(initialName.last);
  const [phone, setPhone] = useState(initial?.phone ?? "");
  const [email, setEmail] = useState(initial?.email ?? "");
  const [streetAddress, setStreetAddress] = useState(initialAddress.street);
  const [postalCode, setPostalCode] = useState(initialAddress.postal);
  const [city, setCity] = useState(initialAddress.city);
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [pro, setPro] = useState(initial?.pro === true);
  const [siren, setSiren] = useState(cleanSiren(initial?.siren));
  const keyboardHeight = useKeyboardHeight(rootRef);

  useEffect(() => {
    const scroller = rootRef.current?.querySelector<HTMLElement>(".new-client__scroll");
    if (scroller) scroller.scrollTop = 0;
  }, []);

  /* SIREN partiel (1 à 8 chiffres) : message clair et enregistrement bloqué ; vide = à compléter plus tard. */
  const sirenIncomplete = pro && siren.length > 0 && siren.length < 9;

  const canSave =
    (embedded || edit
      ? firstName.trim().length > 0 || lastName.trim().length > 0
      : firstName.trim().length > 0 && lastName.trim().length > 0) &&
    !sirenIncomplete;

  const dismissAfterSave = useCallback(() => {
    if (embedded) {
      onClose();
      return;
    }
    const page = rootRef.current?.closest(".push-page");
    const backBtn = page?.querySelector<HTMLButtonElement>(".push-page-back");
    if (backBtn) {
      tapPushPageBack(backBtn);
      return;
    }
    onClose();
  }, [embedded, onClose]);

  const handleSave = useCallback(() => {
    if (!canSave || saveLockRef.current || saveState === "saved") return;
    saveLockRef.current = true;
    const draft: NewClientDraft = {
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      phone: phone.trim(),
      email: email.trim(),
      address: formatNewClientAddress(streetAddress, postalCode, city),
      notes: notes.trim(),
      pro,
      siren: pro ? siren : "",
    };
    onSave(draft);
    setSaveState("saved");
    if (!prefersReducedMotion()) {
      void hapticTap("select");
    }
    if (saveCelebration && !embedded) {
      const name = `${draft.firstName} ${draft.lastName}`.trim() || "Client";
      setSavedHud({ title: "Client enregistré", subtitle: name });
      return;
    }
    const delay = prefersReducedMotion() ? 0 : SAVE_CONFIRM_MS;
    window.setTimeout(() => {
      dismissAfterSave();
    }, delay);
  }, [
    canSave,
    city,
    dismissAfterSave,
    email,
    firstName,
    lastName,
    notes,
    onSave,
    phone,
    postalCode,
    pro,
    saveCelebration,
    embedded,
    saveState,
    siren,
    streetAddress,
  ]);

  useEffect(() => {
    if (!savedHud) return;
    const delay = prefersReducedMotion() ? 0 : SAVE_CELEBRATION_MS;
    const timer = window.setTimeout(() => {
      setSavedHud(null);
      dismissAfterSave();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [savedHud, dismissAfterSave]);

  if (submitRef) submitRef.current = handleSave;

  useEffect(() => {
    onCanSaveChange?.(canSave);
  }, [canSave, onCanSaveChange]);

  useEffect(
    () => () => {
      if (submitRef) submitRef.current = null;
    },
    [submitRef],
  );

  const ac = (value: string) => (embedded ? "off" : value);
  const fieldName = (value: string) =>
    embedded ? `akno-search-client-${value}` : undefined;

  return (
    <div
      ref={rootRef}
      className={`new-client${keyboardHeight > 0 ? " new-client--keyboard" : ""}`}
      style={keyboardHeight > 0 ? { paddingBottom: keyboardHeight } : undefined}
    >
      {savedHud ? (
        <div className="new-client__save-hud" role="status" aria-live="polite">
          <AnimatePresence>
            <EnvoiSuccessView
              key="client-saved"
              kind="devis"
              title={savedHud.title}
              subtitle={savedHud.subtitle}
            />
          </AnimatePresence>
        </div>
      ) : null}
      {embedded ? null : (
        <h1 className="new-client__title">{edit ? "Modifier le client" : "Nouveau client"}</h1>
      )}

      <div className="new-client__scroll">
        <div className="new-client__card">
          <input
            ref={firstRef}
            onFocus={(e) => {
              /* Premier champ : la carte repart tout en haut, jamais coupée sous le titre. */
              const scroller = e.currentTarget.closest<HTMLElement>(".new-client__scroll");
              if (scroller) scroller.scrollTop = 0;
            }}
            type="text"
            className="new-client__field"
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            placeholder="Prénom"
            autoComplete={ac("given-name")}
            name={fieldName("prenom")}
            enterKeyHint="next"
          />
          <div className="new-client__sep" />
          <input
            type="text"
            className="new-client__field"
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
            placeholder="Nom"
            autoComplete={ac("family-name")}
            name={fieldName("nom")}
            enterKeyHint="next"
          />
          <div className="new-client__sep" />
          <input
            type="tel"
            className="new-client__field"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Téléphone"
            autoComplete={ac("tel")}
            name={fieldName("tel")}
            enterKeyHint="next"
          />
          <div className="new-client__sep" />
          <input
            type="email"
            className="new-client__field"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="E-mail"
            autoComplete={ac("email")}
            name={fieldName("email")}
            enterKeyHint="next"
          />
          <div className="new-client__sep" />
          <input
            type="text"
            className="new-client__field"
            value={streetAddress}
            onChange={(e) => setStreetAddress(e.target.value)}
            placeholder="Adresse"
            autoComplete={ac("address-line1")}
            name={fieldName("adresse-rue")}
            enterKeyHint="next"
          />
          <div className="new-client__sep" />
          <input
            type="text"
            inputMode="numeric"
            className="new-client__field"
            value={postalCode}
            onChange={(e) =>
              setPostalCode(e.target.value.replace(/\D/g, "").slice(0, 5))
            }
            placeholder="Code postal"
            autoComplete={ac("postal-code")}
            name={fieldName("adresse-cp")}
            maxLength={5}
            enterKeyHint="next"
          />
          <div className="new-client__sep" />
          <input
            type="text"
            className="new-client__field"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="Ville"
            autoComplete={ac("address-level2")}
            name={fieldName("adresse-ville")}
            enterKeyHint="next"
          />
        </div>

        <div className="new-client__card new-client__card--flush">
          <ListRow
            label="Client professionnel"
            accessory="switch"
            switchOn={pro}
            onSwitchChange={setPro}
            switchAriaLabel="Client professionnel"
          />
          {pro ? (
            <div className="new-client__siren">
              <input
                type="text"
                inputMode="numeric"
                className="new-client__field"
                value={formatSiren(siren)}
                onChange={(e) => setSiren(cleanSiren(e.target.value))}
                placeholder="SIREN (9 chiffres)"
                autoComplete="off"
                name={fieldName("siren")}
                enterKeyHint="done"
                aria-invalid={sirenIncomplete}
              />
              {sirenIncomplete ? (
                <p className="new-client__error" role="alert">
                  Le SIREN doit comporter 9 chiffres ({siren.length} saisis).
                </p>
              ) : (
                <p className="new-client__hint">
                  Obligatoire sur la facture d’un client professionnel.
                </p>
              )}
            </div>
          ) : null}
        </div>

        <div className="new-client__card">
          <textarea
            className="new-client__field new-client__field--notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notes"
            rows={4}
          />
        </div>
        {embedded ? null : (
          <div className="new-client__footer">
            <button
              type="button"
              className={`new-client__save${
                saveState === "saved" ? " new-client__save--saved" : ""
              }`}
              disabled={!canSave || saveState === "saved"}
              onClick={handleSave}
            >
              {saveState === "saved" ? (
                <>
                  <svg
                    className="new-client__save-check"
                    viewBox="0 0 24 24"
                    width={22}
                    height={22}
                    aria-hidden
                  >
                    <path
                      className="new-client__save-check-path"
                      d="M5 13l4 4L19 7"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  Enregistré
                </>
              ) : (
                "Enregistrer"
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default NewClient;