import { useEffect, useRef, useState } from "react";
import {
  applyFacturationSettings,
  loadEntrepriseSettingsFromArtisans,
  maskIban,
  saveEntrepriseSettingsToArtisans,
  type EntrepriseSettings,
  type FacturationSettings,
  validateIban,
  validateSiret,
  validateTvaIntra,
} from "../../store/facturationSettings";
import {
  CARD,
  ReglageChamp,
  ReglagesSwitchStyles,
  ReglagesTextEditorScreen,
  SCROLL,
  SECTION_TITLE,
  SHELL,
  ValidationErrors,
  useReglagesEditDraft,
  useReglagesScroll,
} from "./ReglageChamp";
import { ReglagesPushNav, useReglagesNav } from "./ReglagesInternalNav";

function EntrepriseAdresseEditor({
  initial,
  onCommit,
}: {
  initial: string;
  onCommit: (v: string) => void;
}) {
  const nav = useReglagesNav();
  const [value, setValue] = useState(initial);
  return (
    <ReglagesTextEditorScreen
      title="Adresse"
      footnote="Adresse affichée sur vos devis et factures."
      value={value}
      onChange={setValue}
      onBack={() => nav.pop()}
      onOk={() => {
        onCommit(value);
        nav.pop();
      }}
    />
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
  const fileRef = useRef<HTMLInputElement>(null);

  const { editing, draft, setDraft, errors, setErrors, startEdit, cancelEdit, endEdit } =
    useReglagesEditDraft(settings.entreprise);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadEntrepriseSettingsFromArtisans().then((loaded) => {
      if (cancelled || !loaded) return;
      onSettingsChange(
        applyFacturationSettings({
          ...settings,
          entreprise: loaded,
        }),
      );
    });
    return () => {
      cancelled = true;
    };
    // Chargement initial depuis Supabase à l’ouverture de l’écran.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const patch = (partial: Partial<EntrepriseSettings>) => {
    setDraft({ ...draft, ...partial });
  };

  const save = () => {
    void (async () => {
      const msgs: string[] = [];
      const sErr = draft.siret.trim() ? validateSiret(draft.siret) : null;
      const tErr = draft.tvaIntra.trim() ? validateTvaIntra(draft.tvaIntra) : null;
      const iErr = draft.iban.trim() ? validateIban(draft.iban) : null;
      if (sErr) msgs.push(sErr);
      if (tErr) msgs.push(tErr);
      if (iErr) msgs.push(iErr);
      setErrors(msgs);
      if (msgs.length > 0) return;

      setSaving(true);
      const remoteError = await saveEntrepriseSettingsToArtisans(draft);
      setSaving(false);
      if (remoteError) {
        setErrors([remoteError]);
        return;
      }

      let entreprise = draft;
      const refreshed = await loadEntrepriseSettingsFromArtisans();
      if (refreshed) entreprise = refreshed;

      const next = applyFacturationSettings({
        ...settings,
        entreprise: { ...entreprise },
      });
      onSettingsChange(next);
      endEdit();
      nav.pop();
    })();
  };

  const onLogoPick = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        patch({ logoDataUrl: reader.result });
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesPushNav
        title="Entreprise"
        onBack={() => {
          cancelEdit();
          nav.pop();
        }}
        onOk={editing ? (saving ? undefined : save) : startEdit}
        okLabel={editing ? (saving ? "…" : "OK") : "Modifier"}
      />
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        style={{ display: "none" }}
        onChange={(e) => onLogoPick(e.target.files?.[0])}
      />
      <div ref={scrollRef} style={{ ...SCROLL, paddingTop: 8 }}>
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
              padding: "14px 16px",
              margin: 0,
              border: "none",
              background: "transparent",
              cursor: editing ? "pointer" : "default",
              opacity: editing ? 1 : 0.85,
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
              {draft.logoDataUrl ? (
                <img
                  src={draft.logoDataUrl}
                  alt=""
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                />
              ) : (
                draft.raisonSociale.slice(0, 2).toUpperCase()
              )}
            </span>
            <span style={{ fontSize: 17, color: "#007aff" }}>
              {editing ? "Choisir un logo" : "Logo"}
            </span>
          </button>
        </section>

        <ValidationErrors messages={errors} />

        <p style={SECTION_TITLE}>Identité</p>
        <section style={CARD} aria-label="Identité">
          <ReglageChamp
            label="Raison sociale"
            value={draft.raisonSociale}
            editing={editing}
            onChange={(v) => patch({ raisonSociale: v })}
          />
          <ReglageChamp
            label="Forme juridique"
            value={draft.formeJuridique}
            editing={editing}
            onChange={(v) => patch({ formeJuridique: v })}
          />
          <ReglageChamp
            label="Capital"
            value={draft.capital}
            editing={editing}
            onChange={(v) => patch({ capital: v })}
          />
          <ReglageChamp
            label="SIRET"
            value={draft.siret}
            editing={editing}
            inputMode="numeric"
            onChange={(v) => patch({ siret: v.replace(/\D/g, "").slice(0, 14) })}
            error={editing ? validateSiret(draft.siret) : null}
          />
          <ReglageChamp
            label="TVA intracom."
            value={draft.tvaIntra}
            editing={editing}
            onChange={(v) => patch({ tvaIntra: v.replace(/\s/g, "").toUpperCase() })}
            error={editing ? validateTvaIntra(draft.tvaIntra) : null}
          />
          <ReglageChamp
            label="RCS / RM"
            value={draft.rcsRm}
            editing={editing}
            onChange={(v) => patch({ rcsRm: v })}
            last
          />
        </section>

        <p style={SECTION_TITLE}>Coordonnées</p>
        <section style={CARD}>
          <ReglageChamp
            label="Adresse"
            value={draft.adresse}
            editing={editing}
            multiline
            onOpenLongText={
              editing
                ? () => {
                    nav.push(
                      `entreprise-adresse-${Date.now()}`,
                      <EntrepriseAdresseEditor
                        initial={draft.adresse}
                        onCommit={(adresse) => patch({ adresse })}
                      />,
                    );
                  }
                : undefined
            }
            onChange={(v) => patch({ adresse: v })}
          />
          <ReglageChamp
            label="Téléphone"
            value={draft.telephone}
            editing={editing}
            inputMode="tel"
            onChange={(v) => patch({ telephone: v })}
          />
          <ReglageChamp
            label="E-mail"
            value={draft.email}
            editing={editing}
            inputMode="email"
            onChange={(v) => patch({ email: v })}
          />
          <ReglageChamp
            label="Site web"
            value={draft.siteWeb}
            editing={editing}
            inputMode="url"
            onChange={(v) => patch({ siteWeb: v })}
            last
          />
        </section>

        <p style={SECTION_TITLE}>Banque</p>
        <section style={CARD}>
          <ReglageChamp
            label="IBAN"
            value={draft.iban}
            displayValue={editing ? draft.iban : maskIban(draft.iban)}
            editing={editing}
            onChange={(v) => patch({ iban: v.replace(/\s/g, "").toUpperCase() })}
            error={editing ? validateIban(draft.iban) : null}
          />
          <ReglageChamp
            label="BIC"
            value={draft.bic}
            editing={editing}
            onChange={(v) => patch({ bic: v.toUpperCase() })}
            last
          />
        </section>
      </div>

    </div>
  );
}

export default ReglagesEntreprise;