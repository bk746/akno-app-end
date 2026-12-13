import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type InputHTMLAttributes,
} from "react";
import ChevronLeftIcon from "../PushPage/chevron.left.svg?react";
import {
  applyFacturationSettings,
  facturationSavesBusy,
  loadEntrepriseSettingsFromArtisans,
  persistEntrepriseSettings,
  readFacturationSettingsFromStorage,
  maskIban,
  saveEntrepriseSettingsToArtisans,
  type EntrepriseSettings,
  type FacturationSettings,
  validateBic,
  validateIban,
  validateSiret,
  validateTvaIntra,
} from "../../store/facturationSettings";
import { compressLogoFile } from "../../lib/logoImage";
import {
  CARD,
  FOOTNOTE,
  SwitchRow,
  ReglagesSwitchStyles,
  SCROLL,
  SECTION_TITLE,
  SHELL,
  useReglagesScroll,
} from "./ReglageChamp";
import { useReglagesLeaveGuard, useReglagesNav } from "./ReglagesInternalNav";
import { IosActionSheet } from "../ui/IosActionSheet";
import { useDiscardConfirm } from "./useLeaveSave";
import { syncedSaveUid } from "../../lib/syncedSave";

/* AD-97 · Saisie en cours de l'écran Entreprise gardée de côté si l'app passe en arrière-plan
   ou si la page se ferme avec une saisie incomplète (SIRET, IBAN… invalides) : elle est rouverte
   en mode Modifier au prochain passage, rien n'est perdu ni enregistré de travers. */
const ENTREPRISE_DRAFT_KEY = "akno.draft.entreprise";

