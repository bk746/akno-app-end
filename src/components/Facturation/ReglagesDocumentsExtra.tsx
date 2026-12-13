import { useState } from "react";
import {
  applyFacturationSettings,
  persistFacturationSections,
  readFacturationSettingsFromStorage,
  type FacturationSettings,
} from "../../store/facturationSettings";
import { readMentionsDefaults, writeMentionsDefaults } from "../../store/devis";
import {
  CARD,
  FOOTNOTE,
  ReglageChamp,
  ReglagesSwitchStyles,
  ReglagesTextEditorScreen,
  SCROLL,
  SHELL,
  useReglagesScroll,
} from "./ReglageChamp";
import { ReglagesPushNav, useReglagesNav } from "./ReglagesInternalNav";
import { useLeaveSave } from "./useLeaveSave";

/* AD-97 · Écrans texte des documents : le texte saisi est enregistré en revenant (flèche, glissement,
   fermeture de la page, passage en arrière-plan), pas seulement avec « OK ». */
function MentionTextScreen({
  title,
  footnote,
  field,
}: {
  title: string;
  footnote: string;
  field: "latePenalties" | "devisMentions" | "clientNote";
}) {
  const nav = useReglagesNav();
  const [initial] = useState(() => readMentionsDefaults()[field]);
  const [value, setValue] = useState(initial);
  const persist = () => {
    const current = readMentionsDefaults();
    writeMentionsDefaults({ ...current, [field]: value });
    void persistFacturationSections(["mentions"], undefined, { [field]: value });
  };
  const { leave, markSaved, sheet } = useLeaveSave({ value, baseline: initial, save: persist });
  return (
    <>
      <ReglagesTextEditorScreen
        title={title}
        footnote={footnote}
        value={value}
        onChange={setValue}
        onBack={leave}
        onOk={() => {
          persist();
          markSaved();
          nav.pop();
        }}
      />
      {sheet}
    </>
  );
}

export function reglagesTextFilledSummary(text: string): string {
  return text.trim() ? "Réglé" : "Vide";
}

export function ReglagesConditionsPaiement({
  settings,
  onSettingsChange,
}: {
  settings: FacturationSettings;
  onSettingsChange: (next: FacturationSettings) => void;
}) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const [initial] = useState(() => ({
    delayDays: settings.factures.paymentDelayDays,
    value: readMentionsDefaults().paymentConditions,
  }));
  const [delayDays, setDelayDays] = useState(initial.delayDays);
  const [value, setValue] = useState(initial.value);

  const persist = () => {
    const latest = readFacturationSettingsFromStorage();
    const next = applyFacturationSettings({
      ...latest,
      factures: { ...latest.factures, paymentDelayDays: delayDays },
    });
    onSettingsChange(next);
    const current = readMentionsDefaults();
    writeMentionsDefaults({ ...current, paymentConditions: value });
    void persistFacturationSections(["factures", "mentions"], next, { paymentConditions: value });
  };
  const { leave, markSaved, sheet } = useLeaveSave({
    value: { delayDays, value },
    baseline: initial,
    save: persist,
  });
  const save = () => {
    persist();
    markSaved();
    nav.pop();
  };

  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesPushNav
        title="Conditions de paiement"
        onBack={leave}
        onOk={save}
      />
      <div ref={scrollRef} style={{ ...SCROLL, paddingTop: 8 }}>
        <section style={CARD}>
          <ReglageChamp
            label="Délai"
            value={String(delayDays)}
            displayValue={`${delayDays} jours`}
            editing
            inputMode="numeric"
            onChange={(v) =>
              setDelayDays(
                Number.parseInt(v, 10) || settings.factures.paymentDelayDays,
              )
            }
            last
          />
        </section>
        <section style={{ ...CARD, marginTop: 16 }}>
          <textarea
            value={value}
            onChange={(e) => setValue(e.target.value)}
            rows={12}
            aria-label="Texte des conditions de paiement"
            style={{
              display: "block",
              width: "100%",
              minHeight: 220,
              margin: 0,
              padding: "12px 16px",
              border: "none",
              resize: "vertical",
              fontSize: 17,
              lineHeight: 1.35,
              fontFamily: "inherit",
              boxSizing: "border-box",
              background: "#fff",
              color: "#000",
              outline: "none",
            }}
          />
        </section>
        <p style={FOOTNOTE}>
          Le délai raccourcit l’affichage sur les listes ; le texte complet figure sur les documents.
        </p>
      </div>
      {sheet}
    </div>
  );
}

export function ReglagesPenalitesRetard() {
  return (
    <MentionTextScreen
      title="Pénalités de retard"
      footnote="Mention légale ajoutée automatiquement sur tes factures."
      field="latePenalties"
    />
  );
}

export function ReglagesMentionsDevis() {
  return (
    <MentionTextScreen
      title="Mentions du devis"
      footnote="Bon pour accord, validité et autres mentions affichées sur le devis."
      field="devisMentions"
    />
  );
}

export function ReglagesNoteClient() {
  return (
    <MentionTextScreen
      title="Note au client"
      footnote="Message affiché sur le devis ou la facture."
      field="clientNote"
    />
  );
}