function readEntrepriseDraft(): EntrepriseSettings | null {
  try {
    const raw = localStorage.getItem(ENTREPRISE_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { uid?: string; draft?: EntrepriseSettings };
    const uid = syncedSaveUid();
    if (!parsed?.draft || !uid || parsed.uid !== uid) return null;
    return parsed.draft;
  } catch {
    return null;
  }
}

function writeEntrepriseDraft(draft: EntrepriseSettings): void {
  const uid = syncedSaveUid();
  if (!uid) return;
  try {
    localStorage.setItem(ENTREPRISE_DRAFT_KEY, JSON.stringify({ uid, draft }));
  } catch {
    /* quota (logo trop lourd) : la saisie reste à l'écran */
  }
}

function clearEntrepriseDraft(): void {
  try {
    localStorage.removeItem(ENTREPRISE_DRAFT_KEY);
  } catch {
    /* ignore */
  }
}

function resetViewport(): void {
  window.scrollTo(0, 0);
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
}

function isTextFieldElement(el: Element | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA";
}

function blurActiveAndResetViewport(): void {
  (document.activeElement as HTMLElement | null)?.blur();
  resetViewport();
}

const SEP: CSSProperties = {
  position: "absolute",
  right: 0,
  bottom: 0,
  left: 16,
  height: 0.5,
  background: "rgba(60, 60, 67, 0.12)",
};

const NAV_BTN: CSSProperties = {
  margin: 0,
  padding: "0 8px",
  border: "none",
  background: "transparent",
  color: "#007aff",
  fontSize: 17,
  fontWeight: 400,
  cursor: "pointer",
  WebkitTapHighlightColor: "transparent",
};

type EntrepriseFieldId = Exclude<
  keyof EntrepriseSettings,
  "logoDataUrl" | "logoRemoved" | "tvaNonApplicable"
>;

type RowInputMode = "text" | "numeric" | "email" | "tel" | "url" | "iban";

type EntrepriseRowConfig = {
  id: EntrepriseFieldId;
  label: string;
  inputMode?: RowInputMode;
  required?: boolean;
  formatRead?: (value: string) => string;
  formatWrite?: (value: string) => string;
  multiline?: boolean;
};

const IDENTITY_ROWS: EntrepriseRowConfig[] = [
  { id: "raisonSociale", label: "Raison sociale", required: true },
  { id: "formeJuridique", label: "Forme juridique" },
  { id: "capital", label: "Capital", inputMode: "numeric" },
  {
    id: "siret",
    label: "SIRET",
    inputMode: "numeric",
    formatWrite: (v) => v.replace(/\D/g, "").slice(0, 14),
  },
  {
    id: "tvaIntra",
    label: "TVA intracom.",
    formatWrite: (v) => v.replace(/\s/g, "").toUpperCase(),
  },
  { id: "rcsRm", label: "RCS / RM" },
];

const CONTACT_ROWS: EntrepriseRowConfig[] = [
  { id: "adresse", label: "Adresse", multiline: true },
  { id: "cpVille", label: "CP et ville" },
  { id: "telephone", label: "Téléphone", inputMode: "tel" },
  { id: "email", label: "E-mail", inputMode: "email" },
  { id: "siteWeb", label: "Site web", inputMode: "url" },
];

const BANK_ROWS: EntrepriseRowConfig[] = [
  {
    id: "iban",
    label: "IBAN",
    inputMode: "iban",
    formatWrite: (v) => v.replace(/\s/g, "").toUpperCase(),
    formatRead: (v) => maskIban(v),
  },
  {
    id: "bic",
    label: "BIC",
    formatWrite: (v) => v.replace(/\s/g, "").toUpperCase(),
  },
];

function readDisplayValue(
  id: EntrepriseFieldId,
  value: string,
  formatRead?: (value: string) => string,
): string {
  const raw = value.trim();
  if (!raw) return "—";
  return formatRead ? formatRead(raw) : raw;
}

function placeholderFor(required?: boolean): string {
  return required ? "Obligatoire" : "Facultatif";
}

function IosEntrepriseRow({
  label,
  value,
  editing,
  displayValue,
  onChange,
  onClear,
  inputMode = "text",
  placeholder,
  multiline,
  fieldError,
  last,
  dataTour,
}: {
  label: string;
  value: string;
  editing: boolean;
  displayValue: string;
  onChange: (value: string) => void;
  onClear: () => void;
  inputMode?: RowInputMode;
  placeholder: string;
  multiline?: boolean;
  fieldError?: string | null;
  last?: boolean;
  dataTour?: string;
}) {
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement>(null);
  const errorId = useId();

  const focusField = () => {
    inputRef.current?.focus();
  };

  const inputProps: InputHTMLAttributes<HTMLInputElement> = {
    value,
    placeholder,
    onChange: (e) => onChange(e.target.value),
    autoCapitalize: inputMode === "iban" ? "characters" : "sentences",
    autoCorrect: inputMode === "iban" ? "off" : undefined,
    spellCheck: inputMode === "iban" ? false : undefined,
    style: {
      flex: 1,
      minWidth: 0,
      margin: 0,
      padding: 0,
      border: "none",
      background: "transparent",
      color: "#000",
      fontSize: 17,
      lineHeight: 1.25,
      textAlign: "right" as const,
      outline: "none",
      resize: "none" as const,
    },
  };

  return (
    <div style={{ position: "relative" }}>
      <div style={{ width: "100%" }}>
        <label
          htmlFor={editing ? errorId : undefined}
          onClick={(e) => {
            if (!editing) return;
            e.preventDefault();
            focusField();
          }}
          style={{
            display: "flex",
            alignItems: multiline ? "flex-start" : "center",
            gap: 8,
            minHeight: 44,
            padding: "11px 16px",
            boxSizing: "border-box",
            width: "100%",
            cursor: editing ? "text" : "default",
          }}
        >
          <span
            style={{
              flexShrink: 0,
              maxWidth: "42%",
              color: "#000",
              fontSize: 17,
              lineHeight: 1.25,
              paddingTop: multiline ? 2 : 0,
            }}
          >
            {label}
          </span>
          {editing ? (
            multiline ? (
              <textarea
                {...(inputProps as object)}
                ref={inputRef as React.RefObject<HTMLTextAreaElement>}
                id={errorId}
                data-tour={dataTour}
                rows={2}
              />
            ) : (
              <input
                {...inputProps}
                ref={inputRef as React.RefObject<HTMLInputElement>}
                id={errorId}
                data-tour={dataTour}
                type={
                  inputMode === "email"
                    ? "email"
                    : inputMode === "url"
                      ? "url"
                      : "text"
                }
                inputMode={
                  inputMode === "numeric"
                    ? "numeric"
                    : inputMode === "tel"
                      ? "tel"
                      : inputMode === "email"
                        ? "email"
                        : "text"
                }
              />
            )
          ) : (
            <span
              style={{
                flex: 1,
                minWidth: 0,
                color: "rgba(60, 60, 67, 0.6)",
                fontSize: 17,
                lineHeight: 1.25,
                textAlign: "right",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: multiline ? "pre-wrap" : "nowrap",
              }}
            >
              {displayValue}
            </span>
          )}
          {editing && value.trim() ? (
            <button
              type="button"
              aria-label="Effacer"
              onClick={(e) => {
                e.stopPropagation();
                onClear();
                focusField();
              }}
              style={{
                flexShrink: 0,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 22,
                height: 22,
                margin: 0,
                padding: 0,
                border: "none",
                borderRadius: "50%",
                background: "rgba(120, 120, 128, 0.24)",
                color: "rgba(60, 60, 67, 0.6)",
                fontSize: 15,
                lineHeight: 1,
                cursor: "pointer",
              }}
            >
              ×
            </button>
          ) : null}
        </label>
      </div>
      {fieldError ? (
        <p
          style={{
            margin: 0,
            padding: "0 16px 8px",
            color: "#ff3b30",
            fontSize: 13,
            lineHeight: 1.35,
          }}
        >
          {fieldError}
        </p>
      ) : null}
      {!last ? <span aria-hidden style={SEP} /> : null}
    </div>
  );
}

function EntrepriseNav({
  editing,
  saving,
  onBack,
  onCancel,
  onOk,
  onStartEdit,
}: {
  editing: boolean;
  saving: boolean;
  onBack: () => void;
  onCancel: () => void;
  onOk: () => void;
  onStartEdit: () => void;
}) {
  return (
    <header
      style={{
        flex: "none",
        paddingTop: "calc(env(safe-area-inset-top, 0px) + 6px)",
        background: "#f2f2f7",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          height: 44,
          padding: "0 8px",
          boxSizing: "border-box",
        }}
      >
        {editing ? (
          <button type="button" style={{ ...NAV_BTN, minWidth: 72, textAlign: "left" }} onClick={onCancel}>
            Annuler
          </button>
        ) : (
          <button
            type="button"
            onClick={onBack}
            aria-label="Retour"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 44,
              height: 44,
              margin: 0,
              padding: 0,
              border: "none",
              background: "transparent",
              cursor: "pointer",
              WebkitTapHighlightColor: "transparent",
            }}
          >
            <ChevronLeftIcon width={22} height={22} aria-hidden />
          </button>
        )}
        <h1
          style={{
            flex: 1,
            minWidth: 0,
            margin: 0,
            padding: "0 4px",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            fontSize: 17,
            fontWeight: 600,
            textAlign: "center",
            color: "#000",
          }}
        >
          Entreprise
        </h1>
        {editing ? (
          <button
            type="button"
            disabled={saving}
            data-tour="mission-entreprise-ok"
            onClick={onOk}
            style={{
              ...NAV_BTN,
              minWidth: 52,
              fontWeight: 600,
              textAlign: "right",
              color: saving ? "#c7c7cc" : "#007aff",
            }}
          >
            {saving ? "…" : "OK"}
          </button>
        ) : (
          <button
            type="button"
            data-tour="mission-entreprise-edit"
            onClick={onStartEdit}
            style={{ ...NAV_BTN, minWidth: 72, fontWeight: 600, textAlign: "right" }}
          >
            Modifier
          </button>
        )}
      </div>
    </header>
  );
}

export type ReglagesEntrepriseProps = {
  settings: FacturationSettings;
  onSettingsChange: (next: FacturationSettings) => void;
};

export function ReglagesEntreprise({
  settings,
  onSettingsChange,
}: ReglagesEntrepriseProps) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const formContainerRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const snapshotRef = useRef<EntrepriseSettings | null>(null);

  const setFormContainerRef = (node: HTMLDivElement | null) => {
    formContainerRef.current = node;
    scrollRef.current = node;
  };

  /* AD-97 · valeur enregistrée affichée par l'écran. Avant, l'écran relisait la copie figée à
     l'ouverture (props) : après « OK », les anciennes valeurs revenaient à l'affichage. */
  const [saved, setSaved] = useState<EntrepriseSettings>(() => ({
    ...settings.entreprise,
  }));
  const [restoredDraft] = useState(() => readEntrepriseDraft());
  const [editing, setEditing] = useState(() => restoredDraft !== null);
  const [draft, setDraft] = useState<EntrepriseSettings>(() => ({
    ...(restoredDraft ?? settings.entreprise),
  }));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<EntrepriseFieldId, string>>
  >({});

  useEffect(() => {
    if (!editing) setDraft({ ...saved });
  }, [saved, editing]);

  useEffect(() => {
    let cancelled = false;
    void loadEntrepriseSettingsFromArtisans().then((loaded) => {
      /* Une modification attend d'être écrite : la base n'est pas à jour, on garde l'écran. */
      if (cancelled || !loaded || facturationSavesBusy("entreprise")) return;
      setSaved({ ...loaded });
      onSettingsChange(
        applyFacturationSettings({
          ...readFacturationSettingsFromStorage(),
          entreprise: loaded,
        }),
      );
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const root = formContainerRef.current;
    if (!root) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onFocusOut = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        if (!isTextFieldElement(document.activeElement)) {
          resetViewport();
        }
      }, 100);
    };
    root.addEventListener("focusout", onFocusOut);
    return () => {
      if (timer) clearTimeout(timer);
      root.removeEventListener("focusout", onFocusOut);
    };
  }, []);

  useEffect(() => {
    return () => {
      blurActiveAndResetViewport();
    };
  }, []);

  const patch = (partial: Partial<EntrepriseSettings>) => {
    setDraft((prev) => ({ ...prev, ...partial }));
  };

  const startEdit = () => {
    snapshotRef.current = { ...saved };
    setDraft({ ...saved });
    setFieldErrors({});
    setSaveError(null);
    setEditing(true);
  };

  const cancelEdit = () => {
    blurActiveAndResetViewport();
    const snap = snapshotRef.current ?? saved;
    setDraft({ ...snap });
    setFieldErrors({});
    setSaveError(null);
    setEditing(false);
    clearEntrepriseDraft();
  };

  const validateDraft = (): Partial<Record<EntrepriseFieldId, string>> => {
    const next: Partial<Record<EntrepriseFieldId, string>> = {};
    if (!draft.raisonSociale.trim()) {
      next.raisonSociale = "La raison sociale est obligatoire.";
    }
    const sErr = validateSiret(draft.siret);
    if (sErr) next.siret = sErr;
    const tErr = validateTvaIntra(draft.tvaIntra);
    if (tErr) next.tvaIntra = tErr;
    const iErr = validateIban(draft.iban);
    if (iErr) next.iban = iErr;
    const bErr = validateBic(draft.bic);
    if (bErr) next.bic = bErr;
    return next;
  };

  const save = () => {
    blurActiveAndResetViewport();
    void (async () => {
      const nextFieldErrors = validateDraft();
      setFieldErrors(nextFieldErrors);
      setSaveError(null);
      if (Object.keys(nextFieldErrors).length > 0) return;

      setSaving(true);
      const remoteError = await saveEntrepriseSettingsToArtisans(draft);
      setSaving(false);
      if (remoteError) {
        setSaveError(remoteError);
        return;
      }

      const refreshed = await loadEntrepriseSettingsFromArtisans();
      const entreprise = refreshed ?? draft;
      setSaved({ ...entreprise });
      clearEntrepriseDraft();
      onSettingsChange(
        applyFacturationSettings({
          ...readFacturationSettingsFromStorage(),
          entreprise: { ...entreprise },
        }),
      );
      snapshotRef.current = null;
      setFieldErrors({});
      setSaveError(null);
      setEditing(false);
    })();
  };

  const onLogoPick = (file: File | undefined) => {
    if (!file) return;
    if (fileRef.current) fileRef.current.value = "";
    void compressLogoFile(file).then((res) => {
      if ("error" in res) {
        setSaveError(res.error);
        return;
      }
      setSaveError(null);
      patch({ logoDataUrl: res.dataUrl, logoRemoved: false });
    });
  };

  const removeLogo = () => {
    patch({ logoDataUrl: null, logoRemoved: true });
  };

  const renderRows = (rows: EntrepriseRowConfig[]) =>
    rows.map((row, index) => {
      const raw = draft[row.id];
      const display =
        editing && row.id === "iban"
          ? raw
          : readDisplayValue(row.id, raw, editing ? undefined : row.formatRead);
      return (
        <IosEntrepriseRow
          key={row.id}
          label={row.label}
          value={raw}
          editing={editing}
          displayValue={editing ? "" : display}
          placeholder={placeholderFor(row.required)}
          inputMode={row.inputMode}
          multiline={row.multiline}
          fieldError={fieldErrors[row.id]}
          last={index === rows.length - 1}
          dataTour={row.id === "siret" ? "mission-entreprise-siret" : undefined}
          onChange={(v) =>
            patch({ [row.id]: row.formatWrite ? row.formatWrite(v) : v })
          }
          onClear={() => patch({ [row.id]: "" })}
        />
      );
    });

  const shown = editing ? draft : saved;

  /* AD-97 · sortie de l'écran pendant « Modifier » (retour par glissement, flèche ronde de la page,
     fermeture, arrière-plan) : saisie valide → enregistrée ; saisie invalide → feuille iOS
     « Enregistrer les modifications ? » (glissement retenu) ou brouillon gardé de côté. */
  const [askLeave, setAskLeave] = useState(false);
  const { confirmDiscard, sheet: discardSheet } = useDiscardConfirm();
  const isDirty =
    editing && JSON.stringify(draft) !== JSON.stringify(snapshotRef.current ?? saved);
  const leaveStateRef = useRef({ isDirty, draft, valid: true });
  leaveStateRef.current = {
    isDirty,
    draft,
    valid: Object.keys(validateDraft()).length === 0,
  };
  const leftRef = useRef(false);

  const saveInBackground = (): void => {
    const st = leaveStateRef.current;
    persistEntrepriseSettings(st.draft);
    clearEntrepriseDraft();
    leftRef.current = true;
  };

  useReglagesLeaveGuard(() => {
    const st = leaveStateRef.current;
    if (!st.isDirty || leftRef.current) return true;
    if (st.valid) {
      saveInBackground();
      return true;
    }
    setAskLeave(true);
    return false;
  });

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState !== "hidden") return;
      const st = leaveStateRef.current;
      if (st.isDirty && !leftRef.current) writeEntrepriseDraft(st.draft);
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onHide);
      const st = leaveStateRef.current;
      if (!st.isDirty || leftRef.current) return;
      if (st.valid) saveInBackground();
      else writeEntrepriseDraft(st.draft);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <EntrepriseNav
        editing={editing}
        saving={saving}
        onBack={() => {
          cancelEdit();
          nav.pop();
        }}
        onCancel={() => confirmDiscard(isDirty, cancelEdit)}
        onOk={save}
        onStartEdit={startEdit}
      />
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        style={{ display: "none" }}
        onChange={(e) => onLogoPick(e.target.files?.[0])}
      />
      <div ref={setFormContainerRef} style={{ ...SCROLL, paddingTop: 8 }}>
        <section style={{ ...CARD, marginBottom: 12 }}>
          <button
            type="button"
            disabled={!editing}
            onClick={() => editing && fileRef.current?.click()}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              width: "100%",
              minHeight: 44,
              padding: "11px 16px",
              margin: 0,
              border: "none",
              background: "transparent",
              cursor: editing ? "pointer" : "default",
              opacity: editing ? 1 : 0.85,
              boxSizing: "border-box",
            }}
          >
            <span
              style={{
                width: 56,
                height: 56,
                borderRadius: "50%",
                overflow: "hidden",
                background: "#007aff",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#fff",
                fontSize: 20,
                fontWeight: 600,
                flexShrink: 0,
              }}
            >
              {shown.logoDataUrl ? (
                <img
                  src={shown.logoDataUrl}
                  alt=""
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                />
              ) : (
                shown.raisonSociale.slice(0, 2).toUpperCase()
              )}
            </span>
            <span style={{ fontSize: 17, color: "#007aff" }}>
              {editing ? "Choisir un logo" : "Logo"}
            </span>
          </button>
          {editing && shown.logoDataUrl ? (
            <>
              <div
                aria-hidden
                style={{ height: 0.5, marginLeft: 16, background: "rgba(60, 60, 67, 0.12)" }}
              />
              <button
                type="button"
                onClick={removeLogo}
                style={{
                  display: "flex",
                  alignItems: "center",
                  width: "100%",
                  minHeight: 44,
                  padding: "11px 16px",
                  margin: 0,
                  border: "none",
                  background: "transparent",
                  color: "#ff3b30",
                  fontSize: 17,
                  cursor: "pointer",
                  boxSizing: "border-box",
                  WebkitTapHighlightColor: "transparent",
                }}
              >
                Supprimer le logo
              </button>
            </>
          ) : null}
        </section>

        {saveError ? (
          <p
            style={{
              margin: "0 16px 12px",
              color: "#ff3b30",
              fontSize: 13,
              lineHeight: 1.35,
            }}
          >
            {saveError}
          </p>
        ) : null}

        <p style={SECTION_TITLE}>Identité</p>
        <section style={CARD} aria-label="Identité">
          {renderRows(IDENTITY_ROWS)}
        </section>

        <p style={SECTION_TITLE}>TVA</p>
        <section style={CARD} aria-label="TVA">
          <SwitchRow
            label="TVA non applicable"
            checked={shown.tvaNonApplicable}
            onChange={(tvaNonApplicable) => patch({ tvaNonApplicable })}
            disabled={!editing}
            last
          />
        </section>
        <p style={FOOTNOTE}>
          À activer si tu es en franchise de TVA (micro-entreprise) : « TVA non applicable, art. 293 B du
          CGI » apparaît sur tes devis et factures, sans TVA.
        </p>

        <p style={SECTION_TITLE}>Coordonnées</p>
        <section style={CARD} aria-label="Coordonnées">
          {renderRows(CONTACT_ROWS)}
        </section>

        <p style={SECTION_TITLE}>Banque</p>
        <section style={CARD} aria-label="Banque">
          {renderRows(BANK_ROWS)}
        </section>
      </div>
      {discardSheet}
      <IosActionSheet
        open={askLeave}
        title="Enregistrer les modifications ?"
        message="Certaines infos sont à corriger avant d'enregistrer."
        actions={[
          {
            label: "Enregistrer",
            bold: true,
            onSelect: () => {
              setAskLeave(false);
              save();
            },
          },
          {
            label: "Ne pas enregistrer",
            destructive: true,
            onSelect: () => {
              setAskLeave(false);
              leftRef.current = true;
              cancelEdit();
              nav.pop();
            },
          },
        ]}
        onCancel={() => setAskLeave(false)}
      />
    </div>
  );
}

export default ReglagesEntreprise;